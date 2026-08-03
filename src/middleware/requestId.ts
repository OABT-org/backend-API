import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';

/**
 * Assigns a unique request ID to every request.
 * - Stored in res.locals.requestId for use in controllers and error handler
 * - Set as X-Request-ID response header for client correlation
 * - Accepts an incoming X-Request-ID from a trusted upstream proxy but never
 *   trusts raw client input (only used for tracing, not for auth)
 */
export const requestId = (req: Request, res: Response, next: NextFunction): void => {
  // Generate a fresh UUID — do not reflect untrusted client input as the ID
  const id = randomUUID();
  res.locals.requestId = id;
  res.setHeader('X-Request-ID', id);
  next();
};
