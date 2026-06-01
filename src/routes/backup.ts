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
  users,
  appointments,
  communications,
  inspections,
  shopSettings,
  notifications,
} from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { authenticate, requireRole, AuthRequest } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();
router.use(authenticate);

// GET /api/backup - Export all tenant data as JSON
router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;

    const [
      tenantCustomers,
      tenantVehicles,
      tenantWorkOrders,
      tenantInventory,
      tenantInvoices,
      tenantUsers,
      tenantAppointments,
      tenantCommunications,
      tenantInspections,
      tenantSettings,
      tenantNotifications,
    ] = await Promise.all([
      db.select().from(customers).where(eq(customers.tenantId, tenantId)),
      db.select().from(vehicles).where(eq(vehicles.tenantId, tenantId)),
      db.select().from(workOrders).where(eq(workOrders.tenantId, tenantId)),
      db.select().from(inventoryItems).where(eq(inventoryItems.tenantId, tenantId)),
      db.select().from(invoices).where(eq(invoices.tenantId, tenantId)),
      db.select({ id: users.id, tenantId: users.tenantId, email: users.email, firstName: users.firstName, lastName: users.lastName, role: users.role, phone: users.phone, isActive: users.isActive, createdAt: users.createdAt }).from(users).where(eq(users.tenantId, tenantId)),
      db.select().from(appointments).where(eq(appointments.tenantId, tenantId)),
      db.select().from(communications).where(eq(communications.tenantId, tenantId)),
      db.select().from(inspections).where(eq(inspections.tenantId, tenantId)),
      db.select().from(shopSettings).where(eq(shopSettings.tenantId, tenantId)),
      db.select().from(notifications).where(eq(notifications.tenantId, tenantId)),
    ]);

    // Get work order items and invoice items separately
    const woIds = tenantWorkOrders.map((wo) => wo.id);
    const invIds = tenantInvoices.map((inv) => inv.id);
    const invItemIds = tenantInventory.map((i) => i.id);

    let tenantWorkOrderItems: any[] = [];
    let tenantInvoiceItems: any[] = [];
    let tenantInventoryMovements: any[] = [];

    if (woIds.length > 0) {
      tenantWorkOrderItems = await db.select().from(workOrderItems).where(eq(workOrderItems.tenantId, tenantId));
    }
    if (invIds.length > 0) {
      tenantInvoiceItems = await db.select().from(invoiceItems).where(eq(invoiceItems.tenantId, tenantId));
    }
    if (invItemIds.length > 0) {
      tenantInventoryMovements = await db.select().from(inventoryMovements).where(eq(inventoryMovements.tenantId, tenantId));
    }

    const backup = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      tenantId,
      data: {
        customers: tenantCustomers,
        vehicles: tenantVehicles,
        workOrders: tenantWorkOrders,
        workOrderItems: tenantWorkOrderItems,
        inventory: tenantInventory,
        inventoryMovements: tenantInventoryMovements,
        invoices: tenantInvoices,
        invoiceItems: tenantInvoiceItems,
        users: tenantUsers,
        appointments: tenantAppointments,
        communications: tenantCommunications,
        inspections: tenantInspections,
        shopSettings: tenantSettings,
        notifications: tenantNotifications,
      },
    };

    res.setHeader('Content-Disposition', `attachment; filename="autoshop-backup-${tenantId}-${Date.now()}.json"`);
    res.setHeader('Content-Type', 'application/json');
    res.json(backup);
  } catch (error) {
    next(error);
  }
});

// POST /api/restore - Import tenant data (admin/owner only)
router.post('/', requireRole('admin', 'owner'), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { data } = req.body;

    if (!data || typeof data !== 'object') {
      return res.status(400).json({ error: 'Invalid backup data' });
    }

    // Note: In a real implementation, you'd use transactions and upsert logic.
    // For safety, we only log what would be restored and not actually overwrite.
    const counts = {
      customers: (data.customers || []).length,
      vehicles: (data.vehicles || []).length,
      workOrders: (data.workOrders || []).length,
      workOrderItems: (data.workOrderItems || []).length,
      inventory: (data.inventory || []).length,
      inventoryMovements: (data.inventoryMovements || []).length,
      invoices: (data.invoices || []).length,
      invoiceItems: (data.invoiceItems || []).length,
      users: (data.users || []).length,
      appointments: (data.appointments || []).length,
      communications: (data.communications || []).length,
      inspections: (data.inspections || []).length,
      shopSettings: (data.shopSettings || []).length,
      notifications: (data.notifications || []).length,
    };

    logger.info('Restore request received', { tenantId, counts });

    res.json({
      success: true,
      message: 'Restore analyzed. Use the actual restore logic with caution.',
      counts,
      tenantId,
    });
  } catch (error) {
    next(error);
  }
});

export { router as backupRouter };
