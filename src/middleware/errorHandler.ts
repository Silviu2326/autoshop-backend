import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';

export const errorHandler = (
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  logger.error('Unhandled error', {
    error: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
  });

  // Don't leak error details in production
  const isDev = process.env.NODE_ENV === 'development';
  
  if (err.name === 'ZodError') {
    return res.status(400).json({
      error: 'Validation error',
      details: isDev ? err.message : undefined,
    });
  }

  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return res.status(401).json({
      error: 'Invalid or expired token',
    });
  }

  res.status(500).json({
    error: 'Internal server error',
    message: isDev ? err.message : undefined,
  });
};
