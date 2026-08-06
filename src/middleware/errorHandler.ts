import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/apiError';

/**
 * Global Express error handler.
 * Catches everything forwarded via next(err) and returns a consistent
 * { message, code, details } JSON response.
 */
export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = res.locals.requestId as string | undefined;

  // Known operational errors
  if (err instanceof ApiError) {
    res.status(err.statusCode).json({
      message: err.message,
      code: err.code,
      ...(err.details && { details: err.details }),
      ...(requestId && { requestId })
    });
    return;
  }

  // Mongoose duplicate key error (E11000)
  if ((err as NodeJS.ErrnoException).name === 'MongoServerError' && (err as { code?: number }).code === 11000) {
    const keyValue = (err as { keyValue?: Record<string, unknown> }).keyValue ?? {};
    const field = Object.keys(keyValue)[0] ?? 'field';
    res.status(409).json({
      message: `${field} already in use`,
      code: `${field.toUpperCase()}_TAKEN`,
      ...(requestId && { requestId })
    });
    return;
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const details: Record<string, string> = {};
    const ve = err as unknown as { errors: Record<string, { message: string }> };
    Object.keys(ve.errors).forEach((key) => {
      details[key] = ve.errors[key].message;
    });
    res.status(422).json({
      message: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details,
      ...(requestId && { requestId })
    });
    return;
  }

  // Mongoose CastError (invalid ObjectId)
  if (err.name === 'CastError') {
    res.status(400).json({
      message: 'Invalid ID format',
      code: 'INVALID_ID',
      ...(requestId && { requestId })
    });
    return;
  }

  // Unknown / unexpected errors — log but don't leak internals
  console.error('[ERROR]', {
    requestId,
    message: err.message,
    stack: err.stack
  });

  res.status(500).json({
    message: 'Unexpected server error',
    code: 'SERVER_ERROR',
    ...(requestId && { requestId })
  });
}
