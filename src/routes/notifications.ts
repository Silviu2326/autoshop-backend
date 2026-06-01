import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { notifications } from '../db/schema';
import { eq, and, desc, sql } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import {
  sendNotification,
  subscribePush,
  unsubscribePush,
  getVapidPublicKey,
} from '../services/notifications';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/notifications - list
router.get('/', requireAuth, requireTenant, async (req, res) => {
  try {
    const { unread_only, limit = '50' } = req.query;
    const tenantId = (req as any).tenant!.id;
    const userId = (req as any).user!.id;

    let conditions = [
      eq(notifications.tenantId, tenantId),
      sql`${notifications.userId} IS NULL OR ${notifications.userId} = ${userId}`
    ];

    if (unread_only === 'true') {
      conditions.push(eq(notifications.isRead, false));
    }

    const results = await db.query.notifications.findMany({
      where: and(...conditions),
      orderBy: desc(notifications.createdAt),
      limit: parseInt(limit as string),
    });

    res.json({ notifications: results });
  } catch (err) {
    logger.error('Error fetching notifications', err);
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

// GET /api/notifications/count
router.get('/count', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const userId = (req as any).user!.id;

    const result = await db.select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(
        and(
          eq(notifications.tenantId, tenantId),
          eq(notifications.isRead, false),
          sql`${notifications.userId} IS NULL OR ${notifications.userId} = ${userId}`
        )
      );

    res.json({ unreadCount: result[0]?.count || 0 });
  } catch (err) {
    logger.error('Error counting notifications', err);
    res.status(500).json({ error: 'Failed to count notifications' });
  }
});

// GET /api/notifications/vapid-public-key
router.get('/vapid-public-key', requireAuth, requireTenant, async (req, res) => {
  try {
    const key = getVapidPublicKey();
    res.json({ publicKey: key });
  } catch (err) {
    logger.error('Error getting VAPID key', err);
    res.status(500).json({ error: 'Failed to get VAPID key' });
  }
});

// POST /api/notifications/subscribe - Subscribe to push notifications
router.post('/subscribe', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const subscription = req.body;

    if (!subscription || !subscription.endpoint || !subscription.keys) {
      return res.status(400).json({ error: 'Invalid subscription payload' });
    }

    await subscribePush(tenantId, subscription);
    res.json({ success: true, message: 'Suscripción registrada' });
  } catch (err) {
    logger.error('Error subscribing to push', err);
    res.status(500).json({ error: 'Failed to subscribe' });
  }
});

// POST /api/notifications/unsubscribe - Unsubscribe from push
router.post('/unsubscribe', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { endpoint } = req.body;

    if (!endpoint) {
      return res.status(400).json({ error: 'Endpoint required' });
    }

    await unsubscribePush(tenantId, endpoint);
    res.json({ success: true, message: 'Suscripción eliminada' });
  } catch (err) {
    logger.error('Error unsubscribing from push', err);
    res.status(500).json({ error: 'Failed to unsubscribe' });
  }
});

// POST /api/notifications/send - Send manual notification (admin only)
const sendSchema = z.object({
  title: z.string().min(1),
  content: z.string().min(1),
  type: z.enum(['work_order', 'appointment', 'inventory', 'system', 'invoice']).default('system'),
  entityId: z.string().optional(),
  entityType: z.string().optional(),
  userId: z.string().optional(),
  channel: z.enum(['in_app', 'email', 'whatsapp', 'push', 'all']).default('all'),
});

router.post('/send', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const data = sendSchema.parse(req.body);

    await sendNotification({
      ...data,
      tenantId,
    });

    res.json({ success: true, message: 'Notificación enviada' });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors });
      return;
    }
    logger.error('Error sending notification', err);
    res.status(500).json({ error: 'Failed to send notification' });
  }
});

// POST /api/notifications/:id/read
router.post('/:id/read', requireAuth, requireTenant, async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = (req as any).tenant!.id;

    const [notification] = await db.update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.tenantId, tenantId)))
      .returning();

    res.json({ notification });
  } catch (err) {
    logger.error('Error marking notification as read', err);
    res.status(500).json({ error: 'Failed to update notification' });
  }
});

// POST /api/notifications/read-all
router.post('/read-all', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const userId = (req as any).user!.id;

    await db.update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(
        and(
          eq(notifications.tenantId, tenantId),
          eq(notifications.isRead, false),
          sql`${notifications.userId} IS NULL OR ${notifications.userId} = ${userId}`
        )
      );

    res.json({ success: true });
  } catch (err) {
    logger.error('Error marking all notifications as read', err);
    res.status(500).json({ error: 'Failed to update notifications' });
  }
});

export { router as notificationsRouter };
