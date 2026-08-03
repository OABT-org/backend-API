/**
 * Standardised API error.
 * All controllers throw this; the global error handler serialises it.
 */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, string>;

  constructor(
    statusCode: number,
    message: string,
    code: string,
    details?: Record<string, string>
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    // Maintain proper prototype chain
    Object.setPrototypeOf(this, new.target.prototype);
  }

  // ─── Factory helpers ────────────────────────────────────────────────────────

  static badRequest(message: string, code = 'BAD_REQUEST', details?: Record<string, string>) {
    return new ApiError(400, message, code, details);
  }

  static unauthenticated(message = 'Unauthenticated') {
    return new ApiError(401, message, 'UNAUTHENTICATED');
  }

  static forbidden(message = 'Forbidden') {
    return new ApiError(403, message, 'FORBIDDEN');
  }

  static notFound(message = 'Resource not found') {
    return new ApiError(404, message, 'NOT_FOUND');
  }

  static conflict(message: string, code = 'CONFLICT') {
    return new ApiError(409, message, code);
  }

  static unprocessable(message: string, code = 'UNPROCESSABLE', details?: Record<string, string>) {
    return new ApiError(422, message, code, details);
  }

  static internal(message = 'Unexpected server error') {
    return new ApiError(500, message, 'SERVER_ERROR');
  }
}
