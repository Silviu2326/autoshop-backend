import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { appointments, customers, vehicles } from '../db/schema';
import { eq, and, gte, lte, desc } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

const createSchema = z.object({
  customerId: z.string().uuid(),
  vehicleId: z.string().uuid().optional(),
  title: z.string().min(1),
  description: z.string().optional(),
  scheduledDate: z.string().datetime(),
  estimatedDuration: z.number().min(15).optional(),
  bayNumber: z.number().min(1).optional(),
  serviceType: z.string().optional(),
  notes: z.string().optional(),
});

const updateSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  scheduledDate: z.string().datetime().optional(),
  estimatedDuration: z.number().min(15).optional(),
  bayNumber: z.number().min(1).optional(),
  serviceType: z.string().optional(),
  status: z.enum(['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show']).optional(),
  isConfirmed: z.boolean().optional(),
  notes: z.string().optional(),
});

// GET /api/appointments - list with filters
router.get('/', requireAuth, requireTenant, async (req, res) => {
  try {
    const { date, status, customerId } = req.query;
    const tenantId = (req as any).tenant!.id;

    let conditions = [eq(appointments.tenantId, tenantId)];

    if (date) {
      const start = new Date(date as string);
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setHours(23, 59, 59, 999);
      conditions.push(gte(appointments.scheduledDate, start));
      conditions.push(lte(appointments.scheduledDate, end));
    }
    if (status) {
      conditions.push(eq(appointments.status, status as string));
    }
    if (customerId) {
      conditions.push(eq(appointments.customerId, customerId as string));
    }

    const results = await db.query.appointments.findMany({
      where: and(...conditions),
      with: {
        customer: {
          columns: { firstName: true, lastName: true, phone: true },
        },
        vehicle: {
          columns: { make: true, model: true, year: true, licensePlate: true },
        },
      },
      orderBy: desc(appointments.scheduledDate),
      limit: 100,
    });

    res.json({ appointments: results });
  } catch (err) {
    logger.error('Error fetching appointments', err);
    res.status(500).json({ error: 'Failed to fetch appointments' });
  }
});

// GET /api/appointments/calendar - grouped by day
router.get('/calendar', requireAuth, requireTenant, async (req, res) => {
  try {
    const { from, to } = req.query;
    const tenantId = (req as any).tenant!.id;

    const startDate = from ? new Date(from as string) : new Date();
    startDate.setHours(0, 0, 0, 0);
    const endDate = to ? new Date(to as string) : new Date(startDate);
    endDate.setDate(endDate.getDate() + 7);
    endDate.setHours(23, 59, 59, 999);

    const results = await db.query.appointments.findMany({
      where: and(
        eq(appointments.tenantId, tenantId),
        gte(appointments.scheduledDate, startDate),
        lte(appointments.scheduledDate, endDate)
      ),
      with: {
        customer: {
          columns: { firstName: true, lastName: true, phone: true },
        },
        vehicle: {
          columns: { make: true, model: true, year: true, licensePlate: true },
        },
      },
      orderBy: desc(appointments.scheduledDate),
    });

    // Group by date
    const grouped: Record<string, typeof results> = {};
    for (const appt of results) {
      const dateKey = appt.scheduledDate.toISOString().split('T')[0];
      if (!grouped[dateKey]) grouped[dateKey] = [];
      grouped[dateKey].push(appt);
    }

    res.json({ calendar: grouped, appointments: results });
  } catch (err) {
    logger.error('Error fetching calendar', err);
    res.status(500).json({ error: 'Failed to fetch calendar' });
  }
});

// POST /api/appointments
router.post('/', requireAuth, requireTenant, async (req, res) => {
  try {
    const data = createSchema.parse(req.body);
    const tenantId = (req as any).tenant!.id;

    const [appointment] = await db.insert(appointments)
      .values({ ...data, tenantId, scheduledDate: new Date(data.scheduledDate) })
      .returning();

    res.status(201).json({ appointment });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors });
      return;
    }
    logger.error('Error creating appointment', err);
    res.status(500).json({ error: 'Failed to create appointment' });
  }
});

// GET /api/appointments/:id
router.get('/:id', requireAuth, requireTenant, async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = (req as any).tenant!.id;

    const appointment = await db.query.appointments.findFirst({
      where: and(eq(appointments.id, id), eq(appointments.tenantId, tenantId)),
      with: {
        customer: true,
        vehicle: true,
      },
    });

    if (!appointment) {
      res.status(404).json({ error: 'Appointment not found' });
      return;
    }

    res.json({ appointment });
  } catch (err) {
    logger.error('Error fetching appointment', err);
    res.status(500).json({ error: 'Failed to fetch appointment' });
  }
});

// PATCH /api/appointments/:id
router.patch('/:id', requireAuth, requireTenant, async (req, res) => {
  try {
    const { id } = req.params;
    const data = updateSchema.parse(req.body);
    const tenantId = (req as any).tenant!.id;

    const existing = await db.query.appointments.findFirst({
      where: and(eq(appointments.id, id), eq(appointments.tenantId, tenantId)),
    });
    if (!existing) {
      res.status(404).json({ error: 'Appointment not found' });
      return;
    }

    const updateData: any = { ...data, updatedAt: new Date() };
    if (data.scheduledDate) updateData.scheduledDate = new Date(data.scheduledDate);
    if (data.isConfirmed && !existing.confirmedAt) updateData.confirmedAt = new Date();

    const [appointment] = await db.update(appointments)
      .set(updateData)
      .where(and(eq(appointments.id, id), eq(appointments.tenantId, tenantId)))
      .returning();

    res.json({ appointment });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors });
      return;
    }
    logger.error('Error updating appointment', err);
    res.status(500).json({ error: 'Failed to update appointment' });
  }
});

// DELETE /api/appointments/:id
router.delete('/:id', requireAuth, requireTenant, async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = (req as any).tenant!.id;

    await db.delete(appointments)
      .where(and(eq(appointments.id, id), eq(appointments.tenantId, tenantId)));

    res.status(204).send();
  } catch (err) {
    logger.error('Error deleting appointment', err);
    res.status(500).json({ error: 'Failed to delete appointment' });
  }
});

export { router as appointmentsRouter };
