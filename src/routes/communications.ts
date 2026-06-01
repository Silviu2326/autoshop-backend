import { Router } from 'express'
import { db } from '../db'
import { eq, and, desc } from 'drizzle-orm'
import { communications, shopSettings } from '../db/schema'
import { authenticate, requireTenant } from '../middleware/auth'
import { logger } from '../utils/logger'

const router = Router()

// Get communications for a customer
router.get('/customer/:customerId', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const list = await db.query.communications.findMany({
      where: and(
        eq(communications.tenantId, tenantId),
        eq(communications.customerId, req.params.customerId)
      ),
      orderBy: desc(communications.createdAt),
      limit: 100,
    })
    res.json({ communications: list })
  } catch (err) {
    logger.error('Error listing communications:', err)
    res.status(500).json({ error: 'Error al cargar comunicaciones' })
  }
})

// Send WhatsApp message (mock implementation)
router.post('/whatsapp', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { customerId, workOrderId, message, phone } = req.body

    const settings = await db.query.shopSettings.findFirst({
      where: eq(shopSettings.tenantId, tenantId),
    })

    if (!settings?.whatsappEnabled) {
      return res.status(400).json({ error: 'WhatsApp no está habilitado en la configuración del taller' })
    }

    // Mock: In real implementation, this would call WhatsApp Business API
    const [comm] = await db.insert(communications).values({
      tenantId,
      customerId,
      workOrderId,
      channel: 'whatsapp',
      direction: 'outbound',
      status: 'sent',
      content: message,
      metadata: { phone, sentVia: 'whatsapp_api_mock', timestamp: new Date().toISOString() },
      sentAt: new Date(),
    }).returning()

    res.status(201).json({ 
      communication: comm,
      message: 'Mensaje enviado (modo simulado)',
      note: 'Para producción, integra WhatsApp Business API via Meta'
    })
  } catch (err) {
    logger.error('Error sending WhatsApp:', err)
    res.status(500).json({ error: 'Error al enviar mensaje' })
  }
})

// Send SMS (mock)
router.post('/sms', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { customerId, workOrderId, message } = req.body

    const [comm] = await db.insert(communications).values({
      tenantId,
      customerId,
      workOrderId,
      channel: 'sms',
      direction: 'outbound',
      status: 'sent',
      content: message,
      sentAt: new Date(),
    }).returning()

    res.status(201).json({ communication: comm, message: 'SMS enviado (modo simulado)' })
  } catch (err) {
    logger.error('Error sending SMS:', err)
    res.status(500).json({ error: 'Error al enviar SMS' })
  }
})

// Send email (mock)
router.post('/email', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { customerId, workOrderId, subject, content } = req.body

    const [comm] = await db.insert(communications).values({
      tenantId,
      customerId,
      workOrderId,
      channel: 'email',
      direction: 'outbound',
      status: 'sent',
      subject,
      content,
      sentAt: new Date(),
    }).returning()

    res.status(201).json({ communication: comm, message: 'Email enviado (modo simulado)' })
  } catch (err) {
    logger.error('Error sending email:', err)
    res.status(500).json({ error: 'Error al enviar email' })
  }
})

export { router as communicationsRouter }
