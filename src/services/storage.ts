import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { STORAGE, IS_STORAGE_CONFIGURED } from '../config';
import { ApiError } from '../utils/apiError';

/**
 * S3-compatible object storage for EPUB files (F10).
 *
 * Works with AWS S3, Cloudflare R2, DigitalOcean Spaces, Backblaze B2 and MinIO —
 * set STORAGE_* env vars (see .env.example). The bucket must be PRIVATE: clients
 * only ever receive short-lived signed URLs, never public object links.
 */

export const EPUB_CONTENT_TYPE = 'application/epub+zip';

let client: S3Client | null = null;

function s3(): S3Client {
  if (!IS_STORAGE_CONFIGURED) {
    throw new ApiError(
      503,
      'File storage is not configured on this server.',
      'STORAGE_NOT_CONFIGURED'
    );
  }
  if (!client) {
    client = new S3Client({
      region: STORAGE.region,
      endpoint: STORAGE.endpoint,
      forcePathStyle: STORAGE.forcePathStyle,
      credentials: {
        accessKeyId: STORAGE.accessKeyId,
        secretAccessKey: STORAGE.secretAccessKey
      }
    });
  }
  return client;
}

/** Throws 503 STORAGE_NOT_CONFIGURED when storage env vars are missing. */
export function assertStorageConfigured(): void {
  s3();
}

/** Object keys are always namespaced by book, so a writer can only confirm keys for their own book. */
export function epubKeyPrefix(bookId: string): string {
  return `books/${bookId}/epub/`;
}

export function isKeyForBook(key: string, bookId: string): boolean {
  return key.startsWith(epubKeyPrefix(bookId)) && !key.includes('..');
}

export async function createUploadUrl(key: string, sizeBytes: number) {
  const command = new PutObjectCommand({
    Bucket: STORAGE.bucket,
    Key: key,
    ContentType: EPUB_CONTENT_TYPE,
    ContentLength: sizeBytes
  });
  const url = await getSignedUrl(s3(), command, { expiresIn: STORAGE.uploadTtlSeconds });
  return {
    url,
    method: 'PUT' as const,
    headers: { 'Content-Type': EPUB_CONTENT_TYPE },
    expiresAt: new Date(Date.now() + STORAGE.uploadTtlSeconds * 1000).toISOString()
  };
}

export async function createDownloadUrl(key: string, downloadFileName: string) {
  const command = new GetObjectCommand({
    Bucket: STORAGE.bucket,
    Key: key,
    ResponseContentType: EPUB_CONTENT_TYPE,
    ResponseContentDisposition: `attachment; filename="${downloadFileName.replace(/"/g, '')}"`
  });
  const url = await getSignedUrl(s3(), command, { expiresIn: STORAGE.downloadTtlSeconds });
  return {
    url,
    expiresAt: new Date(Date.now() + STORAGE.downloadTtlSeconds * 1000).toISOString()
  };
}

/** Returns the stored object's size, or null if it does not exist. */
export async function headObject(key: string): Promise<{ sizeBytes: number; contentType?: string } | null> {
  try {
    const out = await s3().send(new HeadObjectCommand({ Bucket: STORAGE.bucket, Key: key }));
    return { sizeBytes: out.ContentLength ?? 0, contentType: out.ContentType };
  } catch (err: unknown) {
    const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

export async function deleteObject(key: string): Promise<void> {
  try {
    await s3().send(new DeleteObjectCommand({ Bucket: STORAGE.bucket, Key: key }));
  } catch (err) {
    // Orphaned objects are harmless; never fail the request over cleanup
    console.warn('[STORAGE] delete failed for', key, (err as Error).message);
  }
}
