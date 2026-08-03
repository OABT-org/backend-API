import { Schema, model, Document, Types } from 'mongoose';

export interface SubscriptionDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  provider: string;                      // e.g. 'stripe', 'paystack'
  providerCustomerId?: string;
  providerSubscriptionId?: string;
  plan: string;                          // e.g. 'monthly', 'annual'
  status: 'active' | 'cancelled' | 'expired' | 'trialing' | 'past_due';
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  entitlements: string[];                // e.g. ['premium_books', 'offline_reading']
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionSchema = new Schema<SubscriptionDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    provider: { type: String, required: true, trim: true },
    providerCustomerId: { type: String, trim: true },
    providerSubscriptionId: { type: String, trim: true, index: true },
    plan: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['active', 'cancelled', 'expired', 'trialing', 'past_due'],
      required: true,
      index: true
    },
    currentPeriodStart: { type: Date, required: true },
    currentPeriodEnd: { type: Date, required: true },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    entitlements: [{ type: String, trim: true }]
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

subscriptionSchema.index({ userId: 1, status: 1 });

export default model<SubscriptionDocument>('Subscription', subscriptionSchema);
