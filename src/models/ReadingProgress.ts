import { Schema, model, Document, Types } from 'mongoose';

/**
 * EPUB reading location (F11). Mirrors the Readium "Locator" shape so mobile
 * readers (Readium, epub.js, FolioReader) can restore the exact position.
 */
export interface EpubLocator {
  cfi?: string;              // EPUB CFI, e.g. "epubcfi(/6/14!/4/2/1:0)"
  href?: string;             // resource inside the EPUB, e.g. "OEBPS/ch03.xhtml"
  progression?: number;      // 0–1 within the resource
  totalProgression?: number; // 0–1 across the whole book
}

export interface ReadingProgressDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  bookId: Types.ObjectId;
  chapterId?: Types.ObjectId;
  position: number;        // character offset in chapter body (in-app reader)
  locator?: EpubLocator;   // EPUB position (downloaded EPUB reader)
  percentComplete: number; // 0–100 across whole book
  isCompleted: boolean;
  deviceId?: string;       // which device wrote the latest position
  clientUpdatedAt: Date;   // when the device recorded the position — used for conflict resolution
  lastReadAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const readingProgressSchema = new Schema<ReadingProgressDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true, index: true },
    chapterId: { type: Schema.Types.ObjectId, ref: 'Chapter' },
    position: { type: Number, default: 0, min: 0 },
    locator: {
      type: new Schema(
        {
          cfi: { type: String, maxlength: 2000 },
          href: { type: String, maxlength: 1000 },
          progression: { type: Number, min: 0, max: 1 },
          totalProgression: { type: Number, min: 0, max: 1 }
        },
        { _id: false }
      ),
      default: undefined
    },
    percentComplete: { type: Number, default: 0, min: 0, max: 100 },
    isCompleted: { type: Boolean, default: false },
    deviceId: { type: String, trim: true, maxlength: 200 },
    clientUpdatedAt: { type: Date, default: Date.now },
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
