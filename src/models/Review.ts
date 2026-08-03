import { Schema, model, Document, Types } from 'mongoose';

export interface ReviewDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  bookId: Types.ObjectId;
  rating: number;       // 1–5
  title?: string;
  body: string;
  status: 'active' | 'removed';
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<ReviewDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true, index: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, minlength: 10, maxlength: 3000 },
    status: {
      type: String,
      enum: ['active', 'removed'],
      default: 'active',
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

// One active review per user per book
reviewSchema.index({ userId: 1, bookId: 1 }, { unique: true });
reviewSchema.index({ bookId: 1, status: 1 });

export default model<ReviewDocument>('Review', reviewSchema);
