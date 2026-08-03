import { Schema, model, Document, Types } from 'mongoose';

export interface BookmarkDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  bookId: Types.ObjectId;
  chapterId?: Types.ObjectId;
  position?: number;   // character offset / scroll position
  createdAt: Date;
  updatedAt: Date;
}

const bookmarkSchema = new Schema<BookmarkDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true, index: true },
    chapterId: { type: Schema.Types.ObjectId, ref: 'Chapter' },
    position: { type: Number, min: 0 }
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

// One bookmark per user/book/chapter combo
bookmarkSchema.index({ userId: 1, bookId: 1, chapterId: 1 }, { unique: true });

export default model<BookmarkDocument>('Bookmark', bookmarkSchema);
