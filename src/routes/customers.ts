import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { customers, vehicles, workOrders } from '../db/schema';
import { eq, and, desc, sql, like } from 'drizzle-orm';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(authenticate);

const createCustomerSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email().optional(),
  phone: z.string().min(1),
  phoneSecondary: z.string().optional(),
  whatsappNumber: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zipCode: z.string().optional(),
  taxId: z.string().optional(),
  notes: z.string().optional(),
});

// GET /api/customers
router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { search, limit = '50', offset = '0' } = req.query;
    
    let query = db.select().from(customers)
      .where(eq(customers.tenantId, tenantId))
      .orderBy(desc(customers.createdAt))
      .limit(parseInt(limit as string))
      .offset(parseInt(offset as string));
    
    const results = await query;
    
    // Simple search filter
    let filtered = results;
    if (search) {
      const searchLower = (search as string).toLowerCase();
      filtered = results.filter(c => 
        c.firstName.toLowerCase().includes(searchLower) ||
        c.lastName.toLowerCase().includes(searchLower) ||
        c.phone.includes(searchLower) ||
        (c.email && c.email.toLowerCase().includes(searchLower))
      );
    }
    
    res.json({
      data: filtered,
      meta: { total: filtered.length, limit: parseInt(limit as string), offset: parseInt(offset as string) },
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/customers/:id
router.get('/:id', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    
    const customer = await db.query.customers.findFirst({
      where: and(eq(customers.id, id), eq(customers.tenantId, tenantId)),
      with: {
        vehicles: true,
        workOrders: { limit: 5, orderBy: desc(workOrders.createdAt) },
      },
    });
    
    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }
    
    res.json(customer);
  } catch (error) {
    next(error);
  }
});

// POST /api/customers
router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const data = createCustomerSchema.parse(req.body);
    
    const [customer] = await db.insert(customers).values({
      tenantId,
      ...data,
    }).returning();
    
    res.status(201).json(customer);
  } catch (error) {
    next(error);
  }
});

// PATCH /api/customers/:id
router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    
    const [updated] = await db.update(customers)
      .set({ ...req.body, updatedAt: new Date() })
      .where(and(eq(customers.id, id), eq(customers.tenantId, tenantId)))
      .returning();
    
    if (!updated) {
      return res.status(404).json({ error: 'Customer not found' });
    }
    
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

export { router as customersRouter };
