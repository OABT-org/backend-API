import { Response, NextFunction } from 'express';
import { AuthedRequest } from './requireAuth';

type Role = 'reader' | 'writer' | 'admin';

/**
 * Role-based access control middleware.
 * Must be used AFTER requireAuth so req.currentUser is available.
 *
 * @example
 * router.post('/writer/books', requireAuth, requireRole('writer', 'admin'), handler)
 */
export const requireRole =
  (...roles: Role[]) =>
  (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.currentUser) {
      res.status(401).json({ message: 'Unauthenticated', code: 'UNAUTHENTICATED' });
      return;
    }

    if (!roles.includes(req.currentUser.role as Role)) {
      res.status(403).json({
        message: `Access restricted to: ${roles.join(', ')}`,
        code: 'FORBIDDEN'
      });
      return;
    }

    next();
  };
