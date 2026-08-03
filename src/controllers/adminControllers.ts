import { Request, Response } from 'express';
import mongoose from 'mongoose';
import User from '../models/User';
import Book from '../models/Book';
import Report from '../models/Report';
import AuditLog from '../models/AuditLog';
import ReadingEvent from '../models/ReadingEvent';
import Subscription from '../models/Subscription';
import Review from '../models/Review';
import { AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/apiError';
import { buildPagination, paginationSkip } from '../utils/pagination';

// ─── Internal: write audit log ───────────────────────────────────────────────

async function audit(
  actorId: mongoose.Types.ObjectId,
  action: string,
  targetType: string,
  targetId: mongoose.Types.ObjectId,
  before?: Record<string, unknown>,
  after?: Record<string, unknown>,
  reason?: string
) {
  await AuditLog.create({ actorId, action, targetType, targetId, before, after, reason });
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

export const getDashboard = asyncHandler(async (_req: Request, res: Response) => {
  const [
    totalUsers, activeUsers, totalBooks, publishedBooks,
    totalReviews, activeSubscriptions, recentUsers, recentBooks
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ status: 'active' }),
    Book.countDocuments(),
    Book.countDocuments({ status: 'published' }),
    Review.countDocuments({ status: 'active' }),
    Subscription.countDocuments({ status: { $in: ['active', 'trialing'] } }),
    User.find().sort({ createdAt: -1 }).limit(5)
      .select('name username email role status createdAt').lean(),
    Book.find().sort({ createdAt: -1 }).limit(5)
      .select('title status authorId createdAt').lean()
  ]);

  res.status(200).json({
    kpis: { totalUsers, activeUsers, totalBooks, publishedBooks, totalReviews, activeSubscriptions },
    recentUsers: recentUsers.map((u) => ({
      id: u._id.toString(), name: u.name, username: u.username,
      email: u.email, role: u.role, status: u.status, createdAt: u.createdAt
    })),
    recentBooks: recentBooks.map((b) => ({
      id: b._id.toString(), title: b.title, status: b.status, createdAt: b.createdAt
    }))
  });
});

// ─── Users ────────────────────────────────────────────────────────────────────

export const getUsers = asyncHandler(async (req: Request, res: Response) => {
  const { q, role, status, page = '1', limit = '20' } = req.query as Record<string, string>;
  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
  const filter: Record<string, unknown> = {};
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (q) filter.$or = [
    { name: { $regex: q, $options: 'i' } },
    { email: { $regex: q, $options: 'i' } },
    { username: { $regex: q, $options: 'i' } }
  ];
  const skip = paginationSkip(pageNum, limitNum);
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum)
      .select('name username email role status createdAt').lean(),
    User.countDocuments(filter)
  ]);
  res.status(200).json({
    data: users.map((u) => ({
      id: u._id.toString(), name: u.name, username: u.username,
      email: u.email, role: u.role, status: u.status, createdAt: u.createdAt
    })),
    pagination: buildPagination(pageNum, limitNum, total)
  });
});

export const getUserDetail = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw ApiError.badRequest('Invalid user ID', 'INVALID_ID');
  const user = await User.findById(id).lean();
  if (!user) throw ApiError.notFound('User not found');
  const [bookCount, subCount] = await Promise.all([
    Book.countDocuments({ authorId: id }),
    Subscription.countDocuments({ userId: id })
  ]);
  res.status(200).json({
    id: user._id.toString(), name: user.name, username: user.username,
    email: user.email, role: user.role, status: user.status,
    avatar: user.avatar, bio: user.bio, nationality: user.nationality,
    createdAt: user.createdAt,
    stats: { books: bookCount, subscriptions: subCount }
  });
});

export const updateUserStatus = asyncHandler(async (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).currentUser;
  const { id } = req.params;
  const { status, reason } = req.body as { status: string; reason?: string };
  if (!mongoose.isValidObjectId(id)) throw ApiError.badRequest('Invalid user ID', 'INVALID_ID');
  const allowed = ['active', 'suspended', 'deleted'];
  if (!allowed.includes(status)) throw ApiError.badRequest('Invalid status', 'INVALID_STATUS');
  const user = await User.findById(id);
  if (!user) throw ApiError.notFound('User not found');
  if (user.role === 'admin') throw ApiError.forbidden('Cannot modify another admin');
  const before = { status: user.status };
  user.status = status as 'active' | 'suspended' | 'deleted';
  await user.save();
  await audit(actor._id, `USER_${status.toUpperCase()}`, 'user',
    user._id, before, { status }, reason);
  res.status(200).json({ id: user._id.toString(), status: user.status });
});

// ─── Books ────────────────────────────────────────────────────────────────────

export const getAdminBooks = asyncHandler(async (req: Request, res: Response) => {
  const { q, status, genre, page = '1', limit = '20' } = req.query as Record<string, string>;
  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  if (genre) filter.genres = { $in: [genre] };
  if (q) filter.$text = { $search: q };
  const skip = paginationSkip(pageNum, limitNum);
  const [books, total] = await Promise.all([
    Book.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum)
      .select('title status genres averageRating reviewCount authorId isFeatured createdAt').lean(),
    Book.countDocuments(filter)
  ]);
  res.status(200).json({
    data: books.map((b) => ({
      id: b._id.toString(), title: b.title, status: b.status,
      genres: b.genres, averageRating: b.averageRating,
      reviewCount: b.reviewCount, isFeatured: b.isFeatured,
      authorId: b.authorId?.toString(), createdAt: b.createdAt
    })),
    pagination: buildPagination(pageNum, limitNum, total)
  });
});

export const moderateBook = asyncHandler(async (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).currentUser;
  const { id } = req.params;
  const { status, reason, isFeatured } = req.body as {
    status?: string; reason?: string; isFeatured?: boolean;
  };
  if (!mongoose.isValidObjectId(id)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');
  const book = await Book.findById(id);
  if (!book) throw ApiError.notFound('Book not found');
  const allowed = ['published', 'rejected', 'archived'];
  const before: Record<string, unknown> = { status: book.status, isFeatured: book.isFeatured };
  if (status && allowed.includes(status)) {
    book.status = status as 'published' | 'rejected' | 'archived';
    if (status === 'published') book.publishedAt = new Date();
    if (status === 'rejected' && reason) book.rejectionReason = reason;
  }
  if (isFeatured !== undefined) book.isFeatured = isFeatured;
  await book.save();
  await audit(actor._id, `BOOK_${(status ?? 'UPDATED').toUpperCase()}`, 'book',
    book._id, before, { status, isFeatured }, reason);
  res.status(200).json({
    id: book._id.toString(), status: book.status,
    isFeatured: book.isFeatured, rejectionReason: book.rejectionReason
  });
});

// ─── Reports ──────────────────────────────────────────────────────────────────

export const getReports = asyncHandler(async (req: Request, res: Response) => {
  const { status, targetType, page = '1', limit = '20' } = req.query as Record<string, string>;
  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  if (targetType) filter.targetType = targetType;
  const skip = paginationSkip(pageNum, limitNum);
  const [reports, total] = await Promise.all([
    Report.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum)
      .populate('reporterId', 'name username').lean(),
    Report.countDocuments(filter)
  ]);
  res.status(200).json({
    data: reports.map((r) => {
      const reporter = r.reporterId as unknown as Record<string, unknown>;
      return {
        id: r._id.toString(), targetType: r.targetType, targetId: r.targetId?.toString(),
        reason: r.reason, details: r.details, status: r.status, createdAt: r.createdAt,
        reporter: reporter
          ? { id: (reporter._id as { toString(): string }).toString(),
              name: reporter.name, username: reporter.username }
          : null
      };
    }),
    pagination: buildPagination(pageNum, limitNum, total)
  });
});

export const moderateReport = asyncHandler(async (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).currentUser;
  const { id } = req.params;
  const { status, resolution } = req.body as { status: string; resolution?: string };
  if (!mongoose.isValidObjectId(id)) throw ApiError.badRequest('Invalid report ID', 'INVALID_ID');
  const report = await Report.findById(id);
  if (!report) throw ApiError.notFound('Report not found');
  const allowed = ['under_review', 'resolved', 'dismissed'];
  if (!allowed.includes(status)) throw ApiError.badRequest('Invalid status', 'INVALID_STATUS');
  const before = { status: report.status };
  report.status = status as 'under_review' | 'resolved' | 'dismissed';
  report.moderatorId = actor._id;
  if (resolution) report.resolution = resolution;
  await report.save();
  await audit(actor._id, `REPORT_${status.toUpperCase()}`, 'report',
    report._id, before, { status, resolution });
  res.status(200).json({ id: report._id.toString(), status: report.status });
});

// ─── Analytics ────────────────────────────────────────────────────────────────

export const getAdminAnalytics = asyncHandler(async (_req: Request, res: Response) => {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [dailySignups, dailyEvents, subStats] = await Promise.all([
    User.aggregate([
      { $match: { createdAt: { $gte: thirtyDaysAgo } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    ReadingEvent.aggregate([
      { $match: { occurredAt: { $gte: thirtyDaysAgo } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$occurredAt' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]),
    Subscription.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ])
  ]);

  const subBreakdown: Record<string, number> = {};
  (subStats as { _id: string; count: number }[]).forEach((s) => {
    subBreakdown[s._id] = s.count;
  });

  res.status(200).json({
    dailySignups: dailySignups.map((d: { _id: string; count: number }) => ({
      date: d._id, count: d.count
    })),
    dailyReadingEvents: dailyEvents.map((d: { _id: string; count: number }) => ({
      date: d._id, count: d.count
    })),
    subscriptionBreakdown: subBreakdown
  });
});

// ─── Audit Logs ───────────────────────────────────────────────────────────────

export const getAuditLogs = asyncHandler(async (req: Request, res: Response) => {
  const { action, targetType, page = '1', limit = '20' } = req.query as Record<string, string>;
  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
  const filter: Record<string, unknown> = {};
  if (action) filter.action = { $regex: action, $options: 'i' };
  if (targetType) filter.targetType = targetType;
  const skip = paginationSkip(pageNum, limitNum);
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum)
      .populate('actorId', 'name username').lean(),
    AuditLog.countDocuments(filter)
  ]);
  res.status(200).json({
    data: logs.map((l) => {
      const actor = l.actorId as unknown as Record<string, unknown>;
      return {
        id: l._id.toString(), action: l.action, targetType: l.targetType,
        targetId: l.targetId?.toString(), reason: l.reason,
        before: l.before, after: l.after, createdAt: l.createdAt,
        actor: actor
          ? { id: (actor._id as { toString(): string }).toString(),
              name: actor.name, username: actor.username }
          : null
      };
    }),
    pagination: buildPagination(pageNum, limitNum, total)
  });
});
