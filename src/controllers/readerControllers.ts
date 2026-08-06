import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Bookmark from '../models/Bookmark';
import Favourite from '../models/Favourite';
import Book from '../models/Book';
import Chapter from '../models/Chapter';
import ReadingProgress from '../models/ReadingProgress';
import ReadingEvent from '../models/ReadingEvent';
import Notification from '../models/Notification';
import Streak from '../models/Streak';
import Badge from '../models/Badge';
import UserBadge from '../models/UserBadge';
import Subscription from '../models/Subscription';
import { AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/apiError';
import { buildPagination, paginationSkip } from '../utils/pagination';
import { toUserDTO } from '../utils/userDTO';
import { BatchReadingEventsInput } from '../validation/readingEvent.schemas';

function uid(req: Request) {
  return (req as AuthedRequest).currentUser._id;
}

// ─── BOOKMARKS ────────────────────────────────────────────────────────────────

export const getBookmarks = asyncHandler(async (req: Request, res: Response) => {
  const page  = Math.max(1, parseInt(req.query.page  as string) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
  const skip  = paginationSkip(page, limit);

  const [bookmarks, total] = await Promise.all([
    Bookmark.find({ userId: uid(req) })
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('bookId',    'title coverImage slug genres averageRating accessTier')
      .populate('chapterId', 'title chapterNumber')
      .lean(),
    Bookmark.countDocuments({ userId: uid(req) })
  ]);

  res.status(200).json({
    data: bookmarks.map((b) => {
      const book    = b.bookId    as unknown as Record<string, unknown>;
      const chapter = b.chapterId as unknown as Record<string, unknown> | null;
      return {
        id: b._id.toString(),
        position: b.position,
        createdAt: b.createdAt,
        book: {
          id: (book._id as { toString(): string }).toString(),
          title: book.title,
          coverImage: book.coverImage,
          slug: book.slug,
          genres: book.genres,
          averageRating: book.averageRating,
          accessTier: book.accessTier
        },
        chapter: chapter
          ? {
              id: (chapter._id as { toString(): string }).toString(),
              title: chapter.title,
              chapterNumber: chapter.chapterNumber
            }
          : null
      };
    }),
    pagination: buildPagination(page, limit, total)
  });
});

export const addBookmark = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, status: 'published' }).lean();
  if (!book) throw ApiError.notFound('Book not found');

  const { chapterId, position } = req.body as { chapterId?: string; position?: number };

  // Validate chapterId if provided
  if (chapterId !== undefined) {
    if (!mongoose.isValidObjectId(chapterId)) {
      throw ApiError.badRequest('Invalid chapterId', 'INVALID_ID');
    }
    const chapterExists = await Chapter.exists({ _id: chapterId, bookId }).lean();
    if (!chapterExists) throw ApiError.notFound('Chapter not found');
  }

  // Validate position
  if (position !== undefined && (typeof position !== 'number' || position < 0)) {
    throw ApiError.badRequest('position must be a non-negative number', 'INVALID_POSITION');
  }

  const bookmark = await Bookmark.findOneAndUpdate(
    { userId: uid(req), bookId, chapterId: chapterId ?? null },
    {
      $set: { position: position ?? 0 },
      $setOnInsert: { userId: uid(req), bookId, chapterId: chapterId ?? null }
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );

  res.status(200).json({
    id: bookmark._id.toString(),
    bookId,
    chapterId: chapterId ?? null,
    position: bookmark.position,
    createdAt: bookmark.createdAt
  });
});

export const removeBookmark = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  // Include chapterId filter if provided in query so the correct bookmark is removed
  const chapterId = req.query.chapterId as string | undefined;

  const filter: Record<string, unknown> = { userId: uid(req), bookId };
  if (chapterId) {
    if (!mongoose.isValidObjectId(chapterId)) throw ApiError.badRequest('Invalid chapterId', 'INVALID_ID');
    filter.chapterId = chapterId;
  }

  const result = await Bookmark.deleteOne(filter);
  if (result.deletedCount === 0) throw ApiError.notFound('Bookmark not found');

  res.status(204).send();
});

// ─── FAVOURITES ───────────────────────────────────────────────────────────────

export const getFavourites = asyncHandler(async (req: Request, res: Response) => {
  const page  = Math.max(1, parseInt(req.query.page  as string) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
  const skip  = paginationSkip(page, limit);

  const [favs, total] = await Promise.all([
    Favourite.find({ userId: uid(req) })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('bookId', 'title coverImage slug genres averageRating accessTier')
      .lean(),
    Favourite.countDocuments({ userId: uid(req) })
  ]);

  res.status(200).json({
    data: favs.map((f) => {
      const book = f.bookId as unknown as Record<string, unknown>;
      return {
        id: f._id.toString(),
        createdAt: f.createdAt,
        book: {
          id: (book._id as { toString(): string }).toString(),
          title: book.title,
          coverImage: book.coverImage,
          slug: book.slug,
          genres: book.genres,
          averageRating: book.averageRating,
          accessTier: book.accessTier
        }
      };
    }),
    pagination: buildPagination(page, limit, total)
  });
});

export const toggleFavourite = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const book = await Book.findOne({ _id: bookId, status: 'published' }).lean();
  if (!book) throw ApiError.notFound('Book not found');

  const existing = await Favourite.findOne({ userId: uid(req), bookId }).lean();
  if (existing) {
    await Favourite.deleteOne({ _id: existing._id });
    res.status(200).json({ isFavourited: false, bookId });
  } else {
    await Favourite.create({ userId: uid(req), bookId });
    res.status(200).json({ isFavourited: true, bookId });
  }
});

// ─── READING PROGRESS ─────────────────────────────────────────────────────────

export const upsertProgress = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');

  const { chapterId, position, percentComplete, isCompleted } = req.body as {
    chapterId: string;
    position?: number;
    percentComplete?: number;
    isCompleted?: boolean;
  };

  if (!chapterId || !mongoose.isValidObjectId(chapterId)) {
    throw ApiError.badRequest('Valid chapterId is required', 'INVALID_ID');
  }

  // Verify the chapter actually belongs to this book
  const chapter = await Chapter.findOne({ _id: chapterId, bookId }).lean();
  if (!chapter) throw ApiError.notFound('Chapter not found for this book');

  // Validate numeric inputs
  if (position !== undefined && (typeof position !== 'number' || position < 0)) {
    throw ApiError.badRequest('position must be a non-negative number', 'INVALID_INPUT');
  }
  if (percentComplete !== undefined &&
      (typeof percentComplete !== 'number' || percentComplete < 0 || percentComplete > 100)) {
    throw ApiError.badRequest('percentComplete must be between 0 and 100', 'INVALID_INPUT');
  }

  const progress = await ReadingProgress.findOneAndUpdate(
    { userId: uid(req), bookId },
    {
      $set: {
        chapterId,
        ...(position        !== undefined && { position }),
        ...(percentComplete !== undefined && { percentComplete }),
        ...(isCompleted     !== undefined && { isCompleted }),
        lastReadAt: new Date()
      }
    },
    { upsert: true, new: true }
  );

  await updateStreak(uid(req));

  res.status(200).json({
    id: progress._id.toString(),
    bookId,
    chapterId,
    position: progress.position,
    percentComplete: progress.percentComplete,
    isCompleted: progress.isCompleted,
    lastReadAt: progress.lastReadAt
  });
});

export const getContinueReading = asyncHandler(async (req: Request, res: Response) => {
  const progress = await ReadingProgress.find({ userId: uid(req), isCompleted: false })
    .sort({ lastReadAt: -1 })
    .limit(20)
    .populate('bookId',   'title coverImage slug genres accessTier')
    .populate('chapterId', 'title chapterNumber')
    .lean();

  res.status(200).json({
    data: progress.map((p) => {
      const book    = p.bookId    as unknown as Record<string, unknown>;
      const chapter = p.chapterId as unknown as Record<string, unknown>;
      return {
        id: p._id.toString(),
        percentComplete: p.percentComplete,
        lastReadAt: p.lastReadAt,
        book: {
          id: (book._id as { toString(): string }).toString(),
          title: book.title,
          coverImage: book.coverImage,
          slug: book.slug,
          genres: book.genres,
          accessTier: book.accessTier
        },
        currentChapter: chapter
          ? {
              id: (chapter._id as { toString(): string }).toString(),
              title: chapter.title,
              chapterNumber: chapter.chapterNumber
            }
          : null
      };
    })
  });
});

// ─── READING EVENTS ───────────────────────────────────────────────────────────

export const ingestReadingEvents = asyncHandler(async (req: Request, res: Response) => {
  const { events } = req.body as BatchReadingEventsInput;
  const userId = uid(req);
  const results = { accepted: 0, duplicate: 0, invalid: 0 };

  await Promise.all(
    events.map(async (e) => {
      try {
        if (!mongoose.isValidObjectId(e.bookId) || !mongoose.isValidObjectId(e.chapterId)) {
          results.invalid++;
          return;
        }
        await ReadingEvent.create({
          userId,
          bookId:         e.bookId,
          chapterId:      e.chapterId,
          eventType:      e.eventType,
          durationSeconds: e.durationSeconds,
          wordsRead:      e.wordsRead,
          idempotencyKey: e.idempotencyKey,
          occurredAt:     new Date(e.occurredAt)
        });
        results.accepted++;
      } catch (err: unknown) {
        const mongoErr = err as { code?: number };
        if (mongoErr.code === 11000) {
          results.duplicate++;
        } else {
          results.invalid++;
        }
      }
    })
  );

  res.status(200).json({ message: 'Events processed', results });
});

// ─── READING ANALYTICS ────────────────────────────────────────────────────────

export const getReadingAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const userId = uid(req);
  const { from, to } = req.query as { from?: string; to?: string };

  // Validate date strings before handing to Mongo
  const dateFilter: Record<string, Date> = {};
  if (from) {
    const d = new Date(from);
    if (isNaN(d.getTime())) throw ApiError.badRequest('Invalid from date', 'INVALID_DATE');
    dateFilter.$gte = d;
  }
  if (to) {
    const d = new Date(to);
    if (isNaN(d.getTime())) throw ApiError.badRequest('Invalid to date', 'INVALID_DATE');
    dateFilter.$lte = d;
  }

  const matchStage: Record<string, unknown> = {
    userId: new mongoose.Types.ObjectId(userId.toString())
  };
  if (Object.keys(dateFilter).length) matchStage.occurredAt = dateFilter;

  const [totalSeconds, completedBooks, completedChapters, dailyActivity] = await Promise.all([
    ReadingEvent.aggregate([
      { $match: { ...matchStage, eventType: 'session_end' } },
      { $group: { _id: null, total: { $sum: '$durationSeconds' } } }
    ]),
    ReadingEvent.countDocuments({ ...matchStage, eventType: 'book_complete' }),
    ReadingEvent.countDocuments({ ...matchStage, eventType: 'chapter_complete' }),
    ReadingEvent.aggregate([
      { $match: matchStage },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$occurredAt' } },
          durationSeconds: { $sum: '$durationSeconds' },
          wordsRead:       { $sum: '$wordsRead' }
        }
      },
      { $sort: { _id: 1 } }
    ])
  ]);

  res.status(200).json({
    totalReadingTimeSeconds: totalSeconds[0]?.total ?? 0,
    booksCompleted:   completedBooks,
    chaptersCompleted: completedChapters,
    dailyActivity: dailyActivity.map((d: { _id: string; durationSeconds: number; wordsRead: number }) => ({
      date: d._id,
      durationSeconds: d.durationSeconds ?? 0,
      wordsRead:       d.wordsRead       ?? 0
    }))
  });
});

// ─── PROFILE ──────────────────────────────────────────────────────────────────

export const getMyProfile = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  const userId = authed.currentUser._id;

  const [streak, badgeCount, booksRead, subscription] = await Promise.all([
    Streak.findOne({ userId }).lean(),
    UserBadge.countDocuments({ userId }),
    ReadingProgress.countDocuments({ userId, isCompleted: true }),
    Subscription.findOne({ userId, status: { $in: ['active', 'trialing'] } })
      .select('plan status currentPeriodEnd cancelAtPeriodEnd')
      .lean()
  ]);

  res.status(200).json({
    profile: toUserDTO(authed.currentUser),
    stats: {
      booksRead,
      badgesEarned: badgeCount,
      currentStreak: streak?.currentStreak ?? 0,
      longestStreak: streak?.longestStreak ?? 0
    },
    subscription: subscription
      ? {
          plan: subscription.plan,
          status: subscription.status,
          currentPeriodEnd: subscription.currentPeriodEnd,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd
        }
      : null
  });
});

// ─── NOTIFICATIONS ────────────────────────────────────────────────────────────

export const getNotifications = asyncHandler(async (req: Request, res: Response) => {
  const userId = uid(req);
  const page   = Math.max(1, parseInt(req.query.page  as string) || 1);
  const limit  = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
  const skip   = paginationSkip(page, limit);

  const [notifications, total] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments({ userId })
  ]);

  res.status(200).json({
    data: notifications.map((n) => ({
      id: n._id.toString(),
      type: n.type,
      title: n.title,
      body: n.body,
      payload: n.payload,
      isRead: n.isRead,
      createdAt: n.createdAt
    })),
    pagination: buildPagination(page, limit, total)
  });
});

export const markNotificationRead = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw ApiError.badRequest('Invalid notification ID', 'INVALID_ID');

  const notif = await Notification.findOne({ _id: id, userId: uid(req) });
  if (!notif) throw ApiError.notFound('Notification not found');

  notif.isRead = true;
  await notif.save();

  res.status(200).json({ id: notif._id.toString(), isRead: true });
});

export const markAllNotificationsRead = asyncHandler(async (req: Request, res: Response) => {
  await Notification.updateMany({ userId: uid(req), isRead: false }, { $set: { isRead: true } });
  res.status(200).json({ message: 'All notifications marked as read' });
});

// ─── STREAK ───────────────────────────────────────────────────────────────────

export const getStreak = asyncHandler(async (req: Request, res: Response) => {
  const userId = uid(req);
  let streak = await Streak.findOne({ userId });
  if (!streak) streak = await Streak.create({ userId });

  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

  // Only load the last 90 days of activityDates to avoid reading unbounded arrays
  const recentDates = streak.activityDates.filter((d) => d >= ninetyDaysAgo);
  const activitySet = new Set(recentDates.map((d) => d.toISOString().split('T')[0]));

  const calendar: { date: string; active: boolean }[] = [];
  for (let i = 89; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().split('T')[0];
    calendar.push({ date: key, active: activitySet.has(key) });
  }

  res.status(200).json({
    currentStreak:    streak.currentStreak,
    longestStreak:    streak.longestStreak,
    lastActivityDate: streak.lastActivityDate,
    calendar
  });
});

// ─── BADGES ───────────────────────────────────────────────────────────────────

export const getBadges = asyncHandler(async (req: Request, res: Response) => {
  const userId = uid(req);
  const [allBadges, earnedBadges] = await Promise.all([
    Badge.find().limit(200).lean(),
    UserBadge.find({ userId }).lean()
  ]);

  const earnedMap = new Map(earnedBadges.map((ub) => [ub.badgeId.toString(), ub]));

  res.status(200).json({
    data: allBadges.map((b) => {
      const earned = earnedMap.get(b._id.toString());
      return {
        id: b._id.toString(),
        slug: b.slug,
        name: b.name,
        description: b.description,
        icon: b.icon,
        criteria: b.criteria,
        isEarned: !!earned,
        earnedAt: earned?.awardedAt ?? null
      };
    })
  });
});

// ─── SUBSCRIPTION ─────────────────────────────────────────────────────────────

export const getSubscription = asyncHandler(async (req: Request, res: Response) => {
  const userId = uid(req);
  const subscription = await Subscription.findOne({
    userId,
    status: { $in: ['active', 'trialing', 'past_due', 'cancelled'] }
  })
    .sort({ createdAt: -1 })
    .lean();

  if (!subscription) {
    res.status(200).json({ subscription: null, hasActiveSubscription: false });
    return;
  }

  res.status(200).json({
    hasActiveSubscription: ['active', 'trialing'].includes(subscription.status),
    subscription: {
      id: subscription._id.toString(),
      plan: subscription.plan,
      status: subscription.status,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd:   subscription.currentPeriodEnd,
      cancelAtPeriodEnd:  subscription.cancelAtPeriodEnd,
      entitlements:       subscription.entitlements
    }
  });
});

// ─── Internal: atomic streak update (fixes race condition) ───────────────────
// Uses findOneAndUpdate with conditional $inc so concurrent calls are safe.

async function updateStreak(userId: mongoose.Types.ObjectId): Promise<void> {
  const today     = new Date();
  const todayStr  = today.toISOString().split('T')[0];
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().split('T')[0];

  // Read current state
  const streak = await Streak.findOne({ userId }).lean();
  if (!streak) {
    await Streak.create({ userId });
    return;
  }

  const lastStr = streak.lastActivityDate?.toISOString().split('T')[0];

  // Already recorded today — nothing to do
  if (lastStr === todayStr) return;

  const isConsecutive = lastStr === yesterdayStr;
  const newStreak     = isConsecutive ? streak.currentStreak + 1 : 1;
  const newLongest    = Math.max(streak.longestStreak, newStreak);

  // Atomic update — avoids double-increment race condition
  // $push with $slice keeps activityDates bounded to last 400 entries (~13 months)
  await Streak.findOneAndUpdate(
    { userId, lastActivityDate: streak.lastActivityDate }, // optimistic concurrency check
    {
      $set: {
        currentStreak:    newStreak,
        longestStreak:    newLongest,
        lastActivityDate: today
      },
      $push: {
        activityDates: {
          $each:  [today],
          $slice: -400    // keep only the 400 most recent dates
        }
      }
    }
  );
  // If the update matched 0 docs (another request won the race), that's fine —
  // the other request already recorded today's activity correctly.
}
