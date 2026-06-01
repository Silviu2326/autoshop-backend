import { Router } from 'express';
import { db } from '../db';
import { workOrders, vehicles, customers, predictiveMaintenanceAlerts, vehicleOBDLogs } from '../db/schema';
import { eq, and, desc, sql } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

// Standard OEM maintenance intervals (km)
const OEM_INTERVALS: Record<string, { miles: number; months: number; cost: number }> = {
  oil_change: { miles: 5000, months: 6, cost: 45 },
  brake_pads: { miles: 45000, months: 24, cost: 150 },
  tire_rotation: { miles: 10000, months: 12, cost: 30 },
  transmission_flush: { miles: 80000, months: 36, cost: 200 },
  timing_belt: { miles: 100000, months: 60, cost: 400 },
  air_filter: { miles: 30000, months: 24, cost: 35 },
  fuel_filter: { miles: 60000, months: 36, cost: 60 },
  spark_plugs: { miles: 60000, months: 36, cost: 120 },
  coolant_flush: { miles: 60000, months: 36, cost: 100 },
  brake_fluid: { miles: 40000, months: 24, cost: 70 },
};

// Simulated OBD codes for demo
const SIMULATED_OBD_CODES: Array<{ code: string; description: string; severity: 'low' | 'medium' | 'high' | 'critical' }> = [
  { code: 'P0301', description: 'Engine misfire detected in cylinder 1', severity: 'high' },
  { code: 'P0302', description: 'Engine misfire detected in cylinder 2', severity: 'high' },
  { code: 'P0420', description: 'Catalyst system efficiency below threshold', severity: 'medium' },
  { code: 'P0455', description: 'Evaporative emission system leak (large leak)', severity: 'low' },
  { code: 'P0171', description: 'System too lean (Bank 1)', severity: 'medium' },
  { code: 'P0128', description: 'Coolant thermostat below regulating temperature', severity: 'low' },
  { code: 'P0401', description: 'Exhaust gas recirculation flow insufficient', severity: 'medium' },
  { code: 'P0442', description: 'Evaporative emission system leak (small leak)', severity: 'low' },
  { code: 'P0505', description: 'Idle air control system malfunction', severity: 'medium' },
  { code: 'P0705', description: 'Transmission range sensor circuit malfunction', severity: 'high' },
];

// GET /api/predictive-maintenance/alerts - List active alerts for tenant
router.get('/alerts', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { status = 'active', limit = '50' } = req.query;

    const alerts = await db.select({
      alert: predictiveMaintenanceAlerts,
      vehicle: {
        id: vehicles.id,
        make: vehicles.make,
        model: vehicles.model,
        year: vehicles.year,
        licensePlate: vehicles.licensePlate,
        currentMileage: vehicles.currentMileage,
      },
      customer: {
        id: customers.id,
        firstName: customers.firstName,
        lastName: customers.lastName,
        phone: customers.phone,
      },
    })
      .from(predictiveMaintenanceAlerts)
      .leftJoin(vehicles, eq(predictiveMaintenanceAlerts.vehicleId, vehicles.id))
      .leftJoin(customers, eq(vehicles.customerId, customers.id))
      .where(
        and(
          eq(predictiveMaintenanceAlerts.tenantId, tenantId),
          eq(predictiveMaintenanceAlerts.status, status as 'active' | 'dismissed' | 'completed')
        )
      )
      .orderBy(desc(predictiveMaintenanceAlerts.triggeredAt))
      .limit(parseInt(limit as string, 10));

    res.json({ alerts: alerts.map((a) => ({ ...a.alert, vehicle: a.vehicle, customer: a.customer })) });
  } catch (err) {
    logger.error('Error fetching predictive alerts', err);
    res.status(500).json({ error: 'Failed to fetch alerts' });
  }
});

// GET /api/predictive-maintenance/alerts/:id - Alert detail
router.get('/alerts/:id', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { id } = req.params;

    const result = await db.select({
      alert: predictiveMaintenanceAlerts,
      vehicle: {
        id: vehicles.id,
        make: vehicles.make,
        model: vehicles.model,
        year: vehicles.year,
        licensePlate: vehicles.licensePlate,
        currentMileage: vehicles.currentMileage,
        vin: vehicles.vin,
      },
      customer: {
        id: customers.id,
        firstName: customers.firstName,
        lastName: customers.lastName,
        phone: customers.phone,
        email: customers.email,
      },
    })
      .from(predictiveMaintenanceAlerts)
      .leftJoin(vehicles, eq(predictiveMaintenanceAlerts.vehicleId, vehicles.id))
      .leftJoin(customers, eq(vehicles.customerId, customers.id))
      .where(
        and(
          eq(predictiveMaintenanceAlerts.tenantId, tenantId),
          eq(predictiveMaintenanceAlerts.id, id)
        )
      )
      .limit(1);

    if (!result.length) {
      return res.status(404).json({ error: 'Alert not found' });
    }

    res.json({ alert: { ...result[0].alert, vehicle: result[0].vehicle, customer: result[0].customer } });
  } catch (err) {
    logger.error('Error fetching alert detail', err);
    res.status(500).json({ error: 'Failed to fetch alert' });
  }
});

// POST /api/predictive-maintenance/alerts/:id/dismiss
router.post('/alerts/:id/dismiss', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { id } = req.params;
    const { reason } = req.body;

    const updated = await db.update(predictiveMaintenanceAlerts)
      .set({
        status: 'dismissed',
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(predictiveMaintenanceAlerts.tenantId, tenantId),
          eq(predictiveMaintenanceAlerts.id, id)
        )
      )
      .returning();

    if (!updated.length) {
      return res.status(404).json({ error: 'Alert not found' });
    }

    res.json({ alert: updated[0] });
  } catch (err) {
    logger.error('Error dismissing alert', err);
    res.status(500).json({ error: 'Failed to dismiss alert' });
  }
});

// POST /api/predictive-maintenance/alerts/:id/complete
router.post('/alerts/:id/complete', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { id } = req.params;

    const updated = await db.update(predictiveMaintenanceAlerts)
      .set({
        status: 'completed',
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(predictiveMaintenanceAlerts.tenantId, tenantId),
          eq(predictiveMaintenanceAlerts.id, id)
        )
      )
      .returning();

    if (!updated.length) {
      return res.status(404).json({ error: 'Alert not found' });
    }

    res.json({ alert: updated[0] });
  } catch (err) {
    logger.error('Error completing alert', err);
    res.status(500).json({ error: 'Failed to complete alert' });
  }
});

// GET /api/predictive-maintenance/vehicle/:vehicleId
router.get('/vehicle/:vehicleId', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { vehicleId } = req.params;

    const alerts = await db.select()
      .from(predictiveMaintenanceAlerts)
      .where(
        and(
          eq(predictiveMaintenanceAlerts.tenantId, tenantId),
          eq(predictiveMaintenanceAlerts.vehicleId, vehicleId)
        )
      )
      .orderBy(desc(predictiveMaintenanceAlerts.triggeredAt));

    const obdLogs = await db.select()
      .from(vehicleOBDLogs)
      .where(
        and(
          eq(vehicleOBDLogs.tenantId, tenantId),
          eq(vehicleOBDLogs.vehicleId, vehicleId)
        )
      )
      .orderBy(desc(vehicleOBDLogs.loggedAt));

    res.json({ alerts, obdLogs });
  } catch (err) {
    logger.error('Error fetching vehicle alerts', err);
    res.status(500).json({ error: 'Failed to fetch vehicle alerts' });
  }
});

// POST /api/predictive-maintenance/generate - Generate alerts based on vehicle data
router.post('/generate', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    // Get all vehicles for this tenant
    const vehicleList = await db.select()
      .from(vehicles)
      .where(eq(vehicles.tenantId, tenantId));

    const generatedAlerts: any[] = [];

    for (const vehicle of vehicleList) {
      // Get last work orders for this vehicle (ordered by creation date desc)
      const vehicleWorkOrders = await db.select()
        .from(workOrders)
        .where(
          and(
            eq(workOrders.tenantId, tenantId),
            eq(workOrders.vehicleId, vehicle.id),
            sql`${workOrders.status} IN ('completed', 'paid', 'invoiced')`
          )
        )
        .orderBy(desc(workOrders.completedAt))
        .limit(10);

      const currentMileage = vehicle.currentMileage || 0;
      const lastServiceMileage = vehicleWorkOrders.length > 0
        ? vehicleWorkOrders[0].completedAt ? currentMileage : (vehicleWorkOrders[0].vehicleId ? currentMileage : 0)
        : 0;

      // Use the last completed WO date as reference, or vehicle creation date
      const lastServiceDate = vehicleWorkOrders.length > 0 && vehicleWorkOrders[0].completedAt
        ? new Date(vehicleWorkOrders[0].completedAt)
        : new Date(vehicle.createdAt);

      const daysSinceLastService = Math.floor((Date.now() - lastServiceDate.getTime()) / (1000 * 60 * 60 * 24));
      const milesSinceLastService = currentMileage;

      // Check each maintenance type
      for (const [serviceType, interval] of Object.entries(OEM_INTERVALS)) {
        const milesRemaining = interval.miles - milesSinceLastService;
        const daysRemaining = Math.max(0, interval.months * 30 - daysSinceLastService);
        const urgencyScore = calculateUrgencyScore(milesRemaining, daysRemaining, interval.miles, interval.months * 30);

        if (urgencyScore >= 60) { // Generate alert if 60%+ urgency
          const severity = urgencyScore >= 90 ? 'critical' : urgencyScore >= 75 ? 'high' : 'medium';
          const title = `${serviceType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} Due Soon`;
          const description = `Vehicle ${vehicle.make} ${vehicle.model} (${vehicle.year}) is approaching ${serviceType.replace(/_/g, ' ')} interval. ${milesRemaining > 0 ? `${milesRemaining} km remaining` : 'Overdue by mileage'}. ${daysRemaining > 0 ? `${daysRemaining} days remaining` : 'Overdue by time'}.`;

          const existingAlert = await db.select()
            .from(predictiveMaintenanceAlerts)
            .where(
              and(
                eq(predictiveMaintenanceAlerts.tenantId, tenantId),
                eq(predictiveMaintenanceAlerts.vehicleId, vehicle.id),
                eq(predictiveMaintenanceAlerts.predictedService, serviceType),
                eq(predictiveMaintenanceAlerts.status, 'active')
              )
            )
            .limit(1);

          if (!existingAlert.length) {
            const newAlert = await db.insert(predictiveMaintenanceAlerts)
              .values({
                tenantId,
                vehicleId: vehicle.id,
                alertType: 'mileage_based',
                title,
                description,
                severity,
                predictedService: serviceType,
                predictedCost: String(interval.cost),
                recommendedActions: JSON.stringify([
                  `Schedule ${serviceType.replace(/_/g, ' ')} service`,
                  `Order parts if needed`,
                  `Contact customer to confirm appointment`,
                ]),
                status: 'active',
                triggeredAt: new Date(),
                odometerAtTrigger: currentMileage,
              })
              .returning();

            generatedAlerts.push(newAlert[0]);
          }
        }
      }

      // Simulate OBD codes for demo (random chance based on vehicle age)
      const vehicleAge = new Date().getFullYear() - (vehicle.year || 2010);
      if (Math.random() < 0.15 + vehicleAge * 0.05) { // 15-40% chance depending on age
        const randomCode = SIMULATED_OBD_CODES[Math.floor(Math.random() * SIMULATED_OBD_CODES.length)];

        const existingOBDAlert = await db.select()
          .from(predictiveMaintenanceAlerts)
          .where(
            and(
              eq(predictiveMaintenanceAlerts.tenantId, tenantId),
              eq(predictiveMaintenanceAlerts.vehicleId, vehicle.id),
              eq(predictiveMaintenanceAlerts.alertType, 'obd_code'),
              sql`${predictiveMaintenanceAlerts.description} LIKE ${'%' + randomCode.code + '%'}`,
              eq(predictiveMaintenanceAlerts.status, 'active')
            )
          )
          .limit(1);

        if (!existingOBDAlert.length) {
          const obdAlert = await db.insert(predictiveMaintenanceAlerts)
            .values({
              tenantId,
              vehicleId: vehicle.id,
              alertType: 'obd_code',
              title: `OBD Alert: ${randomCode.code}`,
              description: `${randomCode.description} (Code: ${randomCode.code})`,
              severity: randomCode.severity,
              predictedService: 'diagnostic_scan',
              predictedCost: String(85 + Math.floor(Math.random() * 200)),
              recommendedActions: JSON.stringify([
                'Perform full diagnostic scan',
                'Check related sensors and wiring',
                'Clear codes and verify after test drive',
              ]),
              status: 'active',
              triggeredAt: new Date(),
              odometerAtTrigger: currentMileage,
            })
            .returning();

          generatedAlerts.push(obdAlert[0]);

          // Also log to OBD logs table
          await db.insert(vehicleOBDLogs).values({
            tenantId,
            vehicleId: vehicle.id,
            obdCode: randomCode.code,
            description: randomCode.description,
            severity: randomCode.severity,
            mileageAtLog: currentMileage,
            loggedAt: new Date(),
          });
        }
      }
    }

    res.json({
      generatedCount: generatedAlerts.length,
      alerts: generatedAlerts,
    });
  } catch (err) {
    logger.error('Error generating predictive alerts', err);
    res.status(500).json({ error: 'Failed to generate alerts' });
  }
});

function calculateUrgencyScore(milesRemaining: number, daysRemaining: number, totalIntervalMiles: number, totalIntervalDays: number): number {
  const milesPct = 1 - (milesRemaining / totalIntervalMiles);
  const daysPct = 1 - (daysRemaining / totalIntervalDays);
  // Weight days slightly more than miles
  const score = Math.max(0, Math.min(100, Math.round((milesPct * 0.4 + daysPct * 0.6) * 100)));
  return score;
}

export { router as predictiveMaintenanceRouter };
