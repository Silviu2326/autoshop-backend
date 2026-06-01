import { db } from '../db';
import { marketingCampaigns, marketingLeads, automationRules, marketingAnalytics, workOrders, customers, vehicles, shopSettings } from '../db/schema';
import { eq, and, desc, sql, gte, lte } from 'drizzle-orm';
import { logger } from '../utils/logger';
import { sendNotification } from './notifications';

// Daily automation check
export async function runDailyAutomations(): Promise<void> {
  logger.info('Running daily marketing automations');

  const rules = await db.query.automationRules.findMany({
    where: eq(automationRules.isActive, true),
  });

  for (const rule of rules) {
    try {
      switch (rule.trigger) {
        case 'mileage':
          await checkMileageBasedRules(rule);
          break;
        case 'days_since_service':
          await checkDaysSinceService(rule);
          break;
        case 'status_change':
          await checkStatusChangeRules(rule);
          break;
        case 'lead_inactive':
          await checkInactiveLeads(rule);
          break;
        default:
          logger.warn('Unknown automation trigger', { trigger: rule.trigger });
      }
    } catch (err) {
      logger.error('Automation rule failed', { ruleId: rule.id, err });
    }
  }

  logger.info('Daily marketing automations completed');
}

async function checkMileageBasedRules(rule: any) {
  const conditions = rule.conditions || {};
  const mileageThreshold = conditions.mileage || 5000;

  const allVehicles = await db.query.vehicles.findMany({
    where: eq(vehicles.tenantId, rule.tenantId),
  });

  for (const vehicle of allVehicles) {
    const currentMileage = vehicle.currentMileage || vehicle.mileage || 0;
    const lastService = vehicle.lastServiceDate ? new Date(vehicle.lastServiceDate) : null;

    // Check if it's been ~mileageThreshold since last service or if no last service
    if (lastService) {
      const daysSinceService = Math.floor((Date.now() - lastService.getTime()) / (1000 * 60 * 60 * 24));
      // Rough heuristic: ~50km/day average → check every ~100 days for 5000km
      if (daysSinceService > 90) {
        await createPendingAction(rule, vehicle.customerId, `Mantenimiento por kilometraje — ${vehicle.make} ${vehicle.model}`);
      }
    }
  }
}

async function checkDaysSinceService(rule: any) {
  const conditions = rule.conditions || {};
  const daysThreshold = conditions.days || 180; // 6 months default

  const allVehicles = await db.query.vehicles.findMany({
    where: eq(vehicles.tenantId, rule.tenantId),
  });

  for (const vehicle of allVehicles) {
    if (!vehicle.lastServiceDate) continue;
    const daysSince = Math.floor((Date.now() - new Date(vehicle.lastServiceDate).getTime()) / (1000 * 60 * 60 * 24));
    if (daysSince >= daysThreshold) {
      await createPendingAction(rule, vehicle.customerId, `Recordatorio de servicio — ${vehicle.make} ${vehicle.model} (${daysSince} días)`);
    }
  }
}

async function checkStatusChangeRules(rule: any) {
  const conditions = rule.conditions || {};
  const targetStatus = conditions.status || 'completed';
  const hoursAfter = conditions.hoursAfter || 24;

  // Find work orders that changed to targetStatus recently
  const cutoff = new Date(Date.now() - hoursAfter * 60 * 60 * 1000);

  const orders = await db.query.workOrders.findMany({
    where: and(
      eq(workOrders.tenantId, rule.tenantId),
      eq(workOrders.status, targetStatus),
      gte(workOrders.completedAt, cutoff),
    ),
  });

  for (const order of orders) {
    await createPendingAction(rule, order.customerId, `Solicitud de reseña — ${order.woNumber}`);
  }
}

async function checkInactiveLeads(rule: any) {
  const conditions = rule.conditions || {};
  const daysThreshold = conditions.days || 7;

  const cutoff = new Date(Date.now() - daysThreshold * 24 * 60 * 60 * 1000);

  const leads = await db.query.marketingLeads.findMany({
    where: and(
      eq(marketingLeads.tenantId, rule.tenantId),
      eq(marketingLeads.status, 'new'),
      lte(marketingLeads.lastContact, cutoff),
    ),
  });

  for (const lead of leads) {
    await createPendingAction(rule, lead.customerId, `Follow-up lead — ${lead.source}`);
  }
}

async function createPendingAction(rule: any, customerId: string, content: string) {
  // Instead of actually sending, we log it as a pending notification
  // In production this would queue to SMS/WhatsApp/email provider
  await sendNotification({
    tenantId: rule.tenantId,
    title: `Automatización: ${rule.name}`,
    content,
    type: 'system',
    channel: 'in_app',
  });

  logger.info('Automation action queued', { ruleId: rule.id, customerId, action: rule.action });
}

// Campaign sending (mock implementation)
export async function sendCampaign(campaignId: string, tenantId: string): Promise<void> {
  const campaign = await db.query.marketingCampaigns.findFirst({
    where: and(eq(marketingCampaigns.id, campaignId), eq(marketingCampaigns.tenantId, tenantId)),
  });

  if (!campaign) throw new Error('Campaign not found');
  if (campaign.status === 'sent') throw new Error('Campaign already sent');

  // Update status
  await db.update(marketingCampaigns)
    .set({ status: 'sent', sentAt: new Date(), metrics: { sent: 1, delivered: 1, opened: 0, clicked: 0 } })
    .where(eq(marketingCampaigns.id, campaignId));

  // Log analytics
  await db.insert(marketingAnalytics).values({
    tenantId,
    campaignId,
    date: new Date(),
    impressions: 1,
    clicks: 0,
    conversions: 0,
    revenue: '0',
  });

  logger.info('Campaign sent', { campaignId, tenantId, type: campaign.type });
}

// Request review after work order completion
export async function requestReview(workOrderId: string, tenantId: string): Promise<void> {
  const wo = await db.query.workOrders.findFirst({
    where: and(eq(workOrders.id, workOrderId), eq(workOrders.tenantId, tenantId)),
    with: { customer: true },
  });

  if (!wo) throw new Error('Work order not found');

  // Fetch vehicle info separately if needed
  let vehicleName = '';
  if (wo.vehicleId) {
    const { vehicles } = await import('../db/schema');
    const vehicle = await db.query.vehicles.findFirst({
      where: eq(vehicles.id, wo.vehicleId),
    });
    if (vehicle) vehicleName = `${vehicle.make} ${vehicle.model}`;
  }

  await sendNotification({
    tenantId,
    userId: wo.customerId,
    title: '¿Cómo fue tu servicio?',
    content: `Hola ${wo.customer?.firstName || ''}, tu vehículo ${vehicleName} ya está listo. ¿Podrías dejarnos una reseña?`,
    type: 'system',
    channel: 'in_app',
    entityId: workOrderId,
    entityType: 'work_order',
  });

  logger.info('Review requested', { workOrderId, tenantId });
}

// Calculate ROI for a date range
export async function getMarketingAnalytics(tenantId: string, days: number = 30) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const analytics = await db.query.marketingAnalytics.findMany({
    where: and(
      eq(marketingAnalytics.tenantId, tenantId),
      gte(marketingAnalytics.date, cutoff),
    ),
    orderBy: [desc(marketingAnalytics.date)],
  });

  const totals = analytics.reduce((acc, a) => ({
    impressions: acc.impressions + (a.impressions || 0),
    clicks: acc.clicks + (a.clicks || 0),
    conversions: acc.conversions + (a.conversions || 0),
    revenue: acc.revenue + Number(a.revenue || 0),
  }), { impressions: 0, clicks: 0, conversions: 0, revenue: 0 });

  return { analytics, totals };
}
