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
  getSubscription,
  getBookProgress,
  getReadingMinutes
} from '../controllers/readerControllers';
import { getEpubDownloadUrl } from '../controllers/epubControllers';
import { upsertProgressSchema } from '../validation/progress.schemas';
import { requireAuth } from '../middleware/requireAuth';
import { validate } from '../middleware/validate';
import { writeLimiter } from '../middleware/rateLimiters';
import { readingEventsV1Schema, readingEventsV2Schema } from '../validation/readingEvent.schemas';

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
router.put('/books/:bookId/progress', validate(upsertProgressSchema), upsertProgress as RequestHandler);
router.get('/books/:bookId/progress', getBookProgress as RequestHandler);

// ─── EPUB download (F10) ──────────────────────────────────────────────────────
router.get('/books/:bookId/epub', getEpubDownloadUrl as RequestHandler);
router.get('/me/progress', getContinueReading as RequestHandler);

// ─── Reading events & analytics ───────────────────────────────────────────────
router.post(
  '/reading-events',
  writeLimiter,
  // v2 when the body says schemaVersion: 2, otherwise the original v1 contract
  ((req, res, next) =>
    (req.body?.schemaVersion === 2
      ? validate(readingEventsV2Schema)
      : validate(readingEventsV1Schema))(req, res, next)) as RequestHandler,
  ingestReadingEvents as RequestHandler
);
router.get('/me/reading-analytics', getReadingAnalytics as RequestHandler);
router.get('/me/reading-minutes', getReadingMinutes as RequestHandler);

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
