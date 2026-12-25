import { Types } from 'mongoose';

/** Builds an object shaped like a User document for mocked model calls. */
export function fakeUser(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-01-01T00:00:00.000Z');
  return {
    _id: new Types.ObjectId(),
    clerkUserId: 'user_clerk_123',
    email: 'ada@example.com',
    name: 'Ada Lovelace',
    username: 'adalove',
    role: 'reader',
    status: 'active',
    gender: 'prefer_not_to_say',
    favoriteGenres: ['Fantasy'],
    telephone: '+2348000000000',
    marketingOptIn: false,
    parentalConsent: { status: 'not_required' },
    termsAcceptedAt: now,
    termsVersion: '1.0',
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

/** A valid adult registration body. */
export function registerBody(overrides: Record<string, unknown> = {}) {
  return {
    email: 'ada@example.com',
    password: 'Str0ngPassw0rd',
    name: 'Ada Lovelace',
    username: 'adalove',
    dateOfBirth: '1990-05-01',
    role: 'reader',
    acceptTerms: true,
    ...overrides
  };
}

/** YYYY-MM-DD for someone who is `years` old today. */
export function dobForAge(years: number): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
