import { UserDocument } from '../models/User';
import { ageFrom, isMinor, CURRENT_TERMS_VERSION } from './age';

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
  age?: number;
  isMinor: boolean;
  consent: {
    termsAcceptedAt?: string;
    termsVersion?: string;
    termsUpToDate: boolean;
    marketingOptIn: boolean;
    parentalConsentStatus: 'not_required' | 'pending' | 'granted';
  };
  /** Details users can skip at sign-up (e.g. after Google/Facebook). The app prompts until complete. */
  profileCompletion: {
    complete: boolean;
    missing: ProfileField[];
  };
  createdAt: string;
  updatedAt: string;
}

export type ProfileField = 'dateOfBirth' | 'nationality' | 'telephone' | 'favoriteGenres';

/** Gender is not listed: it defaults to prefer_not_to_say, which is also a valid answer. */
export function missingProfileFields(user: UserDocument): ProfileField[] {
  const missing: ProfileField[] = [];
  if (!user.dateOfBirth) missing.push('dateOfBirth');
  if (!user.nationality?.trim()) missing.push('nationality');
  if (!user.telephone?.trim()) missing.push('telephone');
  if (!user.favoriteGenres?.length) missing.push('favoriteGenres');
  return missing;
}

export function toUserDTO(user: UserDocument): PublicUserDTO {
  const missing = missingProfileFields(user);
  return {
    profileCompletion: { complete: missing.length === 0, missing },
    age: user.dateOfBirth ? ageFrom(user.dateOfBirth) : undefined,
    isMinor: isMinor(user.dateOfBirth),
    consent: {
      termsAcceptedAt: user.termsAcceptedAt?.toISOString(),
      termsVersion: user.termsVersion,
      termsUpToDate: user.termsVersion === CURRENT_TERMS_VERSION,
      marketingOptIn: user.marketingOptIn ?? false,
      parentalConsentStatus: user.parentalConsent?.status ?? 'not_required'
    },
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
