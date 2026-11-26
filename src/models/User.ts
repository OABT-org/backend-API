import { Schema, model, Document, Types } from 'mongoose';

export interface UserDocument extends Document {
  _id: Types.ObjectId;
  clerkUserId: string;
  email: string;
  name: string;
  username: string;
  role: 'reader' | 'writer' | 'admin';
  status: 'active' | 'suspended' | 'deleted';
  gender: 'male' | 'female' | 'prefer_not_to_say';
  nationality?: string;
  telephone?: string;
  dateOfBirth?: Date;
  favoriteGenres: string[];
  avatar?: string;
  bio?: string;
  // Writing goals (writer-only, stored here for simplicity)
  writingGoals?: {
    daily: number;
    weekly: number;
    monthly: number;
  };
  // ─── Consent (F6) ──────────────────────────────────────────────────────────
  termsAcceptedAt?: Date;
  termsVersion?: string;
  marketingOptIn: boolean;
  marketingOptInAt?: Date;
  /** Users aged 13–17 need a guardian's consent; adults are 'not_required'. */
  parentalConsent: {
    status: 'not_required' | 'pending' | 'granted';
    guardianEmail?: string;
    grantedAt?: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    clerkUserId: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
      match: [/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores']
    },
    role: {
      type: String,
      enum: ['reader', 'writer', 'admin'],
      default: 'reader'
    },
    status: {
      type: String,
      enum: ['active', 'suspended', 'deleted'],
      default: 'active',
      index: true
    },
    gender: {
      type: String,
      enum: ['male', 'female', 'prefer_not_to_say'],
      default: 'prefer_not_to_say'
    },
    nationality: { type: String, trim: true },
    telephone: { type: String, trim: true },
    dateOfBirth: { type: Date },
    favoriteGenres: [{ type: String, trim: true }],
    avatar: { type: String, trim: true },
    bio: { type: String, trim: true, maxlength: 500 },
    writingGoals: {
      daily: { type: Number, default: 500 },
      weekly: { type: Number, default: 3000 },
      monthly: { type: Number, default: 10000 }
    },
    termsAcceptedAt: { type: Date },
    termsVersion: { type: String, trim: true },
    marketingOptIn: { type: Boolean, default: false },
    marketingOptInAt: { type: Date },
    parentalConsent: {
      status: {
        type: String,
        enum: ['not_required', 'pending', 'granted'],
        default: 'not_required'
      },
      guardianEmail: { type: String, lowercase: true, trim: true },
      grantedAt: { type: Date }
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

export default model<UserDocument>('User', userSchema);
