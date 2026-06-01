import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { workOrders, workOrderItems, customers, vehicles, users } from '../db/schema';
import { eq, and, desc, sql, count } from 'drizzle-orm';
import { authenticate, AuthRequest, requireRole } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

// Apply auth to all routes
router.use(authenticate);

const createWorkOrderSchema = z.object({
  customerId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  title: z.string().min(1),
  description: z.string().optional(),
  customerConcerns: z.string().optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  estimatedLaborHours: z.number().optional(),
  laborRate: z.number().optional(),
  items: z.array(z.object({
    type: z.enum(['labor', 'part', 'service_package']),
    description: z.string().min(1),
    quantity: z.number().positive().default(1),
    unitPrice: z.number().nonnegative(),
    unitCost: z.number().nonnegative().optional(),
    discountPercent: z.number().min(0).max(100).default(0),
    taxPercent: z.number().min(0).max(100).default(0),
  })).optional(),
});

// Generate WO number
async function generateWONumber(tenantId: string): Promise<string> {
  const today = new Date();
  const prefix = `WO-${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}`;
  
  const result = await db.select({ count: count() })
    .from(workOrders)
    .where(
      and(
        eq(workOrders.tenantId, tenantId),
        sql`${workOrders.woNumber} LIKE ${prefix + '%'}`
      )
    );
  
  const seq = (result[0]?.count || 0) + 1;
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

// GET /api/work-orders
router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { status, customerId, assignedTo, limit = '50', offset = '0' } = req.query;
    
    let query = db.query.workOrders.findMany({
      where: eq(workOrders.tenantId, tenantId),
      with: {
        customer: true,
        vehicle: true,
        serviceAdvisor: { columns: { id: true, firstName: true, lastName: true } },
        mechanic: { columns: { id: true, firstName: true, lastName: true } },
      },
      orderBy: [desc(workOrders.createdAt)],
      limit: parseInt(limit as string),
      offset: parseInt(offset as string),
    });

    const results = await query;
    
    // Filter in memory if needed (for simplicity)
    let filtered = results;
    if (status) filtered = filtered.filter(wo => wo.status === status);
    if (customerId) filtered = filtered.filter(wo => wo.customerId === customerId);
    if (assignedTo) filtered = filtered.filter(wo => wo.assignedTo === assignedTo);
    
    res.json({
      data: filtered,
      meta: {
        total: results.length,
        limit: parseInt(limit as string),
        offset: parseInt(offset as string),
      },
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/work-orders/:id
router.get('/:id', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    
    const workOrder = await db.query.workOrders.findFirst({
      where: and(eq(workOrders.id, id), eq(workOrders.tenantId, tenantId)),
      with: {
        customer: true,
        vehicle: true,
        serviceAdvisor: { columns: { id: true, firstName: true, lastName: true, email: true } },
        mechanic: { columns: { id: true, firstName: true, lastName: true, email: true } },
        items: true,
        inspections: true,
      },
    });
    
    if (!workOrder) {
      return res.status(404).json({ error: 'Work order not found' });
    }
    
    res.json(workOrder);
  } catch (error) {
    next(error);
  }
});

// POST /api/work-orders
router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const data = createWorkOrderSchema.parse(req.body);
    
    // Verify customer and vehicle belong to tenant
    const customer = await db.query.customers.findFirst({
      where: and(eq(customers.id, data.customerId), eq(customers.tenantId, tenantId)),
    });
    
    if (!customer) {
      return res.status(400).json({ error: 'Customer not found' });
    }
    
    const vehicle = await db.query.vehicles.findFirst({
      where: and(eq(vehicles.id, data.vehicleId), eq(vehicles.tenantId, tenantId)),
    });
    
    if (!vehicle) {
      return res.status(400).json({ error: 'Vehicle not found' });
    }

    const woNumber = await generateWONumber(tenantId);
    
    // Calculate totals
    let partsTotal = 0;
    let laborTotal = 0;
    let totalCost = 0;
    
    if (data.items) {
      for (const item of data.items) {
        const quantity = item.quantity;
        const unitPrice = item.unitPrice;
        const discount = item.discountPercent / 100;
        const tax = item.taxPercent / 100;
        const discountedPrice = unitPrice * (1 - discount);
        const itemTotal = discountedPrice * quantity * (1 + tax);
        
        if (item.type === 'labor') {
          laborTotal += itemTotal;
        } else {
          partsTotal += itemTotal;
        }
        
        if (item.unitCost) {
          totalCost += item.unitCost * quantity;
        }
      }
    }
    
    if (data.estimatedLaborHours && data.laborRate) {
      laborTotal = data.estimatedLaborHours * data.laborRate;
    }
    
    const subtotal = partsTotal + laborTotal;
    const total = subtotal;
    const profit = total - totalCost;
    const profitMargin = total > 0 ? (profit / total) * 100 : 0;

    // Create work order
    const [workOrder] = await db.insert(workOrders).values({
      tenantId,
      woNumber,
      customerId: data.customerId,
      vehicleId: data.vehicleId,
      serviceAdvisorId: req.user!.id,
      title: data.title,
      description: data.description,
      customerConcerns: data.customerConcerns,
      priority: data.priority,
      estimatedLaborHours: data.estimatedLaborHours?.toString(),
      actualLaborHours: '0',
      laborRate: data.laborRate?.toString(),
      partsTotal: partsTotal.toString(),
      laborTotal: laborTotal.toString(),
      subtotal: subtotal.toString(),
      total: total.toString(),
      profit: profit.toString(),
      profitMargin: profitMargin.toString(),
    }).returning();

    // Create line items
    if (data.items && data.items.length > 0) {
      const itemsToInsert = data.items.map((item, index) => {
        const quantity = item.quantity;
        const unitPrice = item.unitPrice;
        const discount = item.discountPercent / 100;
        const tax = item.taxPercent / 100;
        const discountedPrice = unitPrice * (1 - discount);
        const itemTotal = discountedPrice * quantity * (1 + tax);
        
        return {
          tenantId,
          workOrderId: workOrder.id,
          type: item.type,
          description: item.description,
          quantity: quantity.toString(),
          unitCost: (item.unitCost || 0).toString(),
          unitPrice: unitPrice.toString(),
          totalPrice: itemTotal.toString(),
          discountPercent: item.discountPercent.toString(),
          discountAmount: (unitPrice * discount * quantity).toString(),
          taxPercent: item.taxPercent.toString(),
          taxAmount: (discountedPrice * tax * quantity).toString(),
          sortOrder: index,
        };
      });
      
      await db.insert(workOrderItems).values(itemsToInsert);
    }

    logger.info('Work order created', { woId: workOrder.id, woNumber, tenantId });

    // Fetch complete work order with relations
    const completeWO = await db.query.workOrders.findFirst({
      where: eq(workOrders.id, workOrder.id),
      with: {
        customer: true,
        vehicle: true,
        items: true,
      },
    });

    res.status(201).json(completeWO);
  } catch (error) {
    next(error);
  }
});

// PATCH /api/work-orders/:id/status
router.patch('/:id/status', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { status, notes } = req.body;
    
    const validStatuses = ['draft', 'pending_approval', 'approved', 'in_progress', 'on_hold', 'quality_check', 'completed', 'invoiced', 'paid', 'cancelled'];
    
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    
    const updateData: any = { status, updatedAt: new Date() };
    
    if (status === 'in_progress' && !updateData.startedAt) {
      updateData.startedAt = new Date();
    }
    
    if (status === 'completed') {
      updateData.completedAt = new Date();
    }
    
    const [updated] = await db.update(workOrders)
      .set(updateData)
      .where(and(eq(workOrders.id, id), eq(workOrders.tenantId, tenantId)))
      .returning();
    
    if (!updated) {
      return res.status(404).json({ error: 'Work order not found' });
    }
    
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

// PATCH /api/work-orders/:id - Update work order
router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { status, assignedTo, title, description, priority, estimatedLaborHours, laborRate, notes } = req.body;
    
    const updateData: any = { updatedAt: new Date() };
    if (status !== undefined) updateData.status = status;
    if (assignedTo !== undefined) updateData.assignedTo = assignedTo;
    if (title !== undefined) updateData.title = title;
    if (description !== undefined) updateData.description = description;
    if (priority !== undefined) updateData.priority = priority;
    if (estimatedLaborHours !== undefined) updateData.estimatedLaborHours = estimatedLaborHours.toString();
    if (laborRate !== undefined) updateData.laborRate = laborRate.toString();
    if (notes !== undefined) updateData.notes = notes;
    
    if (status === 'in_progress' && !updateData.startedAt) {
      updateData.startedAt = new Date();
    }
    if (status === 'completed') {
      updateData.completedAt = new Date();
    }
    
    const [updated] = await db.update(workOrders)
      .set(updateData)
      .where(and(eq(workOrders.id, id), eq(workOrders.tenantId, tenantId)))
      .returning();
    
    if (!updated) {
      return res.status(404).json({ error: 'Work order not found' });
    }
    
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

// POST /api/work-orders/:id/items - Add line item
router.post('/:id/items', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { type, description, quantity, unitPrice, unitCost, discountPercent = 0, taxPercent = 0 } = req.body;
    
    const workOrder = await db.query.workOrders.findFirst({
      where: and(eq(workOrders.id, id), eq(workOrders.tenantId, tenantId)),
    });
    
    if (!workOrder) {
      return res.status(404).json({ error: 'Work order not found' });
    }
    
    const qty = Number(quantity) || 1;
    const up = Number(unitPrice) || 0;
    const uc = Number(unitCost) || 0;
    const disc = discountPercent / 100;
    const tax = taxPercent / 100;
    const discounted = up * (1 - disc);
    const totalPrice = discounted * qty * (1 + tax);
    
    const [item] = await db.insert(workOrderItems).values({
      tenantId,
      workOrderId: id,
      type,
      description,
      quantity: qty.toString(),
      unitCost: uc.toString(),
      unitPrice: up.toString(),
      totalPrice: totalPrice.toString(),
      discountPercent: discountPercent.toString(),
      discountAmount: (up * disc * qty).toString(),
      taxPercent: taxPercent.toString(),
      taxAmount: (discounted * tax * qty).toString(),
    }).returning();
    
    // Recalculate totals
    const allItems = await db.query.workOrderItems.findMany({
      where: eq(workOrderItems.workOrderId, id),
    });
    
    let partsTotal = 0;
    let laborTotal = 0;
    let totalCost = 0;
    
    for (const i of allItems) {
      const itemTotal = Number(i.totalPrice);
      if (i.type === 'labor') laborTotal += itemTotal;
      else partsTotal += itemTotal;
      totalCost += Number(i.unitCost) * Number(i.quantity);
    }
    
    const subtotal = partsTotal + laborTotal;
    const total = subtotal;
    const profit = total - totalCost;
    const profitMargin = total > 0 ? (profit / total) * 100 : 0;
    
    await db.update(workOrders)
      .set({
        partsTotal: partsTotal.toString(),
        laborTotal: laborTotal.toString(),
        subtotal: subtotal.toString(),
        total: total.toString(),
        profit: profit.toString(),
        profitMargin: profitMargin.toString(),
        updatedAt: new Date(),
      })
      .where(eq(workOrders.id, id));
    
    res.status(201).json(item);
  } catch (error) {
    next(error);
  }
});

export { router as workOrdersRouter };
