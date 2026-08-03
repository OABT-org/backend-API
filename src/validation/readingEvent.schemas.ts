import { z } from 'zod';

const singleEventSchema = z.object({
  bookId: z.string().min(1, 'bookId is required'),
  chapterId: z.string().min(1, 'chapterId is required'),
  eventType: z.enum(['session_start', 'session_end', 'chapter_complete', 'book_complete']),
  durationSeconds: z.number().int().min(0).max(86400).optional(), // max 24h per event
  wordsRead: z.number().int().min(0).max(200_000).optional(),
  idempotencyKey: z.string().min(1, 'idempotencyKey is required').max(100),
  occurredAt: z
    .string()
    .datetime({ message: 'occurredAt must be a valid ISO-8601 datetime' })
    .refine((d) => new Date(d) <= new Date(), {
      message: 'occurredAt cannot be in the future'
    })
});

export const batchReadingEventsSchema = z.object({
  body: z.object({
    events: z
      .array(singleEventSchema)
      .min(1, 'At least one event is required')
      .max(50, 'Maximum 50 events per batch')
  })
});

export type BatchReadingEventsInput = z.infer<typeof batchReadingEventsSchema>['body'];
