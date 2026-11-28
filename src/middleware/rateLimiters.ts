import rateLimit from 'express-rate-limit';

/** Limits are disabled only under the Jest test runner (NODE_ENV=test). */
const skipInTests = () => process.env.NODE_ENV === 'test';

const json429 = (_req: unknown, res: { status: (n: number) => { json: (b: object) => void } }) => {
  res.status(429).json({
    message: 'Too many requests, please try again later.',
    code: 'RATE_LIMITED'
  });
};

/** Default: 200 requests per 15 minutes — applied globally in index.ts */
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  handler: json429,
  skip: skipInTests
});

/** Strict: 10 attempts per 15 minutes — applied to register + login */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: json429,
  skip: skipInTests
});

/** Moderate: 30 per 15 minutes — reviews, reading events, reports */
export const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: json429,
  skip: skipInTests
});

/** Admin mutations: 60 per 15 minutes */
export const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: json429,
  skip: skipInTests
});
