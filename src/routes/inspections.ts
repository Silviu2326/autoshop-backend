import { Router } from 'express'
import { db } from '../db'
import { eq, and, desc } from 'drizzle-orm'
import { inspections, inspectionPhotos, workOrderPhotos, workOrders } from '../db/schema'
import { authenticate, requireTenant } from '../middleware/auth'
import { logger } from '../utils/logger'

const router = Router()

// List inspections
router.get('/', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { workOrderId } = req.query

    let conditions = [eq(inspections.tenantId, tenantId)]
    if (workOrderId) conditions.push(eq(inspections.workOrderId, workOrderId as string))

    const list = await db.query.inspections.findMany({
      where: and(...conditions),
      orderBy: desc(inspections.createdAt),
      with: { vehicle: true, mechanic: true, photos: true },
      limit: 50,
    })

    res.json({ inspections: list })
  } catch (err) {
    logger.error('Error listing inspections:', err)
    res.status(500).json({ error: 'Error al cargar inspecciones' })
  }
})

// Create inspection
router.post('/', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { workOrderId, vehicleId, templateName, findings, recommendations } = req.body

    if (!vehicleId || !templateName) {
      return res.status(400).json({ error: 'vehicleId y templateName requeridos' })
    }

    const [inspection] = await db.insert(inspections).values({
      tenantId,
      workOrderId,
      vehicleId,
      templateName,
      findings: findings || [],
      recommendations,
      status: 'in_progress',
    }).returning()

    res.status(201).json({ inspection })
  } catch (err) {
    logger.error('Error creating inspection:', err)
    res.status(500).json({ error: 'Error al crear inspección' })
  }
})

// Update inspection
router.patch('/:id', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { status, findings, recommendations, overallScore, customerApproved } = req.body

    const updateData: any = {}
    if (status) updateData.status = status
    if (findings) updateData.findings = findings
    if (recommendations !== undefined) updateData.recommendations = recommendations
    if (overallScore !== undefined) updateData.overallScore = overallScore
    if (customerApproved) {
      updateData.customerApproved = true
      updateData.customerApprovedAt = new Date()
    }

    await db.update(inspections).set(updateData).where(
      and(eq(inspections.id, req.params.id), eq(inspections.tenantId, tenantId))
    )

    res.json({ success: true })
  } catch (err) {
    logger.error('Error updating inspection:', err)
    res.status(500).json({ error: 'Error al actualizar inspección' })
  }
})

// Add photo to inspection
router.post('/:id/photos', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { photoUrl, thumbnailUrl, area, condition, notes } = req.body

    const inspection = await db.query.inspections.findFirst({
      where: and(eq(inspections.id, req.params.id), eq(inspections.tenantId, tenantId)),
    })
    if (!inspection) return res.status(404).json({ error: 'Inspección no encontrada' })

    const [photo] = await db.insert(inspectionPhotos).values({
      tenantId,
      inspectionId: req.params.id,
      workOrderId: inspection.workOrderId,
      photoUrl,
      thumbnailUrl,
      area,
      condition,
      notes,
    }).returning()

    res.status(201).json({ photo })
  } catch (err) {
    logger.error('Error adding photo:', err)
    res.status(500).json({ error: 'Error al agregar foto' })
  }
})

// List photos for a work order
router.get('/work-order/:woId/photos', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const woId = req.params.woId

    const woPhotos = await db.query.workOrderPhotos.findMany({
      where: and(eq(workOrderPhotos.workOrderId, woId), eq(workOrderPhotos.tenantId, tenantId)),
      orderBy: desc(workOrderPhotos.createdAt),
    })

    const insps = await db.query.inspections.findMany({
      where: and(eq(inspections.workOrderId, woId), eq(inspections.tenantId, tenantId)),
      with: { photos: true },
    })

    const inspPhotos = insps.flatMap((i: any) => i.photos || [])

    res.json({ photos: [...woPhotos, ...inspPhotos] })
  } catch (err) {
    logger.error('Error listing photos:', err)
    res.status(500).json({ error: 'Error al cargar fotos' })
  }
})

// Add photo to work order
router.post('/work-order/:woId/photos', authenticate, requireTenant, async (req, res) => {
  try {
    const tenantId = (req as any).tenant.id
    const { photoUrl, thumbnailUrl, caption } = req.body

    const [photo] = await db.insert(workOrderPhotos).values({
      tenantId,
      workOrderId: req.params.woId,
      photoUrl,
      thumbnailUrl,
      caption,
      uploadedBy: (req as any).user?.id,
    }).returning()

    res.status(201).json({ photo })
  } catch (err) {
    logger.error('Error adding work order photo:', err)
    res.status(500).json({ error: 'Error al agregar foto' })
  }
})

export { router as inspectionsRouter }
