/**
 * Central config module.
 * All environment-dependent values live here.
 * Throws at startup if required vars are missing.
 */

const env = process.env;

// ─── Required ─────────────────────────────────────────────────────────────────

export const MONGO_URI = env.MONGO_URI ?? die('MONGO_URI');
export const CLERK_SECRET_KEY = env.CLERK_SECRET_KEY ?? die('CLERK_SECRET_KEY');
export const PORT = parseInt(env.PORT ?? '5000', 10);

// ─── Optional with safe defaults ──────────────────────────────────────────────

export const NODE_ENV = env.NODE_ENV ?? 'development';
export const IS_PRODUCTION = NODE_ENV === 'production';

/**
 * DEV_TESTING enables the x-dev-user-id bypass for local testing.
 * It is ONLY honoured when NODE_ENV is not 'production'.
 * Attempting to set it in production will crash the process at startup.
 */
export const DEV_TESTING = (() => {
  if (env.DEV_TESTING === 'true') {
    if (IS_PRODUCTION) {
      throw new Error(
        'DEV_TESTING=true is not allowed in production. ' +
        'Remove it from your environment before deploying.'
      );
    }
    return true;
  }
  return false;
})();

/**
 * ALLOWED_ORIGINS — comma-separated list of allowed CORS origins.
 * Required in production. Defaults to '*' in development (non-production) only.
 */
export const ALLOWED_ORIGINS = (() => {
  const raw = env.ALLOWED_ORIGINS;
  if (raw) return raw.split(',').map((o) => o.trim());
  if (IS_PRODUCTION) {
    throw new Error(
      'ALLOWED_ORIGINS must be set in production. ' +
      'Example: ALLOWED_ORIGINS=https://yourapp.com'
    );
  }
  console.warn('[WARN] ALLOWED_ORIGINS not set — allowing all origins (development only)');
  return '*' as const;
})();

/**
 * ENABLE_JOBS — run background jobs (daily reading minutes) inside the API process.
 * Leave off if you run `npm run job:daily-minutes` from an external cron (e.g. Render Cron Job).
 */
export const ENABLE_JOBS = env.ENABLE_JOBS === 'true';

// ─── File storage (EPUBs) — S3-compatible: AWS S3, Cloudflare R2, DO Spaces, MinIO ──
// All optional. When STORAGE_BUCKET is unset, EPUB endpoints return 503 STORAGE_NOT_CONFIGURED.
export const STORAGE = {
  bucket: env.STORAGE_BUCKET ?? '',
  region: env.STORAGE_REGION ?? 'auto',
  endpoint: env.STORAGE_ENDPOINT || undefined,        // e.g. https://<account>.r2.cloudflarestorage.com
  accessKeyId: env.STORAGE_ACCESS_KEY_ID ?? '',
  secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY ?? '',
  forcePathStyle: env.STORAGE_FORCE_PATH_STYLE === 'true',
  /** Lifetime of signed download links in seconds (default 15 min). */
  downloadTtlSeconds: parseInt(env.STORAGE_DOWNLOAD_TTL_SECONDS ?? '900', 10),
  /** Lifetime of signed upload links in seconds (default 10 min). */
  uploadTtlSeconds: parseInt(env.STORAGE_UPLOAD_TTL_SECONDS ?? '600', 10),
  /** Max EPUB size in bytes (default 100 MB). */
  maxEpubBytes: parseInt(env.STORAGE_MAX_EPUB_BYTES ?? String(100 * 1024 * 1024), 10)
};

export const IS_STORAGE_CONFIGURED = Boolean(
  STORAGE.bucket && STORAGE.accessKeyId && STORAGE.secretAccessKey
);

// ─── Helper ───────────────────────────────────────────────────────────────────

function die(name: string): never {
  throw new Error(`Required environment variable ${name} is missing.`);
}
