import { Request, Response, NextFunction } from 'express';
import { ZodSchema } from 'zod';

/**
 * Zod validation middleware factory.
 *
 * Validates { body, query, params } and writes coerced values back to:
 *   - req.body      (always, if schema includes a body shape)
 *   - req.query     (overwritten with coerced values so ALL controllers benefit)
 *   - req.params    (overwritten with coerced values)
 *
 * On failure returns 400 with per-field details.
 */
export const validate =
  (schema: ZodSchema) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse({
      body:   req.body,
      query:  req.query,
      params: req.params
    });

    if (!result.success) {
      const details: Record<string, string> = {};
      result.error.issues.forEach((e) => {
        // Drop the leading 'body.' / 'query.' / 'params.' prefix
        const key = e.path.slice(1).join('.');
        details[key || e.path.join('.')] = e.message;
      });

      res.status(400).json({
        message: 'Validation failed',
        code:    'VALIDATION_ERROR',
        details
      });
      return;
    }

    const parsed = result.data as { body?: unknown; query?: unknown; params?: unknown };

    // Overwrite req.body with sanitised/coerced values
    if (parsed.body !== undefined) {
      req.body = parsed.body;
    }

    // Overwrite req.query — cast to Record to bypass readonly
    if (parsed.query !== undefined) {
      const coercedQuery = parsed.query as Record<string, unknown>;
      const target = req.query as Record<string, unknown>;
      // Clear existing keys then assign coerced values
      Object.keys(target).forEach((k) => delete target[k]);
      Object.assign(target, coercedQuery);
    }

    // Overwrite req.params with coerced values
    if (parsed.params !== undefined) {
      Object.assign(req.params, parsed.params as Record<string, unknown>);
    }

    next();
  };
