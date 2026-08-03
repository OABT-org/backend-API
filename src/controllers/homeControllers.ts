import { Request, Response } from 'express';
import Book from '../models/Book';
import User from '../models/User';
import ReadingProgress from '../models/ReadingProgress';
import { AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/apiError';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Minimal author summary — selects only the 3 fields we need */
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

  // Attach author summaries to recommended books
  const recommendedWithAuthors = await Promise.all(
    recommended.map(async (book) => ({
      id: book._id.toString(),
      title: book.title,
      coverImage: book.coverImage,
      slug: book.slug,
      description: book.description,
      averageRating: book.averageRating,
      reviewCount: book.reviewCount,
      genres: book.genres,
      accessTier: book.accessTier,
      author: await authorSummary(book.authorId)
    }))
  );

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

// Guard against ApiError being unused
void ApiError;
