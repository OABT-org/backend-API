import { Router, RequestHandler } from 'express';
import {
  getWriterHome,
  getWriterLibrary,
  createBook,
  getWriterBook,
  updateBook,
  deleteBook,
  createChapter,
  updateChapter,
  deleteChapter,
  submitBook,
  publishBook,
  getWriterProfile,
  getWriterAnalytics
} from '../controllers/writerControllers';
import { requireAuth } from '../middleware/requireAuth';
import { requireRole } from '../middleware/requireRole';
import { validate } from '../middleware/validate';
import { createBookSchema, updateBookSchema } from '../validation/book.schemas';
import { createChapterSchema, updateChapterSchema } from '../validation/chapter.schemas';
import { epubUploadUrlSchema, epubConfirmSchema } from '../validation/epub.schemas';
import { requestEpubUploadUrl, confirmEpubUpload, deleteEpub } from '../controllers/epubControllers';
import { writeLimiter } from '../middleware/rateLimiters';

const router = Router();

// All writer routes require auth + writer or admin role
router.use(requireAuth as RequestHandler);
router.use(requireRole('writer', 'admin') as unknown as RequestHandler);

// ─── Writer home & profile ────────────────────────────────────────────────────
router.get('/home',      getWriterHome      as RequestHandler);
router.get('/profile',   getWriterProfile   as RequestHandler);
router.get('/analytics', getWriterAnalytics as RequestHandler);

// ─── Library (books) ──────────────────────────────────────────────────────────
router.get('/books',           getWriterLibrary              as RequestHandler);
router.post('/books',          validate(createBookSchema),     createBook   as RequestHandler);
router.get('/books/:bookId',   getWriterBook                 as RequestHandler);
router.patch('/books/:bookId', validate(updateBookSchema),     updateBook   as RequestHandler);
router.delete('/books/:bookId', deleteBook                   as RequestHandler);

// ─── Chapters ─────────────────────────────────────────────────────────────────
router.post('/books/:bookId/chapters',             validate(createChapterSchema), createChapter  as RequestHandler);
router.patch('/books/:bookId/chapters/:chapterId', validate(updateChapterSchema), updateChapter  as RequestHandler);
router.delete('/books/:bookId/chapters/:chapterId', deleteChapter               as RequestHandler);

// ─── EPUB file (F10) ──────────────────────────────────────────────────────────
router.post('/books/:bookId/epub/upload-url', writeLimiter, validate(epubUploadUrlSchema), requestEpubUploadUrl as RequestHandler);
router.post('/books/:bookId/epub/confirm',    writeLimiter, validate(epubConfirmSchema),   confirmEpubUpload    as RequestHandler);
router.delete('/books/:bookId/epub',          deleteEpub                                                        as RequestHandler);

// ─── Submit & publish ─────────────────────────────────────────────────────────
router.post('/books/:bookId/submit',  submitBook  as RequestHandler);
router.post('/books/:bookId/publish', publishBook as RequestHandler);

export default router;
