import { Router, RequestHandler } from 'express';
import {
  getBookmarks,
  addBookmark,
  removeBookmark,
  getFavourites,
  toggleFavourite,
  upsertProgress,
  getContinueReading,
  ingestReadingEvents,
  getReadingAnalytics,
  getMyProfile,
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getStreak,
  getBadges,
  getSubscription
} from '../controllers/readerControllers';
import { requireAuth } from '../middleware/requireAuth';
import { validate } from '../middleware/validate';
import { writeLimiter } from '../middleware/rateLimiters';
import { batchReadingEventsSchema } from '../validation/readingEvent.schemas';

const router = Router();

// All reader routes require authentication
router.use(requireAuth as RequestHandler);

// ─── Profile ──────────────────────────────────────────────────────────────────
router.get('/me/profile', getMyProfile as RequestHandler);

// ─── Bookmarks ────────────────────────────────────────────────────────────────
router.get('/me/bookmarks', getBookmarks as RequestHandler);
router.post('/books/:bookId/bookmarks', addBookmark as RequestHandler);
router.delete('/books/:bookId/bookmarks', removeBookmark as RequestHandler);

// ─── Favourites ───────────────────────────────────────────────────────────────
router.get('/me/favourites', getFavourites as RequestHandler);
router.put('/books/:bookId/favourite', toggleFavourite as RequestHandler);

// ─── Reading progress ─────────────────────────────────────────────────────────
router.put('/books/:bookId/progress', upsertProgress as RequestHandler);
router.get('/me/progress', getContinueReading as RequestHandler);

// ─── Reading events & analytics ───────────────────────────────────────────────
router.post(
  '/reading-events',
  writeLimiter,
  validate(batchReadingEventsSchema),
  ingestReadingEvents as RequestHandler
);
router.get('/me/reading-analytics', getReadingAnalytics as RequestHandler);

// ─── Notifications ────────────────────────────────────────────────────────────
router.get('/me/notifications', getNotifications as RequestHandler);
router.patch('/me/notifications/:id/read', markNotificationRead as RequestHandler);
router.post('/me/notifications/read-all', markAllNotificationsRead as RequestHandler);

// ─── Streak ───────────────────────────────────────────────────────────────────
router.get('/me/streak', getStreak as RequestHandler);

// ─── Badges ───────────────────────────────────────────────────────────────────
router.get('/me/badges', getBadges as RequestHandler);

// ─── Subscription ─────────────────────────────────────────────────────────────
router.get('/me/subscription', getSubscription as RequestHandler);

export default router;
