import { Schema, model, Document } from 'mongoose';

export interface UserDocument extends Document {
  email: string;
  name: string;
  username: string;
  password: string;
  role: 'reader' | 'writer';
  gender: 'male' | 'female' | 'prefer_not_to_say';
  nationality: string;
  telephone?: string;
  dateOfBirth: Date;
  favoriteGenres: string[];
}

const userSchema = new Schema<UserDocument>(
  {
    email: { type: String, required: true, unique: true, lowercase: true },
    name: { type: String, required: true },
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['reader', 'writer'], default: 'reader' },
    gender: { type: String, enum: ['male', 'female', 'prefer_not_to_say'], default: 'prefer_not_to_say' },
    nationality: { type: String },
    telephone: { type: String },
    dateOfBirth: { type: Date },
    favoriteGenres: [{ type: String }]
  },
  { timestamps: true }
);

export default model<UserDocument>('User', userSchema);