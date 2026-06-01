import { Router } from 'express';
import { z } from 'zod';
import { authenticate, AuthRequest } from '../middleware/auth';
import {
  diagnoseIssue,
  generateWorkOrderDescription,
  recommendMaintenance,
  generateCustomerResponse,
  chatWithCopilot,
  getConversationHistory,
} from '../services/aiCopilot';
import { logger } from '../utils/logger';

const router = Router();
router.use(authenticate);

const chatSchema = z.object({
  message: z.string().min(1),
});

const diagnoseSchema = z.object({
  description: z.string().min(1),
  vehicleId: z.string().uuid(),
});

const generateDescriptionSchema = z.object({
  vehicleId: z.string().uuid(),
  customerNotes: z.string().min(1),
});

const recommendSchema = z.object({
  vehicleId: z.string().uuid(),
});

const customerResponseSchema = z.object({
  workOrderId: z.string().uuid(),
  tone: z.enum(['professional', 'friendly', 'urgent']).default('professional'),
});

// POST /api/ai-copilot/chat
router.post('/chat', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { message } = chatSchema.parse(req.body);

    const result = await chatWithCopilot(message, tenantId, userId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// POST /api/ai-copilot/diagnose
router.post('/diagnose', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { description, vehicleId } = diagnoseSchema.parse(req.body);

    const result = await diagnoseIssue(description, vehicleId, tenantId, userId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// POST /api/ai-copilot/generate-description
router.post('/generate-description', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { vehicleId, customerNotes } = generateDescriptionSchema.parse(req.body);

    const result = await generateWorkOrderDescription(vehicleId, customerNotes, tenantId, userId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// POST /api/ai-copilot/recommend-maintenance
router.post('/recommend-maintenance', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { vehicleId } = recommendSchema.parse(req.body);

    const result = await recommendMaintenance(vehicleId, tenantId, userId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// POST /api/ai-copilot/generate-response
router.post('/generate-response', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const { workOrderId, tone } = customerResponseSchema.parse(req.body);

    const result = await generateCustomerResponse(workOrderId, tone, tenantId, userId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// GET /api/ai-copilot/history
router.get('/history', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const userId = req.user!.id;
    const limit = parseInt(req.query.limit as string) || 50;

    const history = await getConversationHistory(userId, tenantId, limit);
    res.json({ history });
  } catch (error) {
    next(error);
  }
});

export { router as aiCopilotRouter };
