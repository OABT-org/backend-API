import { Router, RequestHandler } from 'express';
import {
  getDashboard,
  getUsers,
  getUserDetail,
  updateUserStatus,
  getAdminBooks,
  moderateBook,
  getReports,
  moderateReport,
  getAdminAnalytics,
  getAuditLogs
} from '../controllers/adminControllers';
import { requireAuth } from '../middleware/requireAuth';
import { requireRole } from '../middleware/requireRole';
import { adminLimiter } from '../middleware/rateLimiters';

const router = Router();

// All admin routes require auth + admin role, with tighter rate limit
router.use(requireAuth as RequestHandler);
router.use(requireRole('admin') as unknown as RequestHandler);
router.use(adminLimiter);

// ─── Dashboard ────────────────────────────────────────────────────────────────
router.get('/dashboard', getDashboard as RequestHandler);

// ─── Users ────────────────────────────────────────────────────────────────────
router.get('/users', getUsers as RequestHandler);
router.get('/users/:id', getUserDetail as RequestHandler);
router.patch('/users/:id/status', updateUserStatus as RequestHandler);

// ─── Books ────────────────────────────────────────────────────────────────────
router.get('/books', getAdminBooks as RequestHandler);
router.patch('/books/:id/status', moderateBook as RequestHandler);

// ─── Reports ──────────────────────────────────────────────────────────────────
router.get('/reports', getReports as RequestHandler);
router.patch('/reports/:id', moderateReport as RequestHandler);

// ─── Analytics & Audit ────────────────────────────────────────────────────────
router.get('/analytics', getAdminAnalytics as RequestHandler);
router.get('/audit-logs', getAuditLogs as RequestHandler);

export default router;
