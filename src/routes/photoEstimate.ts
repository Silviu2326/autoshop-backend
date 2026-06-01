import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { photoEstimates } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { authenticate, AuthRequest } from '../middleware/auth';
import { analyzePhotos, generateEstimate, approveEstimate, getEstimate } from '../services/photoEstimate';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { logger } from '../utils/logger';

const router = Router();
router.use(authenticate);

const uploadDir = '/tmp/autoshop-uploads';
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`;
    cb(null, unique);
  },
});

const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

// POST /api/photo-estimate/analyze
router.post('/analyze', upload.array('photos', 6), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const schema = z.object({
      customerId: z.string().uuid(),
      vehicleId: z.string().uuid().optional(),
    });
    const { customerId, vehicleId } = schema.parse(req.body);

    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      return res.status(400).json({ error: 'No photos uploaded' });
    }

    const photoPaths = files.map((f) => f.path);
    const result = await analyzePhotos(tenantId, customerId, vehicleId, photoPaths);

    res.json(result);
  } catch (error) {
    next(error);
  }
});

// POST /api/photo-estimate/generate
router.post('/generate', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const schema = z.object({ estimateId: z.string().uuid() });
    const { estimateId } = schema.parse(req.body);

    const result = await generateEstimate(estimateId, tenantId);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// GET /api/photo-estimate/:id
router.get('/:id', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const estimate = await getEstimate(id, tenantId);
    if (!estimate) return res.status(404).json({ error: 'Estimate not found' });
    res.json(estimate);
  } catch (error) {
    next(error);
  }
});

// POST /api/photo-estimate/:id/approve
router.post('/:id/approve', async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { id } = req.params;

    const updated = await approveEstimate(id, tenantId);
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

export { router as photoEstimateRouter };
