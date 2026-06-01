import { Router } from 'express'
import { db } from '../db'
import { eq, and, desc, sql } from 'drizzle-orm'
import { invoices, invoiceItems, workOrders, workOrderItems, customers } from '../db/schema'
import { authenticate, requireTenant } from '../middleware/auth'
import { logger } from '../utils/logger'

const router = Router()

function generateInvoiceNumber(tenantId: string) {
  const now = new Date()
  const prefix = 'INV'
  const suffix = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0')
  return `${prefix}-${suffix}-${random}`
}

// List invoices
router.get('/', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { status, customerId } = req.query

    let conditions = [eq(invoices.tenantId, tenantId)]
    if (status) conditions.push(eq(invoices.status, status as string))
    if (customerId) conditions.push(eq(invoices.customerId, customerId as string))

    const list = await db.query.invoices.findMany({
      where: and(...conditions),
      orderBy: desc(invoices.createdAt),
      with: { customer: true, workOrder: true },
      limit: 100,
    })

    res.json({ invoices: list })
  } catch (err) {
    logger.error('Error listing invoices:', err)
    res.status(500).json({ error: 'Error al cargar facturas' })
  }
})

// Get single invoice
router.get('/:id', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const inv = await db.query.invoices.findFirst({
      where: and(eq(invoices.id, req.params.id), eq(invoices.tenantId, tenantId)),
      with: { customer: true, workOrder: true, items: true },
    })
    if (!inv) return res.status(404).json({ error: 'Factura no encontrada' })
    res.json({ invoice: inv })
  } catch (err) {
    logger.error('Error getting invoice:', err)
    res.status(500).json({ error: 'Error al cargar factura' })
  }
})

// Create invoice from work order
router.post('/', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { workOrderId, dueDays = 15, notes } = req.body

    if (!workOrderId) return res.status(400).json({ error: 'workOrderId requerido' })

    const wo = await db.query.workOrders.findFirst({
      where: and(eq(workOrders.id, workOrderId), eq(workOrders.tenantId, tenantId)),
      with: { items: true, customer: true },
    })
    if (!wo) return res.status(404).json({ error: 'Orden no encontrada' })

    const invoiceNumber = generateInvoiceNumber(tenantId)
    const dueDate = new Date()
    dueDate.setDate(dueDate.getDate() + Number(dueDays))

    const [inv] = await db.insert(invoices).values({
      tenantId,
      workOrderId,
      customerId: wo.customerId,
      invoiceNumber,
      status: 'draft',
      subtotal: String(wo.subtotal),
      taxAmount: String(wo.taxAmount),
      discountAmount: String(wo.discountAmount),
      total: String(wo.total),
      notes: notes || `Factura generada desde orden ${wo.woNumber}`,
      dueDate,
    }).returning()

    // Copy line items
    for (const item of wo.items || []) {
      await db.insert(invoiceItems).values({
        tenantId,
        invoiceId: inv.id,
        description: item.description,
        quantity: String(item.quantity),
        unitPrice: String(item.unitPrice),
        totalPrice: String(item.totalPrice),
        taxPercent: String(item.taxPercent || 0),
        taxAmount: String(item.taxAmount || 0),
      })
    }

    // Update work order status
    await db.update(workOrders).set({ status: 'invoiced' }).where(eq(workOrders.id, workOrderId))

    res.status(201).json({ invoice: inv })
  } catch (err) {
    logger.error('Error creating invoice:', err)
    res.status(500).json({ error: 'Error al crear factura' })
  }
})

// Mark as paid
router.patch('/:id/pay', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { paymentMethod } = req.body

    const inv = await db.query.invoices.findFirst({
      where: and(eq(invoices.id, req.params.id), eq(invoices.tenantId, tenantId)),
    })
    if (!inv) return res.status(404).json({ error: 'Factura no encontrada' })

    await db.update(invoices).set({
      status: 'paid',
      amountPaid: inv.total,
      paidAt: new Date(),
      paymentMethod: paymentMethod || 'cash',
    }).where(eq(invoices.id, req.params.id))

    res.json({ success: true })
  } catch (err) {
    logger.error('Error paying invoice:', err)
    res.status(500).json({ error: 'Error al registrar pago' })
  }
})

// Send invoice (mock)
router.post('/:id/send', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    await db.update(invoices).set({ status: 'sent', sentAt: new Date() }).where(
      and(eq(invoices.id, req.params.id), eq(invoices.tenantId, tenantId))
    )
    res.json({ success: true, message: 'Factura marcada como enviada' })
  } catch (err) {
    logger.error('Error sending invoice:', err)
    res.status(500).json({ error: 'Error al enviar factura' })
  }
})

// Delete invoice
router.delete('/:id', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    await db.delete(invoices).where(and(eq(invoices.id, req.params.id), eq(invoices.tenantId, tenantId)))
    res.json({ success: true })
  } catch (err) {
    logger.error('Error deleting invoice:', err)
    res.status(500).json({ error: 'Error al eliminar factura' })
  }
})

export { router as invoicesRouter }
