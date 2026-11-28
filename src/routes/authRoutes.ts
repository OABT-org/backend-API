import { Router, RequestHandler } from 'express';
import {
  register,
  login,
  socialAuth,
  getProfile,
  updateProfile,
  deleteProfile,
  getPublicProfile,
  updateConsent
} from '../controllers/authControllers';
import { validate } from '../middleware/validate';
import { requireAuth } from '../middleware/requireAuth';
import { authLimiter } from '../middleware/rateLimiters';
import {
  registerSchema,
  loginSchema,
  socialAuthSchema,
  updateProfileSchema,
  consentSchema
} from '../validation/auth.schemas';

const router = Router();

// ─── Public ──────────────────────────────────────────────────────────────────
router.post(
  '/auth/register',
  authLimiter,
  validate(registerSchema),
  register as RequestHandler
);

router.post(
  '/auth/login',
  authLimiter,
  validate(loginSchema),
  login as RequestHandler
);

router.post(
  '/auth/social',
  authLimiter,
  validate(socialAuthSchema),
  socialAuth as RequestHandler
);

router.get(
  '/users/:username',
  getPublicProfile as RequestHandler
);

// ─── Authenticated ────────────────────────────────────────────────────────────
router.get(
  '/auth/profile',
  requireAuth as RequestHandler,
  getProfile as RequestHandler
);

router.patch(
  '/auth/profile',
  requireAuth as RequestHandler,
  validate(updateProfileSchema),
  updateProfile as RequestHandler
);

router.patch(
  '/auth/consent',
  requireAuth as RequestHandler,
  validate(consentSchema),
  updateConsent as RequestHandler
);

router.delete(
  '/auth/profile',
  requireAuth as RequestHandler,
  deleteProfile as RequestHandler
);

export default router;
