import { Schema, model, Document, Types } from 'mongoose';

export interface ChapterDocument extends Document {
  _id: Types.ObjectId;
  bookId: Types.ObjectId;
  title: string;
  chapterNumber: number;
  body: string;          // plain text — WYSIWYG
  wordCount: number;
  isPreview: boolean;    // free preview even for premium books
  status: 'draft' | 'published' | 'archived';
  createdAt: Date;
  updatedAt: Date;
}

const chapterSchema = new Schema<ChapterDocument>(
  {
    bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 300 },
    chapterNumber: { type: Number, required: true, min: 1 },
    body: { type: String, required: true, maxlength: 500_000 }, // ~100k words max
    wordCount: { type: Number, default: 0, min: 0 },
    isPreview: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['draft', 'published', 'archived'],
      default: 'draft',
      index: true
    }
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

// Enforce unique chapter numbers per book
chapterSchema.index({ bookId: 1, chapterNumber: 1 }, { unique: true });
chapterSchema.index({ bookId: 1, status: 1 });

export default model<ChapterDocument>('Chapter', chapterSchema);
