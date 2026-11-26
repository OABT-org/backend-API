import mongoose from 'mongoose';
import Subscription from '../models/Subscription';

/** True when the user has an active or trialing subscription. */
export async function hasActiveSubscription(userId: mongoose.Types.ObjectId): Promise<boolean> {
  const sub = await Subscription.findOne({
    userId,
    status: { $in: ['active', 'trialing'] }
  }).select('_id').lean();
  return !!sub;
}
