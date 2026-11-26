import { z } from 'zod';
import { READING_EVENT_TYPES } from '../models/ReadingEvent';
import { isValidTimeZone } from '../utils/time';

/** Offline readers may sync late, but not arbitrarily — keeps backfilled minutes honest. */
export const MAX_EVENT_AGE_DAYS = 30;
/** A single heartbeat/session_end can't claim more than this much reading time (v2). */
export const MAX_V2_ACTIVE_SECONDS = 300;

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid ID');

const occurredAt = z
  .string()
  .datetime({ message: 'occurredAt must be a valid ISO-8601 datetime', offset: true })
  .refine((d) => new Date(d).getTime() <= Date.now() + 60_000, {
    message: 'occurredAt cannot be in the future'
  });

// ─── v1 (unchanged — existing clients keep working) ───────────────────────────

const v1EventSchema = z.object({
  bookId: objectId,
  chapterId: objectId,
  eventType: z.enum(['session_start', 'session_end', 'chapter_complete', 'book_complete']),
  durationSeconds: z.number().int().min(0).max(86400).optional(), // max 24h per event
  wordsRead: z.number().int().min(0).max(200_000).optional(),
  idempotencyKey: z.string().min(1, 'idempotencyKey is required').max(100),
  occurredAt
});

const v1BatchSchema = z.object({
  schemaVersion: z.literal(1).optional(),
  events: z.array(v1EventSchema).min(1, 'At least one event is required').max(50, 'Maximum 50 events per batch')
});

// ─── v2 ───────────────────────────────────────────────────────────────────────

const v2EventSchema = z.object({
  eventId: z.string().min(8).max(100),                 // client-generated UUID; dedup key
  type: z.enum(READING_EVENT_TYPES),
  bookId: objectId,
  chapterId: objectId.optional(),                      // optional for EPUB reading
  sessionId: z.string().min(1).max(100),
  occurredAt: occurredAt.refine(
    (d) => Date.now() - new Date(d).getTime() <= MAX_EVENT_AGE_DAYS * 86_400_000,
    { message: `Events older than ${MAX_EVENT_AGE_DAYS} days are rejected` }
  ),
  /** heartbeat / session_end: active seconds since the previous event in this session. */
  durationSeconds: z.number().int().min(0).max(3600).optional(),
  wordsRead: z.number().int().min(0).max(200_000).optional(),
  source: z.enum(['in_app', 'epub']).optional(),
  locator: z
    .object({
      cfi: z.string().max(2000).optional(),
      href: z.string().max(1000).optional(),
      progression: z.number().min(0).max(1).optional(),
      totalProgression: z.number().min(0).max(1).optional()
    })
    .optional()
});

const v2BatchSchema = z.object({
  schemaVersion: z.literal(2),
  /** IANA time zone of the device, e.g. "Africa/Lagos". Days are counted in this zone. */
  timezone: z.string().max(64).refine(isValidTimeZone, { message: 'Unknown IANA time zone' }),
  device: z
    .object({
      id: z.string().max(200).optional(),
      platform: z.enum(['ios', 'android', 'web']).optional(),
      appVersion: z.string().max(50).optional()
    })
    .optional(),
  events: z.array(v2EventSchema).min(1, 'At least one event is required').max(100, 'Maximum 100 events per batch')
});

export const readingEventsV1Schema = z.object({ body: v1BatchSchema });
export const readingEventsV2Schema = z.object({ body: v2BatchSchema });

export type V1Batch = z.infer<typeof v1BatchSchema>;
export type V2Batch = z.infer<typeof v2BatchSchema>;
export type BatchReadingEventsInput = V1Batch | V2Batch;
