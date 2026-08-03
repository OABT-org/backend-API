import { UserDocument } from '../models/User';

/**
 * Strips all internal/sensitive fields from a user document before
 * sending it to the client.  Never expose clerkUserId, __v, or
 * raw MongoDB _id in API responses.
 */
export interface PublicUserDTO {
  id: string;
  email: string;
  name: string;
  username: string;
  role: string;
  status: string;
  gender: string;
  nationality?: string;
  telephone?: string;
  dateOfBirth?: string;
  favoriteGenres: string[];
  avatar?: string;
  bio?: string;
  writingGoals?: {
    daily: number;
    weekly: number;
    monthly: number;
  };
  createdAt: string;
  updatedAt: string;
}

export function toUserDTO(user: UserDocument): PublicUserDTO {
  return {
    id: (user._id as { toString(): string }).toString(),
    email: user.email,
    name: user.name,
    username: user.username,
    role: user.role,
    status: user.status,
    gender: user.gender,
    nationality: user.nationality,
    telephone: user.telephone,
    dateOfBirth: user.dateOfBirth?.toISOString().split('T')[0],
    favoriteGenres: user.favoriteGenres,
    avatar: user.avatar,
    bio: user.bio,
    writingGoals: user.writingGoals,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString()
  };
}
