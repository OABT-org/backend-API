import { Schema, model, Document, Types } from 'mongoose';

export type ReadingEventType = 'session_start' | 'session_end' | 'chapter_complete' | 'book_complete';

export interface ReadingEventDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  bookId: Types.ObjectId;
  chapterId: Types.ObjectId;
  eventType: ReadingEventType;
  durationSeconds?: number;
  wordsRead?: number;
  idempotencyKey: string;   // client-supplied dedup key
  occurredAt: Date;
  createdAt: Date;
}

const readingEventSchema = new Schema<ReadingEventDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true },
    chapterId: { type: Schema.Types.ObjectId, ref: 'Chapter', required: true },
    eventType: {
      type: String,
      enum: ['session_start', 'session_end', 'chapter_complete', 'book_complete'],
      required: true
    },
    durationSeconds: { type: Number, min: 0 },
    wordsRead: { type: Number, min: 0 },
    idempotencyKey: { type: String, required: true },
    occurredAt: { type: Date, required: true, index: true }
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

export default model<ReadingEventDocument>('ReadingEvent', readingEventSchema);
