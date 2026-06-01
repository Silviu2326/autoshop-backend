import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { approvalWorkflows, approvalRequests, workOrders, users } from '../db/schema';
import { eq, and, desc, sql, count } from 'drizzle-orm';
import { authenticate, AuthRequest, requireRole } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();
router.use(authenticate);

// ========== WORKFLOWS ==========

const createWorkflowSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().optional(),
  trigger: z.enum(['amount_threshold', 'status_change', 'discount_threshold', 'part_addition', 'labor_change']),
  amountThreshold: z.number().optional(),
  discountThreshold: z.number().optional(),
  requiredRole: z.enum(['admin', 'owner', 'service_advisor', 'mechanic']).default('service_advisor'),
  allowedRoles: z.array(z.string()).optional(),
  requiresMultipleApprovals: z.boolean().default(false),
  requiredApprovalCount: z.number().min(1).default(1),
});

// GET /api/approvals/workflows
router.get('/workflows', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const workflows = await db.query.approvalWorkflows.findMany({
      where: and(eq(approvalWorkflows.tenantId, tenantId), eq(approvalWorkflows.isActive, true)),
      orderBy: [desc(approvalWorkflows.createdAt)],
    });
    res.json({ data: workflows });
  } catch (error) { next(error); }
});

// POST /api/approvals/workflows
router.post('/workflows', requireRole('admin', 'owner'), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const data = createWorkflowSchema.parse(req.body);

    const [workflow] = await db.insert(approvalWorkflows).values({
      tenantId,
      name: data.name,
      description: data.description,
      trigger: data.trigger,
      amountThreshold: data.amountThreshold?.toString(),
      discountThreshold: data.discountThreshold?.toString(),
      requiredRole: data.requiredRole,
      allowedRoles: (data.allowedRoles || []) as any,
      requiresMultipleApprovals: data.requiresMultipleApprovals,
      requiredApprovalCount: data.requiredApprovalCount,
    }).returning();

    logger.info('Approval workflow created', { workflowId: workflow.id, tenantId });
    res.status(201).json(workflow);
  } catch (error) { next(error); }
});

// PATCH /api/approvals/workflows/:id
router.patch('/workflows/:id', requireRole('admin', 'owner'), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const data = createWorkflowSchema.partial().parse(req.body);

    const update: any = { updatedAt: new Date() };
    if (data.name !== undefined) update.name = data.name;
    if (data.description !== undefined) update.description = data.description;
    if (data.trigger !== undefined) update.trigger = data.trigger;
    if (data.amountThreshold !== undefined) update.amountThreshold = data.amountThreshold.toString();
    if (data.discountThreshold !== undefined) update.discountThreshold = data.discountThreshold.toString();
    if (data.requiredRole !== undefined) update.requiredRole = data.requiredRole;
    if (data.allowedRoles !== undefined) update.allowedRoles = data.allowedRoles as any;
    if (data.requiresMultipleApprovals !== undefined) update.requiresMultipleApprovals = data.requiresMultipleApprovals;
    if (data.requiredApprovalCount !== undefined) update.requiredApprovalCount = data.requiredApprovalCount;

    const [updated] = await db.update(approvalWorkflows)
      .set(update)
      .where(and(eq(approvalWorkflows.id, id), eq(approvalWorkflows.tenantId, tenantId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Workflow not found' });
    res.json(updated);
  } catch (error) { next(error); }
});

// DELETE /api/approvals/workflows/:id (soft delete - set inactive)
router.delete('/workflows/:id', requireRole('admin', 'owner'), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const [updated] = await db.update(approvalWorkflows)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(approvalWorkflows.id, id), eq(approvalWorkflows.tenantId, tenantId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Workflow not found' });
    res.json({ success: true });
  } catch (error) { next(error); }
});

// ========== REQUESTS ==========

// GET /api/approvals/requests
router.get('/requests', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { status = 'pending', scope = 'all' } = req.query;

    // Scope: 'all' (admin), 'pending' (for approver), 'my' (my requests)
    let conditions = [eq(approvalRequests.tenantId, tenantId)];
    if (status !== 'all') conditions.push(eq(approvalRequests.status, status as any));
    if (scope === 'my') conditions.push(eq(approvalRequests.requesterId, userId));
    if (scope === 'pending') {
      // Show requests that this user can approve based on role
      conditions.push(eq(approvalRequests.status, 'pending'));
    }

    const requests = await db.query.approvalRequests.findMany({
      where: and(...conditions),
      with: {
        requester: { columns: { id: true, firstName: true, lastName: true } },
        approver: { columns: { id: true, firstName: true, lastName: true } },
      },
      orderBy: [desc(approvalRequests.createdAt)],
    });

    res.json({ data: requests });
  } catch (error) { next(error); }
});

// POST /api/approvals/requests - Create approval request
router.post('/requests', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const requesterId = req.user!.id;
    const { requestType, requestId, requestedAmount, description, workflowId } = req.body;

    const [request] = await db.insert(approvalRequests).values({
      tenantId,
      workflowId,
      requestType,
      requestId,
      requesterId,
      requestedAmount: requestedAmount?.toString(),
      description,
      status: 'pending',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
    }).returning();

    logger.info('Approval request created', { requestId: request.id, tenantId, requestType });
    res.status(201).json(request);
  } catch (error) { next(error); }
});

// POST /api/approvals/requests/:id/approve
router.post('/requests/:id/approve', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const approverId = req.user!.id;
    const { id } = req.params;
    const { notes } = req.body;

    const [updated] = await db.update(approvalRequests)
      .set({
        status: 'approved',
        approverId,
        approvedAt: new Date(),
        description: notes ? sql`COALESCE(description, '') || '\nAprobado: ' || ${notes}` : undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(approvalRequests.id, id), eq(approvalRequests.tenantId, tenantId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Request not found' });

    // If approving a work order, update its status
    if (updated.requestType === 'work_order') {
      await db.update(workOrders)
        .set({ status: 'approved', updatedAt: new Date() })
        .where(eq(workOrders.id, updated.requestId));
    }

    logger.info('Approval request approved', { requestId: id, approverId });
    res.json(updated);
  } catch (error) { next(error); }
});

// POST /api/approvals/requests/:id/reject
router.post('/requests/:id/reject', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const approverId = req.user!.id;
    const { id } = req.params;
    const { reason } = req.body;

    if (!reason) return res.status(400).json({ error: 'Rejection reason is required' });

    const [updated] = await db.update(approvalRequests)
      .set({
        status: 'rejected',
        approverId,
        rejectedAt: new Date(),
        rejectionReason: reason,
        updatedAt: new Date(),
      })
      .where(and(eq(approvalRequests.id, id), eq(approvalRequests.tenantId, tenantId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Request not found' });

    // If rejecting a work order, revert to draft
    if (updated.requestType === 'work_order') {
      await db.update(workOrders)
        .set({ status: 'draft', updatedAt: new Date() })
        .where(eq(workOrders.id, updated.requestId));
    }

    logger.info('Approval request rejected', { requestId: id, approverId, reason });
    res.json(updated);
  } catch (error) { next(error); }
});

// GET /api/approvals/stats - Dashboard stats
router.get('/stats', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;

    const pending = await db.select({ count: count() })
      .from(approvalRequests)
      .where(and(eq(approvalRequests.tenantId, tenantId), eq(approvalRequests.status, 'pending')));

    const approvedToday = await db.select({ count: count() })
      .from(approvalRequests)
      .where(and(
        eq(approvalRequests.tenantId, tenantId),
        eq(approvalRequests.status, 'approved'),
        sql`${approvalRequests.approvedAt} >= NOW() - INTERVAL '24 hours'`
      ));

    const avgResponseTime = await db.select({
      avg: sql<number>`EXTRACT(EPOCH FROM AVG(${approvalRequests.approvedAt} - ${approvalRequests.createdAt})) / 3600`
    }).from(approvalRequests)
      .where(and(eq(approvalRequests.tenantId, tenantId), eq(approvalRequests.status, 'approved')));

    res.json({
      pending: pending[0]?.count || 0,
      approvedToday: approvedToday[0]?.count || 0,
      avgResponseHours: Math.round((avgResponseTime[0]?.avg || 0) * 10) / 10,
    });
  } catch (error) { next(error); }
});

export { router as approvalsRouter };
