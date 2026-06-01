import { Router } from 'express';
import { db } from '../db';
import { workOrders, vehicles, vehicleServicePatterns, predictiveAlertSettings } from '../db/schema';
import { eq, and, sql, desc } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

// Service type keyword mapping for extracting service types from work order titles/descriptions
const SERVICE_TYPE_KEYWORDS: Record<string, string[]> = {
  oil_change: ['aceite', 'oil change', 'cambio de aceite', 'oil service', 'filtro de aceite'],
  brake_pads: ['freno', 'brake', 'pastilla', 'pad', 'discos', 'rotor', 'brake pads'],
  tire_rotation: ['rueda', 'tire', 'neumático', 'rotation', 'balance', 'alineación', 'alignment'],
  transmission_flush: ['transmisión', 'transmission', 'caja de cambios', 'gearbox', 'clutch', 'embrague'],
  timing_belt: ['distribución', 'timing belt', 'correa', 'belt', 'cadena', 'chain'],
  air_filter: ['filtro de aire', 'air filter', 'filtro aire'],
  fuel_filter: ['filtro de combustible', 'fuel filter', 'filtro gasolina', 'filtro diesel'],
  spark_plugs: ['bujía', 'spark plug', 'encendido', 'ignition', 'coil', 'bobina'],
  coolant_flush: ['refrigerante', 'coolant', 'radiador', 'radiator', 'termostato', 'thermostat'],
  brake_fluid: ['líquido de frenos', 'brake fluid', 'liquido frenos'],
};

function detectServiceType(title: string, description: string | null): string | null {
  const text = `${title} ${description || ''}`.toLowerCase();
  for (const [serviceType, keywords] of Object.entries(SERVICE_TYPE_KEYWORDS)) {
    if (keywords.some(k => text.includes(k))) {
      return serviceType;
    }
  }
  return null;
}

// POST /api/predictive-maintenance/patterns/calculate - Calculate patterns from history
router.post('/patterns/calculate', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    // Get all completed work orders for this tenant with vehicle info
    const allWOs = await db.select({
      wo: workOrders,
      vehicle: {
        make: vehicles.make,
        model: vehicles.model,
        year: vehicles.year,
      }
    })
      .from(workOrders)
      .leftJoin(vehicles, eq(workOrders.vehicleId, vehicles.id))
      .where(
        and(
          eq(workOrders.tenantId, tenantId),
          sql`${workOrders.status} IN ('completed', 'paid', 'invoiced')`,
        )
      )
      .orderBy(desc(workOrders.completedAt));

    // Group by vehicle and service type
    const vehicleServices: Record<string, Array<{
      wo: typeof workOrders.$inferSelect;
      vehicle: { make: string; model: string; year: number | null };
      serviceType: string;
    }>> = {};

    for (const row of allWOs) {
      if (!row.vehicle) continue;
      const serviceType = detectServiceType(row.wo.title, row.wo.description);
      if (!serviceType) continue;

      const key = `${row.vehicle.make}|${row.vehicle.model}|${serviceType}`;
      if (!vehicleServices[key]) vehicleServices[key] = [];
      vehicleServices[key].push({ wo: row.wo, vehicle: row.vehicle, serviceType });
    }

    const updatedPatterns: any[] = [];

    for (const [key, services] of Object.entries(vehicleServices)) {
      if (services.length < 2) continue; // Need at least 2 services to calculate interval

      const [make, model, serviceType] = key.split('|');
      const years = services.map(s => s.vehicle.year).filter(Boolean) as number[];
      const yearStart = years.length > 0 ? Math.min(...years) : null;
      const yearEnd = years.length > 0 ? Math.max(...years) : null;

      // Sort by completion date
      services.sort((a, b) => {
        const da = a.wo.completedAt ? new Date(a.wo.completedAt).getTime() : 0;
        const db = b.wo.completedAt ? new Date(b.wo.completedAt).getTime() : 0;
        return da - db;
      });

      // Calculate intervals between consecutive services
      const intervals: { miles: number; days: number }[] = [];
      for (let i = 1; i < services.length; i++) {
        const prev = services[i - 1];
        const curr = services[i];
        if (!prev.wo.completedAt || !curr.wo.completedAt) continue;

        const days = Math.floor(
          (new Date(curr.wo.completedAt).getTime() - new Date(prev.wo.completedAt).getTime()) / (1000 * 60 * 60 * 24)
        );
        // Approximate miles from vehicle mileage data (if available on WO, else use vehicle current)
        const miles = 0; // We don't have per-WO mileage, so we'll use time-based intervals
        intervals.push({ miles, days });
      }

      if (intervals.length === 0) continue;

      const daysList = intervals.map(i => i.days);
      const avgDays = Math.round(daysList.reduce((a, b) => a + b, 0) / daysList.length);
      const minDays = Math.min(...daysList);
      const maxDays = Math.max(...daysList);
      const stddevDays = Math.round(
        Math.sqrt(daysList.reduce((sum, d) => sum + Math.pow(d - avgDays, 2), 0) / daysList.length)
      );

      // Check if pattern already exists
      const existing = await db.select()
        .from(vehicleServicePatterns)
        .where(
          and(
            eq(vehicleServicePatterns.tenantId, tenantId),
            eq(vehicleServicePatterns.make, make),
            eq(vehicleServicePatterns.model, model),
            eq(vehicleServicePatterns.serviceType, serviceType)
          )
        )
        .limit(1);

      const patternData = {
        tenantId,
        make,
        model,
        yearStart,
        yearEnd,
        serviceType,
        avgIntervalMiles: null as number | null,
        avgIntervalDays: avgDays,
        sampleSize: services.length,
        minIntervalMiles: null as number | null,
        maxIntervalMiles: null as number | null,
        minIntervalMiles2: minDays,
        maxIntervalMiles2: maxDays,
        stddevIntervalMiles: null as number | null,
        stddevIntervalDays: stddevDays,
        lastCalculatedAt: new Date(),
      };

      if (existing.length > 0) {
        await db.update(vehicleServicePatterns)
          .set({
            avgIntervalDays: avgDays,
            sampleSize: services.length,
            minIntervalMiles: null,
            maxIntervalMiles: null,
            stddevIntervalDays: sql`${stddevDays}`,
            lastCalculatedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(vehicleServicePatterns.id, existing[0].id));
        updatedPatterns.push({ ...patternData, id: existing[0].id, updated: true });
      } else {
        const inserted = await db.insert(vehicleServicePatterns)
          .values({
            tenantId,
            make,
            model,
            yearStart,
            yearEnd,
            serviceType,
            avgIntervalMiles: null,
            avgIntervalDays: avgDays,
            sampleSize: services.length,
            minIntervalMiles: null,
            maxIntervalMiles: null,
            stddevIntervalMiles: null,
            stddevIntervalDays: sql`${stddevDays}`,
            lastCalculatedAt: new Date(),
          })
          .returning();
        updatedPatterns.push({ ...patternData, id: inserted[0].id, updated: false });
      }
    }

    res.json({
      calculatedCount: updatedPatterns.length,
      patterns: updatedPatterns,
    });
  } catch (err) {
    logger.error('Error calculating service patterns', err);
    res.status(500).json({ error: 'Failed to calculate patterns' });
  }
});

// GET /api/predictive-maintenance/patterns - List patterns for tenant
router.get('/patterns', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    const patterns = await db.select()
      .from(vehicleServicePatterns)
      .where(eq(vehicleServicePatterns.tenantId, tenantId))
      .orderBy(vehicleServicePatterns.make, vehicleServicePatterns.model);

    res.json({ patterns });
  } catch (err) {
    logger.error('Error fetching patterns', err);
    res.status(500).json({ error: 'Failed to fetch patterns' });
  }
});

// GET /api/predictive-maintenance/patterns/:make/:model - Get patterns for specific vehicle model
router.get('/patterns/:make/:model', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { make, model } = req.params;

    const patterns = await db.select()
      .from(vehicleServicePatterns)
      .where(
        and(
          eq(vehicleServicePatterns.tenantId, tenantId),
          sql`${vehicleServicePatterns.make} ILIKE ${make}`,
          sql`${vehicleServicePatterns.model} ILIKE ${model}`
        )
      )
      .orderBy(vehicleServicePatterns.serviceType);

    res.json({ patterns });
  } catch (err) {
    logger.error('Error fetching vehicle patterns', err);
    res.status(500).json({ error: 'Failed to fetch patterns' });
  }
});

// GET /api/predictive-maintenance/settings - Get alert settings for tenant
router.get('/settings', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    let settings = await db.select()
      .from(predictiveAlertSettings)
      .where(eq(predictiveAlertSettings.tenantId, tenantId))
      .limit(1);

    if (!settings.length) {
      // Create default settings
      const inserted = await db.insert(predictiveAlertSettings)
        .values({ tenantId })
        .returning();
      settings = inserted;
    }

    res.json({ settings: settings[0] });
  } catch (err) {
    logger.error('Error fetching alert settings', err);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// PATCH /api/predictive-maintenance/settings - Update alert settings
router.patch('/settings', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const updates = req.body;

    let settings = await db.select()
      .from(predictiveAlertSettings)
      .where(eq(predictiveAlertSettings.tenantId, tenantId))
      .limit(1);

    if (!settings.length) {
      const inserted = await db.insert(predictiveAlertSettings)
        .values({ tenantId, ...updates })
        .returning();
      settings = inserted;
    } else {
      const updated = await db.update(predictiveAlertSettings)
        .set({ ...updates, updatedAt: new Date() })
        .where(eq(predictiveAlertSettings.id, settings[0].id))
        .returning();
      settings = updated;
    }

    res.json({ settings: settings[0] });
  } catch (err) {
    logger.error('Error updating alert settings', err);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

export { router as servicePatternsRouter };
