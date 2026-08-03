import { Schema, model, Document, Types } from 'mongoose';

export type NotificationType =
  | 'new_follower'
  | 'book_published'
  | 'review_received'
  | 'badge_earned'
  | 'streak_milestone'
  | 'submission_approved'
  | 'submission_rejected'
  | 'subscription_expiring'
  | 'general';

export interface NotificationDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  payload?: Record<string, unknown>; // e.g. { bookId: '...' }
  isRead: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<NotificationDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: [
        'new_follower', 'book_published', 'review_received', 'badge_earned',
        'streak_milestone', 'submission_approved', 'submission_rejected',
        'subscription_expiring', 'general'
      ],
      required: true
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 1000 },
    payload: { type: Schema.Types.Mixed },
    isRead: { type: Boolean, default: false, index: true }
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

notificationSchema.index({ userId: 1, isRead: 1 });
notificationSchema.index({ userId: 1, createdAt: -1 });

export default model<NotificationDocument>('Notification', notificationSchema);
