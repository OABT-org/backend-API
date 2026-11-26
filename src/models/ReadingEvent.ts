import { Schema, model, Document, Types } from 'mongoose';
import { EpubLocator } from './ReadingProgress';

export const READING_EVENT_TYPES = [
  'session_start',
  'session_end',
  'heartbeat',        // v2 — sent every ~60s of active reading
  'page_turn',        // v2
  'chapter_complete',
  'book_complete'
] as const;
export type ReadingEventType = (typeof READING_EVENT_TYPES)[number];

export interface ReadingEventDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  bookId: Types.ObjectId;
  chapterId?: Types.ObjectId;
  eventType: ReadingEventType;
  schemaVersion: 1 | 2;
  sessionId?: string;
  durationSeconds?: number;   // as sent by the client
  /**
   * Seconds of active reading this event contributes to reading-time totals.
   * v1: session_end.durationSeconds. v2: heartbeat/session_end.durationSeconds (time since
   * the previous event in the session, so values never overlap). Capped server-side.
   */
  activeSeconds: number;
  wordsRead?: number;
  idempotencyKey: string;     // v1 idempotencyKey or v2 eventId
  occurredAt: Date;
  timezone?: string;          // IANA zone, e.g. "Africa/Lagos"
  localDate: string;          // YYYY-MM-DD in the reader's timezone (UTC if unknown)
  source?: 'in_app' | 'epub';
  locator?: EpubLocator;
  device?: { id?: string; platform?: string; appVersion?: string };
  createdAt: Date;
}

const readingEventSchema = new Schema<ReadingEventDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true },
    chapterId: { type: Schema.Types.ObjectId, ref: 'Chapter' },
    eventType: { type: String, enum: READING_EVENT_TYPES, required: true },
    schemaVersion: { type: Number, enum: [1, 2], default: 1 },
    sessionId: { type: String, maxlength: 100 },
    durationSeconds: { type: Number, min: 0 },
    activeSeconds: { type: Number, min: 0, default: 0 },
    wordsRead: { type: Number, min: 0 },
    idempotencyKey: { type: String, required: true },
    occurredAt: { type: Date, required: true, index: true },
    timezone: { type: String, maxlength: 64 },
    localDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    source: { type: String, enum: ['in_app', 'epub'] },
    locator: {
      type: new Schema(
        { cfi: String, href: String, progression: Number, totalProgression: Number },
        { _id: false }
      ),
      default: undefined
    },
    device: {
      type: new Schema(
        { id: String, platform: String, appVersion: String },
        { _id: false }
      ),
      default: undefined
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // append-only
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = ret._id;
        (ret as Record<string,unknown>)._id = undefined;
        (ret as Record<string,unknown>).__v = undefined;
        return ret;
      }
    }
  }
);

// Prevent duplicate events via idempotency key per user
readingEventSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true });
readingEventSchema.index({ userId: 1, occurredAt: -1 });
// Daily-minutes job: group a day's events per user
readingEventSchema.index({ localDate: 1, userId: 1 });

export default model<ReadingEventDocument>('ReadingEvent', readingEventSchema);
