import { Schema, model, Document, Types } from 'mongoose';

export interface FavouriteDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  bookId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const favouriteSchema = new Schema<FavouriteDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true, index: true }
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

// One favourite per user/book
favouriteSchema.index({ userId: 1, bookId: 1 }, { unique: true });

export default model<FavouriteDocument>('Favourite', favouriteSchema);
