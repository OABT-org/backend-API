import { z } from 'zod';
import { ageFrom, ADULT_AGE, MIN_AGE } from '../utils/age';

export const registerSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password too long')
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
        'Password must include at least one uppercase letter, one lowercase letter, and one number'
      ),
    name: z.string().min(1, 'Name is required').max(100, 'Name too long').trim(),
    username: z
      .string()
      .min(4, 'Username must be at least 4 characters') // Clerk's minimum
      .max(30, 'Username too long')
      .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, numbers, and underscores')
      .trim(),
    role: z.enum(['reader', 'writer'], { message: 'Choose reader or writer' }),
    gender: z.enum(['male', 'female', 'prefer_not_to_say']).optional().default('prefer_not_to_say'),
    nationality: z.string().trim().max(100).optional(),
    telephone: z
      .string()
      .trim()
      .regex(/^\+?[0-9\s\-()]{7,20}$/, 'Invalid phone number format')
      .optional(),
    dateOfBirth: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
      .refine((d) => ageFrom(new Date(d)) >= MIN_AGE, `Must be at least ${MIN_AGE} years old`)
      .optional(),
    favoriteGenres: z.array(z.string().trim().max(50)).max(20).optional().default([]),
    // ─── Consent (F6) ───
    acceptTerms: z.literal(true, {
      message: 'You must accept the Terms of Service and Privacy Policy'
    }),
    marketingOptIn: z.boolean().optional().default(false),
    guardianEmail: z.string().email('Invalid guardian email').optional()
  })
    .refine(
      (b) => !b.dateOfBirth || ageFrom(new Date(b.dateOfBirth)) >= ADULT_AGE || !!b.guardianEmail,
      { message: 'guardianEmail is required for users under 18', path: ['guardianEmail'] }
    )
});

export const consentSchema = z.object({
  body: z
    .object({
      /** Accept the current terms version (re-consent after a policy update). */
      acceptTerms: z.literal(true).optional(),
      marketingOptIn: z.boolean().optional()
    })
    .refine((b) => Object.keys(b).length > 0, { message: 'At least one field must be provided' })
});

export type ConsentInput = z.infer<typeof consentSchema>['body'];

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address'),
    password: z.string().min(1, 'Password is required')
  })
});

export const socialAuthSchema = z.object({
  body: z.object({
    clerkToken: z.string().min(1, 'Clerk token is required'),
    /** Required when this sign-in creates the account (else 422 ROLE_REQUIRED); ignored for existing users. Never 'admin'. */
    role: z.enum(['reader', 'writer']).optional()
  })
});

export type SocialAuthInput = z.infer<typeof socialAuthSchema>['body'];

export const updateProfileSchema = z.object({
  body: z
    .object({
      name: z.string().min(1).max(100).trim().optional(),
      gender: z.enum(['male', 'female', 'prefer_not_to_say']).optional(),
      nationality: z.string().trim().max(100).optional(),
      telephone: z
        .string()
        .trim()
        .regex(/^\+?[0-9\s\-()]{7,20}$/, 'Invalid phone number format')
        .optional(),
      dateOfBirth: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
        .refine((d) => ageFrom(new Date(d)) >= MIN_AGE, `Must be at least ${MIN_AGE} years old`)
        .optional(),
      favoriteGenres: z.array(z.string().trim().max(50)).max(20).optional(),
      avatar: z.string().url('Avatar must be a valid URL').optional(),
      bio: z.string().trim().max(500).optional(),
      writingGoals: z
        .object({
          daily: z.number().int().min(1).max(100_000).optional(),
          weekly: z.number().int().min(1).max(500_000).optional(),
          monthly: z.number().int().min(1).max(2_000_000).optional()
        })
        .optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided'
    })
});

export type RegisterInput = z.infer<typeof registerSchema>['body'];
export type LoginInput = z.infer<typeof loginSchema>['body'];
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>['body'];
