import { Router, RequestHandler } from 'express';
import {
  getBooks,
  getFeaturedBooks,
  getRecommendations,
  getBook,
  getGenres,
  getChapters,
  getChapter,
  getReviews,
  createReview,
  updateReview,
  deleteReview
} from '../controllers/bookControllers';
import { validate } from '../middleware/validate';
import { requireAuth, optionalAuth } from '../middleware/requireAuth';
import { writeLimiter } from '../middleware/rateLimiters';
import { bookQuerySchema } from '../validation/book.schemas';
import { createReviewSchema, updateReviewSchema } from '../validation/review.schemas';

const router = Router();

// ─── All static/named routes MUST come before /:bookId ───────────────────────

router.get('/featured', getFeaturedBooks as RequestHandler);
router.get('/genres', getGenres as RequestHandler);  // must be before /:bookId

router.get(
  '/recommendations',
  requireAuth as RequestHandler,
  getRecommendations as RequestHandler
);

// Review routes with literal prefix also before /:bookId
router.patch(
  '/reviews/:reviewId',
  requireAuth as RequestHandler,
  validate(updateReviewSchema),
  updateReview as RequestHandler
);

router.delete(
  '/reviews/:reviewId',
  requireAuth as RequestHandler,
  deleteReview as RequestHandler
);

// ─── Parameterised routes ─────────────────────────────────────────────────────

router.get(
  '/',
  validate(bookQuerySchema),
  optionalAuth as RequestHandler,
  getBooks as RequestHandler
);

router.get('/:bookId', optionalAuth as RequestHandler, getBook as RequestHandler);

router.get('/:bookId/chapters', optionalAuth as RequestHandler, getChapters as RequestHandler);

router.get(
  '/:bookId/chapters/:chapterId',
  optionalAuth as RequestHandler,
  getChapter as RequestHandler
);

router.get('/:bookId/reviews', getReviews as RequestHandler);

router.post(
  '/:bookId/reviews',
  requireAuth as RequestHandler,
  writeLimiter,
  validate(createReviewSchema),
  createReview as RequestHandler
);

export default router;
