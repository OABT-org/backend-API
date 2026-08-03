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

  // Fetch genres from DB instead of hardcoding
  const [totalBooks, totalWordsAgg, drafts, genres] = await Promise.all([
    Book.countDocuments({ authorId }),
    Book.aggregate([
      { $match: { authorId: new mongoose.Types.ObjectId(authorId.toString()) } },
      { $group: { _id: null, total: { $sum: '$totalWords' } } }
    ]),
    Book.find({ authorId, status: 'draft' })
      .sort({ updatedAt: -1 })
      .limit(5)
      .select('title coverImage totalWords totalChapters updatedAt')
      .lean(),
    Book.distinct('genres', { status: 'published' })
  ]);

  res.status(200).json({
    greeting: 'Welcome, Writer!',
    stats: {
      totalBooks,
      totalWords: totalWordsAgg[0]?.total ?? 0
    },
    categories: genres.sort(),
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
  const { status, page = '1', limit = '20' } = req.query as Record<string, string>;

  const filter: Record<string, unknown> = { authorId };
  if (status) filter.status = status;

  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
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

  res.status(200).json({
    stats: {
      totalProjects: total,
      totalWords: books.reduce((acc, b) => acc + (b.totalWords ?? 0), 0)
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

  // Generate slug with collision-safe retry
  let slug = slugify(title);
  let attempts = 0;
  while (await Book.exists({ slug })) {
    slug = slugify(title);
    if (++attempts > 5) throw ApiError.internal('Could not generate unique slug — try a different title');
  }

  const book = await Book.create({
    title, slug, description, coverImage, genres,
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

  // Block edits while under review or published
  if (book.status === 'submitted') {
    throw ApiError.conflict(
      'Cannot edit a book that is under review.',
      'BOOK_UNDER_REVIEW'
    );
  }
  if (book.status === 'published') {
    throw ApiError.conflict(
      'Cannot edit a published book directly. Archive it first.',
      'BOOK_PUBLISHED'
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

// ─── Delete Book ──────────────────────────────────────────────────────────────

export const deleteBook = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  // Block deletion of books currently under review or published
  if (book.status === 'submitted') {
    throw ApiError.conflict(
      'Cannot delete a book that is under review. Withdraw the submission first.',
      'BOOK_UNDER_REVIEW'
    );
  }
  if (book.status === 'published') {
    // Archive instead of hard-delete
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

  // Block chapter additions on submitted books
  if (book.status === 'submitted') {
    throw ApiError.conflict(
      'Cannot add chapters while the book is under review.',
      'BOOK_UNDER_REVIEW'
    );
  }

  const { title, chapterNumber, body, isPreview, status } = req.body as CreateChapterInput;

  const exists = await Chapter.findOne({ bookId, chapterNumber }).lean();
  if (exists) {
    throw ApiError.conflict(`Chapter ${chapterNumber} already exists`, 'CHAPTER_NUMBER_TAKEN');
  }

  const wordCount = body.trim().split(/\s+/).filter(Boolean).length;

  const chapter = await Chapter.create({
    bookId, title, chapterNumber, body, wordCount,
    isPreview: isPreview ?? false,
    status: status ?? 'draft'
  });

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

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  const chapter = await Chapter.findOne({ _id: chapterId, bookId });
  if (!chapter) throw ApiError.notFound('Chapter not found');

  const updates = req.body as UpdateChapterInput;
  const oldWordCount = chapter.wordCount;

  // If chapterNumber is changing, check it doesn't clash with an existing one
  if (updates.chapterNumber !== undefined && updates.chapterNumber !== chapter.chapterNumber) {
    const clash = await Chapter.findOne({
      bookId,
      chapterNumber: updates.chapterNumber,
      _id: { $ne: chapterId }
    }).lean();
    if (clash) {
      throw ApiError.conflict(
        `Chapter ${updates.chapterNumber} already exists`,
        'CHAPTER_NUMBER_TAKEN'
      );
    }
    chapter.chapterNumber = updates.chapterNumber;
  }

  if (updates.title     !== undefined) chapter.title     = updates.title;
  if (updates.isPreview !== undefined) chapter.isPreview = updates.isPreview;
  if (updates.status    !== undefined) chapter.status    = updates.status;

  if (updates.body !== undefined) {
    chapter.body      = updates.body;
    chapter.wordCount = updates.body.trim().split(/\s+/).filter(Boolean).length;
  }

  await chapter.save();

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

  // Block on both submitted and published
  if (book.status === 'submitted') {
    throw ApiError.conflict(
      'Cannot delete chapters while the book is under review.',
      'BOOK_UNDER_REVIEW'
    );
  }
  if (book.status === 'published') {
    throw ApiError.conflict(
      'Cannot delete chapters from a published book.',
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

// ─── Submit Book ──────────────────────────────────────────────────────────────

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

  const errors: string[] = [];
  if (!book.title?.trim())       errors.push('Title is required');
  if (!book.description?.trim()) errors.push('Description is required');
  if (!book.coverImage)          errors.push('Cover image is required');
  if (!book.genres?.length)      errors.push('At least one genre is required');

  const publishedChapters = await Chapter.countDocuments({ bookId, status: 'published' });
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

  res.status(200).json({ message: 'Book submitted for review', id: bookId, status: 'submitted' });
});

// ─── Publish Book (set visibility after admin approval) ───────────────────────

export const publishBook = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, authorId: uid(req) });
  if (!book) throw ApiError.notFound('Book not found');

  if (book.status !== 'published') {
    throw ApiError.forbidden('Only admin-approved books can have their visibility changed here.');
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

  // Fetch book IDs once — reuse for all sub-queries (fixes N+1)
  const bookIds = await Book.distinct('_id', { authorId });
  const authorObjectId = new mongoose.Types.ObjectId(authorId.toString());

  const now = new Date();
  const startOfDay   = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek  = new Date(startOfDay);
  startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    totalBooks, totalWordsAgg, daysActiveAgg, badgeCount,
    dailyWordsAgg, weeklyWordsAgg, monthlyWordsAgg
  ] = await Promise.all([
    Book.countDocuments({ authorId }),
    Book.aggregate([
      { $match: { authorId: authorObjectId } },
      { $group: { _id: null, total: { $sum: '$totalWords' } } }
    ]),
    ReadingEvent.aggregate([
      { $match: { userId: authorObjectId } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$occurredAt' } } } },
      { $count: 'total' }
    ]),
    UserBadge.countDocuments({ userId: authorId }),
    Chapter.aggregate([
      { $match: { bookId: { $in: bookIds }, createdAt: { $gte: startOfDay } } },
      { $group: { _id: null, total: { $sum: '$wordCount' } } }
    ]),
    Chapter.aggregate([
      { $match: { bookId: { $in: bookIds }, createdAt: { $gte: startOfWeek } } },
      { $group: { _id: null, total: { $sum: '$wordCount' } } }
    ]),
    Chapter.aggregate([
      { $match: { bookId: { $in: bookIds }, createdAt: { $gte: startOfMonth } } },
      { $group: { _id: null, total: { $sum: '$wordCount' } } }
    ])
  ]);

  const goals = authed.currentUser.writingGoals ?? { daily: 500, weekly: 3000, monthly: 10000 };
  const pct = (written: number, goal: number) => Math.min(100, Math.round((written / goal) * 100));

  res.status(200).json({
    profile: toUserDTO(authed.currentUser),
    stats: {
      totalProjects: totalBooks,
      totalWords: totalWordsAgg[0]?.total ?? 0,
      daysActive: daysActiveAgg[0]?.total ?? 0,
      badgesEarned: badgeCount
    },
    writingGoals: {
      daily: {
        goal: goals.daily,
        written: dailyWordsAgg[0]?.total ?? 0,
        percentComplete: pct(dailyWordsAgg[0]?.total ?? 0, goals.daily)
      },
      weekly: {
        goal: goals.weekly,
        written: weeklyWordsAgg[0]?.total ?? 0,
        percentComplete: pct(weeklyWordsAgg[0]?.total ?? 0, goals.weekly)
      },
      monthly: {
        goal: goals.monthly,
        written: monthlyWordsAgg[0]?.total ?? 0,
        percentComplete: pct(monthlyWordsAgg[0]?.total ?? 0, goals.monthly)
      }
    }
  });
});

// ─── Writer Analytics ─────────────────────────────────────────────────────────

export const getWriterAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const authorId = uid(req);
  // Cap at 200 books for memory safety
  const bookIds = await Book.distinct('_id', { authorId }).then((ids) => ids.slice(0, 200));
  const bookObjectIds = bookIds.map((id) => new mongoose.Types.ObjectId(id.toString()));

  const [totalViews, totalReviews, avgRatingAgg, bookBreakdown] = await Promise.all([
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
      averageRating: avgRatingAgg[0] ? Math.round(avgRatingAgg[0].avg * 10) / 10 : 0,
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
