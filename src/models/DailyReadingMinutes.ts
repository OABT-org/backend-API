import { Schema, model, Document, Types } from 'mongoose';

/**
 * F13 — one row per reader per local calendar day, rebuilt by the daily-minutes job
 * from ReadingEvent.activeSeconds. Powers streaks, goals, charts and writer analytics
 * without scanning raw events.
 */
export interface DailyReadingMinutesDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  date: string;              // YYYY-MM-DD in the reader's time zone
  seconds: number;           // total active reading seconds (capped at 24h)
  minutes: number;           // floor(seconds / 60)
  books: Types.ObjectId[];   // distinct books read that day
  eventCount: number;
  computedAt: Date;
}

const dailyReadingMinutesSchema = new Schema<DailyReadingMinutesDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    seconds: { type: Number, required: true, min: 0 },
    minutes: { type: Number, required: true, min: 0 },
    books: [{ type: Schema.Types.ObjectId, ref: 'Book' }],
    eventCount: { type: Number, default: 0, min: 0 },
    computedAt: { type: Date, required: true }
  },
  { timestamps: true }
);

dailyReadingMinutesSchema.index({ userId: 1, date: 1 }, { unique: true });
dailyReadingMinutesSchema.index({ date: 1 });

export default model<DailyReadingMinutesDocument>('DailyReadingMinutes', dailyReadingMinutesSchema);
