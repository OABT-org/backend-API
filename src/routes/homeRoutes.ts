import { Router, RequestHandler } from 'express';
import { getHome } from '../controllers/homeControllers';
import { optionalAuth } from '../middleware/requireAuth';

const router = Router();

/**
 * GET /home
 * Public — returns extra personalised data when authenticated.
 */
router.get('/', optionalAuth as RequestHandler, getHome as RequestHandler);

export default router;
