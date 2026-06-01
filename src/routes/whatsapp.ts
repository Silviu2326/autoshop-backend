import { Router } from 'express';
import { db } from '../db';
import { whatsappMessages, whatsappTemplates, whatsappSettings, customers, workOrders, appointments, invoices } from '../db/schema';
import { eq, and, desc, sql, gte, lte, isNull } from 'drizzle-orm';
import { requireAuth, requireTenant } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/whatsapp/messages — list conversations/messages
router.get('/messages', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { customerId, phone, limit = '50', offset = '0' } = req.query;

    let conditions = eq(whatsappMessages.tenantId, tenantId);

    if (customerId) {
      conditions = and(conditions, eq(whatsappMessages.customerId, String(customerId))) as any;
    }
    if (phone) {
      conditions = and(conditions, eq(whatsappMessages.phoneNumber, String(phone))) as any;
    }

    const messages = await db.select()
      .from(whatsappMessages)
      .where(conditions)
      .orderBy(desc(whatsappMessages.createdAt))
      .limit(Number(limit))
      .offset(Number(offset));

    res.json({ messages, total: messages.length });
  } catch (err) {
    logger.error('Error fetching WhatsApp messages', err);
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

// GET /api/whatsapp/conversations — list unique conversations
router.get('/conversations', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    // Get latest message per phone number
    const latestMessages = await db.select({
      phone: whatsappMessages.phoneNumber,
      lastMessage: sql`MAX(${whatsappMessages.createdAt})`,
      unreadCount: sql`COUNT(CASE WHEN ${whatsappMessages.direction} = 'inbound' AND ${whatsappMessages.status} != 'read' THEN 1 END)`,
    })
      .from(whatsappMessages)
      .where(eq(whatsappMessages.tenantId, tenantId))
      .groupBy(whatsappMessages.phoneNumber)
      .orderBy(desc(sql`MAX(${whatsappMessages.createdAt})`));

    // Get customer details for each phone
    const phoneList = latestMessages.map(m => m.phone);
    const customersList = phoneList.length > 0
      ? await db.select().from(customers).where(
          and(
            eq(customers.tenantId, tenantId),
            sql`${customers.phone} = ANY(${phoneList})`
          )
        )
      : [];

    const customerMap = new Map(customersList.map(c => [c.phone, c]));

    const conversations = latestMessages.map(m => {
      const customer = customerMap.get(m.phone);
      return {
        phoneNumber: m.phone,
        customerId: customer?.id || null,
        customerName: customer ? `${customer.firstName} ${customer.lastName}` : m.phone,
        lastMessageAt: m.lastMessage,
        unreadCount: Number(m.unreadCount) || 0,
      };
    });

    res.json({ conversations });
  } catch (err) {
    logger.error('Error fetching WhatsApp conversations', err);
    res.status(500).json({ error: 'Failed to fetch conversations' });
  }
});

// POST /api/whatsapp/send — send a message
router.post('/send', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { phoneNumber, content, messageType = 'text', mediaUrl, customerId, workOrderId, appointmentId, invoiceId } = req.body;

    if (!phoneNumber || !content) {
      return res.status(400).json({ error: 'phoneNumber and content are required' });
    }

    // Check if WhatsApp is enabled for this tenant
    const settings = await db.select()
      .from(whatsappSettings)
      .where(eq(whatsappSettings.tenantId, tenantId))
      .limit(1);

    const isEnabled = settings.length > 0 ? settings[0].isEnabled : false;

    // If not enabled, still store the message for record but mark as queued
    const message = await db.insert(whatsappMessages)
      .values({
        tenantId,
        customerId: customerId || null,
        phoneNumber,
        direction: 'outbound',
        messageType,
        content,
        mediaUrl: mediaUrl || null,
        status: isEnabled ? 'sent' : 'queued',
        workOrderId: workOrderId || null,
        appointmentId: appointmentId || null,
        invoiceId: invoiceId || null,
      })
      .returning();

    // If enabled, attempt to send via provider (Twilio simulation)
    if (isEnabled) {
      // In production, this would call Twilio/Meta API
      // For now, simulate a successful send
      logger.info(`WhatsApp message simulated: to=${phoneNumber}, tenant=${tenantId}`);
    }

    res.json({ message: message[0], sent: isEnabled });
  } catch (err) {
    logger.error('Error sending WhatsApp message', err);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

// POST /api/whatsapp/receive — simulate receiving a message (webhook endpoint)
router.post('/receive', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { phoneNumber, content, messageType = 'text', mediaUrl, externalId } = req.body;

    if (!phoneNumber || !content) {
      return res.status(400).json({ error: 'phoneNumber and content are required' });
    }

    // Find customer by phone
    const customerList = await db.select()
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, tenantId),
          eq(customers.phone, phoneNumber)
        )
      )
      .limit(1);

    const customer = customerList[0] || null;

    const message = await db.insert(whatsappMessages)
      .values({
        tenantId,
        customerId: customer?.id || null,
        phoneNumber,
        direction: 'inbound',
        messageType,
        content,
        mediaUrl: mediaUrl || null,
        status: 'delivered',
        externalId: externalId || null,
      })
      .returning();

    // Auto-reply if enabled and outside working hours
    const settings = await db.select()
      .from(whatsappSettings)
      .where(eq(whatsappSettings.tenantId, tenantId))
      .limit(1);

    if (settings.length > 0 && settings[0].autoReplyEnabled) {
      const now = new Date();
      const day = now.getDay();
      const hour = now.getHours();
      const workingDays = settings[0].workingDays as number[] || [1, 2, 3, 4, 5];
      const startHour = parseInt((settings[0].workingHoursStart || '08:00').split(':')[0]);
      const endHour = parseInt((settings[0].workingHoursEnd || '18:00').split(':')[0]);

      const isWorkingDay = workingDays.includes(day);
      const isWorkingHour = hour >= startHour && hour < endHour;

      if (!isWorkingDay || !isWorkingHour) {
        // Send auto-reply
        await db.insert(whatsappMessages)
          .values({
            tenantId,
            customerId: customer?.id || null,
            phoneNumber,
            direction: 'outbound',
            messageType: 'text',
            content: settings[0].autoReplyMessage || 'Gracias por tu mensaje. Te responderemos lo antes posible.',
            status: 'sent',
          });
      }
    }

    res.json({ message: message[0] });
  } catch (err) {
    logger.error('Error receiving WhatsApp message', err);
    res.status(500).json({ error: 'Failed to receive message' });
  }
});

// GET /api/whatsapp/templates — list templates
router.get('/templates', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const templates = await db.select()
      .from(whatsappTemplates)
      .where(eq(whatsappTemplates.tenantId, tenantId))
      .orderBy(whatsappTemplates.name);

    res.json({ templates });
  } catch (err) {
    logger.error('Error fetching WhatsApp templates', err);
    res.status(500).json({ error: 'Failed to fetch templates' });
  }
});

// POST /api/whatsapp/templates — create template
router.post('/templates', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { name, description, category, language, body, headerType, headerContent, footer, buttons, variables } = req.body;

    if (!name || !body) {
      return res.status(400).json({ error: 'name and body are required' });
    }

    const template = await db.insert(whatsappTemplates)
      .values({
        tenantId,
        name,
        description: description || null,
        category: category || 'utility',
        language: language || 'es',
        body,
        headerType: headerType || null,
        headerContent: headerContent || null,
        footer: footer || null,
        buttons: buttons || [],
        variables: variables || [],
      })
      .returning();

    res.json({ template: template[0] });
  } catch (err) {
    logger.error('Error creating WhatsApp template', err);
    res.status(500).json({ error: 'Failed to create template' });
  }
});

// GET /api/whatsapp/settings — get settings
router.get('/settings', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;

    let settings = await db.select()
      .from(whatsappSettings)
      .where(eq(whatsappSettings.tenantId, tenantId))
      .limit(1);

    if (!settings.length) {
      const inserted = await db.insert(whatsappSettings)
        .values({ tenantId })
        .returning();
      settings = inserted;
    }

    res.json({ settings: settings[0] });
  } catch (err) {
    logger.error('Error fetching WhatsApp settings', err);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// PATCH /api/whatsapp/settings — update settings
router.patch('/settings', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const updates = req.body;

    let settings = await db.select()
      .from(whatsappSettings)
      .where(eq(whatsappSettings.tenantId, tenantId))
      .limit(1);

    if (!settings.length) {
      const inserted = await db.insert(whatsappSettings)
        .values({ tenantId, ...updates })
        .returning();
      settings = inserted;
    } else {
      const updated = await db.update(whatsappSettings)
        .set({ ...updates, updatedAt: new Date() })
        .where(eq(whatsappSettings.id, settings[0].id))
        .returning();
      settings = updated;
    }

    res.json({ settings: settings[0] });
  } catch (err) {
    logger.error('Error updating WhatsApp settings', err);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// POST /api/whatsapp/:id/read — mark message as read
router.post('/messages/:id/read', requireAuth, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant!.id;
    const { id } = req.params;

    const updated = await db.update(whatsappMessages)
      .set({ status: 'read', readAt: new Date() })
      .where(
        and(
          eq(whatsappMessages.id, id),
          eq(whatsappMessages.tenantId, tenantId)
        )
      )
      .returning();

    if (!updated.length) {
      return res.status(404).json({ error: 'Message not found' });
    }

    res.json({ message: updated[0] });
  } catch (err) {
    logger.error('Error marking WhatsApp message as read', err);
    res.status(500).json({ error: 'Failed to mark as read' });
  }
});

export { router as whatsappRouter };
