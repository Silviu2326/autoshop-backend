import { Router } from 'express'
import { db } from '../db'
import { eq, and, desc } from 'drizzle-orm'
import { customers, vehicles, workOrders, invoices, inspections, appointments } from '../db/schema'
import { authenticate, requireTenant } from '../middleware/auth'
import { logger } from '../utils/logger'

const router = Router()

// Customer portal: get my data
router.get('/me', authenticate, requireTenant, async (req, res) => {
  try {
    const customerId = (req as any).user?.customerId
    if (!customerId) {
      return res.status(400).json({ error: 'Usuario no está vinculado a un cliente' })
    }
    
    const tenantId = (req as any).tenant.id
    const customer = await db.query.customers.findFirst({
      where: and(eq(customers.id, customerId), eq(customers.tenantId, tenantId)),
    })
    
    if (!customer) return res.status(404).json({ error: 'Cliente no encontrado' })
    res.json({ customer })
  } catch (err) {
    logger.error('Error in customer portal:', err)
    res.status(500).json({ error: 'Error' })
  }
})

// My vehicles
router.get('/my-vehicles', authenticate, requireTenant, async (req, res) => {
  try {
    const customerId = (req as any).user?.customerId
    if (!customerId) return res.status(400).json({ error: 'Sin customerId' })
    
    const tenantId = (req as any).tenant.id
    const list = await db.query.vehicles.findMany({
      where: and(eq(vehicles.customerId, customerId), eq(vehicles.tenantId, tenantId)),
    })
    res.json({ vehicles: list })
  } catch (err) {
    logger.error('Error:', err)
    res.status(500).json({ error: 'Error' })
  }
})

// My work orders
router.get('/my-work-orders', authenticate, requireTenant, async (req, res) => {
  try {
    const customerId = (req as any).user?.customerId
    if (!customerId) return res.status(400).json({ error: 'Sin customerId' })
    
    const tenantId = (req as any).tenant.id
    const list = await db.query.workOrders.findMany({
      where: and(eq(workOrders.customerId, customerId), eq(workOrders.tenantId, tenantId)),
      orderBy: desc(workOrders.createdAt),
      with: { vehicle: true },
      limit: 50,
    })
    res.json({ workOrders: list })
  } catch (err) {
    logger.error('Error:', err)
    res.status(500).json({ error: 'Error' })
  }
})

// My invoices
router.get('/my-invoices', authenticate, requireTenant, async (req, res) => {
  try {
    const customerId = (req as any).user?.customerId
    if (!customerId) return res.status(400).json({ error: 'Sin customerId' })
    
    const tenantId = (req as any).tenant.id
    const list = await db.query.invoices.findMany({
      where: and(eq(invoices.customerId, customerId), eq(invoices.tenantId, tenantId)),
      orderBy: desc(invoices.createdAt),
      with: { items: true },
    })
    res.json({ invoices: list })
  } catch (err) {
    logger.error('Error:', err)
    res.status(500).json({ error: 'Error' })
  }
})

// My appointments
router.get('/my-appointments', authenticate, requireTenant, async (req, res) => {
  try {
    const customerId = (req as any).user?.customerId
    if (!customerId) return res.status(400).json({ error: 'Sin customerId' })
    
    const tenantId = (req as any).tenant.id
    const list = await db.query.appointments.findMany({
      where: and(eq(appointments.customerId, customerId), eq(appointments.tenantId, tenantId)),
      orderBy: desc(appointments.scheduledDate),
      with: { vehicle: true },
    })
    res.json({ appointments: list })
  } catch (err) {
    logger.error('Error:', err)
    res.status(500).json({ error: 'Error' })
  }
})

export { router as customerPortalRouter }
