import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Book from '../models/Book';
import Chapter from '../models/Chapter';
import Review from '../models/Review';
import User from '../models/User';
import ReadingProgress from '../models/ReadingProgress';
import { AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/apiError';
import { buildPagination, paginationSkip } from '../utils/pagination';
import { BookQueryInput } from '../validation/book.schemas';

// ─── Helper ───────────────────────────────────────────────────────────────────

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

// ─── GET /books ───────────────────────────────────────────────────────────────

export const getBooks = asyncHandler(async (req: Request, res: Response) => {
  const parsed = (req as Request & { parsedQuery: BookQueryInput }).parsedQuery ?? req.query;
  const { q, genre, accessTier, sort = 'newest', page = 1, limit = 20 } = parsed as BookQueryInput;

  const filter: Record<string, unknown> = { status: 'published', visibility: 'public' };

  if (genre) filter.genres = { $in: [genre] };
  if (accessTier) filter.accessTier = accessTier;

  // Full-text search on title / description / tags
  if (q) {
    filter.$text = { $search: q };
  }

  const sortMap: Record<string, Record<string, 1 | -1>> = {
    newest: { publishedAt: -1 },
    oldest: { publishedAt: 1 },
    rating: { averageRating: -1 },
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

  const data = await Promise.all(
    books.map(async (b) => ({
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
      author: await authorSummary(b.authorId)
    }))
  );

  res.status(200).json({
    data,
    pagination: buildPagination(Number(page), Number(limit), total)
  });
});

// ─── GET /books/featured ──────────────────────────────────────────────────────

export const getFeaturedBooks = asyncHandler(async (_req: Request, res: Response) => {
  const books = await Book.find({ status: 'published', isFeatured: true })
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

  const filter: Record<string, unknown> = { status: 'published' };
  if (genres.length) filter.genres = { $in: genres };

  const books = await Book.find(filter)
    .sort({ averageRating: -1, reviewCount: -1 })
    .limit(20)
    .select('title coverImage slug description averageRating reviewCount genres accessTier authorId')
    .lean();

  const data = await Promise.all(
    books.map(async (b) => ({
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
      author: await authorSummary(b.authorId)
    }))
  );

  res.status(200).json({ data });
});

// ─── GET /books/:bookId ───────────────────────────────────────────────────────

export const getBook = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({
    _id: bookId,
    status: 'published'
  }).lean();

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

  // Related books — same genre, exclude current
  const related = await Book.find({
    status: 'published',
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

  const book = await Book.findOne({ _id: bookId, status: 'published' }).lean();
  if (!book) throw ApiError.notFound('Book not found');

  const chapters = await Chapter.find({ bookId, status: 'published' })
    .sort({ chapterNumber: 1 })
    .select('title chapterNumber wordCount isPreview status')
    .lean();

  // Never send body in chapter list — only metadata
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

  const book = await Book.findOne({ _id: bookId, status: 'published' }).lean();
  if (!book) throw ApiError.notFound('Book not found');

  const chapter = await Chapter.findOne({
    _id: chapterId,
    bookId,
    status: 'published'
  }).lean();

  if (!chapter) throw ApiError.notFound('Chapter not found');

  // Entitlement check — premium chapters require subscription
  // (Subscription enforcement will be tightened in Phase 3)
  const authed = req as Partial<AuthedRequest>;
  const isEntitled = book.accessTier === 'free' || chapter.isPreview || !!authed.currentUser;

  if (!isEntitled) {
    throw new ApiError(403, 'This chapter requires a subscription', 'ENTITLEMENT_REQUIRED', {
      accessTier: book.accessTier
    });
  }

  // Adjacent chapters for next/previous navigation
  const [prev, next] = await Promise.all([
    Chapter.findOne({ bookId, chapterNumber: chapter.chapterNumber - 1, status: 'published' })
      .select('title chapterNumber')
      .lean(),
    Chapter.findOne({ bookId, chapterNumber: chapter.chapterNumber + 1, status: 'published' })
      .select('title chapterNumber')
      .lean()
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

  // Rating distribution (1–5 counts)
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

  // One active review per user per book
  const existing = await Review.findOne({ userId: authed.currentUser._id, bookId });
  if (existing) throw ApiError.conflict('You have already reviewed this book', 'REVIEW_EXISTS');

  const { rating, title, body } = req.body;

  const review = await Review.create({
    userId: authed.currentUser._id,
    bookId,
    rating,
    title,
    body
  });

  // Update book's aggregate rating
  const agg = await Review.aggregate([
    { $match: { bookId: new mongoose.Types.ObjectId(bookId), status: 'active' } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  if (agg[0]) {
    await Book.findByIdAndUpdate(bookId, {
      averageRating: Math.round(agg[0].avg * 10) / 10,
      reviewCount: agg[0].count
    });
  }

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

  // Only owner or admin can edit
  const isOwner = review.userId.toString() === authed.currentUser._id.toString();
  const isAdmin = authed.currentUser.role === 'admin';
  if (!isOwner && !isAdmin) throw ApiError.forbidden();

  const { rating, title, body } = req.body;
  if (rating !== undefined) review.rating = rating;
  if (title !== undefined) review.title = title;
  if (body !== undefined) review.body = body;
  await review.save();

  // Recalculate book rating
  const agg = await Review.aggregate([
    { $match: { bookId: review.bookId, status: 'active' } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  if (agg[0]) {
    await Book.findByIdAndUpdate(review.bookId, {
      averageRating: Math.round(agg[0].avg * 10) / 10,
      reviewCount: agg[0].count
    });
  }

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

  // Soft-delete
  review.status = 'removed';
  await review.save();

  // Recalculate book rating
  const agg = await Review.aggregate([
    { $match: { bookId: review.bookId, status: 'active' } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  await Book.findByIdAndUpdate(review.bookId, {
    averageRating: agg[0] ? Math.round(agg[0].avg * 10) / 10 : 0,
    reviewCount: agg[0] ? agg[0].count : 0
  });

  res.status(204).send();
});

// Keep ReadingProgress in scope
void ReadingProgress;
