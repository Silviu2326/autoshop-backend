import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { shopSettings } from '../db/schema';
import { eq } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

const settingsSchema = z.object({
  businessName: z.string().optional(),
  taxRate: z.number().min(0).max(100).optional(),
  currency: z.string().length(3).optional(),
  defaultLaborRate: z.number().min(0).optional(),
  workingHoursStart: z.string().optional(),
  workingHoursEnd: z.string().optional(),
  workingDays: z.array(z.number().min(0).max(6)).optional(),
  bayCount: z.number().min(1).optional(),
  autoNotifyCustomer: z.boolean().optional(),
  notifyOnStatusChange: z.boolean().optional(),
  notifyOnCompletion: z.boolean().optional(),
  reminderHoursBefore: z.number().min(1).optional(),
  whatsappEnabled: z.boolean().optional(),
  whatsappPhoneNumber: z.string().optional(),
  quickbooksEnabled: z.boolean().optional(),
  primaryColor: z.string().optional(),
  accentColor: z.string().optional(),
  logoUrl: z.string().optional(),
  enableInvoicing: z.boolean().optional(),
  enableDigitalInspection: z.boolean().optional(),
  enableCustomerPortal: z.boolean().optional(),
  enableLoyaltyProgram: z.boolean().optional(),
}).partial();

function safeSettings(settings: any) {
  const safe = { ...settings };
  delete safe.whatsappApiKey;
  delete safe.quickbooksClientId;
  delete safe.quickbooksClientSecret;
  delete safe.quickbooksRealmId;
  return safe;
}

function prepareData(data: any) {
  const result: any = { ...data };
  if (data.taxRate !== undefined) result.taxRate = String(data.taxRate);
  if (data.defaultLaborRate !== undefined) result.defaultLaborRate = String(data.defaultLaborRate);
  return result;
}

// GET /api/settings
router.get('/', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    let settings = await db.query.shopSettings.findFirst({
      where: eq(shopSettings.tenantId, tenantId),
    });

    if (!settings) {
      const [newSettings] = await db.insert(shopSettings)
        .values({ tenantId })
        .returning();
      settings = newSettings;
    }

    res.json({ settings: safeSettings(settings) });
  } catch (err) {
    logger.error('Error fetching settings', err);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// PATCH /api/settings
router.patch('/', requireAuth, requireTenant, async (req, res) => {
  try {
    const data = settingsSchema.parse(req.body);
    const tenantId = (req as any).tenant!.id;

    let settings = await db.query.shopSettings.findFirst({
      where: eq(shopSettings.tenantId, tenantId),
    });

    const prepared = prepareData(data);

    if (!settings) {
      const [newSettings] = await db.insert(shopSettings)
        .values({ tenantId, ...prepared, updatedAt: new Date() })
        .returning();
      settings = newSettings;
    } else {
      const [updated] = await db.update(shopSettings)
        .set({ ...prepared, updatedAt: new Date() })
        .where(eq(shopSettings.tenantId, tenantId))
        .returning();
      settings = updated;
    }

    res.json({ settings: safeSettings(settings) });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors });
      return;
    }
    logger.error('Error updating settings', err);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

export { router as settingsRouter };
