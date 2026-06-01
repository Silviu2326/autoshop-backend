import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { inventoryItems, inventoryMovements } from '../db/schema';
import { eq, and, desc, sql, like } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

const createSchema = z.object({
  sku: z.string().optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  category: z.string().optional(),
  brand: z.string().optional(),
  supplier: z.string().optional(),
  partNumber: z.string().optional(),
  location: z.string().optional(),
  quantityOnHand: z.number().min(0).optional(),
  reorderPoint: z.number().min(0).optional(),
  reorderQuantity: z.number().min(0).optional(),
  unitCost: z.number().min(0).optional(),
  unitPrice: z.number().min(0).optional(),
});

const updateSchema = createSchema.partial();
const movementSchema = z.object({
  type: z.enum(['in', 'out', 'adjustment']),
  quantity: z.number(),
  unitCost: z.number().optional(),
  referenceId: z.string().optional(),
  referenceType: z.string().optional(),
  reason: z.string().optional(),
});

// GET /api/inventory - list with filters and search
router.get('/', requireAuth, requireTenant, async (req, res) => {
  try {
    const { search, category, low_stock } = req.query;
    const tenantId = (req as any).tenant!.id;

    let conditions = [eq(inventoryItems.tenantId, tenantId)];

    if (search) {
      const searchTerm = `%${search}%`;
      conditions.push(
        sql`${inventoryItems.name} ILIKE ${searchTerm} OR ${inventoryItems.sku} ILIKE ${searchTerm} OR ${inventoryItems.partNumber} ILIKE ${searchTerm}`
      );
    }
    if (category) {
      conditions.push(eq(inventoryItems.category, category as string));
    }

    const results = await db.query.inventoryItems.findMany({
      where: and(...conditions),
      orderBy: desc(inventoryItems.updatedAt),
      limit: 200,
    });

    // Filter low stock in memory
    let items = results;
    if (low_stock === 'true') {
      items = items.filter(
        item => Number(item.quantityOnHand) <= Number(item.reorderPoint)
      );
    }

    // Add low_stock flag
    items = items.map(item => ({
      ...item,
      isLowStock: Number(item.quantityOnHand) <= Number(item.reorderPoint),
    }));

    res.json({ inventory: items });
  } catch (err) {
    logger.error('Error fetching inventory', err);
    res.status(500).json({ error: 'Failed to fetch inventory' });
  }
});

// GET /api/inventory/categories
router.get('/categories', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const results = await db.selectDistinct({ category: inventoryItems.category })
      .from(inventoryItems)
      .where(eq(inventoryItems.tenantId, tenantId));

    res.json({ categories: results.map(r => r.category).filter(Boolean) });
  } catch (err) {
    logger.error('Error fetching categories', err);
    res.status(500).json({ error: 'Failed to fetch categories' });
  }
});

// POST /api/inventory
router.post('/', requireAuth, requireTenant, async (req, res) => {
  try {
    const data = createSchema.parse(req.body);
    const tenantId = (req as any).tenant!.id;

    const [item] = await db.insert(inventoryItems)
      .values({
        ...data,
        tenantId,
        quantityOnHand: String(data.quantityOnHand || 0),
        reorderPoint: String(data.reorderPoint || 0),
        reorderQuantity: String(data.reorderQuantity || 0),
        unitCost: String(data.unitCost || 0),
        unitPrice: String(data.unitPrice || 0),
      })
      .returning();

    res.status(201).json({ item });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors });
      return;
    }
    logger.error('Error creating inventory item', err);
    res.status(500).json({ error: 'Failed to create inventory item' });
  }
});

// GET /api/inventory/:id
router.get('/:id', requireAuth, requireTenant, async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = (req as any).tenant!.id;

    const item = await db.query.inventoryItems.findFirst({
      where: and(eq(inventoryItems.id, id), eq(inventoryItems.tenantId, tenantId)),
    });

    if (!item) {
      res.status(404).json({ error: 'Inventory item not found' });
      return;
    }

    // Get movement history
    const movements = await db.query.inventoryMovements.findMany({
      where: and(
        eq(inventoryMovements.inventoryItemId, id),
        eq(inventoryMovements.tenantId, tenantId)
      ),
      orderBy: desc(inventoryMovements.createdAt),
      limit: 50,
    });

    res.json({ item, movements });
  } catch (err) {
    logger.error('Error fetching inventory item', err);
    res.status(500).json({ error: 'Failed to fetch inventory item' });
  }
});

// PATCH /api/inventory/:id
router.patch('/:id', requireAuth, requireTenant, async (req, res) => {
  try {
    const { id } = req.params;
    const data = updateSchema.parse(req.body);
    const tenantId = (req as any).tenant!.id;

    const existing = await db.query.inventoryItems.findFirst({
      where: and(eq(inventoryItems.id, id), eq(inventoryItems.tenantId, tenantId)),
    });
    if (!existing) {
      res.status(404).json({ error: 'Inventory item not found' });
      return;
    }

    const updateData: any = { ...data, updatedAt: new Date() };
    if (data.quantityOnHand !== undefined) updateData.quantityOnHand = String(data.quantityOnHand);
    if (data.reorderPoint !== undefined) updateData.reorderPoint = String(data.reorderPoint);
    if (data.reorderQuantity !== undefined) updateData.reorderQuantity = String(data.reorderQuantity);
    if (data.unitCost !== undefined) updateData.unitCost = String(data.unitCost);
    if (data.unitPrice !== undefined) updateData.unitPrice = String(data.unitPrice);

    const [item] = await db.update(inventoryItems)
      .set(updateData)
      .where(and(eq(inventoryItems.id, id), eq(inventoryItems.tenantId, tenantId)))
      .returning();

    res.json({ item });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors });
      return;
    }
    logger.error('Error updating inventory item', err);
    res.status(500).json({ error: 'Failed to update inventory item' });
  }
});

// POST /api/inventory/:id/movement
router.post('/:id/movement', requireAuth, requireTenant, async (req, res) => {
  try {
    const { id } = req.params;
    const data = movementSchema.parse(req.body);
    const tenantId = (req as any).tenant!.id;
    const userId = (req as any).user!.id;

    const item = await db.query.inventoryItems.findFirst({
      where: and(eq(inventoryItems.id, id), eq(inventoryItems.tenantId, tenantId)),
    });
    if (!item) {
      res.status(404).json({ error: 'Inventory item not found' });
      return;
    }

    // Calculate new quantity
    const currentQty = Number(item.quantityOnHand);
    const movementQty = data.quantity;
    let newQty = currentQty;

    if (data.type === 'in') newQty = currentQty + movementQty;
    else if (data.type === 'out') newQty = currentQty - movementQty;
    else if (data.type === 'adjustment') newQty = movementQty;

    if (newQty < 0) {
      res.status(400).json({ error: 'Insufficient stock' });
      return;
    }

    // Record movement
    await db.insert(inventoryMovements).values({
      tenantId,
      inventoryItemId: id,
      type: data.type,
      quantity: String(movementQty),
      unitCost: data.unitCost ? String(data.unitCost) : item.unitCost,
      referenceId: data.referenceId,
      referenceType: data.referenceType,
      reason: data.reason,
      performedBy: userId,
    });

    // Update stock
    const [updated] = await db.update(inventoryItems)
      .set({ quantityOnHand: String(newQty), updatedAt: new Date() })
      .where(and(eq(inventoryItems.id, id), eq(inventoryItems.tenantId, tenantId)))
      .returning();

    res.json({ item: updated });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors });
      return;
    }
    logger.error('Error recording movement', err);
    res.status(500).json({ error: 'Failed to record movement' });
  }
});

// DELETE /api/inventory/:id
router.delete('/:id', requireAuth, requireTenant, async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = (req as any).tenant!.id;

    await db.update(inventoryItems)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(inventoryItems.id, id), eq(inventoryItems.tenantId, tenantId)));

    res.status(204).send();
  } catch (err) {
    logger.error('Error deleting inventory item', err);
    res.status(500).json({ error: 'Failed to delete inventory item' });
  }
});

export { router as inventoryRouter };
