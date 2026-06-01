import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { marketingCampaigns, marketingLeads, loyaltyConfig, automationRules, marketingAnalytics } from '../db/schema';
import { eq, and, desc, sql } from 'drizzle-orm';
import { authenticate, AuthRequest } from '../middleware/auth';
import { sendCampaign, requestReview, getMarketingAnalytics } from '../services/marketingAutomation';
import { logger } from '../utils/logger';

const router = Router();
router.use(authenticate);

// Campaigns
router.get('/campaigns', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const campaigns = await db.query.marketingCampaigns.findMany({
      where: eq(marketingCampaigns.tenantId, tenantId),
      orderBy: [desc(marketingCampaigns.createdAt)],
    });
    res.json({ data: campaigns });
  } catch (error) { next(error); }
});

router.post('/campaigns', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const schema = z.object({
      name: z.string().min(1),
      type: z.enum(['sms', 'email', 'whatsapp']),
      content: z.string().min(1),
      status: z.enum(['draft', 'scheduled']).default('draft'),
      scheduledAt: z.string().datetime().optional(),
    });
    const data = schema.parse(req.body);

    const [campaign] = await db.insert(marketingCampaigns).values({
      tenantId,
      name: data.name,
      type: data.type,
      content: data.content,
      status: data.status,
      scheduledAt: data.scheduledAt ? new Date(data.scheduledAt) : null,
    }).returning();

    res.status(201).json(campaign);
  } catch (error) { next(error); }
});

router.post('/campaigns/:id/send', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    await sendCampaign(id, tenantId);
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Reviews
router.get('/reviews', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    // Return recent work orders that are completed and could be reviewed
    const { workOrders } = await import('../db/schema');
    const orders = await db.query.workOrders.findMany({
      where: and(eq(workOrders.tenantId, tenantId), eq(workOrders.status, 'completed')),
      orderBy: [desc(workOrders.completedAt)],
      limit: 50,
      with: { customer: true, vehicle: true },
    });
    res.json({ data: orders });
  } catch (error) { next(error); }
});

router.post('/reviews/request', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const schema = z.object({ workOrderId: z.string().uuid() });
    const { workOrderId } = schema.parse(req.body);
    await requestReview(workOrderId, tenantId);
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Leads
router.get('/leads', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const leads = await db.query.marketingLeads.findMany({
      where: eq(marketingLeads.tenantId, tenantId),
      orderBy: [desc(marketingLeads.createdAt)],
      with: { customer: true },
    });
    res.json({ data: leads });
  } catch (error) { next(error); }
});

router.post('/leads/:id/follow-up', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const [updated] = await db.update(marketingLeads)
      .set({ status: 'contacted', lastContact: new Date() })
      .where(and(eq(marketingLeads.id, id), eq(marketingLeads.tenantId, tenantId)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Lead not found' });
    res.json(updated);
  } catch (error) { next(error); }
});

// Loyalty
router.get('/loyalty', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const config = await db.query.loyaltyConfig.findFirst({
      where: eq(loyaltyConfig.tenantId, tenantId),
    });
    res.json(config || null);
  } catch (error) { next(error); }
});

router.post('/loyalty/config', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const schema = z.object({
      pointsPerDollar: z.number().min(0),
      redemptionRate: z.number().min(0),
      tiers: z.array(z.object({ name: z.string(), minPoints: z.number(), discount: z.number() })).optional(),
    });
    const data = schema.parse(req.body);

    const existing = await db.query.loyaltyConfig.findFirst({
      where: eq(loyaltyConfig.tenantId, tenantId),
    });

    if (existing) {
      const [updated] = await db.update(loyaltyConfig)
        .set({
          pointsPerDollar: data.pointsPerDollar.toString(),
          redemptionRate: data.redemptionRate.toString(),
          tiers: data.tiers || [],
        })
        .where(eq(loyaltyConfig.id, existing.id))
        .returning();
      res.json(updated);
    } else {
      const [created] = await db.insert(loyaltyConfig).values({
        tenantId,
        pointsPerDollar: data.pointsPerDollar.toString(),
        redemptionRate: data.redemptionRate.toString(),
        tiers: data.tiers || [],
      }).returning();
      res.status(201).json(created);
    }
  } catch (error) { next(error); }
});

// Analytics
router.get('/analytics', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const days = parseInt(req.query.days as string) || 30;
    const result = await getMarketingAnalytics(tenantId, days);
    res.json(result);
  } catch (error) { next(error); }
});

// Automations
router.get('/automations', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const rules = await db.query.automationRules.findMany({
      where: eq(automationRules.tenantId, tenantId),
      orderBy: [desc(automationRules.createdAt)],
    });
    res.json({ data: rules });
  } catch (error) { next(error); }
});

router.post('/automations', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const schema = z.object({
      name: z.string().min(1),
      trigger: z.enum(['mileage', 'days_since_service', 'status_change', 'lead_inactive']),
      action: z.enum(['send_sms', 'send_email', 'send_whatsapp', 'request_review', 'create_reminder']),
      conditions: z.record(z.any()).optional(),
    });
    const data = schema.parse(req.body);

    const [rule] = await db.insert(automationRules).values({
      tenantId,
      name: data.name,
      trigger: data.trigger,
      action: data.action,
      conditions: data.conditions || {},
    }).returning();

    res.status(201).json(rule);
  } catch (error) { next(error); }
});

router.patch('/automations/:id', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { isActive } = req.body;

    const [updated] = await db.update(automationRules)
      .set({ isActive: !!isActive })
      .where(and(eq(automationRules.id, id), eq(automationRules.tenantId, tenantId)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Automation not found' });
    res.json(updated);
  } catch (error) { next(error); }
});

export { router as marketingRouter };
