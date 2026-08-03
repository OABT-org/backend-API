import { Schema, model, Document, Types } from 'mongoose';

export interface ReadingProgressDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  bookId: Types.ObjectId;
  chapterId: Types.ObjectId;
  position: number;        // character offset in chapter body
  percentComplete: number; // 0–100 across whole book
  isCompleted: boolean;
  lastReadAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const readingProgressSchema = new Schema<ReadingProgressDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true, index: true },
    chapterId: { type: Schema.Types.ObjectId, ref: 'Chapter', required: true },
    position: { type: Number, default: 0, min: 0 },
    percentComplete: { type: Number, default: 0, min: 0, max: 100 },
    isCompleted: { type: Boolean, default: false },
    lastReadAt: { type: Date, default: Date.now, index: true }
  },
  {
    timestamps: true,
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

// One progress record per user per book
readingProgressSchema.index({ userId: 1, bookId: 1 }, { unique: true });
readingProgressSchema.index({ userId: 1, lastReadAt: -1 });
// Covers getContinueReading query: { userId, isCompleted: false }
readingProgressSchema.index({ userId: 1, isCompleted: 1, lastReadAt: -1 });

export default model<ReadingProgressDocument>('ReadingProgress', readingProgressSchema);
