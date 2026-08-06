import { Request, Response } from 'express';
import Book from '../models/Book';
import User from '../models/User';
import ReadingProgress from '../models/ReadingProgress';
import { AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../utils/asyncHandler';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Batch-fetch author summaries for a list of authorIds — one query, no N+1 */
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
      { id: a._id.toString(), name: a.name, username: a.username, avatar: a.avatar ?? null }
    ])
  );
}

// ─── GET /home ────────────────────────────────────────────────────────────────

export const getHome = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as Partial<AuthedRequest>;
  const userId = authed.currentUser?._id;

  // Featured books — cover image + minimal metadata only (as seen in Figma)
  const featured = await Book.find({ status: 'published', isFeatured: true })
    .sort({ publishedAt: -1 })
    .limit(10)
    .select('title coverImage slug averageRating genres')
    .lean();

  // Recommendations — personalised by favourite genres if logged in,
  // otherwise top-rated published books
  let recommendedQuery: Record<string, unknown> = { status: 'published' };

  if (userId && authed.currentUser?.favoriteGenres?.length) {
    recommendedQuery = {
      status: 'published',
      genres: { $in: authed.currentUser.favoriteGenres }
    };
  }

  const recommended = await Book.find(recommendedQuery)
    .sort({ averageRating: -1, reviewCount: -1 })
    .limit(10)
    .select('title coverImage slug description averageRating reviewCount genres authorId accessTier')
    .lean();

  // Attach author summaries — batch query, not N+1
  const authorMap = await batchAuthorSummaries(recommended.map((b) => b.authorId));

  const recommendedWithAuthors = recommended.map((book) => ({
    id: book._id.toString(),
    title: book.title,
    coverImage: book.coverImage,
    slug: book.slug,
    description: book.description,
    averageRating: book.averageRating,
    reviewCount: book.reviewCount,
    genres: book.genres,
    accessTier: book.accessTier,
    author: authorMap.get(book.authorId?.toString()) ?? null
  }));

  // Continue reading — only for authenticated users
  let continueReading: unknown[] = [];
  if (userId) {
    const inProgress = await ReadingProgress.find({
      userId,
      isCompleted: false
    })
      .sort({ lastReadAt: -1 })
      .limit(5)
      .populate('bookId', 'title coverImage slug genres')
      .lean();

    continueReading = inProgress.map((p) => {
      const book = p.bookId as unknown as Record<string, unknown>;
      return {
        progressId: p._id.toString(),
        percentComplete: p.percentComplete,
        lastReadAt: p.lastReadAt,
        book: {
          id: (book._id as { toString(): string }).toString(),
          title: book.title,
          coverImage: book.coverImage,
          slug: book.slug,
          genres: book.genres
        }
      };
    });
  }

  // Micro-learning — a single featured book with an inspirational framing
  const microLearning = await Book.findOne({ status: 'published', isFeatured: true })
    .sort({ averageRating: -1 })
    .select('title coverImage slug description')
    .lean();

  res.status(200).json({
    featured: featured.map((b) => ({
      id: b._id.toString(),
      title: b.title,
      coverImage: b.coverImage,
      slug: b.slug,
      averageRating: b.averageRating,
      genres: b.genres
    })),
    recommended: recommendedWithAuthors,
    continueReading,
    microLearning: microLearning
      ? {
          id: microLearning._id.toString(),
          title: microLearning.title,
          coverImage: microLearning.coverImage,
          slug: microLearning.slug,
          description: microLearning.description
        }
      : null
  });
});
