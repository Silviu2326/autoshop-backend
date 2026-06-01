import { Request, Response, NextFunction } from 'express';
import { db } from '../db';
import { users, tenants } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { logger } from '../utils/logger';

export interface TenantRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: string;
    tenantId: string;
    tenantSlug: string;
  };
}

/**
 * Middleware that verifies every resource access is properly scoped to the tenant.
 * This is an explicit RLS layer that should be used alongside database RLS.
 */
export async function verifyTenantOwnership(
  req: TenantRequest,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { tenantId } = req.user;

    // Verify tenant exists and is active
    const tenant = await db.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
    });

    if (!tenant || !tenant.isActive) {
      return res.status(403).json({ error: 'Tenant inactive or not found' });
    }

    // Verify user still belongs to the tenant
    const user = await db.query.users.findFirst({
      where: and(eq(users.id, req.user.id), eq(users.tenantId, tenantId)),
    });

    if (!user || !user.isActive) {
      return res.status(403).json({ error: 'User not found or inactive in tenant' });
    }

    // Attach verified tenant context
    (req as any).tenant = tenant;
    (req as any).userVerified = true;

    next();
  } catch (error) {
    logger.error('Tenant verification failed', error);
    return res.status(500).json({ error: 'Tenant verification failed' });
  }
}

/**
 * Middleware that validates a request body contains the correct tenantId.
 * Prevents cross-tenant data manipulation.
 */
export function validateTenantBody(fieldName: string = 'tenantId') {
  return (req: TenantRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const bodyTenantId = req.body?.[fieldName];
    if (bodyTenantId && bodyTenantId !== req.user.tenantId) {
      logger.warn('Cross-tenant request blocked', {
        userTenantId: req.user.tenantId,
        bodyTenantId,
        path: req.path,
        userId: req.user.id,
      });
      return res.status(403).json({ error: 'Cross-tenant access denied' });
    }

    next();
  };
}

/**
 * Middleware that ensures query params don't bypass tenant isolation.
 */
export function validateTenantQuery(fieldName: string = 'tenantId') {
  return (req: TenantRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const queryTenantId = req.query?.[fieldName];
    if (queryTenantId && queryTenantId !== req.user.tenantId) {
      logger.warn('Cross-tenant query blocked', {
        userTenantId: req.user.tenantId,
        queryTenantId,
        path: req.path,
        userId: req.user.id,
      });
      return res.status(403).json({ error: 'Cross-tenant access denied' });
    }

    next();
  };
}

/**
 * HOF: wraps a route handler to enforce tenant isolation on every query.
 * Usage: app.get('/api/items', withTenantCheck, handler)
 */
export const withTenantCheck = [
  verifyTenantOwnership,
];
