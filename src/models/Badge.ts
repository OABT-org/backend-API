import { Schema, model, Document, Types } from 'mongoose';

// Badge catalogue — defines what badges exist
export interface BadgeDocument extends Document {
  _id: Types.ObjectId;
  slug: string;          // e.g. 'first_draft', 'word_warrior'
  name: string;
  description: string;
  icon: string;          // URL or icon identifier
  criteria: string;      // human-readable description of how to earn it
  createdAt: Date;
  updatedAt: Date;
}

const badgeSchema = new Schema<BadgeDocument>(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    icon: { type: String, required: true, trim: true },
    criteria: { type: String, required: true, trim: true }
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

export default model<BadgeDocument>('Badge', badgeSchema);
