import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { mechanicSkills, mechanicTimeLogs, mechanicAchievements, workOrders, workOrderItems, users } from '../db/schema';
import { eq, and, desc, sql, count, avg, sum } from 'drizzle-orm';
import { authenticate, AuthRequest, requireRole } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = Router();
router.use(authenticate);

// ========== SKILLS ==========

const createSkillSchema = z.object({
  userId: z.string().uuid(),
  skillName: z.string().min(1).max(100),
  level: z.enum(['beginner', 'intermediate', 'advanced', 'expert', 'master']).default('intermediate'),
  certificationNumber: z.string().optional(),
  certifiedBy: z.string().optional(),
  certifiedAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
  notes: z.string().optional(),
});

// GET /api/mechanics/skills
router.get('/skills', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { userId } = req.query;

    let conditions = [eq(mechanicSkills.tenantId, tenantId)];
    if (userId) conditions.push(eq(mechanicSkills.userId, userId as string));

    const skills = await db.query.mechanicSkills.findMany({
      where: and(...conditions),
      with: { user: { columns: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: [desc(mechanicSkills.level), desc(mechanicSkills.createdAt)],
    });

    res.json({ data: skills });
  } catch (error) { next(error); }
});

// POST /api/mechanics/skills
router.post('/skills', requireRole('admin', 'owner', 'service_advisor'), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const data = createSkillSchema.parse(req.body);

    const [skill] = await db.insert(mechanicSkills).values({
      tenantId,
      userId: data.userId,
      skillName: data.skillName,
      level: data.level,
      certificationNumber: data.certificationNumber,
      certifiedBy: data.certifiedBy,
      certifiedAt: data.certifiedAt ? new Date(data.certifiedAt) : undefined,
      expiresAt: data.expiresAt ? new Date(data.expiresAt) : undefined,
      notes: data.notes,
    }).returning();

    logger.info('Mechanic skill added', { skillId: skill.id, userId: data.userId, tenantId });
    res.status(201).json(skill);
  } catch (error) { next(error); }
});

// PATCH /api/mechanics/skills/:id/verify
router.patch('/skills/:id/verify', requireRole('admin', 'owner', 'service_advisor'), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const [updated] = await db.update(mechanicSkills)
      .set({ isVerified: true, updatedAt: new Date() })
      .where(and(eq(mechanicSkills.id, id), eq(mechanicSkills.tenantId, tenantId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Skill not found' });
    res.json(updated);
  } catch (error) { next(error); }
});

// DELETE /api/mechanics/skills/:id
router.delete('/skills/:id', requireRole('admin', 'owner'), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    await db.delete(mechanicSkills)
      .where(and(eq(mechanicSkills.id, id), eq(mechanicSkills.tenantId, tenantId)));

    res.json({ success: true });
  } catch (error) { next(error); }
});

// ========== TIME LOGS ==========

// GET /api/mechanics/time-logs
router.get('/time-logs', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { workOrderId, scope = 'my' } = req.query;

    // Mechanics can only see their own logs; admins can see all
    let conditions = [eq(mechanicTimeLogs.tenantId, tenantId)];
    if (scope !== 'all' && !['admin', 'owner'].includes(req.user!.role)) {
      conditions.push(eq(mechanicTimeLogs.userId, userId));
    } else if (scope === 'all' && ['admin', 'owner', 'service_advisor'].includes(req.user!.role)) {
      // all
    } else {
      conditions.push(eq(mechanicTimeLogs.userId, userId));
    }
    if (workOrderId) conditions.push(eq(mechanicTimeLogs.workOrderId, workOrderId as string));

    const logs = await db.query.mechanicTimeLogs.findMany({
      where: and(...conditions),
      with: {
        user: { columns: { id: true, firstName: true, lastName: true } },
        workOrder: { columns: { id: true, woNumber: true, title: true } },
      },
      orderBy: [desc(mechanicTimeLogs.startTime)],
    });

    res.json({ data: logs });
  } catch (error) { next(error); }
});

// POST /api/mechanics/time-logs - Start timer
router.post('/time-logs', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { workOrderId, workOrderItemId, isBillable = true, notes } = req.body;

    // Check if there's an active timer already
    const active = await db.query.mechanicTimeLogs.findFirst({
      where: and(
        eq(mechanicTimeLogs.userId, userId),
        eq(mechanicTimeLogs.tenantId, tenantId),
        sql`${mechanicTimeLogs.endTime} IS NULL`,
        eq(mechanicTimeLogs.isPaused, false)
      ),
    });

    if (active) {
      return res.status(400).json({ error: 'Active timer exists. Stop it first.' });
    }

    const [log] = await db.insert(mechanicTimeLogs).values({
      tenantId,
      userId,
      workOrderId,
      workOrderItemId,
      startTime: new Date(),
      isBillable,
      notes,
    }).returning();

    res.status(201).json(log);
  } catch (error) { next(error); }
});

// PATCH /api/mechanics/time-logs/:id/stop - Stop timer
router.patch('/time-logs/:id/stop', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { id } = req.params;
    const { notes } = req.body;

    const log = await db.query.mechanicTimeLogs.findFirst({
      where: and(eq(mechanicTimeLogs.id, id), eq(mechanicTimeLogs.tenantId, tenantId)),
    });

    if (!log) return res.status(404).json({ error: 'Time log not found' });
    if (log.userId !== userId && !['admin', 'owner'].includes(req.user!.role)) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const endTime = new Date();
    const duration = Math.round((endTime.getTime() - new Date(log.startTime).getTime()) / 60000); // minutes

    const update: any = { endTime, duration, updatedAt: new Date() };
    if (notes) update.notes = log.notes ? `${log.notes}\n${notes}` : notes;

    const [updated] = await db.update(mechanicTimeLogs)
      .set(update)
      .where(eq(mechanicTimeLogs.id, id))
      .returning();

    // Update work order actual labor hours
    if (log.workOrderId && log.isBillable) {
      const hours = duration / 60;
      await db.update(workOrders)
        .set({
          actualLaborHours: sql`COALESCE(${workOrders.actualLaborHours}::decimal, 0) + ${hours}`,
          updatedAt: new Date(),
        })
        .where(eq(workOrders.id, log.workOrderId));
    }

    res.json(updated);
  } catch (error) { next(error); }
});

// PATCH /api/mechanics/time-logs/:id/pause - Pause timer
router.patch('/time-logs/:id/pause', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;
    const { reason } = req.body;

    const [updated] = await db.update(mechanicTimeLogs)
      .set({ isPaused: true, pauseReason: reason, updatedAt: new Date() })
      .where(and(eq(mechanicTimeLogs.id, id), eq(mechanicTimeLogs.tenantId, tenantId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Time log not found' });
    res.json(updated);
  } catch (error) { next(error); }
});

// PATCH /api/mechanics/time-logs/:id/resume - Resume timer
router.patch('/time-logs/:id/resume', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const [updated] = await db.update(mechanicTimeLogs)
      .set({ isPaused: false, pauseReason: null, updatedAt: new Date() })
      .where(and(eq(mechanicTimeLogs.id, id), eq(mechanicTimeLogs.tenantId, tenantId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Time log not found' });
    res.json(updated);
  } catch (error) { next(error); }
});

// ========== PRODUCTIVITY STATS ==========

// GET /api/mechanics/productivity
router.get('/productivity', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { userId, period = 'week' } = req.query;

    // Default to current user if mechanic
    let targetUserId = userId as string | undefined;
    if (!targetUserId && req.user!.role === 'mechanic') {
      targetUserId = req.user!.id;
    }

    const interval = period === 'today' ? '1 day' : period === 'week' ? '7 days' : period === 'month' ? '30 days' : '7 days';

    // Stats per mechanic
    let conditions = [eq(mechanicTimeLogs.tenantId, tenantId), sql`${mechanicTimeLogs.startTime} >= NOW() - INTERVAL ${interval}`];
    if (targetUserId) conditions.push(eq(mechanicTimeLogs.userId, targetUserId));

    const timeStats = await db.select({
      userId: mechanicTimeLogs.userId,
      totalHours: sql<number>`ROUND(SUM(COALESCE(${mechanicTimeLogs.duration}, 0)) / 60.0, 2)`,
      billableHours: sql<number>`ROUND(SUM(CASE WHEN ${mechanicTimeLogs.isBillable} THEN COALESCE(${mechanicTimeLogs.duration}, 0) ELSE 0 END) / 60.0, 2)`,
      logCount: count(),
    }).from(mechanicTimeLogs)
      .where(and(...conditions))
      .groupBy(mechanicTimeLogs.userId);

    // Jobs completed in period
    let jobConditions = [
      eq(workOrders.tenantId, tenantId),
      eq(workOrders.status, 'completed'),
      sql`${workOrders.completedAt} >= NOW() - INTERVAL ${interval}`,
    ];
    if (targetUserId) jobConditions.push(eq(workOrders.assignedTo, targetUserId));

    const jobStats = await db.select({
      mechanicId: workOrders.assignedTo,
      jobsCompleted: count(),
      avgProfit: sql<number>`ROUND(AVG(${workOrders.profit}::decimal), 2)`,
      totalRevenue: sql<number>`ROUND(SUM(${workOrders.total}::decimal), 2)`,
    }).from(workOrders)
      .where(and(...jobConditions))
      .groupBy(workOrders.assignedTo);

    // Efficiency: estimated vs actual hours for completed jobs
    let effConditions = [eq(workOrders.tenantId, tenantId), sql`${workOrders.completedAt} >= NOW() - INTERVAL ${interval}`];
    if (targetUserId) effConditions.push(eq(workOrders.assignedTo, targetUserId));

    const efficiency = await db.select({
      mechanicId: workOrders.assignedTo,
      avgEstimatedHours: sql<number>`ROUND(AVG(${workOrders.estimatedLaborHours}::decimal), 2)`,
      avgActualHours: sql<number>`ROUND(AVG(${workOrders.actualLaborHours}::decimal), 2)`,
      efficiencyRatio: sql<number>`ROUND(
        CASE WHEN AVG(${workOrders.actualLaborHours}::decimal) > 0 
          THEN AVG(${workOrders.estimatedLaborHours}::decimal) / AVG(${workOrders.actualLaborHours}::decimal) * 100
          ELSE 0
        END, 2)`,
    }).from(workOrders)
      .where(and(...effConditions))
      .groupBy(workOrders.assignedTo);

    // Combine all stats
    const userIds = [...new Set([...timeStats.map(s => s.userId), ...jobStats.map(s => s.mechanicId), ...efficiency.map(s => s.mechanicId)])];

    const usersData = await db.query.users.findMany({
      where: and(eq(users.tenantId, tenantId), sql`${users.id} = ANY(${userIds})`),
      columns: { id: true, firstName: true, lastName: true, email: true },
    });

    const combined = userIds.map(uid => {
      const user = usersData.find(u => u.id === uid);
      const time = timeStats.find(s => s.userId === uid);
      const jobs = jobStats.find(s => s.mechanicId === uid);
      const eff = efficiency.find(s => s.mechanicId === uid);

      return {
        userId: uid,
        name: user ? `${user.firstName} ${user.lastName}` : 'Unknown',
        totalHours: time?.totalHours || 0,
        billableHours: time?.billableHours || 0,
        logCount: time?.logCount || 0,
        jobsCompleted: jobs?.jobsCompleted || 0,
        avgProfit: jobs?.avgProfit || 0,
        totalRevenue: jobs?.totalRevenue || 0,
        avgEstimatedHours: eff?.avgEstimatedHours || 0,
        avgActualHours: eff?.avgActualHours || 0,
        efficiencyRatio: eff?.efficiencyRatio || 0,
      };
    });

    res.json({ data: combined, period });
  } catch (error) { next(error); }
});

// ========== ACHIEVEMENTS ==========

// GET /api/mechanics/achievements
router.get('/achievements', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { scope = 'my' } = req.query;

    let conditions = [eq(mechanicAchievements.tenantId, tenantId)];
    if (scope === 'my' || req.user!.role === 'mechanic') {
      conditions.push(eq(mechanicAchievements.userId, userId));
    }

    const achievements = await db.query.mechanicAchievements.findMany({
      where: and(...conditions),
      orderBy: [desc(mechanicAchievements.createdAt)],
    });

    res.json({ data: achievements });
  } catch (error) { next(error); }
});

// GET /api/mechanics/leaderboard
router.get('/leaderboard', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { period = 'month' } = req.query;

    const leaderboard = await db.select({
      userId: mechanicAchievements.userId,
      totalPoints: sql<number>`SUM(${mechanicAchievements.points})`,
      achievementCount: count(),
    }).from(mechanicAchievements)
      .where(and(
        eq(mechanicAchievements.tenantId, tenantId),
        sql`${mechanicAchievements.period} = ${period}`
      ))
      .groupBy(mechanicAchievements.userId)
      .orderBy(desc(sql`SUM(${mechanicAchievements.points})`))
      .limit(10);

    const userIds = leaderboard.map(l => l.userId);
    const usersData = await db.query.users.findMany({
      where: sql`${users.id} = ANY(${userIds})`,
      columns: { id: true, firstName: true, lastName: true },
    });

    const result = leaderboard.map((l, i) => ({
      rank: i + 1,
      userId: l.userId,
      name: usersData.find(u => u.id === l.userId)?.firstName + ' ' + usersData.find(u => u.id === l.userId)?.lastName || 'Unknown',
      totalPoints: l.totalPoints,
      achievementCount: l.achievementCount,
    }));

    res.json({ data: result });
  } catch (error) { next(error); }
});

export { router as mechanicsRouter };
