import { Router } from 'express';
import { db } from '../db';
import { workOrders, workOrderItems, customers, vehicles, appointments, inventoryItems } from '../db/schema';
import { eq, and, gte, lte, sql, desc } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/reports/dashboard - KPIs
router.get('/dashboard', requireAuth, requireTenant, async (req, res) => {
  try {
    const { from, to } = req.query;
    const tenantId = (req as any).tenant!.id;

    const startDate = from ? new Date(from as string) : new Date();
    startDate.setDate(startDate.getDate() - 30);
    const endDate = to ? new Date(to as string) : new Date();

    // Work orders in period
    const woResults = await db.select()
      .from(workOrders)
      .where(
        and(
          eq(workOrders.tenantId, tenantId),
          gte(workOrders.createdAt, startDate),
          lte(workOrders.createdAt, endDate)
        )
      );

    const totalRevenue = woResults.reduce((sum, wo) => sum + Number(wo.total || 0), 0);
    const totalProfit = woResults.reduce((sum, wo) => sum + Number(wo.profit || 0), 0);
    const completedWOs = woResults.filter(wo => wo.status === 'completed' || wo.status === 'paid').length;
    const inProgressWOs = woResults.filter(wo => wo.status === 'in_progress').length;

    // Average order value
    const avgOrderValue = woResults.length > 0 ? totalRevenue / woResults.length : 0;

    // Average profit margin
    const avgMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

    // Customers count
    const customerCount = await db.select({ count: sql<number>`count(*)` })
      .from(customers)
      .where(eq(customers.tenantId, tenantId));

    // Vehicles count
    const vehicleCount = await db.select({ count: sql<number>`count(*)` })
      .from(vehicles)
      .where(eq(vehicles.tenantId, tenantId));

    // Low stock items
    const lowStockItems = await db.select()
      .from(inventoryItems)
      .where(
        and(
          eq(inventoryItems.tenantId, tenantId),
          eq(inventoryItems.isActive, true)
        )
      );
    const lowStockCount = lowStockItems.filter(
      item => Number(item.quantityOnHand) <= Number(item.reorderPoint)
    ).length;

    // Today's appointments
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const todayAppointments = await db.select({ count: sql<number>`count(*)` })
      .from(appointments)
      .where(
        and(
          eq(appointments.tenantId, tenantId),
          gte(appointments.scheduledDate, today),
          lte(appointments.scheduledDate, tomorrow)
        )
      );

    res.json({
      kpi: {
        totalRevenue,
        totalProfit,
        profitMargin: avgMargin,
        totalWorkOrders: woResults.length,
        completedWorkOrders: completedWOs,
        inProgressWorkOrders: inProgressWOs,
        averageOrderValue: avgOrderValue,
        totalCustomers: customerCount[0]?.count || 0,
        totalVehicles: vehicleCount[0]?.count || 0,
        lowStockItems: lowStockCount,
        todayAppointments: todayAppointments[0]?.count || 0,
      },
      period: { from: startDate, to: endDate }
    });
  } catch (err) {
    logger.error('Error generating dashboard report', err);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

// GET /api/reports/revenue - Revenue by period
router.get('/revenue', requireAuth, requireTenant, async (req, res) => {
  try {
    const { period = 'monthly', from, to } = req.query;
    const tenantId = (req as any).tenant!.id;

    const startDate = from ? new Date(from as string) : new Date();
    startDate.setDate(startDate.getDate() - 90);
    const endDate = to ? new Date(to as string) : new Date();

    const results = await db.select()
      .from(workOrders)
      .where(
        and(
          eq(workOrders.tenantId, tenantId),
          gte(workOrders.createdAt, startDate),
          lte(workOrders.createdAt, endDate),
          sql`${workOrders.status} IN ('completed', 'paid', 'invoiced')`
        )
      );

    // Group by period
    const grouped: Record<string, { revenue: number; profit: number; count: number }> = {};
    for (const wo of results) {
      const date = new Date(wo.createdAt);
      let key: string;

      if (period === 'daily') {
        key = date.toISOString().split('T')[0];
      } else if (period === 'weekly') {
        const weekStart = new Date(date);
        weekStart.setDate(date.getDate() - date.getDay());
        key = weekStart.toISOString().split('T')[0];
      } else {
        key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      }

      if (!grouped[key]) grouped[key] = { revenue: 0, profit: 0, count: 0 };
      grouped[key].revenue += Number(wo.total || 0);
      grouped[key].profit += Number(wo.profit || 0);
      grouped[key].count += 1;
    }

    const chart = Object.entries(grouped)
      .map(([key, data]) => ({ period: key, ...data }))
      .sort((a, b) => a.period.localeCompare(b.period));

    res.json({ chart, total: results.length });
  } catch (err) {
    logger.error('Error generating revenue report', err);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

// GET /api/reports/customer-activity
router.get('/customer-activity', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    const results = await db.query.customers.findMany({
      where: eq(customers.tenantId, tenantId),
      orderBy: desc(customers.totalSpent),
      limit: 20,
    });

    res.json({ customers: results });
  } catch (err) {
    logger.error('Error generating customer activity report', err);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

// GET /api/reports/work-order-status
router.get('/work-order-status', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    const results = await db.select({
      status: workOrders.status,
      count: sql<number>`count(*)`,
      revenue: sql<number>`sum(${workOrders.total})`,
    })
      .from(workOrders)
      .where(eq(workOrders.tenantId, tenantId))
      .groupBy(workOrders.status);

    res.json({ statusBreakdown: results });
  } catch (err) {
    logger.error('Error generating WO status report', err);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

export { router as reportsRouter };
