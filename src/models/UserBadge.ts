import { Schema, model, Document, Types } from 'mongoose';

// Award record — links a user to a badge they've earned
export interface UserBadgeDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  badgeId: Types.ObjectId;
  awardReason: string;
  awardedAt: Date;
  createdAt: Date;
}

const userBadgeSchema = new Schema<UserBadgeDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    badgeId: { type: Schema.Types.ObjectId, ref: 'Badge', required: true },
    awardReason: { type: String, required: true, trim: true },
    awardedAt: { type: Date, default: Date.now }
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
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

// A user can only earn the same badge once
userBadgeSchema.index({ userId: 1, badgeId: 1 }, { unique: true });

export default model<UserBadgeDocument>('UserBadge', userBadgeSchema);
