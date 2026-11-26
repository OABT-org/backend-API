import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { randomUUID } from 'crypto';
import Book from '../models/Book';
import AuditLog from '../models/AuditLog';
import { AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/apiError';
import { hasActiveSubscription } from '../utils/entitlements';
import { STORAGE } from '../config';
import {
  assertStorageConfigured,
  createUploadUrl,
  createDownloadUrl,
  headObject,
  deleteObject,
  epubKeyPrefix,
  isKeyForBook
} from '../services/storage';
import { EpubUploadUrlInput, EpubConfirmInput } from '../validation/epub.schemas';

/**
 * F10 — EPUB storage and signed download links.
 *
 * Upload flow (writer):
 *   1. POST /writer/books/:bookId/epub/upload-url  → signed PUT URL + key
 *   2. Client PUTs the file straight to storage (API never proxies the bytes)
 *   3. POST /writer/books/:bookId/epub/confirm { key } → server verifies the object and attaches it
 *
 * Download flow (reader):
 *   GET /books/:bookId/epub → short-lived signed GET URL, only when entitled
 */

function currentUser(req: Request) {
  return (req as AuthedRequest).currentUser;
}

async function findOwnBook(req: Request) {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');
  const book = await Book.findOne({ _id: bookId, authorId: currentUser(req)._id });
  if (!book) throw ApiError.notFound('Book not found');
  return book;
}

// ─── Writer: request upload URL ───────────────────────────────────────────────

export const requestEpubUploadUrl = asyncHandler(async (req: Request, res: Response) => {
  assertStorageConfigured();
  const book = await findOwnBook(req);
  const { sizeBytes } = req.body as EpubUploadUrlInput;

  if (sizeBytes > STORAGE.maxEpubBytes) {
    throw ApiError.badRequest(
      `EPUB exceeds the maximum size of ${Math.floor(STORAGE.maxEpubBytes / 1024 / 1024)} MB`,
      'FILE_TOO_LARGE'
    );
  }

  const key = `${epubKeyPrefix(book._id.toString())}${randomUUID()}.epub`;
  const upload = await createUploadUrl(key, sizeBytes);

  res.status(201).json({ key, upload, maxBytes: STORAGE.maxEpubBytes });
});

// ─── Writer: confirm upload ───────────────────────────────────────────────────

export const confirmEpubUpload = asyncHandler(async (req: Request, res: Response) => {
  assertStorageConfigured();
  const book = await findOwnBook(req);
  const { key } = req.body as EpubConfirmInput;

  if (!isKeyForBook(key, book._id.toString())) {
    throw ApiError.badRequest('Key does not belong to this book', 'INVALID_KEY');
  }

  const object = await headObject(key);
  if (!object) {
    throw ApiError.unprocessable('File not found in storage — upload it before confirming', 'UPLOAD_NOT_FOUND');
  }
  if (object.sizeBytes > STORAGE.maxEpubBytes) {
    await deleteObject(key);
    throw ApiError.badRequest('Uploaded file is too large', 'FILE_TOO_LARGE');
  }

  const previousKey = book.epub?.key;
  book.epub = { key, sizeBytes: object.sizeBytes, uploadedAt: new Date() };
  await book.save();

  if (previousKey && previousKey !== key) await deleteObject(previousKey);

  res.status(200).json({
    bookId: book._id.toString(),
    hasEpub: true,
    sizeBytes: object.sizeBytes,
    uploadedAt: book.epub.uploadedAt.toISOString()
  });
});

// ─── Writer: remove EPUB ──────────────────────────────────────────────────────

export const deleteEpub = asyncHandler(async (req: Request, res: Response) => {
  const book = await findOwnBook(req);
  const key = book.epub?.key;
  if (!key) throw ApiError.notFound('This book has no EPUB');

  book.epub = undefined;
  await book.save();
  await deleteObject(key);

  res.status(204).send();
});

// ─── Reader: signed download link ─────────────────────────────────────────────

export const getEpubDownloadUrl = asyncHandler(async (req: Request, res: Response) => {
  const { bookId } = req.params;
  if (!mongoose.isValidObjectId(bookId)) throw ApiError.badRequest('Invalid book ID', 'INVALID_ID');
  const user = currentUser(req);

  const book = await Book.findOne({ _id: bookId, status: 'published' }).lean();
  if (!book) throw ApiError.notFound('Book not found');
  if (!book.epub?.key) throw ApiError.notFound('No EPUB is available for this book');

  // Same entitlement rule as chapter reading: free books open, premium needs a subscription.
  // Authors and admins can always download.
  const isOwnerOrAdmin = book.authorId.equals(user._id) || user.role === 'admin';
  if (book.accessTier === 'premium' && !isOwnerOrAdmin && !(await hasActiveSubscription(user._id))) {
    throw new ApiError(
      403,
      'This book requires an active subscription.',
      'ENTITLEMENT_REQUIRED',
      { accessTier: book.accessTier }
    );
  }

  const { url, expiresAt } = await createDownloadUrl(book.epub.key, `${book.slug}.epub`);

  // Download audit trail (who received a link to which file, and when)
  AuditLog.create({
    actorId: user._id,
    action: 'EPUB_DOWNLOAD_LINK_ISSUED',
    targetType: 'book',
    targetId: book._id
  }).catch((err: Error) => console.warn('[AUDIT] failed to log EPUB download', err.message));

  res.status(200).json({ url, expiresAt, sizeBytes: book.epub.sizeBytes, fileName: `${book.slug}.epub` });
});
