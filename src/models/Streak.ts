import { Schema, model, Document, Types } from 'mongoose';

export interface StreakDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  currentStreak: number;
  longestStreak: number;
  lastActivityDate: Date;   // date of last qualifying reading activity
  activityDates: Date[];    // all dates with qualifying activity (for calendar view)
  createdAt: Date;
  updatedAt: Date;
}

const streakSchema = new Schema<StreakDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    currentStreak: { type: Number, default: 0, min: 0 },
    longestStreak: { type: Number, default: 0, min: 0 },
    lastActivityDate: { type: Date },
    activityDates: [{ type: Date }]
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

export default model<StreakDocument>('Streak', streakSchema);
