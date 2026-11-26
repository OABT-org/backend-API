import { Schema, model, Document, Types } from 'mongoose';

export interface BookDocument extends Document {
  _id: Types.ObjectId;
  title: string;
  slug: string;
  description: string;
  coverImage: string;
  authorId: Types.ObjectId;
  genres: string[];
  status: 'draft' | 'submitted' | 'published' | 'rejected' | 'archived';
  visibility: 'public' | 'private';
  accessTier: 'free' | 'premium';
  publishedAt?: Date;
  averageRating: number;
  reviewCount: number;
  totalWords: number;
  totalChapters: number;
  isFeatured: boolean;
  rejectionReason?: string;
  tags: string[];
  /** EPUB file in private object storage (F10). Never expose `key` to readers. */
  epub?: {
    key: string;
    sizeBytes: number;
    uploadedAt: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const bookSchema = new Schema<BookDocument>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    coverImage: { type: String, required: true, trim: true },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    genres: [{ type: String, trim: true }],
    status: {
      type: String,
      enum: ['draft', 'submitted', 'published', 'rejected', 'archived'],
      default: 'draft',
      index: true
    },
    visibility: {
      type: String,
      enum: ['public', 'private'],
      default: 'public'
    },
    accessTier: {
      type: String,
      enum: ['free', 'premium'],
      default: 'free'
    },
    publishedAt: { type: Date },
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
    totalWords: { type: Number, default: 0, min: 0 },
    totalChapters: { type: Number, default: 0, min: 0 },
    isFeatured: { type: Boolean, default: false, index: true },
    rejectionReason: { type: String, trim: true },
    tags: [{ type: String, trim: true }],
    epub: {
      type: new Schema(
        {
          key: { type: String, required: true },
          sizeBytes: { type: Number, required: true, min: 0 },
          uploadedAt: { type: Date, required: true }
        },
        { _id: false }
      ),
      default: undefined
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
        // Storage keys are internal — expose only whether an EPUB exists
        (ret as Record<string,unknown>).hasEpub = Boolean(ret.epub);
        (ret as Record<string,unknown>).epub = undefined;
        return ret;
      }
    }
  }
);

// Compound indexes for common queries
bookSchema.index({ status: 1, visibility: 1 });
bookSchema.index({ authorId: 1, status: 1 });
bookSchema.index({ genres: 1, status: 1 });
bookSchema.index({ isFeatured: 1, status: 1 });
bookSchema.index({ title: 'text', description: 'text', tags: 'text' }); // full-text search

export default model<BookDocument>('Book', bookSchema);
