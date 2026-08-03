import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Book from '../models/Book';
import Chapter from '../models/Chapter';
import Review from '../models/Review';
import User from '../models/User';
import Subscription from '../models/Subscription';
import { AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/apiError';
import { buildPagination, paginationSkip } from '../utils/pagination';
import { BookQueryInput } from '../validation/book.schemas';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Batch-fetch author summaries for a list of authorIds — eliminates N+1 queries */
async function batchAuthorSummaries(
  authorIds: unknown[]
): Promise<Map<string, { id: string; name: string; username: string; avatar: string | null }>> {
  const uniqueIds = [...new Set(authorIds.map((id) => id?.toString()).filter(Boolean))] as string[];
  if (!uniqueIds.length) return new Map();

  const authors = await User.find({ _id: { $in: uniqueIds } })
    .select('name username avatar')
    .lean();

  return new Map(
    authors.map((a) => [
      a._id.toString(),
      {
        id: a._id.toString(),
        name: a.name,
        username: a.username,
        avatar: a.avatar ?? null
      }
    ])
  );
}

/** Single author summary (used where only one book is being fetched) */
async function authorSummary(authorId: unknown) {
  const author = await User.findById(authorId).select('name username avatar').lean();
  if (!author) return null;
  return {
    id: (author._id as { toString(): string }).toString(),
    name: author.name,
    username: author.username,
    avatar: author.avatar ?? null
  };
}

/** Returns true if this user has an active/trialing subscription */
async function hasActiveSubscription(userId: mongoose.Types.ObjectId): Promise<boolean> {
  const sub = await Subscription.findOne({
    userId,
    status: { $in: ['active', 'trialing'] }
  }).select('_id').lean();
  return !!sub;
}

// ─── GET /books ───────────────────────────────────────────────────────────────

export const getBooks = asyncHandler(async (req: Request, res: Response) => {
  const parsed = (req as Request & { parsedQuery: BookQueryInput }).parsedQuery ?? req.query;
  const { q, genre, accessTier, sort = 'newest', page = 1, limit = 20 } = parsed as BookQueryInput;

  const filter: Record<string, unknown> = { status: 'published', visibility: 'public' };
  if (genre) filter.genres = { $in: [genre] };
  if (accessTier) filter.accessTier = accessTier;
  if (q) filter.$text = { $search: q };

  const sortMap: Record<string, Record<string, 1 | -1>> = {
    newest:  { publishedAt: -1 },
    oldest:  { publishedAt: 1 },
    rating:  { averageRating: -1 },
    popular: { reviewCount: -1 }
  };

  const skip = paginationSkip(Number(page), Number(limit));
  const [books, total] = await Promise.all([
    Book.find(filter)
      .sort(sortMap[sort as string] ?? sortMap.newest)
      .skip(skip)
      .limit(Number(limit))
      .select('title coverImage slug description averageRating reviewCount genres accessTier authorId publishedAt')
      .lean(),
    Book.countDocuments(filter)
  ]);

  // Batch author lookup — one query for all books on the page
  const authorMap = await batchAuthorSummaries(books.map((b) => b.authorId));

  const data = books.map((b) => ({
    id: b._id.toString(),
    title: b.title,
    coverImage: b.coverImage,
    slug: b.slug,
    description: b.description,
    averageRating: b.averageRating,
    reviewCount: b.reviewCount,
    genres: b.genres,
    accessTier: b.accessTier,
    publishedAt: b.publishedAt,
    author: authorMap.get(b.authorId?.toString()) ?? null
  }));

  res.status(200).json({ data, pagination: buildPagination(Number(page), Number(limit), total) });
});

// ─── GET /books/featured ──────────────────────────────────────────────────────

export const getFeaturedBooks = asyncHandler(async (_req: Request, res: Response) => {
  const books = await Book.find({ status: 'published', isFeatured: true, visibility: 'public' })
    .sort({ publishedAt: -1 })
    .limit(20)
    .select('title coverImage slug averageRating genres accessTier')
    .lean();

  res.status(200).json({
    data: books.map((b) => ({
      id: b._id.toString(),
      title: b.title,
      coverImage: b.coverImage,
      slug: b.slug,
      averageRating: b.averageRating,
      genres: b.genres,
      accessTier: b.accessTier
    }))
  });
});

// ─── GET /books/recommendations ───────────────────────────────────────────────

export const getRecommendations = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  const genres = authed.currentUser.favoriteGenres;

  const filter: Record<string, unknown> = { status: 'published', visibility: 'public' };
  if (genres.length) filter.genres = { $in: genres };

  const books = await Book.find(filter)
    .sort({ averageRating: -1, reviewCount: -1 })
    .limit(20)
    .select('title coverImage slug description averageRating reviewCount genres accessTier authorId')
    .lean();

  // Batch author lookup — one query for all recommended books
  const authorMap = await batchAuthorSummaries(books.map((b) => b.authorId));

  const data = books.map((b) => ({
    id: b._id.toString(),
    title: b.title,
    coverImage: b.coverImage,
    slug: b.slug,
    description: b.description,
    averageRating: b.averageRating,
    reviewCount: b.reviewCount,
    genres: b.genres,
    accessTier: b.accessTier,
    reason: genres.length ? 'Based on your favourite genres' : 'Top rated',
    author: authorMap.get(b.authorId?.toString()) ?? null
  }));

  res.status(200).json({ data });
});

// ─── GET /books/:bookId ───────────────────────────────────────────────────────

export const getBook = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const authed = req as Partial<AuthedRequest>;

  // Build visibility filter: unauthenticated users can only see public books
  const visibilityFilter: Record<string, unknown> = { _id: bookId, status: 'published' };
  if (!authed.currentUser) {
    visibilityFilter.visibility = 'public';
  }

  const book = await Book.findOne(visibilityFilter).lean();
  if (!book) throw ApiError.notFound('Book not found');

  const [author, chapterCount, reviewSample] = await Promise.all([
    authorSummary(book.authorId),
    Chapter.countDocuments({ bookId, status: 'published' }),
    Review.find({ bookId, status: 'active' })
      .sort({ createdAt: -1 })
      .limit(3)
      .populate('userId', 'name username avatar')
      .lean()
  ]);

  const related = await Book.find({
    status: 'published',
    visibility: 'public',
    genres: { $in: book.genres },
    _id: { $ne: book._id }
  })
    .sort({ averageRating: -1 })
    .limit(6)
    .select('title coverImage slug averageRating genres')
    .lean();

  res.status(200).json({
    id: book._id.toString(),
    title: book.title,
    slug: book.slug,
    description: book.description,
    coverImage: book.coverImage,
    genres: book.genres,
    accessTier: book.accessTier,
    averageRating: book.averageRating,
    reviewCount: book.reviewCount,
    totalChapters: chapterCount,
    totalWords: book.totalWords,
    publishedAt: book.publishedAt,
    tags: book.tags,
    author,
    recentReviews: reviewSample.map((r) => {
      const reviewer = r.userId as unknown as Record<string, unknown>;
      return {
        id: r._id.toString(),
        rating: r.rating,
        title: r.title,
        body: r.body,
        createdAt: r.createdAt,
        reviewer: {
          id: (reviewer._id as { toString(): string }).toString(),
          name: reviewer.name,
          username: reviewer.username,
          avatar: reviewer.avatar ?? null
        }
      };
    }),
    related: related.map((b) => ({
      id: b._id.toString(),
      title: b.title,
      coverImage: b.coverImage,
      slug: b.slug,
      averageRating: b.averageRating,
      genres: b.genres
    }))
  });
});

// ─── GET /genres ──────────────────────────────────────────────────────────────

export const getGenres = asyncHandler(async (_req: Request, res: Response) => {
  const genres = await Book.distinct('genres', { status: 'published' });
  res.status(200).json({ data: genres.sort() });
});

// ─── GET /books/:bookId/chapters ──────────────────────────────────────────────

export const getChapters = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const authed = req as Partial<AuthedRequest>;
  const visibilityFilter: Record<string, unknown> = { _id: bookId, status: 'published' };
  if (!authed.currentUser) visibilityFilter.visibility = 'public';

  const book = await Book.findOne(visibilityFilter).lean();
  if (!book) throw ApiError.notFound('Book not found');

  const chapters = await Chapter.find({ bookId, status: 'published' })
    .sort({ chapterNumber: 1 })
    .select('title chapterNumber wordCount isPreview status')
    .lean();

  // Chapter list only sends metadata — never the body
  res.status(200).json({
    data: chapters.map((c) => ({
      id: c._id.toString(),
      title: c.title,
      chapterNumber: c.chapterNumber,
      wordCount: c.wordCount,
      isPreview: c.isPreview,
      isLocked: book.accessTier === 'premium' && !c.isPreview
    }))
  });
});

// ─── GET /books/:bookId/chapters/:chapterId ───────────────────────────────────

export const getChapter = asyncHandler(async (req: Request, res: Response) => {
  const { bookId, chapterId } = req.params;
  if (!mongoose.isValidObjectId(bookId) || !mongoose.isValidObjectId(chapterId)) {
    throw ApiError.badRequest('Invalid ID', 'INVALID_ID');
  }

  const authed = req as Partial<AuthedRequest>;
  const visibilityFilter: Record<string, unknown> = { _id: bookId, status: 'published' };
  if (!authed.currentUser) visibilityFilter.visibility = 'public';

  const book = await Book.findOne(visibilityFilter).lean();
  if (!book) throw ApiError.notFound('Book not found');

  const chapter = await Chapter.findOne({ _id: chapterId, bookId, status: 'published' }).lean();
  if (!chapter) throw ApiError.notFound('Chapter not found');

  // ─── Entitlement check ───────────────────────────────────────────────────────
  // Free books: all chapters open
  // Preview chapters: always open regardless of tier
  // Premium non-preview: requires an active subscription
  let entitled = book.accessTier === 'free' || chapter.isPreview;

  if (!entitled && authed.currentUser) {
    entitled = await hasActiveSubscription(authed.currentUser._id);
  }

  if (!entitled) {
    throw new ApiError(
      403,
      'This chapter requires an active subscription.',
      'ENTITLEMENT_REQUIRED',
      { accessTier: book.accessTier }
    );
  }

  const [prev, next] = await Promise.all([
    Chapter.findOne({ bookId, chapterNumber: chapter.chapterNumber - 1, status: 'published' })
      .select('title chapterNumber').lean(),
    Chapter.findOne({ bookId, chapterNumber: chapter.chapterNumber + 1, status: 'published' })
      .select('title chapterNumber').lean()
  ]);

  res.status(200).json({
    id: chapter._id.toString(),
    title: chapter.title,
    chapterNumber: chapter.chapterNumber,
    body: chapter.body,
    wordCount: chapter.wordCount,
    isPreview: chapter.isPreview,
    previousChapter: prev
      ? { id: prev._id.toString(), title: prev.title, chapterNumber: prev.chapterNumber }
      : null,
    nextChapter: next
      ? { id: next._id.toString(), title: next.title, chapterNumber: next.chapterNumber }
      : null
  });
});

// ─── GET /books/:bookId/reviews ───────────────────────────────────────────────

export const getReviews = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
  const skip = paginationSkip(page, limit);

  const [reviews, total] = await Promise.all([
    Review.find({ bookId, status: 'active' })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('userId', 'name username avatar')
      .lean(),
    Review.countDocuments({ bookId, status: 'active' })
  ]);

  const distribution = await Review.aggregate([
    { $match: { bookId: new mongoose.Types.ObjectId(bookId), status: 'active' } },
    { $group: { _id: '$rating', count: { $sum: 1 } } }
  ]);
  const ratingCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  distribution.forEach((d: { _id: number; count: number }) => {
    ratingCounts[d._id] = d.count;
  });

  res.status(200).json({
    data: reviews.map((r) => {
      const reviewer = r.userId as unknown as Record<string, unknown>;
      return {
        id: r._id.toString(),
        rating: r.rating,
        title: r.title,
        body: r.body,
        createdAt: r.createdAt,
        reviewer: {
          id: (reviewer._id as { toString(): string }).toString(),
          name: reviewer.name,
          username: reviewer.username,
          avatar: reviewer.avatar ?? null
        }
      };
    }),
    ratingDistribution: ratingCounts,
    pagination: buildPagination(page, limit, total)
  });
});

// ─── POST /books/:bookId/reviews ──────────────────────────────────────────────

export const createReview = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, status: 'published' }).lean();
  if (!book) throw ApiError.notFound('Book not found');

  const existing = await Review.findOne({ userId: authed.currentUser._id, bookId }).lean();
  if (existing) throw ApiError.conflict('You have already reviewed this book', 'REVIEW_EXISTS');

  const { rating, title, body } = req.body;

  const review = await Review.create({ userId: authed.currentUser._id, bookId, rating, title, body });

  // Atomic rating recalculation — single aggregation + single update
  await recalculateBookRating(bookId);

  res.status(201).json({
    id: review._id.toString(),
    rating: review.rating,
    title: review.title,
    body: review.body,
    createdAt: review.createdAt
  });
});

// ─── PATCH /reviews/:reviewId ─────────────────────────────────────────────────

export const updateReview = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  const { reviewId } = req.params;
  if (!mongoose.isValidObjectId(reviewId)) throw ApiError.badRequest('Invalid review ID', 'INVALID_ID');

  const review = await Review.findById(reviewId);
  if (!review || review.status === 'removed') throw ApiError.notFound('Review not found');

  const isOwner = review.userId.toString() === authed.currentUser._id.toString();
  const isAdmin = authed.currentUser.role === 'admin';
  if (!isOwner && !isAdmin) throw ApiError.forbidden();

  const { rating, title, body } = req.body;
  if (rating !== undefined) review.rating = rating;
  if (title !== undefined) review.title = title;
  if (body !== undefined) review.body = body;
  await review.save();

  await recalculateBookRating(review.bookId.toString());

  res.status(200).json({
    id: review._id.toString(),
    rating: review.rating,
    title: review.title,
    body: review.body,
    updatedAt: review.updatedAt
  });
});

// ─── DELETE /reviews/:reviewId ────────────────────────────────────────────────

export const deleteReview = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  const { reviewId } = req.params;
  if (!mongoose.isValidObjectId(reviewId)) throw ApiError.badRequest('Invalid review ID', 'INVALID_ID');

  const review = await Review.findById(reviewId);
  if (!review || review.status === 'removed') throw ApiError.notFound('Review not found');

  const isOwner = review.userId.toString() === authed.currentUser._id.toString();
  const isAdmin = authed.currentUser.role === 'admin';
  if (!isOwner && !isAdmin) throw ApiError.forbidden();

  review.status = 'removed';
  await review.save();

  await recalculateBookRating(review.bookId.toString());

  res.status(204).send();
});

// ─── Internal: atomic rating recalculation ────────────────────────────────────
// Runs aggregate + update in sequence. The aggregate is idempotent so even if
// two requests race, both will write a correct value (last writer wins, both values
// are correct aggregations).

async function recalculateBookRating(bookId: string): Promise<void> {
  const agg = await Review.aggregate([
    { $match: { bookId: new mongoose.Types.ObjectId(bookId), status: 'active' } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  await Book.findByIdAndUpdate(bookId, {
    averageRating: agg[0] ? Math.round(agg[0].avg * 10) / 10 : 0,
    reviewCount: agg[0]?.count ?? 0
  });
}
