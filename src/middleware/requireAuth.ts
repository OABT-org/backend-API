import { Request, Response, NextFunction } from 'express';
import { clerkClient } from '@clerk/clerk-sdk-node';
import User, { UserDocument } from '../models/User';
import { DEV_TESTING } from '../config';

export type AuthedRequest = Request & {
  currentUser: UserDocument;
  clerkUserId?: string;
};

/**
 * DEV_TESTING bypass: only active when NODE_ENV !== 'production' AND DEV_TESTING=true.
 * The config module throws at startup if DEV_TESTING=true in production.
 */
const IS_DEV_MODE = DEV_TESTING;

/**
 * Extracts and verifies the Clerk userId from the request.
 * - Dev mode: reads x-dev-user-id header directly
 * - Production: verifies Bearer token with Clerk SDK
 */
async function extractClerkUserId(req: Request): Promise<string | null> {
  if (IS_DEV_MODE) {
    return (req.headers['x-dev-user-id'] as string) ?? null;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;

  const token = authHeader.slice(7);
  try {
    const payload = await clerkClient.verifyToken(token);
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

async function resolveUser(id: string): Promise<UserDocument | null> {
  // In dev mode x-dev-user-id can be either the MongoDB _id or clerkUserId
  const mongoose = await import('mongoose');
  if (mongoose.default.isValidObjectId(id)) {
    return User.findOne({ _id: id, status: { $ne: 'deleted' } });
  }
  return User.findOne({ clerkUserId: id, status: { $ne: 'deleted' } });
}

/**
 * Requires a verified user. Returns 401 if unauthenticated, 403 if suspended.
 */
export const requireAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const clerkUserId = await extractClerkUserId(req);

  if (!clerkUserId) {
    res.status(401).json({ message: 'Unauthenticated', code: 'UNAUTHENTICATED' });
    return;
  }

  try {
    const user = await resolveUser(clerkUserId);
    if (!user) {
      res.status(401).json({ message: 'User not found', code: 'USER_NOT_FOUND' });
      return;
    }
    if (user.status === 'suspended') {
      res.status(403).json({ message: 'Account suspended', code: 'ACCOUNT_SUSPENDED' });
      return;
    }

    (req as AuthedRequest).currentUser = user;
    (req as AuthedRequest).clerkUserId = clerkUserId;
    next();
  } catch (err) {
    next(err);
  }
};

/**
 * Optional auth — attaches currentUser if token is valid, does NOT block if missing.
 */
export const optionalAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const clerkUserId = await extractClerkUserId(req);
  if (!clerkUserId) { next(); return; }

  try {
    const user = await resolveUser(clerkUserId);
    if (user && user.status === 'active') {
      (req as AuthedRequest).currentUser = user;
      (req as AuthedRequest).clerkUserId = clerkUserId;
    }
  } catch { /* non-fatal */ }
  next();
};
