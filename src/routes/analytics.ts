import { Router } from 'express';
import { db } from '../db';
import { workOrders, appointments, vehicles, customers, mechanicTimeLogs, shopSettings, revenueForecasts, workloadForecasts } from '../db/schema';
import { eq, and, gte, lte, sql, desc, avg, count } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/analytics/revenue-forecast - Predict monthly revenue
router.get('/revenue-forecast', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    const now = new Date();
    const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const currentMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    const threeMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 3, 1);

    // Get historical revenue from last 3 months of completed WOs
    const historicalWos = await db.select()
      .from(workOrders)
      .where(
        and(
          eq(workOrders.tenantId, tenantId),
          gte(workOrders.completedAt, threeMonthsAgo),
          lte(workOrders.completedAt, lastMonthEnd),
          sql`${workOrders.status} IN ('completed', 'paid', 'invoiced')`
        )
      );

    // Group by month
    const monthlyRevenue: Record<number, number> = {};
    for (const wo of historicalWos) {
      const month = new Date(wo.completedAt || wo.createdAt).getMonth();
      monthlyRevenue[month] = (monthlyRevenue[month] || 0) + Number(wo.total || 0);
    }

    const historicalValues = Object.values(monthlyRevenue);
    const avgMonthlyRevenue = historicalValues.length > 0
      ? historicalValues.reduce((a, b) => a + b, 0) / historicalValues.length
      : 0;

    // Get confirmed appointments for current month with estimated value
    const confirmedAppointments = await db.select()
      .from(appointments)
      .where(
        and(
          eq(appointments.tenantId, tenantId),
          gte(appointments.scheduledDate, currentMonthStart),
          lte(appointments.scheduledDate, currentMonthEnd),
          sql`${appointments.status} IN ('confirmed', 'scheduled', 'in_progress')`
        )
      );

    // Estimate revenue from appointments based on historical ARO
    const avgOrderValue = historicalWos.length > 0
      ? historicalValues.reduce((a, b) => a + b, 0) / Math.max(1, historicalWos.length)
      : 350; // default ARO fallback

    const appointmentRevenue = confirmedAppointments.length * avgOrderValue;

    // Historical conversion rate (completed vs scheduled in previous months)
    const scheduledLastMonth = await db.select()
      .from(appointments)
      .where(
        and(
          eq(appointments.tenantId, tenantId),
          gte(appointments.scheduledDate, lastMonthStart),
          lte(appointments.scheduledDate, lastMonthEnd)
        )
      );

    const completedFromLastMonth = historicalWos.filter(
      wo => wo.completedAt && new Date(wo.completedAt) >= lastMonthStart && new Date(wo.completedAt) <= lastMonthEnd
    ).length;

    const conversionRate = scheduledLastMonth.length > 0
      ? completedFromLastMonth / scheduledLastMonth.length
      : 0.85;

    // Apply seasonality factor by day of week
    const dayOfWeek = now.getDay();
    const seasonalityFactors: Record<number, number> = {
      0: 0.7,  // Sunday
      1: 1.0,  // Monday
      2: 1.05, // Tuesday
      3: 1.0,  // Wednesday
      4: 1.1,  // Thursday
      5: 1.15, // Friday
      6: 0.8,  // Saturday
    };
    const seasonalityFactor = seasonalityFactors[dayOfWeek] || 1.0;

    // Calculate projections with confidence bands
    const projectedRevenue = (avgMonthlyRevenue * 0.6 + appointmentRevenue * 0.4) * seasonalityFactor * Math.max(0.7, conversionRate);
    const confidenceLow = projectedRevenue * 0.75;
    const confidenceHigh = projectedRevenue * 1.25;

    // Breakdown by week
    const breakdownByWeek = [];
    for (let week = 1; week <= 4; week++) {
      const weekStart = new Date(now.getFullYear(), now.getMonth(), (week - 1) * 7 + 1);
      const weekEnd = new Date(now.getFullYear(), now.getMonth(), week * 7 + 1);
      const weekAppointments = confirmedAppointments.filter(
        a => new Date(a.scheduledDate) >= weekStart && new Date(a.scheduledDate) < weekEnd
      );
      const weekProjected = (projectedRevenue / 4) * (1 + (weekAppointments.length - confirmedAppointments.length / 4) * 0.1);
      breakdownByWeek.push({
        week,
        weekStart: weekStart.toISOString().split('T')[0],
        weekEnd: weekEnd.toISOString().split('T')[0],
        projectedRevenue: Math.round(weekProjected),
        lowConfidence: Math.round(weekProjected * 0.75),
        highConfidence: Math.round(weekProjected * 1.25),
        appointmentCount: weekAppointments.length,
      });
    }

    // Persist forecast to database
    try {
      await db.insert(revenueForecasts).values({
        tenantId,
        forecastPeriod: 'monthly',
        periodStart: currentMonthStart,
        periodEnd: currentMonthEnd,
        projectedRevenue: String(Math.round(projectedRevenue)),
        projectedProfit: String(Math.round(projectedRevenue * 0.35)), // approximate 35% margin
        confidenceLow: String(Math.round(confidenceLow)),
        confidenceHigh: String(Math.round(confidenceHigh)),
        projectedWoCount: Math.round(confirmedAppointments.length * conversionRate),
        projectedAppointmentCount: confirmedAppointments.length,
        historicalAvgRevenue: String(Math.round(avgMonthlyRevenue)),
        seasonalityFactor: String(seasonalityFactor),
        conversionRateUsed: String(conversionRate),
        notes: `Generated from ${historicalWos.length} historical WOs, ${confirmedAppointments.length} appointments`,
      });
    } catch (persistErr) {
      logger.warn('Failed to persist revenue forecast', persistErr);
    }

    res.json({
      projectedRevenue: Math.round(projectedRevenue),
      lowConfidence: Math.round(confidenceLow),
      highConfidence: Math.round(confidenceHigh),
      avgMonthlyRevenue: Math.round(avgMonthlyRevenue),
      conversionRate: Math.round(conversionRate * 100) / 100,
      seasonalityFactor: Math.round(seasonalityFactor * 100) / 100,
      appointmentCount: confirmedAppointments.length,
      breakdownByWeek,
      period: {
        month: now.getMonth() + 1,
        year: now.getFullYear(),
        start: currentMonthStart.toISOString().split('T')[0],
        end: currentMonthEnd.toISOString().split('T')[0],
      },
    });
  } catch (err) {
    logger.error('Error generating revenue forecast', err);
    res.status(500).json({ error: 'Failed to generate revenue forecast' });
  }
});

// GET /api/analytics/workload-forecast - Predict workload per day
router.get('/workload-forecast', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const nextWeek = new Date(today);
    nextWeek.setDate(today.getDate() + 7);
    const nextTwoWeeks = new Date(today);
    nextTwoWeeks.setDate(today.getDate() + 14);

    // Get shop settings for bay count and working hours
    const settings = await db.select()
      .from(shopSettings)
      .where(eq(shopSettings.tenantId, tenantId))
      .limit(1);

    const shopConfig = settings[0];
    const bayCount = shopConfig?.bayCount || 4;
    const workingHoursStart = shopConfig?.workingHoursStart || '08:00';
    const workingHoursEnd = shopConfig?.workingHoursEnd || '18:00';
    const startHour = parseInt(workingHoursStart.split(':')[0], 10);
    const endHour = parseInt(workingHoursEnd.split(':')[0], 10);
    const dailyWorkHours = endHour - startHour;
    const totalDailyCapacity = bayCount * dailyWorkHours; // total bay-hours per day

    // Get mechanics count
    const mechanicsResult = await db.select({ count: sql<number>`count(*)` })
      .from(sql`users`)
      .where(
        and(
          sql`users.tenant_id = ${tenantId}`,
          sql`users.role = 'mechanic'`,
          sql`users.is_active = true`
        )
      );
    const mechanicCount = mechanicsResult[0]?.count || 1;

    // Get scheduled appointments for next 14 days
    const upcomingAppointments = await db.select()
      .from(appointments)
      .where(
        and(
          eq(appointments.tenantId, tenantId),
          gte(appointments.scheduledDate, today),
          lte(appointments.scheduledDate, nextTwoWeeks),
          sql`${appointments.status} IN ('scheduled', 'confirmed', 'in_progress')`
        )
      );

    // Get open work orders
    const openWorkOrders = await db.select()
      .from(workOrders)
      .where(
        and(
          eq(workOrders.tenantId, tenantId),
          sql`${workOrders.status} IN ('approved', 'in_progress', 'on_hold')`
        )
      );

    // Build daily forecast for next 14 days
    const dailyForecast = [];
    for (let i = 0; i < 14; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() + i);
      const dateStr = date.toISOString().split('T')[0];
      const dayOfWeek = date.getDay();
      const isWorkingDay = dayOfWeek >= 1 && dayOfWeek <= 5; // Mon-Fri
      const isSaturday = dayOfWeek === 6;

      // Appointments for this day
      const dayAppointments = upcomingAppointments.filter(
        a => new Date(a.scheduledDate).toISOString().split('T')[0] === dateStr
      );
      const appointmentHours = dayAppointments.reduce(
        (sum, a) => sum + (a.estimatedDuration || 120), // default 2 hours
        0
      ) / 60;

      // Open WOs that should be worked on (estimate: spread across 3 days)
      const dayWOHours = openWorkOrders
        .filter(wo => {
          const woDate = new Date(wo.estimatedCompletionDate || wo.createdAt);
          return woDate.toISOString().split('T')[0] === dateStr;
        })
        .reduce((sum, wo) => sum + Number(wo.estimatedLaborHours || 2), 0);

      const scheduledHours = Math.round(appointmentHours + dayWOHours);
      const availableCapacity = isWorkingDay
        ? totalDailyCapacity
        : isSaturday
          ? totalDailyCapacity * 0.5
          : 0;
      const availableHours = Math.max(0, availableCapacity - scheduledHours);
      const utilization = availableCapacity > 0 ? (scheduledHours / availableCapacity) * 100 : 0;

      let status: 'available' | 'loaded' | 'overloaded' | 'closed' = 'available';
      let recommendation: string | null = null;
      if (!isWorkingDay && !isSaturday) status = 'closed';
      else if (utilization > 95) {
        status = 'overloaded';
        recommendation = `Reagendar citas no urgentes. Capacidad al ${Math.round(utilization)}%.`;
      } else if (utilization > 75) {
        status = 'loaded';
        recommendation = 'Día óptimo. Considerar aceptar solo citas urgentes.';
      } else {
        status = 'available';
        recommendation = `Capacidad disponible. Lanzar promoción para ${dateStr}.`;
      }

      dailyForecast.push({
        date: dateStr,
        dayOfWeek,
        dayName: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dayOfWeek],
        isWorkingDay,
        scheduledHours,
        availableCapacity,
        availableHours,
        utilization: Math.round(utilization * 10) / 10,
        appointmentCount: dayAppointments.length,
        woCount: dayAppointments.length + openWorkOrders.filter(wo => new Date(wo.estimatedCompletionDate || wo.createdAt).toISOString().split('T')[0] === dateStr).length,
        mechanicCount,
        bayCount,
        status,
        recommendation,
      });
    }

    // Persist workload forecasts
    try {
      for (const day of dailyForecast) {
        const forecastDate = new Date(day.date + 'T00:00:00');
        await db.insert(workloadForecasts).values({
          tenantId,
          forecastDate,
          totalBayHours: day.availableCapacity,
          scheduledHours: day.scheduledHours,
          projectedWoHours: day.woCount * 2, // rough estimate
          availableHours: day.availableHours,
          utilizationPct: String(day.utilization),
          mechanicCount: day.mechanicCount,
          bayCount: day.bayCount,
          overloadFlag: day.status === 'overloaded',
          underloadFlag: day.status === 'available' && day.isWorkingDay,
          recommendation: day.recommendation,
        }).onConflictDoNothing(); // skip if already exists for this date
      }
    } catch (persistErr) {
      logger.warn('Failed to persist workload forecasts', persistErr);
    }

    res.json({
      dailyForecast,
      summary: {
        totalScheduledHours: dailyForecast.reduce((sum, d) => sum + d.scheduledHours, 0),
        totalAvailableCapacity: dailyForecast.reduce((sum, d) => sum + d.availableCapacity, 0),
        avgUtilization: dailyForecast.length > 0
          ? dailyForecast.reduce((sum, d) => sum + d.utilization, 0) / dailyForecast.filter(d => d.isWorkingDay).length
          : 0,
        overloadedDays: dailyForecast.filter(d => d.status === 'overloaded').length,
        underloadedDays: dailyForecast.filter(d => d.status === 'available' && d.isWorkingDay).length,
      },
    });
  } catch (err) {
    logger.error('Error generating workload forecast', err);
    res.status(500).json({ error: 'Failed to generate workload forecast' });
  }
});

// GET /api/analytics/capacity-optimization - Recommendations
router.get('/capacity-optimization', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const nextWeek = new Date(today);
    nextWeek.setDate(today.getDate() + 7);

    // Get shop settings
    const settings = await db.select()
      .from(shopSettings)
      .where(eq(shopSettings.tenantId, tenantId))
      .limit(1);

    const shopConfig = settings[0];
    const bayCount = shopConfig?.bayCount || 4;
    const startHour = parseInt((shopConfig?.workingHoursStart || '08:00').split(':')[0], 10);
    const endHour = parseInt((shopConfig?.workingHoursEnd || '18:00').split(':')[0], 10);
    const dailyWorkHours = endHour - startHour;

    // Get mechanics with their productivity data
    const mechanics = await db.select()
      .from(sql`users`)
      .where(
        and(
          sql`users.tenant_id = ${tenantId}`,
          sql`users.role = 'mechanic'`,
          sql`users.is_active = true`
        )
      );

    // Get time logs for last 30 days to compute avg productivity per mechanic
    const thirtyDaysAgo = new Date(today);
    thirtyDaysAgo.setDate(today.getDate() - 30);

    const timeLogs = await db.select()
      .from(mechanicTimeLogs)
      .where(
        and(
          eq(mechanicTimeLogs.tenantId, tenantId),
          gte(mechanicTimeLogs.startTime, thirtyDaysAgo)
        )
      );

    const mechanicProductivity: Record<string, { billableHours: number; totalHours: number; efficiency: number }> = {};
    for (const log of timeLogs) {
      const userId = log.userId;
      if (!mechanicProductivity[userId]) {
        mechanicProductivity[userId] = { billableHours: 0, totalHours: 0, efficiency: 0 };
      }
      const hours = (log.duration || 0) / 60;
      mechanicProductivity[userId].totalHours += hours;
      if (log.isBillable) {
        mechanicProductivity[userId].billableHours += hours;
      }
    }

    for (const userId of Object.keys(mechanicProductivity)) {
      const mp = mechanicProductivity[userId];
      mp.efficiency = mp.totalHours > 0 ? (mp.billableHours / mp.totalHours) * 100 : 0;
    }

    // Get upcoming schedule
    const upcomingAppointments = await db.select()
      .from(appointments)
      .where(
        and(
          eq(appointments.tenantId, tenantId),
          gte(appointments.scheduledDate, today),
          lte(appointments.scheduledDate, nextWeek),
          sql`${appointments.status} IN ('scheduled', 'confirmed')`
        )
      );

    // Build recommendations
    const recommendations = [];

    // Group appointments by day
    const appointmentsByDay: Record<string, typeof upcomingAppointments> = {};
    for (const appt of upcomingAppointments) {
      const dateStr = new Date(appt.scheduledDate).toISOString().split('T')[0];
      if (!appointmentsByDay[dateStr]) appointmentsByDay[dateStr] = [];
      appointmentsByDay[dateStr].push(appt);
    }

    for (let i = 0; i < 7; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() + i);
      const dateStr = date.toISOString().split('T')[0];
      const dayName = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][date.getDay()];
      const isWorkingDay = date.getDay() >= 1 && date.getDay() <= 5;
      const dayAppointments = appointmentsByDay[dateStr] || [];
      const dayHours = dayAppointments.reduce((sum, a) => sum + (a.estimatedDuration || 120), 0) / 60;
      const totalCapacity = mechanics.length * dailyWorkHours;
      const utilization = totalCapacity > 0 ? (dayHours / totalCapacity) * 100 : 0;

      if (isWorkingDay) {
        if (utilization < 50) {
          recommendations.push({
            type: 'underload',
            priority: 'medium',
            date: dateStr,
            dayName,
            message: `${dayName} ${date.getDate()} está al ${Math.round(utilization)}% — enviar promoción flash de frenos o alineación`,
            suggestion: 'Lanzar campaña SMS/WhatsApp para citas del día con 15% descuento',
            availableHours: Math.round(totalCapacity - dayHours),
            utilization: Math.round(utilization * 10) / 10,
          });
        } else if (utilization > 95) {
          recommendations.push({
            type: 'overload',
            priority: 'high',
            date: dateStr,
            dayName,
            message: `${dayName} ${date.getDate()} está al ${Math.round(utilization)}% — reagendar citas no urgentes`,
            suggestion: 'Mover citas de mantenimiento preventivo al día siguiente con disponibilidad',
            availableHours: Math.round(totalCapacity - dayHours),
            utilization: Math.round(utilization * 10) / 10,
          });
        }
      }
    }

    // Add mechanic-specific recommendations
    for (const mechanic of mechanics as any[]) {
      const mp = mechanicProductivity[mechanic.id] || { efficiency: 0, billableHours: 0 };
      if (mp.efficiency < 60) {
        recommendations.push({
          type: 'mechanic_efficiency',
          priority: 'low',
          date: null,
          dayName: null,
          message: `${mechanic.firstName} ${mechanic.lastName} tiene eficiencia del ${Math.round(mp.efficiency)}% — revisar asignación de trabajos`,
          suggestion: 'Verificar que tenga herramientas y piezas disponibles antes de iniciar cada orden',
          mechanicId: mechanic.id,
          efficiency: Math.round(mp.efficiency * 10) / 10,
        });
      }
    }

    // Sort by priority
    const priorityOrder: Record<string, number> = { high: 0, medium: 1, low: 2 };
    recommendations.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

    res.json({
      recommendations,
      mechanicCount: mechanics.length,
      bayCount,
      dailyWorkHours,
      mechanicProductivity: Object.entries(mechanicProductivity).map(([id, data]) => ({
        mechanicId: id,
        ...data,
        efficiency: Math.round(data.efficiency * 10) / 10,
      })),
    });
  } catch (err) {
    logger.error('Error generating capacity optimization', err);
    res.status(500).json({ error: 'Failed to generate capacity optimization' });
  }
});

// GET /api/analytics/revenue-forecast-history - Get historical revenue forecasts
router.get('/revenue-forecast-history', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { limit = '12' } = req.query;

    const forecasts = await db.select()
      .from(revenueForecasts)
      .where(eq(revenueForecasts.tenantId, tenantId))
      .orderBy(desc(revenueForecasts.periodStart))
      .limit(parseInt(limit as string, 10));

    res.json({ forecasts });
  } catch (err) {
    logger.error('Error fetching revenue forecast history', err);
    res.status(500).json({ error: 'Failed to fetch revenue forecast history' });
  }
});

// GET /api/analytics/workload-forecast-history - Get historical workload forecasts
router.get('/workload-forecast-history', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { days = '14' } = req.query;

    const now = new Date();
    const startDate = new Date(now);
    startDate.setDate(now.getDate() - parseInt(days as string, 10));

    const forecasts = await db.select()
      .from(workloadForecasts)
      .where(
        and(
          eq(workloadForecasts.tenantId, tenantId),
          gte(workloadForecasts.forecastDate, startDate)
        )
      )
      .orderBy(workloadForecasts.forecastDate);

    res.json({ forecasts });
  } catch (err) {
    logger.error('Error fetching workload forecast history', err);
    res.status(500).json({ error: 'Failed to fetch workload forecast history' });
  }
});

// GET /api/analytics/shop-performance - Get shop performance KPIs
router.get('/shop-performance', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const now = new Date();
    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setDate(now.getDate() - 30);
    const sixtyDaysAgo = new Date(now);
    sixtyDaysAgo.setDate(now.getDate() - 60);

    // Current month WOs
    const currentWOs = await db.select()
      .from(workOrders)
      .where(
        and(
          eq(workOrders.tenantId, tenantId),
          gte(workOrders.createdAt, thirtyDaysAgo)
        )
      );

    const completedWOs = currentWOs.filter(wo => ['completed', 'paid', 'invoiced'].includes(wo.status));
    const totalRevenue = completedWOs.reduce((sum, wo) => sum + Number(wo.total || 0), 0);
    const totalProfit = completedWOs.reduce((sum, wo) => sum + Number(wo.profit || 0), 0);
    const avgOrderValue = completedWOs.length > 0 ? totalRevenue / completedWOs.length : 0;
    const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

    // Previous month for comparison
    const prevWOs = await db.select()
      .from(workOrders)
      .where(
        and(
          eq(workOrders.tenantId, tenantId),
          gte(workOrders.createdAt, sixtyDaysAgo),
          lte(workOrders.createdAt, thirtyDaysAgo)
        )
      );
    const prevCompleted = prevWOs.filter(wo => ['completed', 'paid', 'invoiced'].includes(wo.status));
    const prevRevenue = prevCompleted.reduce((sum, wo) => sum + Number(wo.total || 0), 0);

    // Customer metrics
    const newCustomers = await db.select({ count: sql<number>`count(*)` })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, tenantId),
          gte(customers.createdAt, thirtyDaysAgo)
        )
      );

    const totalCustomers = await db.select({ count: sql<number>`count(*)` })
      .from(customers)
      .where(eq(customers.tenantId, tenantId));

    // Vehicle metrics
    const totalVehicles = await db.select({ count: sql<number>`count(*)` })
      .from(vehicles)
      .where(eq(vehicles.tenantId, tenantId));

    // Average repair time
    const avgRepairTime = completedWOs.length > 0
      ? completedWOs.reduce((sum, wo) => {
          if (wo.startedAt && wo.completedAt) {
            return sum + (new Date(wo.completedAt).getTime() - new Date(wo.startedAt).getTime()) / (1000 * 60 * 60);
          }
          return sum;
        }, 0) / completedWOs.length
      : 0;

    // Revenue by status
    const revenueByStatus: Record<string, number> = {};
    for (const wo of currentWOs) {
      revenueByStatus[wo.status] = (revenueByStatus[wo.status] || 0) + Number(wo.total || 0);
    }

    res.json({
      period: {
        start: thirtyDaysAgo.toISOString().split('T')[0],
        end: now.toISOString().split('T')[0],
      },
      workOrders: {
        total: currentWOs.length,
        completed: completedWOs.length,
        inProgress: currentWOs.filter(wo => wo.status === 'in_progress').length,
        pending: currentWOs.filter(wo => wo.status === 'pending_approval' || wo.status === 'approved').length,
      },
      revenue: {
        total: Math.round(totalRevenue * 100) / 100,
        profit: Math.round(totalProfit * 100) / 100,
        avgOrderValue: Math.round(avgOrderValue * 100) / 100,
        profitMargin: Math.round(profitMargin * 100) / 100,
        changeFromPrev: prevRevenue > 0 ? Math.round(((totalRevenue - prevRevenue) / prevRevenue) * 10000) / 100 : null,
      },
      customers: {
        total: totalCustomers[0]?.count || 0,
        new: newCustomers[0]?.count || 0,
      },
      vehicles: {
        total: totalVehicles[0]?.count || 0,
      },
      efficiency: {
        avgRepairTimeHours: Math.round(avgRepairTime * 10) / 10,
      },
      revenueByStatus,
    });
  } catch (err) {
    logger.error('Error generating shop performance', err);
    res.status(500).json({ error: 'Failed to generate shop performance' });
  }
});

export { router as analyticsRouter };
