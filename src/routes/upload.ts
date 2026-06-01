import { Router } from 'express';
import express from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { db } from '../db';
import { workOrderPhotos, inspectionPhotos } from '../db/schema';
import { logger } from '../utils/logger';
import multer from 'multer';
import path from 'path';
import fs from 'fs';

const router = Router();
router.use(authenticate);

// Ensure uploads directory exists
const uploadsDir = process.env.UPLOADS_DIR || './uploads';
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten imágenes'));
    }
  },
});

// Serve uploaded files statically
router.use('/files', express.static(uploadsDir));

// POST /api/upload/work-order/:workOrderId
router.post('/work-order/:workOrderId', upload.single('photo'), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { workOrderId } = req.params;

    if (!req.file) {
      return res.status(400).json({ error: 'No se subió ninguna imagen' });
    }

    const photoUrl = `${process.env.API_BASE_URL || ''}/api/upload/files/${req.file.filename}`;

    const [photo] = await db.insert(workOrderPhotos).values({
      tenantId,
      workOrderId,
      photoUrl,
      caption: req.body.notes || null,
    }).returning();

    logger.info(`Work order photo uploaded`, { workOrderId, photoId: photo.id });
    res.status(201).json({ ...photo, url: photoUrl });
  } catch (error) {
    next(error);
  }
});

// POST /api/upload/inspection/:inspectionId
router.post('/inspection/:inspectionId', upload.single('photo'), async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const { inspectionId } = req.params;

    if (!req.file) {
      return res.status(400).json({ error: 'No se subió ninguna imagen' });
    }

    const photoUrl = `${process.env.API_BASE_URL || ''}/api/upload/files/${req.file.filename}`;

    const [photo] = await db.insert(inspectionPhotos).values({
      tenantId,
      inspectionId,
      photoUrl,
      area: req.body.area || null,
      notes: req.body.notes || null,
    }).returning();

    logger.info(`Inspection photo uploaded`, { inspectionId, photoId: photo.id });
    res.status(201).json({ ...photo, url: photoUrl });
  } catch (error) {
    next(error);
  }
});

export { router as uploadRouter };
