/**
 * F4 — Load seed books.
 *
 *   npm run seed                              # loads data/seed/books.json
 *   npm run seed -- --file path/to/books.json # loads another file (e.g. the D1 catalogue)
 *   npm run seed -- --dry-run                 # validate the file only, write nothing
 *
 * Idempotent: authors are matched by username, books by slug, chapters by number.
 * Re-running updates existing records instead of duplicating them.
 */
import * as dotenv from 'dotenv';
dotenv.config();

import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { z } from 'zod';
import User from '../models/User';
import Book from '../models/Book';
import Chapter from '../models/Chapter';
import Streak from '../models/Streak';

// ─── File format ──────────────────────────────────────────────────────────────

const chapterSchema = z.object({
  title: z.string().min(1).max(300),
  body: z.string().min(1).max(500_000),
  isPreview: z.boolean().optional()
});

const bookSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/, 'slug: lowercase letters, numbers and dashes only'),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(5000),
  coverImage: z.string().url(),
  author: z.string().min(1), // username from `authors`
  genres: z.array(z.string()).min(1).max(5),
  tags: z.array(z.string()).optional().default([]),
  accessTier: z.enum(['free', 'premium']).optional().default('free'),
  isFeatured: z.boolean().optional().default(false),
  chapters: z.array(chapterSchema).min(1)
});

const fileSchema = z.object({
  authors: z.array(
    z.object({
      username: z.string().regex(/^[a-z0-9_]+$/),
      name: z.string().min(1),
      email: z.string().email(),
      bio: z.string().max(500).optional(),
      avatar: z.string().url().optional()
    })
  ),
  books: z.array(bookSchema).min(1)
});

type SeedFile = z.infer<typeof fileSchema>;

const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

// ─── Main ─────────────────────────────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2);
  const fileIdx = args.indexOf('--file');
  return {
    file: fileIdx >= 0 ? args[fileIdx + 1] : path.join(process.cwd(), 'data', 'seed', 'books.json'),
    dryRun: args.includes('--dry-run')
  };
}

function loadFile(file: string): SeedFile {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const parsed = fileSchema.safeParse(raw);
  if (!parsed.success) {
    console.error('[SEED] Invalid seed file:');
    parsed.error.issues.forEach((i) => console.error(`  - ${i.path.join('.')}: ${i.message}`));
    process.exit(1);
  }
  const usernames = new Set(parsed.data.authors.map((a) => a.username));
  const missing = parsed.data.books.filter((b) => !usernames.has(b.author));
  if (missing.length) {
    console.error('[SEED] Books reference unknown authors:', missing.map((b) => `${b.slug} → ${b.author}`).join(', '));
    process.exit(1);
  }
  return parsed.data;
}

export async function seed(data: SeedFile) {
  const authorIds = new Map<string, mongoose.Types.ObjectId>();

  for (const a of data.authors) {
    const user = await User.findOneAndUpdate(
      { username: a.username },
      {
        $set: { name: a.name, bio: a.bio, avatar: a.avatar, role: 'writer' },
        $setOnInsert: {
          // Seed authors are catalogue placeholders — they have no Clerk login
          clerkUserId: `seed_${a.username}`,
          email: a.email.toLowerCase(),
          username: a.username,
          status: 'active'
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    authorIds.set(a.username, user._id);
    await Streak.updateOne({ userId: user._id }, { $setOnInsert: { userId: user._id } }, { upsert: true });
  }

  let created = 0;
  let updated = 0;

  for (const b of data.books) {
    const chapters = b.chapters.map((c, i) => ({
      ...c,
      chapterNumber: i + 1,
      wordCount: countWords(c.body),
      // First chapter is a free preview by default
      isPreview: c.isPreview ?? i === 0
    }));
    const totalWords = chapters.reduce((s, c) => s + c.wordCount, 0);

    const existing = await Book.exists({ slug: b.slug });
    const book = await Book.findOneAndUpdate(
      { slug: b.slug },
      {
        $set: {
          title: b.title,
          description: b.description,
          coverImage: b.coverImage,
          authorId: authorIds.get(b.author),
          genres: b.genres,
          tags: b.tags,
          accessTier: b.accessTier,
          isFeatured: b.isFeatured,
          status: 'published',
          visibility: 'public',
          totalChapters: chapters.length,
          totalWords
        },
        $setOnInsert: { slug: b.slug, publishedAt: new Date() }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    existing ? updated++ : created++;

    for (const c of chapters) {
      await Chapter.updateOne(
        { bookId: book._id, chapterNumber: c.chapterNumber },
        {
          $set: {
            title: c.title,
            body: c.body,
            wordCount: c.wordCount,
            isPreview: c.isPreview,
            status: 'published'
          }
        },
        { upsert: true }
      );
    }
    // Remove chapters that were dropped from the seed file
    await Chapter.deleteMany({ bookId: book._id, chapterNumber: { $gt: chapters.length } });

    console.log(`[SEED] ${existing ? 'updated' : 'created'}  ${b.slug} (${chapters.length} chapters, ${totalWords} words)`);
  }

  return { authors: data.authors.length, created, updated };
}

async function main() {
  const { file, dryRun } = parseArgs();
  const data = loadFile(file);
  console.log(`[SEED] ${file}: ${data.authors.length} authors, ${data.books.length} books — valid`);
  if (dryRun) return;

  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is not set');
  await mongoose.connect(uri);
  try {
    const result = await seed(data);
    console.log(`[SEED] done — ${result.created} created, ${result.updated} updated, ${result.authors} authors`);
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[SEED] failed:', err.message);
    process.exit(1);
  });
}
