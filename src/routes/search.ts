import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import {
  customers,
  vehicles,
  workOrders,
  inventoryItems,
} from '../db/schema';
import { eq, and, desc, sql, count } from 'drizzle-orm';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(authenticate);

// GET /api/search/customers
router.get('/customers', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { q, limit = '20', offset = '0' } = req.query;
    const pageLimit = Math.min(parseInt(limit as string), 100);
    const pageOffset = parseInt(offset as string);

    let conditions = [eq(customers.tenantId, tenantId)];
    if (q) {
      const searchTerm = `%${(q as string).trim().toLowerCase()}%`;
      conditions.push(
        sql`(
          lower(${customers.firstName}) || ' ' || lower(${customers.lastName}) || ' ' || lower(coalesce(${customers.phone},'')) || ' ' || lower(coalesce(${customers.email},''))
        ) LIKE ${searchTerm}`
      );
    }

    const totalResult = await db.select({ total: count() })
      .from(customers)
      .where(and(...conditions));

    const results = await db.query.customers.findMany({
      where: and(...conditions),
      orderBy: desc(customers.createdAt),
      limit: pageLimit,
      offset: pageOffset,
    });

    res.json({
      data: results,
      meta: {
        total: totalResult[0]?.total || 0,
        limit: pageLimit,
        offset: pageOffset,
        hasMore: (totalResult[0]?.total || 0) > pageOffset + pageLimit,
      },
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/search/work-orders
router.get('/work-orders', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { q, status, limit = '20', offset = '0' } = req.query;
    const pageLimit = Math.min(parseInt(limit as string), 100);
    const pageOffset = parseInt(offset as string);

    let conditions = [eq(workOrders.tenantId, tenantId)];
    if (q) {
      const searchTerm = `%${(q as string).trim().toLowerCase()}%`;
      conditions.push(
        sql`(
          lower(${workOrders.title}) || ' ' || lower(${workOrders.woNumber}) || ' ' || lower(coalesce(${workOrders.description},''))
        ) LIKE ${searchTerm}`
      );
    }
    if (status) {
      conditions.push(eq(workOrders.status, sql`${status}`));
    }

    const totalResult = await db.select({ total: count() })
      .from(workOrders)
      .where(and(...conditions));

    const results = await db.query.workOrders.findMany({
      where: and(...conditions),
      with: {
        customer: { columns: { id: true, firstName: true, lastName: true } },
        vehicle: { columns: { id: true, make: true, model: true, year: true } },
      },
      orderBy: [desc(workOrders.createdAt)],
      limit: pageLimit,
      offset: pageOffset,
    });

    res.json({
      data: results,
      meta: {
        total: totalResult[0]?.total || 0,
        limit: pageLimit,
        offset: pageOffset,
        hasMore: (totalResult[0]?.total || 0) > pageOffset + pageLimit,
      },
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/search/vehicles
router.get('/vehicles', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { q, customerId, limit = '20', offset = '0' } = req.query;
    const pageLimit = Math.min(parseInt(limit as string), 100);
    const pageOffset = parseInt(offset as string);

    let conditions = [eq(vehicles.tenantId, tenantId)];
    if (q) {
      const searchTerm = `%${(q as string).trim().toLowerCase()}%`;
      conditions.push(
        sql`(
          lower(${vehicles.make}) || ' ' || lower(${vehicles.model}) || ' ' || lower(coalesce(${vehicles.vin},'')) || ' ' || lower(coalesce(${vehicles.licensePlate},''))
        ) LIKE ${searchTerm}`
      );
    }
    if (customerId) {
      conditions.push(eq(vehicles.customerId, customerId as string));
    }

    const totalResult = await db.select({ total: count() })
      .from(vehicles)
      .where(and(...conditions));

    const results = await db.query.vehicles.findMany({
      where: and(...conditions),
      with: { customer: { columns: { id: true, firstName: true, lastName: true } } },
      orderBy: [desc(vehicles.createdAt)],
      limit: pageLimit,
      offset: pageOffset,
    });

    res.json({
      data: results,
      meta: {
        total: totalResult[0]?.total || 0,
        limit: pageLimit,
        offset: pageOffset,
        hasMore: (totalResult[0]?.total || 0) > pageOffset + pageLimit,
      },
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/search/inventory
router.get('/inventory', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { q, category, low_stock, limit = '20', offset = '0' } = req.query;
    const pageLimit = Math.min(parseInt(limit as string), 100);
    const pageOffset = parseInt(offset as string);

    let conditions = [eq(inventoryItems.tenantId, tenantId)];
    if (q) {
      const searchTerm = `%${(q as string).trim().toLowerCase()}%`;
      conditions.push(
        sql`(
          lower(${inventoryItems.name}) || ' ' || lower(coalesce(${inventoryItems.description},'')) || ' ' || lower(coalesce(${inventoryItems.sku},'')) || ' ' || lower(coalesce(${inventoryItems.partNumber},''))
        ) LIKE ${searchTerm}`
      );
    }
    if (category) {
      conditions.push(eq(inventoryItems.category, category as string));
    }

    const totalResult = await db.select({ total: count() })
      .from(inventoryItems)
      .where(and(...conditions));

    let results = await db.query.inventoryItems.findMany({
      where: and(...conditions),
      orderBy: desc(inventoryItems.updatedAt),
      limit: pageLimit,
      offset: pageOffset,
    });

    if (low_stock === 'true') {
      results = results.filter(
        (item) => Number(item.quantityOnHand) <= Number(item.reorderPoint)
      );
    }

    res.json({
      data: results,
      meta: {
        total: totalResult[0]?.total || 0,
        limit: pageLimit,
        offset: pageOffset,
        hasMore: (totalResult[0]?.total || 0) > pageOffset + pageLimit,
      },
    });
  } catch (error) {
    next(error);
  }
});

export { router as searchRouter };
