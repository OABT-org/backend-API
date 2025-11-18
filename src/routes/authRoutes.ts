import { Router, RequestHandler } from 'express';
import { ClerkExpressRequireAuth } from '@clerk/clerk-sdk-node';
import { register, getProfile, upsertProfile } from '../controllers/authControllers';

const router = Router();

const clerkRequireAuth = () => ClerkExpressRequireAuth() as unknown as RequestHandler;

router.post('/auth/register', register as RequestHandler);
router.get('/auth/profile', clerkRequireAuth(), getProfile as unknown as RequestHandler);
router.put('/auth/profile', clerkRequireAuth(), upsertProfile as unknown as RequestHandler);

export default router;