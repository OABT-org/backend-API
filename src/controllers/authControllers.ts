import { Request, Response } from 'express';
import { clerkClient } from '@clerk/clerk-sdk-node';
import User from '../models/User';
import Streak from '../models/Streak';
import { AuthedRequest } from '../middleware/requireAuth';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/apiError';
import { toUserDTO } from '../utils/userDTO';
import { RegisterInput, LoginInput, UpdateProfileInput, ConsentInput, SocialAuthInput } from '../validation/auth.schemas';
import { DEV_TESTING } from '../config';
import { isMinor, CURRENT_TERMS_VERSION } from '../utils/age';

const IS_DEV_MODE = DEV_TESTING;

// ─── Register ─────────────────────────────────────────────────────────────────

export const register = asyncHandler(async (req: Request, res: Response) => {
  const {
    email, password, username, name,
    role, gender, nationality, telephone, dateOfBirth, favoriteGenres,
    marketingOptIn, guardianEmail
  } = req.body as RegisterInput;

  // Duplicate check before touching Clerk
  const existing = await User.findOne({
    $or: [{ email: email.toLowerCase() }, { username: username.toLowerCase() }]
  });
  if (existing) {
    if (existing.email === email.toLowerCase()) {
      throw ApiError.conflict('Email already in use', 'EMAIL_TAKEN');
    }
    throw ApiError.conflict('Username already taken', 'USERNAME_TAKEN');
  }

  // Create Clerk identity (skipped in dev mode)
  let clerkUserId: string;
  if (IS_DEV_MODE) {
    // Use full base64 of the email to avoid prefix collisions with the unique index
    clerkUserId = `dev_${Buffer.from(email.toLowerCase()).toString('base64')}`;
  } else {
    try {
      const clerkUser = await clerkClient.users.createUser({
        emailAddress: [email],
        password,
        username: username.toLowerCase(),
        firstName: name
      });
      clerkUserId = clerkUser.id;
    } catch (err: unknown) {
      console.error('[Clerk register error]', JSON.stringify(err, null, 2));
      const clerkErr = err as {
        errors?: { code?: string; longMessage?: string; message?: string; meta?: { paramName?: string } }[];
      };
      const firstError = clerkErr?.errors?.[0];
      if (firstError?.code === 'form_identifier_exists') {
        throw ApiError.conflict('Email or username already in use', 'CLERK_IDENTITY_EXISTS');
      }
      if (firstError?.code === 'form_password_pwned') {
        throw ApiError.badRequest(
          'Password has been found in a data breach. Please choose a stronger password.',
          'PASSWORD_PWNED'
        );
      }
      // Any other form_* error is about what the user typed (username rules,
      // weak password, ...): return Clerk's own explanation, not a 500.
      if (firstError?.code?.startsWith('form_')) {
        throw ApiError.badRequest(
          firstError.longMessage ?? firstError.message ?? 'Some details were not accepted.',
          'CLERK_VALIDATION'
        );
      }
      throw ApiError.internal('Registration failed. Please try again.');
    }
  }

  const now = new Date();
  const minor = isMinor(dateOfBirth ? new Date(dateOfBirth) : undefined, now);

  const user = await User.create({
    clerkUserId,
    email: email.toLowerCase(),
    username: username.toLowerCase(),
    name,
    role,
    gender: gender ?? 'prefer_not_to_say',
    nationality,
    telephone,
    dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : undefined,
    favoriteGenres: favoriteGenres ?? [],
    termsAcceptedAt: now,
    termsVersion: CURRENT_TERMS_VERSION,
    marketingOptIn: marketingOptIn ?? false,
    marketingOptInAt: marketingOptIn ? now : undefined,
    parentalConsent: minor
      ? { status: 'pending', guardianEmail }
      : { status: 'not_required' }
  });

  await Streak.create({ userId: user._id });

  res.status(201).json(toUserDTO(user));
});

// ─── Login ────────────────────────────────────────────────────────────────────

export const login = asyncHandler(async (req: Request, res: Response) => {
  const { email, password } = req.body as LoginInput;

  if (IS_DEV_MODE) {
    // Dev mode: just find user by email, no password check
    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) throw ApiError.unauthenticated('Invalid credentials');
    if (user.status === 'suspended') throw ApiError.forbidden('Account suspended');
    if (user.status === 'deleted') throw ApiError.forbidden('Account deactivated');
    res.status(200).json({
      message: 'Login successful (dev mode)',
      clerkUserId: user.clerkUserId, // client uses this as x-dev-user-id header
      profile: toUserDTO(user)
    });
    return;
  }

  // Production: verify with Clerk
  let clerkUsers: { id: string }[] = [];
  try {
    const result = await clerkClient.users.getUserList({ emailAddress: [email] });
    clerkUsers = Array.isArray(result)
      ? result
      : (result as { data: { id: string }[] }).data ?? [];
  } catch {
    throw ApiError.unauthenticated('Invalid credentials');
  }

  if (!clerkUsers.length) throw ApiError.unauthenticated('Invalid credentials');

  let verification: { verified: boolean } | undefined;
  try {
    verification = await (clerkClient.users as unknown as {
      verifyPassword: (p: { userId: string; password: string }) => Promise<{ verified: boolean }>;
    }).verifyPassword({ userId: clerkUsers[0].id, password });
  } catch {
    throw ApiError.unauthenticated('Invalid credentials');
  }

  if (!verification?.verified) throw ApiError.unauthenticated('Invalid credentials');

  const user = await User.findOne({ clerkUserId: clerkUsers[0].id });
  if (!user) throw ApiError.notFound('User profile not found');
  if (user.status === 'suspended') throw ApiError.forbidden('Account suspended');
  if (user.status === 'deleted') throw ApiError.forbidden('Account deactivated');

  res.status(200).json({ message: 'Login successful', profile: toUserDTO(user) });
});

// ─── Social Auth ──────────────────────────────────────────────────────────────

export const socialAuth = asyncHandler(async (req: Request, res: Response) => {
  if (IS_DEV_MODE) {
    throw ApiError.badRequest(
      'Social auth is not available in dev mode. Use POST /auth/login with email.',
      'DEV_MODE'
    );
  }

  const { clerkToken, role } = req.body as SocialAuthInput;

  let clerkUserId: string;
  try {
    const tokenPayload = await clerkClient.verifyToken(clerkToken);
    clerkUserId = tokenPayload.sub;
  } catch {
    throw ApiError.unauthenticated('Invalid or expired social auth token');
  }

  const clerkUser = await clerkClient.users.getUser(clerkUserId);
  const email = clerkUser.emailAddresses?.[0]?.emailAddress;
  if (!email) throw ApiError.badRequest('No email associated with this account', 'NO_EMAIL');

  let user = await User.findOne({ clerkUserId });
  const isNewUser = !user;

  if (!user) {
    // Never pick a role for the user: the app asks "Reader or Writer?" and calls
    // again with it. Nothing is created until then.
    if (!role) {
      throw ApiError.unprocessable(
        'Choose whether you are a reader or a writer to finish creating your account.',
        'ROLE_REQUIRED'
      );
    }

    const baseUsername = (clerkUser.username ?? email.split('@')[0])
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .substring(0, 25);

    let username = baseUsername;
    let attempts = 0;
    while (await User.exists({ username })) {
      username = `${baseUsername}_${Math.random().toString(36).substring(2, 6)}`;
      if (++attempts > 5) throw ApiError.internal('Could not generate unique username');
    }

    user = await User.create({
      clerkUserId,
      email: email.toLowerCase(),
      username,
      name: `${clerkUser.firstName ?? ''} ${clerkUser.lastName ?? ''}`.trim() || username,
      avatar: clerkUser.imageUrl,
      // Chosen by the user on the app's role screen. Terms acceptance is not
      // recorded here: the app calls PATCH /auth/consent when termsUpToDate is false.
      role
    });

    await Streak.create({ userId: user._id });
  }

  if (user.status === 'suspended') throw ApiError.forbidden('Account suspended');
  if (user.status === 'deleted') throw ApiError.forbidden('Account deactivated');

  res.status(200).json({
    message: 'Social authentication successful',
    isNewUser,
    profile: toUserDTO(user)
  });
});

// ─── Get Profile ──────────────────────────────────────────────────────────────

export const getProfile = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(toUserDTO((req as AuthedRequest).currentUser));
});

// ─── Update Profile ───────────────────────────────────────────────────────────

export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  const updates = req.body as UpdateProfileInput;

  const immutableFields = ['email', 'username', 'role', 'clerkUserId', 'status'];
  const attempted = immutableFields.filter((f) => f in updates);
  if (attempted.length > 0) {
    throw ApiError.badRequest(
      `Cannot modify: ${attempted.join(', ')}`,
      'IMMUTABLE_FIELD'
    );
  }

  const allowed: (keyof UpdateProfileInput)[] = [
    'name', 'gender', 'nationality', 'telephone',
    'dateOfBirth', 'favoriteGenres', 'avatar', 'bio', 'writingGoals'
  ];

  const patch: Record<string, unknown> = {};
  for (const field of allowed) {
    if (updates[field] !== undefined) {
      patch[field] = field === 'dateOfBirth'
        ? new Date(updates[field] as string)
        : updates[field];
    }
  }

  const updated = await User.findByIdAndUpdate(
    authed.currentUser._id,
    { $set: patch },
    { new: true, runValidators: true }
  );

  if (!updated) throw ApiError.notFound('User not found');
  res.status(200).json(toUserDTO(updated));
});

// ─── Update Consent ───────────────────────────────────────────────────────────

export const updateConsent = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;
  const { acceptTerms, marketingOptIn } = req.body as ConsentInput;
  const now = new Date();

  const patch: Record<string, unknown> = {};
  if (acceptTerms) {
    patch.termsAcceptedAt = now;
    patch.termsVersion = CURRENT_TERMS_VERSION;
  }
  if (marketingOptIn !== undefined) {
    patch.marketingOptIn = marketingOptIn;
    patch.marketingOptInAt = marketingOptIn ? now : undefined;
  }

  const updated = await User.findByIdAndUpdate(
    authed.currentUser._id,
    { $set: patch },
    { new: true, runValidators: true }
  );
  if (!updated) throw ApiError.notFound('User not found');
  res.status(200).json(toUserDTO(updated));
});

// ─── Delete Profile (soft) ────────────────────────────────────────────────────

export const deleteProfile = asyncHandler(async (req: Request, res: Response) => {
  const authed = req as AuthedRequest;

  await User.findByIdAndUpdate(authed.currentUser._id, { $set: { status: 'deleted' } });

  if (!IS_DEV_MODE) {
    try {
      const authedReq = req as AuthedRequest;
      const clerkUserId = authedReq.clerkUserId ?? authed.currentUser.clerkUserId;
      const sessionList = await clerkClient.sessions.getSessionList({ userId: clerkUserId });
      const sessions = Array.isArray(sessionList)
        ? sessionList
        : (sessionList as { data: { id: string }[] }).data ?? [];
      await Promise.all(sessions.map((s: { id: string }) => clerkClient.sessions.revokeSession(s.id)));
    } catch { /* non-fatal */ }
  }

  res.status(204).send();
});

// ─── Public Profile by Username ───────────────────────────────────────────────

export const getPublicProfile = asyncHandler(async (req: Request, res: Response) => {
  const user = await User.findOne({
    username: req.params.username.toLowerCase(),
    status: 'active'
  });

  if (!user) throw ApiError.notFound('User not found');

  res.status(200).json({
    id: user._id.toString(),
    name: user.name,
    username: user.username,
    role: user.role,
    avatar: user.avatar,
    bio: user.bio,
    favoriteGenres: user.favoriteGenres,
    createdAt: user.createdAt.toISOString()
  });
});
