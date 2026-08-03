import { Request, Response, NextFunction } from 'express';
import { ZodSchema } from 'zod';

/**
 * Zod validation middleware factory.
 *
 * Pass any Zod schema that validates { body?, query?, params? }.
 * On failure it returns a structured 400 with per-field details.
 */
export const validate =
  (schema: ZodSchema) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse({
      body: req.body,
      query: req.query,
      params: req.params
    });

    if (!result.success) {
      const details: Record<string, string> = {};
      result.error.issues.forEach((e) => {
        // Drop the leading 'body.' / 'query.' / 'params.' prefix for cleaner output
        const key = e.path.slice(1).join('.');
        details[key || e.path.join('.')] = e.message;
      });

      res.status(400).json({
        message: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details
      });
      return;
    }

    // Attach parsed & coerced values back to req so controllers use clean data
    const parsed = result.data as { body?: unknown; query?: unknown; params?: unknown };
    if (parsed.body !== undefined) req.body = parsed.body;
    if (parsed.query !== undefined) {
      // Express query object is read-only so we attach to a custom property
      (req as Request & { parsedQuery: unknown }).parsedQuery = parsed.query;
    }

    next();
  };
