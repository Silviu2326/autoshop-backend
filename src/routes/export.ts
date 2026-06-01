import { Router } from 'express';
import { db } from '../db';
import {
  workOrders,
  workOrderItems,
  customers,
  vehicles,
  inventoryItems,
  inventoryMovements,
  invoices,
  invoiceItems,
} from '../db/schema';
import { eq, and, sql } from 'drizzle-orm';
import { authenticate, AuthRequest } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();
router.use(authenticate);

function csvEscape(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCSV(rows: Record<string, any>[], headers: string[]): string {
  const lines = [headers.join(',')];
  for (const row of rows) {
    const line = headers.map((h) => csvEscape(row[h])).join(',');
    lines.push(line);
  }
  return lines.join('\n');
}

// GET /api/export/work-orders
router.get('/work-orders', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { status } = req.query;

    let conditions = [eq(workOrders.tenantId, tenantId)];
    if (status) {
      conditions.push(eq(workOrders.status, sql`${status}`));
    }

    const wos = await db.select().from(workOrders).where(and(...conditions));

    const rows = wos.map((wo) => ({
      id: wo.id,
      woNumber: wo.woNumber,
      customerId: wo.customerId,
      vehicleId: wo.vehicleId,
      title: wo.title,
      description: wo.description || '',
      status: wo.status,
      priority: wo.priority,
      partsTotal: wo.partsTotal,
      laborTotal: wo.laborTotal,
      subtotal: wo.subtotal,
      total: wo.total,
      profit: wo.profit,
      profitMargin: wo.profitMargin,
      createdAt: wo.createdAt,
      completedAt: wo.completedAt || '',
    }));

    const headers = [
      'id', 'woNumber', 'customerId', 'vehicleId', 'title', 'description',
      'status', 'priority', 'partsTotal', 'laborTotal', 'subtotal',
      'total', 'profit', 'profitMargin', 'createdAt', 'completedAt',
    ];

    const csv = toCSV(rows, headers);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ordenes-trabajo-${Date.now()}.csv"`);
    res.send('\uFEFF' + csv);
  } catch (error) {
    logger.error('Error exporting work orders', error);
    next(error);
  }
});

// GET /api/export/invoices
router.get('/invoices', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { status } = req.query;

    let conditions = [eq(invoices.tenantId, tenantId)];
    if (status) {
      conditions.push(eq(invoices.status, sql`${status}`));
    }

    const invs = await db.select().from(invoices).where(and(...conditions));

    const rows = invs.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      customerId: inv.customerId,
      workOrderId: inv.workOrderId || '',
      status: inv.status,
      subtotal: inv.subtotal,
      taxAmount: inv.taxAmount,
      discountAmount: inv.discountAmount,
      total: inv.total,
      amountPaid: inv.amountPaid,
      dueDate: inv.dueDate || '',
      paidAt: inv.paidAt || '',
      paymentMethod: inv.paymentMethod || '',
      createdAt: inv.createdAt,
    }));

    const headers = [
      'id', 'invoiceNumber', 'customerId', 'workOrderId', 'status',
      'subtotal', 'taxAmount', 'discountAmount', 'total', 'amountPaid',
      'dueDate', 'paidAt', 'paymentMethod', 'createdAt',
    ];

    const csv = toCSV(rows, headers);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="facturas-${Date.now()}.csv"`);
    res.send('\uFEFF' + csv);
  } catch (error) {
    logger.error('Error exporting invoices', error);
    next(error);
  }
});

// GET /api/export/customers
router.get('/customers', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;

    const custs = await db.select().from(customers).where(eq(customers.tenantId, tenantId));

    const rows = custs.map((c) => ({
      id: c.id,
      firstName: c.firstName,
      lastName: c.lastName,
      email: c.email || '',
      phone: c.phone,
      phoneSecondary: c.phoneSecondary || '',
      whatsappNumber: c.whatsappNumber || '',
      address: c.address || '',
      city: c.city || '',
      state: c.state || '',
      zipCode: c.zipCode || '',
      taxId: c.taxId || '',
      notes: c.notes || '',
      loyaltyPoints: String(c.loyaltyPoints || 0),
      totalSpent: c.totalSpent || '0',
      isActive: String(c.isActive),
      createdAt: c.createdAt,
    }));

    const headers = [
      'id', 'firstName', 'lastName', 'email', 'phone', 'phoneSecondary',
      'whatsappNumber', 'address', 'city', 'state', 'zipCode', 'taxId',
      'notes', 'loyaltyPoints', 'totalSpent', 'isActive', 'createdAt',
    ];

    const csv = toCSV(rows, headers);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="clientes-${Date.now()}.csv"`);
    res.send('\uFEFF' + csv);
  } catch (error) {
    logger.error('Error exporting customers', error);
    next(error);
  }
});

export { router as exportRouter };
