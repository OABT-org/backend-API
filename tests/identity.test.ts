import request from 'supertest';
import { fakeUser, registerBody, dobForAge } from './helpers';
/**
 * F7 — Identity unit tests: register, login, social, profile, consent, roles.
 * Clerk and the User/Streak models are mocked; routing, validation, middleware
 * and controllers are the real code.
 */

// ─── Mocks ────────────────────────────────────────────────────────────────────

jest.mock('@clerk/clerk-sdk-node', () => ({
  clerkClient: {
    verifyToken: jest.fn(),
    users: { createUser: jest.fn(), getUserList: jest.fn(), verifyPassword: jest.fn(), getUser: jest.fn() },
    sessions: { getSessionList: jest.fn(), revokeSession: jest.fn() }
  }
}));

jest.mock('../src/models/User', () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), exists: jest.fn(), findByIdAndUpdate: jest.fn() }
}));

jest.mock('../src/models/Streak', () => ({ __esModule: true, default: { create: jest.fn() } }));

import app from '../src/app';
import { requireRole } from '../src/middleware/requireRole';

/* eslint-disable @typescript-eslint/no-explicit-any */
const clerk = jest.requireMock('@clerk/clerk-sdk-node').clerkClient as any;
const UserMock = jest.requireMock('../src/models/User').default as any;
const StreakMock = jest.requireMock('../src/models/Streak').default as any;

const API = '/api/v1';

/** Makes requireAuth resolve `user` for any valid bearer token. */
function signIn(user: ReturnType<typeof fakeUser>) {
  clerk.verifyToken.mockResolvedValue({ sub: user.clerkUserId });
  UserMock.findOne.mockResolvedValue(user);
}

beforeEach(() => {
  jest.resetAllMocks();
  StreakMock.create.mockResolvedValue({});
  UserMock.create.mockImplementation(async (doc: Record<string, unknown>) => fakeUser(doc));
});

// ─── Register ─────────────────────────────────────────────────────────────────

describe('POST /auth/register', () => {
  it('creates the Clerk identity and local profile, returning a public DTO', async () => {
    UserMock.findOne.mockResolvedValue(null);
    clerk.users.createUser.mockResolvedValue({ id: 'user_clerk_new' });

    const res = await request(app).post(`${API}/auth/register`).send(registerBody({ marketingOptIn: true }));

    expect(res.status).toBe(201);
    expect(clerk.users.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ emailAddress: ['ada@example.com'], username: 'adalove' })
    );
    expect(UserMock.create).toHaveBeenCalledWith(
      expect.objectContaining({ clerkUserId: 'user_clerk_new', role: 'reader' })
    );
    expect(StreakMock.create).toHaveBeenCalled();
    expect(res.body).toMatchObject({
      email: 'ada@example.com',
      username: 'adalove',
      role: 'reader',
      isMinor: false,
      consent: { termsVersion: '1.0', termsUpToDate: true, marketingOptIn: true, parentalConsentStatus: 'not_required' }
    });
    expect(res.body).not.toHaveProperty('clerkUserId');
    expect(res.body).not.toHaveProperty('password');
    expect(res.body).not.toHaveProperty('_id');
  });

  it('rejects a duplicate email with 409 EMAIL_TAKEN before calling Clerk', async () => {
    UserMock.findOne.mockResolvedValue(fakeUser({ email: 'ada@example.com' }));
    const res = await request(app).post(`${API}/auth/register`).send(registerBody());
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
    expect(clerk.users.createUser).not.toHaveBeenCalled();
  });

  it('rejects a duplicate username with 409 USERNAME_TAKEN', async () => {
    UserMock.findOne.mockResolvedValue(fakeUser({ email: 'other@example.com', username: 'adalove' }));
    const res = await request(app).post(`${API}/auth/register`).send(registerBody());
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('USERNAME_TAKEN');
  });

  it('maps Clerk identifier-exists to 409 and breached password to 400', async () => {
    UserMock.findOne.mockResolvedValue(null);
    clerk.users.createUser.mockRejectedValueOnce({ errors: [{ code: 'form_identifier_exists' }] });
    const dup = await request(app).post(`${API}/auth/register`).send(registerBody());
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('CLERK_IDENTITY_EXISTS');

    clerk.users.createUser.mockRejectedValueOnce({ errors: [{ code: 'form_password_pwned' }] });
    const pwned = await request(app).post(`${API}/auth/register`).send(registerBody());
    expect(pwned.status).toBe(400);
    expect(pwned.body.code).toBe('PASSWORD_PWNED');
  });

  it('returns other Clerk form errors as 400 with Clerk\'s message, not a 500', async () => {
    UserMock.findOne.mockResolvedValue(null);
    clerk.users.createUser.mockRejectedValueOnce({
      errors: [{ code: 'form_username_invalid_length', longMessage: 'Username must be between 4 and 64 characters long.' }]
    });
    const res = await request(app).post(`${API}/auth/register`).send(registerBody());
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('CLERK_VALIDATION');
    expect(res.body.message).toBe('Username must be between 4 and 64 characters long.');
    expect(UserMock.create).not.toHaveBeenCalled();
  });

  it.each([
    ['weak password', { password: 'password' }, 'password'],
    ['invalid email', { email: 'not-an-email' }, 'email'],
    ['bad username characters', { username: 'ada lovelace!' }, 'username'],
    ['username shorter than Clerk allows', { username: 'abc' }, 'username'],
    ['terms not accepted', { acceptTerms: undefined }, 'acceptTerms'],
    ['terms explicitly declined', { acceptTerms: false }, 'acceptTerms'],
    ['under 13', { dateOfBirth: dobForAge(12) }, 'dateOfBirth']
  ])('returns 400 VALIDATION_ERROR for %s', async (_label, override, field) => {
    const res = await request(app).post(`${API}/auth/register`).send(registerBody(override));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.details).toHaveProperty(field);
    expect(UserMock.create).not.toHaveBeenCalled();
  });

  it('requires the user to choose reader or writer', async () => {
    const { role: _omit, ...noRole } = registerBody();
    const res = await request(app).post(`${API}/auth/register`).send(noRole);
    expect(res.status).toBe(400);
    expect(clerk.users.createUser).not.toHaveBeenCalled();
  });

  it('refuses self-registration as admin (no privilege escalation)', async () => {
    const res = await request(app).post(`${API}/auth/register`).send(registerBody({ role: 'admin' }));
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveProperty('role');
  });

  it('requires a guardian email for users aged 13–17', async () => {
    const res = await request(app)
      .post(`${API}/auth/register`)
      .send(registerBody({ dateOfBirth: dobForAge(15) }));
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveProperty('guardianEmail');
  });

  it('marks minors as pending parental consent', async () => {
    UserMock.findOne.mockResolvedValue(null);
    clerk.users.createUser.mockResolvedValue({ id: 'user_clerk_teen' });

    const res = await request(app)
      .post(`${API}/auth/register`)
      .send(registerBody({ dateOfBirth: dobForAge(15), guardianEmail: 'parent@example.com' }));

    expect(res.status).toBe(201);
    expect(UserMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        parentalConsent: { status: 'pending', guardianEmail: 'parent@example.com' }
      })
    );
    expect(res.body.isMinor).toBe(true);
    expect(res.body.age).toBe(15);
    expect(res.body.consent.parentalConsentStatus).toBe('pending');
  });
});

// ─── Login ────────────────────────────────────────────────────────────────────

describe('POST /auth/login', () => {
  const creds = { email: 'ada@example.com', password: 'Str0ngPassw0rd' };

  it('returns the profile for valid credentials', async () => {
    clerk.users.getUserList.mockResolvedValue({ data: [{ id: 'user_clerk_123' }] });
    clerk.users.verifyPassword.mockResolvedValue({ verified: true });
    UserMock.findOne.mockResolvedValue(fakeUser());

    const res = await request(app).post(`${API}/auth/login`).send(creds);
    expect(res.status).toBe(200);
    expect(res.body.profile.username).toBe('adalove');
    expect(clerk.users.verifyPassword).toHaveBeenCalledWith({ userId: 'user_clerk_123', password: creds.password });
  });

  it('returns 401 for an unknown email', async () => {
    clerk.users.getUserList.mockResolvedValue({ data: [] });
    const res = await request(app).post(`${API}/auth/login`).send(creds);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('returns 401 for a wrong password (same message — no account enumeration)', async () => {
    clerk.users.getUserList.mockResolvedValue({ data: [{ id: 'user_clerk_123' }] });
    clerk.users.verifyPassword.mockRejectedValue(new Error('incorrect'));
    const res = await request(app).post(`${API}/auth/login`).send(creds);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid credentials');
  });

  it.each(['suspended', 'deleted'])('returns 403 for a %s account', async (status) => {
    clerk.users.getUserList.mockResolvedValue({ data: [{ id: 'user_clerk_123' }] });
    clerk.users.verifyPassword.mockResolvedValue({ verified: true });
    UserMock.findOne.mockResolvedValue(fakeUser({ status }));
    const res = await request(app).post(`${API}/auth/login`).send(creds);
    expect(res.status).toBe(403);
  });

  it('validates the body', async () => {
    const res = await request(app).post(`${API}/auth/login`).send({ email: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveProperty('email');
    expect(res.body.details).toHaveProperty('password');
  });
});

// ─── Social ───────────────────────────────────────────────────────────────────

describe('POST /auth/social', () => {
  it('returns 401 for an invalid Clerk token', async () => {
    clerk.verifyToken.mockRejectedValue(new Error('bad token'));
    const res = await request(app).post(`${API}/auth/social`).send({ clerkToken: 'garbage' });
    expect(res.status).toBe(401);
  });

  it('creates nothing and asks for a role when a new user has not chosen one', async () => {
    clerk.verifyToken.mockResolvedValue({ sub: 'user_google_0' });
    clerk.users.getUser.mockResolvedValue({ emailAddresses: [{ emailAddress: 'new@example.com' }] });
    UserMock.findOne.mockResolvedValue(null);

    const res = await request(app).post(`${API}/auth/social`).send({ clerkToken: 'valid' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('ROLE_REQUIRED');
    expect(UserMock.create).not.toHaveBeenCalled();
    expect(StreakMock.create).not.toHaveBeenCalled();
  });

  it('creates a reader profile on first social sign-in when the user chose reader', async () => {
    clerk.verifyToken.mockResolvedValue({ sub: 'user_google_1' });
    clerk.users.getUser.mockResolvedValue({
      username: null,
      firstName: 'Grace',
      lastName: 'Hopper',
      imageUrl: 'https://img.example.com/g.png',
      emailAddresses: [{ emailAddress: 'grace@example.com' }]
    });
    UserMock.findOne.mockResolvedValue(null);
    UserMock.exists.mockResolvedValue(null);

    const res = await request(app).post(`${API}/auth/social`).send({ clerkToken: 'valid', role: 'reader' });
    expect(res.status).toBe(200);
    expect(UserMock.create).toHaveBeenCalledWith(
      expect.objectContaining({ clerkUserId: 'user_google_1', username: 'grace', role: 'reader' })
    );
    expect(res.body.isNewUser).toBe(true);
  });

  function newGoogleUser() {
    clerk.verifyToken.mockResolvedValue({ sub: 'user_google_2' });
    clerk.users.getUser.mockResolvedValue({
      username: null, firstName: 'Ada', lastName: null, imageUrl: null,
      emailAddresses: [{ emailAddress: 'ada.w@example.com' }]
    });
    UserMock.findOne.mockResolvedValue(null);
    UserMock.exists.mockResolvedValue(null);
  }

  it('uses the requested writer role when creating the account', async () => {
    newGoogleUser();
    const res = await request(app).post(`${API}/auth/social`).send({ clerkToken: 'valid', role: 'writer' });
    expect(res.status).toBe(200);
    expect(UserMock.create).toHaveBeenCalledWith(expect.objectContaining({ role: 'writer' }));
  });

  it('rejects role admin (no privilege escalation)', async () => {
    newGoogleUser();
    const res = await request(app).post(`${API}/auth/social`).send({ clerkToken: 'valid', role: 'admin' });
    expect(res.status).toBe(400);
    expect(UserMock.create).not.toHaveBeenCalled();
  });

  it('does not record terms acceptance, so the app must call /auth/consent', async () => {
    newGoogleUser();
    UserMock.create.mockImplementation(async (doc: Record<string, unknown>) =>
      fakeUser({ termsAcceptedAt: undefined, termsVersion: undefined, ...doc })
    );
    const res = await request(app).post(`${API}/auth/social`).send({ clerkToken: 'valid', role: 'reader' });
    expect(UserMock.create).toHaveBeenCalledWith(expect.not.objectContaining({ termsAcceptedAt: expect.anything() }));
    expect(res.body.profile.consent.termsUpToDate).toBe(false);
  });

  it('ignores role for an existing account and reports isNewUser false', async () => {
    const existing = fakeUser({ clerkUserId: 'user_existing', role: 'reader' });
    clerk.verifyToken.mockResolvedValue({ sub: existing.clerkUserId });
    clerk.users.getUser.mockResolvedValue({ emailAddresses: [{ emailAddress: existing.email }] });
    UserMock.findOne.mockResolvedValue(existing);

    const res = await request(app).post(`${API}/auth/social`).send({ clerkToken: 'valid', role: 'writer' });
    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(false);
    expect(res.body.profile.role).toBe('reader');
    expect(UserMock.create).not.toHaveBeenCalled();
  });
});

// ─── Profile completion ───────────────────────────────────────────────────────

describe('profileCompletion', () => {
  it('lists the details a social sign-up skipped', async () => {
    const user = fakeUser({ dateOfBirth: undefined, nationality: undefined, telephone: '', favoriteGenres: [] });
    signIn(user);
    const res = await request(app).get(`${API}/auth/profile`).set('Authorization', 'Bearer t');
    expect(res.body.profileCompletion).toEqual({
      complete: false,
      missing: ['dateOfBirth', 'nationality', 'telephone', 'favoriteGenres']
    });
  });

  it('is complete once every detail is filled in', async () => {
    signIn(fakeUser({ dateOfBirth: new Date('1990-05-01'), nationality: 'Nigeria' }));
    const res = await request(app).get(`${API}/auth/profile`).set('Authorization', 'Bearer t');
    expect(res.body.profileCompletion).toEqual({ complete: true, missing: [] });
  });

  it('is never exposed on the public profile', async () => {
    UserMock.findOne.mockResolvedValue(fakeUser({ telephone: '' }));
    const res = await request(app).get(`${API}/users/ada`);
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('profileCompletion');
  });
});

// ─── Token-protected profile ──────────────────────────────────────────────────

describe('requireAuth + /auth/profile', () => {
  it('returns 401 without a bearer token', async () => {
    const res = await request(app).get(`${API}/auth/profile`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('returns 401 when Clerk rejects the token', async () => {
    clerk.verifyToken.mockRejectedValue(new Error('expired'));
    const res = await request(app).get(`${API}/auth/profile`).set('Authorization', 'Bearer expired');
    expect(res.status).toBe(401);
  });

  it('returns 401 USER_NOT_FOUND when the token is valid but no profile exists', async () => {
    clerk.verifyToken.mockResolvedValue({ sub: 'user_orphan' });
    UserMock.findOne.mockResolvedValue(null);
    const res = await request(app).get(`${API}/auth/profile`).set('Authorization', 'Bearer ok');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('USER_NOT_FOUND');
  });

  it('returns 403 for a suspended account', async () => {
    signIn(fakeUser({ status: 'suspended' }));
    const res = await request(app).get(`${API}/auth/profile`).set('Authorization', 'Bearer ok');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('returns the caller profile for a valid token', async () => {
    signIn(fakeUser());
    const res = await request(app).get(`${API}/auth/profile`).set('Authorization', 'Bearer ok');
    expect(res.status).toBe(200);
    expect(res.body.username).toBe('adalove');
    expect(res.body).not.toHaveProperty('clerkUserId');
  });

  it('ignores the dev x-dev-user-id header outside dev mode', async () => {
    const res = await request(app).get(`${API}/auth/profile`).set('x-dev-user-id', 'user_clerk_123');
    expect(res.status).toBe(401);
  });
});

describe('PATCH /auth/profile', () => {
  it('updates allow-listed fields only — role/status/email are never written', async () => {
    const user = fakeUser();
    signIn(user);
    UserMock.findByIdAndUpdate.mockResolvedValue(fakeUser({ name: 'Ada K.' }));

    const res = await request(app)
      .patch(`${API}/auth/profile`)
      .set('Authorization', 'Bearer ok')
      .send({ name: 'Ada K.', role: 'admin', status: 'active', email: 'evil@example.com' });

    expect(res.status).toBe(200);
    const [, update] = UserMock.findByIdAndUpdate.mock.calls[0];
    expect(update.$set).toEqual({ name: 'Ada K.' });
    expect(res.body.role).toBe('reader');
  });

  it('rejects a request that only tries to change the role', async () => {
    signIn(fakeUser());
    const res = await request(app)
      .patch(`${API}/auth/profile`)
      .set('Authorization', 'Bearer ok')
      .send({ role: 'admin' });
    expect(res.status).toBe(400);
    expect(UserMock.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects a date of birth under the minimum age', async () => {
    signIn(fakeUser());
    const res = await request(app)
      .patch(`${API}/auth/profile`)
      .set('Authorization', 'Bearer ok')
      .send({ dateOfBirth: dobForAge(10) });
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveProperty('dateOfBirth');
  });
});

describe('PATCH /auth/consent', () => {
  it('records acceptance of the current terms and marketing choice', async () => {
    signIn(fakeUser({ termsVersion: undefined, termsAcceptedAt: undefined }));
    UserMock.findByIdAndUpdate.mockResolvedValue(fakeUser({ marketingOptIn: true }));

    const res = await request(app)
      .patch(`${API}/auth/consent`)
      .set('Authorization', 'Bearer ok')
      .send({ acceptTerms: true, marketingOptIn: true });

    expect(res.status).toBe(200);
    const [, update] = UserMock.findByIdAndUpdate.mock.calls[0];
    expect(update.$set).toMatchObject({ termsVersion: '1.0', marketingOptIn: true });
    expect(update.$set.termsAcceptedAt).toBeInstanceOf(Date);
  });

  it('requires at least one field', async () => {
    signIn(fakeUser());
    const res = await request(app).patch(`${API}/auth/consent`).set('Authorization', 'Bearer ok').send({});
    expect(res.status).toBe(400);
  });
});

describe('DELETE /auth/profile', () => {
  it('soft-deletes the account and revokes Clerk sessions', async () => {
    const user = fakeUser();
    signIn(user);
    UserMock.findByIdAndUpdate.mockResolvedValue(user);
    clerk.sessions.getSessionList.mockResolvedValue({ data: [{ id: 's1' }, { id: 's2' }] });
    clerk.sessions.revokeSession.mockResolvedValue({});

    const res = await request(app).delete(`${API}/auth/profile`).set('Authorization', 'Bearer ok');

    expect(res.status).toBe(204);
    expect(UserMock.findByIdAndUpdate).toHaveBeenCalledWith(user._id, { $set: { status: 'deleted' } });
    expect(clerk.sessions.revokeSession).toHaveBeenCalledTimes(2);
  });
});

describe('GET /users/:username (public profile)', () => {
  it('never exposes private contact data', async () => {
    UserMock.findOne.mockResolvedValue(fakeUser());
    const res = await request(app).get(`${API}/users/ada`);
    expect(res.status).toBe(200);
    expect(res.body.username).toBe('adalove');
    expect(res.body).not.toHaveProperty('email');
    expect(res.body).not.toHaveProperty('telephone');
    expect(res.body).not.toHaveProperty('dateOfBirth');
  });

  it('returns 404 for unknown users', async () => {
    UserMock.findOne.mockResolvedValue(null);
    const res = await request(app).get(`${API}/users/ghost`);
    expect(res.status).toBe(404);
  });
});

// ─── Roles ────────────────────────────────────────────────────────────────────

describe('role-based access', () => {
  it('blocks readers from writer routes', async () => {
    signIn(fakeUser({ role: 'reader' }));
    const res = await request(app).get(`${API}/writer/home`).set('Authorization', 'Bearer ok');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it.each(['reader', 'writer'])('blocks %s accounts from admin routes', async (role) => {
    signIn(fakeUser({ role }));
    const res = await request(app).get(`${API}/admin/dashboard`).set('Authorization', 'Bearer ok');
    expect(res.status).toBe(403);
  });

  it('requireRole lets permitted roles through', () => {
    const next = jest.fn();
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const mw = requireRole('writer', 'admin');

    mw({ currentUser: fakeUser({ role: 'writer' }) } as never, res as never, next);
    mw({ currentUser: fakeUser({ role: 'admin' }) } as never, res as never, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('requireRole returns 401 when no user is attached', () => {
    const next = jest.fn();
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    requireRole('admin')({} as never, res as never, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});
