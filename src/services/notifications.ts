import webPush from 'web-push';
import nodemailer from 'nodemailer';
import { db } from '../db';
import { notifications, users } from '../db/schema';
import { eq, and, sql } from 'drizzle-orm';
import { logger } from '../utils/logger';

// Configure web-push with VAPID keys
const vapidPublicKey = process.env.WEB_PUSH_PUBLIC_KEY || '';
const vapidPrivateKey = process.env.WEB_PUSH_PRIVATE_KEY || '';
const vapidSubject = process.env.WEB_PUSH_SUBJECT || 'mailto:admin@autoshop.pro';

if (vapidPublicKey && vapidPrivateKey) {
  webPush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
}

// Configure email transporter (mock if no SMTP config)
let emailTransporter: nodemailer.Transporter | null = null;

if (process.env.SMTP_HOST && process.env.SMTP_USER) {
  emailTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_PORT === '465',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS || '',
    },
  });
} else {
  logger.info('SMTP no configurado. Emails se registrarán en log.');
}

// Push subscription interface
interface PushSub {
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

// In-memory push subscriptions (use Redis in production)
const pushSubscriptions = new Map<string, PushSub[]>();

export interface NotificationPayload {
  title: string;
  content: string;
  type: 'work_order' | 'appointment' | 'inventory' | 'system' | 'invoice';
  entityId?: string;
  entityType?: string;
  userId?: string;
  tenantId: string;
  channel: 'in_app' | 'email' | 'whatsapp' | 'push' | 'all';
}

export async function sendNotification(payload: NotificationPayload): Promise<void> {
  const { title, content, type, entityId, entityType, userId, tenantId, channel } = payload;

  // Always create in-app notification
  await db.insert(notifications).values({
    tenantId,
    userId: userId || null,
    title,
    content,
    type,
    entityId: entityId || null,
    entityType: entityType || null,
    channel: 'in_app',
    isRead: false,
  });

  // Send push notification
  if (channel === 'push' || channel === 'all') {
    await sendPushNotification(tenantId, { title, body: content, data: { entityId, entityType } });
  }

  // Send email
  if (channel === 'email' || channel === 'all') {
    await sendEmailNotification(tenantId, userId, title, content);
  }

  // Send WhatsApp
  if (channel === 'whatsapp' || channel === 'all') {
    await sendWhatsAppNotification(tenantId, userId, title, content);
  }

  logger.info('Notification sent', { tenantId, type, channel, title });
}

export async function subscribePush(tenantId: string, subscription: PushSub): Promise<void> {
  const existing = pushSubscriptions.get(tenantId) || [];
  const filtered = existing.filter((s) => s.endpoint !== subscription.endpoint);
  filtered.push(subscription);
  pushSubscriptions.set(tenantId, filtered);
  logger.info('Push subscription added', { tenantId, endpoint: subscription.endpoint });
}

export async function unsubscribePush(tenantId: string, endpoint: string): Promise<void> {
  const existing = pushSubscriptions.get(tenantId) || [];
  pushSubscriptions.set(
    tenantId,
    existing.filter((s) => s.endpoint !== endpoint)
  );
}

async function sendPushNotification(
  tenantId: string,
  payload: { title: string; body: string; data?: Record<string, unknown> }
): Promise<void> {
  if (!vapidPublicKey || !vapidPrivateKey) {
    logger.warn('Web Push VAPID keys not configured');
    return;
  }

  const subscriptions = pushSubscriptions.get(tenantId) || [];
  if (subscriptions.length === 0) {
    return;
  }

  const pushPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    data: payload.data || {},
    tag: 'autoshop-notification',
  });

  const results = await Promise.allSettled(
    subscriptions.map((sub) =>
      webPush.sendNotification(sub as webPush.PushSubscription, pushPayload).catch((err) => {
        if (err.statusCode === 410 || err.statusCode === 404) {
          unsubscribePush(tenantId, sub.endpoint);
        }
        throw err;
      })
    )
  );

  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length > 0) {
    logger.warn('Some push notifications failed', { tenantId, failed: failed.length });
  }
}

async function sendEmailNotification(
  tenantId: string,
  userId: string | undefined,
  subject: string,
  body: string
): Promise<void> {
  try {
    let recipientEmail: string | undefined;

    if (userId) {
      const user = await db.query.users.findFirst({
        where: and(eq(users.id, userId), eq(users.tenantId, tenantId)),
      });
      recipientEmail = user?.email;
    }

    if (!recipientEmail) {
      logger.info('No recipient email for notification', { tenantId, userId });
      return;
    }

    if (emailTransporter) {
      await emailTransporter.sendMail({
        from: `"AutoShop Pro" <${process.env.SMTP_USER}>`,
        to: recipientEmail,
        subject,
        text: body,
        html: `<html>
          <body style="font-family:Rubik,sans-serif;background:#150f23;color:#fff;padding:20px;">
            <h2 style="color:#c2ef4e;">${subject}</h2>
            <p>${body}</p>
            <hr style="border-color:#362d59;">
            <p style="font-size:12px;color:#c4bece;">AutoShop Pro - Gestión de Talleres</p>
          </body>
        </html>`,
      });
    } else {
      logger.info('Mock email sent', { to: recipientEmail, subject, body });
    }
  } catch (err) {
    logger.error('Failed to send email', err);
  }
}

async function sendWhatsAppNotification(
  tenantId: string,
  userId: string | undefined,
  title: string,
  body: string
): Promise<void> {
  try {
    let phoneNumber: string | undefined;

    if (userId) {
      const user = await db.query.users.findFirst({
        where: and(eq(users.id, userId), eq(users.tenantId, tenantId)),
      });
      phoneNumber = user?.phone || undefined;
    }

    const twilioSid = process.env.TWILIO_SID;
    const twilioToken = process.env.TWILIO_TOKEN;
    const twilioPhone = process.env.TWILIO_PHONE;

    if (twilioSid && twilioToken && twilioPhone && phoneNumber) {
      const message = `*${title}*\n\n${body}\n\n_AutoShop Pro_`;
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: 'Basic ' + Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64'),
          },
          body: new URLSearchParams({
            From: `whatsapp:${twilioPhone}`,
            To: `whatsapp:${phoneNumber}`,
            Body: message,
          }).toString(),
        }
      );

      if (!response.ok) {
        const error = await response.text();
        throw new Error(`Twilio error: ${error}`);
      }
    } else {
      logger.info('Mock WhatsApp sent', { to: phoneNumber || 'N/A', title, body });
    }
  } catch (err: any) {
    logger.error('Failed to send WhatsApp', err);
  }
}

export async function getVapidPublicKey(): Promise<string> {
  return vapidPublicKey;
}

export { webPush, emailTransporter, pushSubscriptions };
