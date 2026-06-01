import { Router } from 'express';
import { db } from '../db';
import { workOrders, customers, vehicles } from '../db/schema';
import { eq, and, sql, count, gte, lte } from 'drizzle-orm';
import { authenticate, AuthRequest } from '../middleware/auth';
import { subDays, startOfDay, endOfDay } from 'date-fns';

const router = Router();
router.use(authenticate);

// GET /api/dashboard
router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const today = new Date();
    const thirtyDaysAgo = subDays(today, 30);
    
    // Count stats
    const totalCustomers = await db.select({ count: count() })
      .from(customers)
      .where(eq(customers.tenantId, tenantId));
    
    const totalVehicles = await db.select({ count: count() })
      .from(vehicles)
      .where(eq(vehicles.tenantId, tenantId));
    
    const totalWorkOrders = await db.select({ count: count() })
      .from(workOrders)
      .where(eq(workOrders.tenantId, tenantId));
    
    const activeWorkOrders = await db.select({ count: count() })
      .from(workOrders)
      .where(and(
        eq(workOrders.tenantId, tenantId),
        sql`${workOrders.status} IN ('in_progress', 'pending_approval', 'approved')`
      ));
    
    // Revenue last 30 days
    const revenueResult = await db.select({
      total: sql<string>`COALESCE(SUM(${workOrders.total}), 0)`,
      profit: sql<string>`COALESCE(SUM(${workOrders.profit}), 0)`,
    })
      .from(workOrders)
      .where(and(
        eq(workOrders.tenantId, tenantId),
        gte(workOrders.createdAt, thirtyDaysAgo),
        eq(workOrders.status, 'paid')
      ));
    
    // Work orders by status
    const statusCounts = await db.select({
      status: workOrders.status,
      count: count(),
    })
      .from(workOrders)
      .where(eq(workOrders.tenantId, tenantId))
      .groupBy(workOrders.status);
    
    // Recent work orders
    const recentWorkOrders = await db.query.workOrders.findMany({
      where: eq(workOrders.tenantId, tenantId),
      with: {
        customer: { columns: { firstName: true, lastName: true } },
        vehicle: { columns: { make: true, model: true, year: true } },
      },
      orderBy: [sql`${workOrders.createdAt} DESC`],
      limit: 10,
    });
    
    res.json({
      stats: {
        totalCustomers: totalCustomers[0]?.count || 0,
        totalVehicles: totalVehicles[0]?.count || 0,
        totalWorkOrders: totalWorkOrders[0]?.count || 0,
        activeWorkOrders: activeWorkOrders[0]?.count || 0,
        revenue30d: parseFloat(revenueResult[0]?.total || '0'),
        profit30d: parseFloat(revenueResult[0]?.profit || '0'),
      },
      workOrderStatus: statusCounts,
      recentWorkOrders,
    });
  } catch (error) {
    next(error);
  }
});

export { router as dashboardRouter };