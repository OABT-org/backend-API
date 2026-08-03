import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Book from '../models/Book';
import Chapter from '../models/Chapter';
import ReadingEvent from '../models/ReadingEvent';
import Review from '../models/Review';
import UserBadge from '../models/UserBadge';
import { AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/apiError';
import { buildPagination, paginationSkip } from '../utils/pagination';
import { slugify } from '../utils/slugify';
import { toUserDTO } from '../utils/userDTO';
import { CreateBookInput, UpdateBookInput } from '../validation/book.schemas';
import { CreateChapterInput, UpdateChapterInput } from '../validation/chapter.schemas';

function uid(req: Request) {
  return (req as AuthedRequest).currentUser._id;
}

// ─── Writer Home ──────────────────────────────────────────────────────────────

export const getWriterHome = asyncHandler(async (req: Request, res: Response) => {
  const authorId = uid(req);

  const [totalBooks, totalWords, drafts] = await Promise.all([
    Book.countDocuments({ authorId }),
    Book.aggregate([
      { $match: { authorId: new mongoose.Types.ObjectId(authorId.toString()) } },
      { $group: { _id: null, total: { $sum: '$totalWords' } } }
    ]),
    Book.find({ authorId, status: 'draft' })
      .sort({ updatedAt: -1 })
      .limit(5)
      .select('title coverImage totalWords totalChapters updatedAt')
      .lean()
  ]);

  const categories = ['Fiction', 'Non-Fiction', 'Poetry', 'Self-Help', 'Romance', 'Thriller', 'Science & Technology'];

  res.status(200).json({
    greeting: `Welcome, Writer!`,
    stats: {
      totalBooks,
      totalWords: totalWords[0]?.total ?? 0
    },
    categories,
    recentDrafts: drafts.map((b) => ({
      id: b._id.toString(),
      title: b.title,
      coverImage: b.coverImage,
      totalWords: b.totalWords,
      totalChapters: b.totalChapters,
      updatedAt: b.updatedAt
    }))
  });
});

// ─── Writer Library ───────────────────────────────────────────────────────────

export const getWriterLibrary = asyncHandler(async (req: Request, res: Response) => {
  const authorId = uid(req);
  const { status, page = 1, limit = 20 } = req.query as {
    status?: string; page?: string; limit?: string;
  };

  const filter: Record<string, unknown> = { authorId };
  if (status) filter.status = status;

  const pageNum = Math.max(1, parseInt(String(page)));
  const limitNum = Math.min(50, Math.max(1, parseInt(String(limit))));
  const skip = paginationSkip(pageNum, limitNum);

  const [books, total] = await Promise.all([
    Book.find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .select('title coverImage status totalWords totalChapters averageRating reviewCount updatedAt visibility accessTier')
      .lean(),
    Book.countDocuments(filter)
  ]);

  // Avg progress across all books (based on chapters published vs total)
  const avgProgress = books.length
    ? Math.round(
        books.reduce((acc, b) => {
          const pct = b.totalChapters > 0 ? (b.totalChapters / Math.max(b.totalChapters, 10)) * 100 : 0;
          return acc + pct;
        }, 0) / books.length
      )
    : 0;

  res.status(200).json({
    stats: {
      totalProjects: total,
      totalWords: books.reduce((acc, b) => acc + (b.totalWords ?? 0), 0),
      avgProgress
    },
    data: books.map((b) => ({
      id: b._id.toString(),
      title: b.title,
      coverImage: b.coverImage,
      status: b.status,
      totalWords: b.totalWords,
      totalChapters: b.totalChapters,
      averageRating: b.averageRating,
      reviewCount: b.reviewCount,
      visibility: b.visibility,
      accessTier: b.accessTier,
      updatedAt: b.updatedAt
    })),
    pagination: buildPagination(pageNum, limitNum, total)
  });
});

// ─── Create Book ──────────────────────────────────────────────────────────────

export const createBook = asyncHandler(async (req: Request, res: Response) => {
  const authorId = uid(req);
  const { title, description, coverImage, genres, accessTier, visibility, tags } =
    req.body as CreateBookInput;

  const slug = slugify(title);

  const book = await Book.create({
    title,
    slug,
    description,
    coverImage,
    genres,
    accessTier: accessTier ?? 'free',
    visibility: visibility ?? 'public',
    tags: tags ?? [],
    authorId,
    status: 'draft'
  });

  res.status(201).json({
    id: book._id.toString(),
    title: book.title,
    slug: book.slug,
    status: book.status,
    createdAt: book.createdAt
  });
});

// ─── Get Single Writer Book ───────────────────────────────────────────────────

export const getWriterBook = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) }).lean();
  if (!book) throw ApiError.notFound('Book not found');

  const chapters = await Chapter.find({ bookId })
    .sort({ chapterNumber: 1 })
    .select('title chapterNumber wordCount status isPreview updatedAt')
    .lean();

  res.status(200).json({
    id: book._id.toString(),
    title: book.title,
    slug: book.slug,
    description: book.description,
    coverImage: book.coverImage,
    genres: book.genres,
    tags: book.tags,
    status: book.status,
    visibility: book.visibility,
    accessTier: book.accessTier,
    totalWords: book.totalWords,
    totalChapters: book.totalChapters,
    averageRating: book.averageRating,
    reviewCount: book.reviewCount,
    rejectionReason: book.rejectionReason,
    publishedAt: book.publishedAt,
    createdAt: book.createdAt,
    updatedAt: book.updatedAt,
    chapters: chapters.map((c) => ({
      id: c._id.toString(),
      title: c.title,
      chapterNumber: c.chapterNumber,
      wordCount: c.wordCount,
      status: c.status,
      isPreview: c.isPreview,
      updatedAt: c.updatedAt
    }))
  });
});

// ─── Update Book ──────────────────────────────────────────────────────────────

export const updateBook = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  // Restrict edits on submitted/published books
  if (book.status === 'submitted') {
    throw ApiError.conflict(
      'Cannot edit a book that is under review. Withdraw submission first.',
      'BOOK_UNDER_REVIEW'
    );
  }

  const updates = req.body as UpdateBookInput;
  const allowed: (keyof UpdateBookInput)[] = [
    'title', 'description', 'coverImage', 'genres', 'accessTier', 'visibility', 'tags'
  ];

  const patch: Record<string, unknown> = {};
  for (const field of allowed) {
    if (updates[field] !== undefined) patch[field] = updates[field];
  }

  const updated = await Book.findByIdAndUpdate(
    bookId,
    { $set: patch },
    { new: true, runValidators: true }
  );

  res.status(200).json({
    id: updated!._id.toString(),
    title: updated!.title,
    status: updated!.status,
    updatedAt: updated!.updatedAt
  });
});

// ─── Delete (Archive) Book ────────────────────────────────────────────────────

export const deleteBook = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  if (book.status === 'published') {
    // Never hard-delete published content — archive it
    book.status = 'archived';
    await book.save();
    res.status(200).json({ message: 'Book archived', id: bookId });
    return;
  }

  await book.deleteOne();
  res.status(204).send();
});

// ─── Create Chapter ───────────────────────────────────────────────────────────

export const createChapter = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  const { title, chapterNumber, body, isPreview, status } = req.body as CreateChapterInput;

  // Check for duplicate chapter number
  const exists = await Chapter.findOne({ bookId, chapterNumber });
  if (exists) {
    throw ApiError.conflict(`Chapter ${chapterNumber} already exists`, 'CHAPTER_NUMBER_TAKEN');
  }

  const wordCount = body.trim().split(/\s+/).filter(Boolean).length;

  const chapter = await Chapter.create({
    bookId,
    title,
    chapterNumber,
    body,
    wordCount,
    isPreview: isPreview ?? false,
    status: status ?? 'draft'
  });

  // Update book word count and chapter count
  await Book.findByIdAndUpdate(bookId, {
    $inc: { totalWords: wordCount, totalChapters: 1 }
  });

  res.status(201).json({
    id: chapter._id.toString(),
    title: chapter.title,
    chapterNumber: chapter.chapterNumber,
    wordCount: chapter.wordCount,
    status: chapter.status,
    createdAt: chapter.createdAt
  });
});

// ─── Update Chapter ───────────────────────────────────────────────────────────

export const updateChapter = asyncHandler(async (req: Request, res: Response) => {
  const { bookId, chapterId } = req.params;
  if (!mongoose.isValidObjectId(bookId) || !mongoose.isValidObjectId(chapterId)) {
    throw ApiError.badRequest('Invalid ID', 'INVALID_ID');
  }

  // Confirm the book belongs to this writer
  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  const chapter = await Chapter.findOne({ _id: chapterId, bookId });
  if (!chapter) throw ApiError.notFound('Chapter not found');

  const updates = req.body as UpdateChapterInput;
  const oldWordCount = chapter.wordCount;

  if (updates.title !== undefined) chapter.title = updates.title;
  if (updates.chapterNumber !== undefined) chapter.chapterNumber = updates.chapterNumber;
  if (updates.isPreview !== undefined) chapter.isPreview = updates.isPreview;
  if (updates.status !== undefined) chapter.status = updates.status;

  if (updates.body !== undefined) {
    chapter.body = updates.body;
    chapter.wordCount = updates.body.trim().split(/\s+/).filter(Boolean).length;
  }

  await chapter.save();

  // Recalculate book word count delta
  const wordDelta = chapter.wordCount - oldWordCount;
  if (wordDelta !== 0) {
    await Book.findByIdAndUpdate(bookId, { $inc: { totalWords: wordDelta } });
  }

  res.status(200).json({
    id: chapter._id.toString(),
    title: chapter.title,
    chapterNumber: chapter.chapterNumber,
    wordCount: chapter.wordCount,
    status: chapter.status,
    updatedAt: chapter.updatedAt
  });
});

// ─── Delete Chapter ───────────────────────────────────────────────────────────

export const deleteChapter = asyncHandler(async (req: Request, res: Response) => {
  const { bookId, chapterId } = req.params;
  if (!mongoose.isValidObjectId(bookId) || !mongoose.isValidObjectId(chapterId)) {
    throw ApiError.badRequest('Invalid ID', 'INVALID_ID');
  }

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  if (book.status === 'published') {
    throw ApiError.conflict(
      'Cannot delete chapters from a published book. Archive the book first.',
      'PUBLISHED_BOOK_IMMUTABLE'
    );
  }

  const chapter = await Chapter.findOne({ _id: chapterId, bookId });
  if (!chapter) throw ApiError.notFound('Chapter not found');

  await chapter.deleteOne();
  await Book.findByIdAndUpdate(bookId, {
    $inc: { totalWords: -chapter.wordCount, totalChapters: -1 }
  });

  res.status(204).send();
});

// ─── Submit Book for Review ───────────────────────────────────────────────────

export const submitBook = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  if (book.status !== 'draft' && book.status !== 'rejected') {
    throw ApiError.conflict(
      `Cannot submit a book with status: ${book.status}`,
      'INVALID_STATUS_TRANSITION'
    );
  }

  // Validate submission requirements
  const errors: string[] = [];
  if (!book.title?.trim()) errors.push('Title is required');
  if (!book.description?.trim()) errors.push('Description is required');
  if (!book.coverImage) errors.push('Cover image is required');
  if (!book.genres?.length) errors.push('At least one genre is required');

  const publishedChapters = await Chapter.countDocuments({
    bookId,
    status: 'published'
  });
  if (publishedChapters < 1) errors.push('At least one published chapter is required');

  if (errors.length) {
    throw ApiError.unprocessable(
      'Submission validation failed',
      'SUBMISSION_VALIDATION_FAILED',
      Object.fromEntries(errors.map((e, i) => [`error_${i + 1}`, e]))
    );
  }

  book.status = 'submitted';
  await book.save();

  res.status(200).json({
    message: 'Book submitted for review',
    id: bookId,
    status: 'submitted'
  });
});

// ─── Publish Book ─────────────────────────────────────────────────────────────

export const publishBook = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  // Only admin-approved books can be published via writer endpoint
  // (Admin approval sets status to 'published' directly — see adminControllers)
  // This endpoint handles visibility/platform choice after approval
  if (book.status !== 'published') {
    throw ApiError.forbidden('Only approved books can be published');
  }

  const { visibility } = req.body as { visibility?: 'public' | 'private' };
  if (visibility) book.visibility = visibility;

  await book.save();

  res.status(200).json({
    id: bookId,
    status: book.status,
    visibility: book.visibility,
    message: `Book is now ${book.visibility}`
  });
});

// ─── Writer Profile ───────────────────────────────────────────────────────────

export const getWriterProfile = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  const authorId = uid(req);

  const [totalBooks, totalWords, daysActive, badgeCount] = await Promise.all([
    Book.countDocuments({ authorId }),
    Book.aggregate([
      { $match: { authorId: new mongoose.Types.ObjectId(authorId.toString()) } },
      { $group: { _id: null, total: { $sum: '$totalWords' } } }
    ]),
    // Days active = distinct days with reading events
    ReadingEvent.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(authorId.toString()) } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$occurredAt' } }
        }
      },
      { $count: 'total' }
    ]),
    UserBadge.countDocuments({ userId: authorId })
  ]);

  // Writing goal progress (words written today / this week / this month)
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = new Date(startOfDay);
  startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [dailyWords, weeklyWords, monthlyWords] = await Promise.all([
    Chapter.aggregate([
      {
        $match: {
          bookId: { $in: await Book.distinct('_id', { authorId }) },
          createdAt: { $gte: startOfDay }
        }
      },
      { $group: { _id: null, total: { $sum: '$wordCount' } } }
    ]),
    Chapter.aggregate([
      {
        $match: {
          bookId: { $in: await Book.distinct('_id', { authorId }) },
          createdAt: { $gte: startOfWeek }
        }
      },
      { $group: { _id: null, total: { $sum: '$wordCount' } } }
    ]),
    Chapter.aggregate([
      {
        $match: {
          bookId: { $in: await Book.distinct('_id', { authorId }) },
          createdAt: { $gte: startOfMonth }
        }
      },
      { $group: { _id: null, total: { $sum: '$wordCount' } } }
    ])
  ]);

  const goals = authed.currentUser.writingGoals ?? { daily: 500, weekly: 3000, monthly: 10000 };

  res.status(200).json({
    profile: toUserDTO(authed.currentUser),
    stats: {
      totalProjects: totalBooks,
      totalWords: totalWords[0]?.total ?? 0,
      daysActive: daysActive[0]?.total ?? 0,
      badgesEarned: badgeCount
    },
    writingGoals: {
      daily: {
        goal: goals.daily,
        written: dailyWords[0]?.total ?? 0,
        percentComplete: Math.min(
          100,
          Math.round(((dailyWords[0]?.total ?? 0) / goals.daily) * 100)
        )
      },
      weekly: {
        goal: goals.weekly,
        written: weeklyWords[0]?.total ?? 0,
        percentComplete: Math.min(
          100,
          Math.round(((weeklyWords[0]?.total ?? 0) / goals.weekly) * 100)
        )
      },
      monthly: {
        goal: goals.monthly,
        written: monthlyWords[0]?.total ?? 0,
        percentComplete: Math.min(
          100,
          Math.round(((monthlyWords[0]?.total ?? 0) / goals.monthly) * 100)
        )
      }
    }
  });
});

// ─── Writer Analytics ─────────────────────────────────────────────────────────

export const getWriterAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const authorId = uid(req);
  const bookIds = await Book.distinct('_id', { authorId });
  const bookObjectIds = bookIds.map(
    (id) => new mongoose.Types.ObjectId(id.toString())
  );

  const [totalViews, totalReviews, avgRating, bookBreakdown] = await Promise.all([
    // Proxy "views" as reading events for author's books
    ReadingEvent.countDocuments({ bookId: { $in: bookObjectIds } }),
    Review.countDocuments({ bookId: { $in: bookObjectIds }, status: 'active' }),
    Review.aggregate([
      { $match: { bookId: { $in: bookObjectIds }, status: 'active' } },
      { $group: { _id: null, avg: { $avg: '$rating' } } }
    ]),
    Book.find({ authorId })
      .select('title status totalWords totalChapters averageRating reviewCount publishedAt')
      .lean()
  ]);

  res.status(200).json({
    overview: {
      totalViews,
      totalReviews,
      averageRating: avgRating[0] ? Math.round(avgRating[0].avg * 10) / 10 : 0,
      totalBooks: bookIds.length
    },
    books: bookBreakdown.map((b) => ({
      id: b._id.toString(),
      title: b.title,
      status: b.status,
      totalWords: b.totalWords,
      totalChapters: b.totalChapters,
      averageRating: b.averageRating,
      reviewCount: b.reviewCount,
      publishedAt: b.publishedAt
    }))
  });
});
