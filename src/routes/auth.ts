import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { db } from '../db';
import { users, tenants } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { logger } from '../utils/logger';
import { authenticate, requireTenant, AuthRequest } from '../middleware/auth';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  tenantSlug: z.string().min(1),
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  tenantName: z.string().min(1),
  tenantSlug: z.string().min(3).regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
});

const refreshSchema = z.object({
  refreshToken: z.string(),
});

function generateTokens(payload: any) {
  const token = jwt.sign(payload, process.env.JWT_SECRET || 'dev-secret', { expiresIn: '1h' });
  const refreshToken = jwt.sign(payload, process.env.JWT_SECRET || 'dev-secret', { expiresIn: '7d' });
  return { token, refreshToken };
}

// POST /api/auth/register - Create tenant + owner
router.post('/register', async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    
    // Check if tenant slug exists
    const existingTenant = await db.query.tenants.findFirst({
      where: eq(tenants.slug, data.tenantSlug),
    });
    
    if (existingTenant) {
      return res.status(409).json({ error: 'Tenant slug already exists' });
    }

    // Create tenant
    const [tenant] = await db.insert(tenants).values({
      name: data.tenantName,
      slug: data.tenantSlug,
    }).returning();

    // Hash password
    const hashedPassword = await bcrypt.hash(data.password, 12);

    // Create owner user
    const [user] = await db.insert(users).values({
      tenantId: tenant.id,
      email: data.email,
      password: hashedPassword,
      firstName: data.firstName,
      lastName: data.lastName,
      role: 'owner',
    }).returning();

    // Generate JWTs
    const { token, refreshToken } = generateTokens(
      { userId: user.id, email: user.email, role: user.role, tenantId: tenant.id }
    );

    logger.info('New tenant registered', { tenantId: tenant.id, userId: user.id });

    res.status(201).json({
      token,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
      },
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    
    // Find tenant
    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.slug, data.tenantSlug),
    });
    
    if (!tenant) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Find user
    const user = await db.query.users.findFirst({
      where: and(
        eq(users.email, data.email),
        eq(users.tenantId, tenant.id)
      ),
    });

    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Verify password
    const isValid = await bcrypt.compare(data.password, user.password);
    if (!isValid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Update last login
    await db.update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, user.id));

    // Generate JWTs
    const { token, refreshToken } = generateTokens(
      { userId: user.id, email: user.email, role: user.role, tenantId: tenant.id }
    );

    res.json({
      token,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
      },
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/auth/mechanics - Get users with mechanic role
router.get('/mechanics', authenticate, async (req: AuthRequest, res, next) => {
  try {
    const tenantId = req.user!.tenantId;
    const mechanicList = await db.select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      role: users.role,
    })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.role, 'mechanic')));
    
    res.json({ mechanics: mechanicList });
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/refresh - Refresh access token
router.post('/refresh', async (req, res, next) => {
  try {
    const data = refreshSchema.parse(req.body);
    const decoded = jwt.verify(data.refreshToken, process.env.JWT_SECRET || 'dev-secret') as any;
    const { token, refreshToken } = generateTokens({
      userId: decoded.userId,
      email: decoded.email,
      role: decoded.role,
      tenantId: decoded.tenantId,
    });
    res.json({ token, refreshToken });
  } catch (error) {
    res.status(401).json({ error: 'Invalid or expired refresh token' });
  }
});

export { router as authRouter };
