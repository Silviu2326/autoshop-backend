import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { vehicles, customers } from '../db/schema';
import { eq, and, desc } from 'drizzle-orm';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(authenticate);

const createVehicleSchema = z.object({
  customerId: z.string().uuid(),
  make: z.string().min(1),
  model: z.string().min(1),
  year: z.number().int().min(1900).max(2030),
  vin: z.string().length(17).optional(),
  licensePlate: z.string().optional(),
  color: z.string().optional(),
  engineType: z.string().optional(),
  transmission: z.string().optional(),
  mileage: z.number().optional(),
  notes: z.string().optional(),
});

// GET /api/vehicles
router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { customerId, search, limit = '50', offset = '0' } = req.query;
    
    const results = await db.query.vehicles.findMany({
      where: eq(vehicles.tenantId, tenantId),
      with: { customer: { columns: { id: true, firstName: true, lastName: true } } },
      orderBy: [desc(vehicles.createdAt)],
      limit: parseInt(limit as string),
      offset: parseInt(offset as string),
    });
    
    let filtered = results;
    if (customerId) filtered = filtered.filter(v => v.customerId === customerId);
    if (search) {
      const searchLower = (search as string).toLowerCase();
      filtered = filtered.filter(v => 
        v.make.toLowerCase().includes(searchLower) ||
        v.model.toLowerCase().includes(searchLower) ||
        (v.licensePlate && v.licensePlate.toLowerCase().includes(searchLower)) ||
        (v.vin && v.vin.toLowerCase().includes(searchLower))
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

// GET /api/vehicles/:id
router.get('/:id', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    
    const vehicle = await db.query.vehicles.findFirst({
      where: and(eq(vehicles.id, id), eq(vehicles.tenantId, tenantId)),
      with: { customer: true },
    });
    
    if (!vehicle) return res.status(404).json({ error: 'Vehicle not found' });
    res.json(vehicle);
  } catch (error) {
    next(error);
  }
});

// POST /api/vehicles
router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const data = createVehicleSchema.parse(req.body);
    
    // Verify customer belongs to tenant
    const customer = await db.query.customers.findFirst({
      where: and(eq(customers.id, data.customerId), eq(customers.tenantId, tenantId)),
    });
    
    if (!customer) {
      return res.status(400).json({ error: 'Customer not found' });
    }
    
    const [vehicle] = await db.insert(vehicles).values({
      tenantId,
      ...data,
      currentMileage: data.mileage,
    }).returning();
    
    res.status(201).json(vehicle);
  } catch (error) {
    next(error);
  }
});

// PATCH /api/vehicles/:id
router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    
    const [updated] = await db.update(vehicles)
      .set({ ...req.body, updatedAt: new Date() })
      .where(and(eq(vehicles.id, id), eq(vehicles.tenantId, tenantId)))
      .returning();
    
    if (!updated) return res.status(404).json({ error: 'Vehicle not found' });
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

export { router as vehiclesRouter };