# Own A Book API

Backend REST API for the **Own A Book** platform — a reading and publishing app for readers, writers, and admins.

---

## What This Is

Own A Book is a mobile-first platform with three user experiences:

- **Readers** discover and read books, bookmark chapters, leave reviews, track their reading streaks, and manage subscriptions.
- **Writers** create and publish books, write chapters, submit for review, and track analytics on their published work.
- **Admins** moderate submitted books (approve/reject), manage users, handle reports, and view platform analytics.

This API powers all three experiences from a single Express server.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js + TypeScript |
| Framework | Express 5 |
| Database | MongoDB via Mongoose 8 |
| Authentication | Clerk (identity provider) |
| Validation | Zod |
| Security | Helmet, CORS, express-rate-limit |
| Compression | compression |
| API Docs | Swagger UI + OpenAPI 3.1 |
| Build | TypeScript compiler → `dist/` |

---

## Project Structure

```
src/
  config.ts              ← Single source of truth for all env vars — validates at startup
  index.ts               ← Express app bootstrap, middleware stack, route mounting, graceful shutdown

  controllers/
    authControllers.ts   ← Register, login, social auth, profile CRUD, soft-delete
    bookControllers.ts   ← Public book catalogue, chapters, reviews
    homeControllers.ts   ← Reader home feed (featured, recommendations, micro-learning)
    readerControllers.ts ← Bookmarks, favourites, reading progress, events, analytics, streak, badges
    writerControllers.ts ← Writer library, book/chapter CRUD, submit, publish, analytics
    adminControllers.ts  ← Dashboard, user management, book moderation, reports, audit logs

  middleware/
    requireAuth.ts       ← Verifies Clerk Bearer token, loads User from DB, blocks suspended accounts
    requireRole.ts       ← Role-based access (reader / writer / admin)
    validate.ts          ← Zod middleware factory — validates body/query/params, coerces types
    errorHandler.ts      ← Global error handler — maps ApiError, Mongoose errors, E11000 to JSON
    rateLimiters.ts      ← Four rate limit tiers: global, auth, write, admin
    requestId.ts         ← Attaches X-Request-ID to every request and response

  models/                ← 15 Mongoose schemas
    User.ts              ← email, username, role, status, favoriteGenres, avatar, bio, writingGoals
    Book.ts              ← title, slug, status (draft→submitted→published), accessTier, ratings
    Chapter.ts           ← chapterNumber, body (plain text), wordCount, isPreview, status
    Bookmark.ts          ← userId + bookId + optional chapterId + position
    Favourite.ts         ← userId + bookId (unique pair)
    Review.ts            ← rating 1–5, body, status (active/removed)
    ReadingProgress.ts   ← percentComplete, position, lastReadAt (per user per book)
    ReadingEvent.ts      ← append-only analytics events with idempotency key
    Notification.ts      ← type, title, body, isRead
    Badge.ts             ← badge catalogue (slug, name, criteria, icon)
    UserBadge.ts         ← award records linking users to earned badges
    Streak.ts            ← currentStreak, longestStreak, activityDates (capped at 400)
    Subscription.ts      ← plan, status, entitlements, period dates
    Report.ts            ← reporter, targetType/Id, reason, moderator, resolution
    AuditLog.ts          ← immutable record of every privileged admin action

  routes/
    authRoutes.ts        ← /auth/* and /users/:username
    bookRoutes.ts        ← /books/* (catalogue, chapters, reviews)
    homeRoutes.ts        ← /home
    readerRoutes.ts      ← /me/* and /books/:id/bookmarks|favourite|progress
    writerRoutes.ts      ← /writer/*
    adminRoutes.ts       ← /admin/*

  utils/
    apiError.ts          ← ApiError class with factory helpers (badRequest, notFound, conflict…)
    asyncHandler.ts      ← Wraps async handlers so errors forward to Express automatically
    pagination.ts        ← buildPagination(), paginationSkip() helpers
    slugify.ts           ← URL-safe slug generator with collision check
    userDTO.ts           ← Strips sensitive fields before sending User to client

  validation/
    auth.schemas.ts      ← registerSchema, loginSchema, socialAuthSchema, updateProfileSchema
    book.schemas.ts      ← createBookSchema, updateBookSchema, bookQuerySchema
    chapter.schemas.ts   ← createChapterSchema, updateChapterSchema
    review.schemas.ts    ← createReviewSchema, updateReviewSchema
    readingEvent.schemas.ts ← batchReadingEventsSchema (up to 50 events per request)

docs/
  openapi.yaml           ← Full OpenAPI 3.1 spec for all endpoints
  backend-prd-handoff.md ← Product requirements and delivery roadmap

scripts/
  promote-admin.js       ← Dev utility to promote a user to admin role by MongoDB _id
```

---

## How Authentication Works

Authentication is handled entirely by **Clerk**. There is no custom session management or JWT generation in this API.

### Flow

1. The mobile/web client uses Clerk's SDK to authenticate the user (email/password or social OAuth).
2. Clerk issues a session token to the client.
3. The client sends that token in every API request: `Authorization: Bearer <clerk-session-token>`
4. The API's `requireAuth` middleware calls `clerkClient.verifyToken()` to validate the token.
5. If valid, it loads the matching `User` record from MongoDB and attaches it to `req.currentUser`.
6. If the account is suspended or deleted, it returns 403 immediately.

### Social Login (Google / Facebook)

The client completes OAuth through Clerk's SDK and receives a session token. It then calls `POST /api/v1/auth/social` with that token. The API verifies it, finds or creates a local user profile, and returns the profile. New social users get a username auto-generated from their email prefix.

### Register

`POST /api/v1/auth/register` creates both a Clerk identity and a local MongoDB user in one step. The API checks for duplicate email/username in MongoDB first (to give clean error messages), then creates the Clerk identity, then creates the local record. If the password has been found in a known data breach, Clerk rejects it with a clear error message.

---

## How the Role System Works

Every `User` document has a `role` field: `reader`, `writer`, or `admin`.

- **Readers** can do everything in the reading experience.
- **Writers** get all reader capabilities plus the `/writer/*` endpoints.
- **Admins** get all endpoints plus `/admin/*`.

Roles are enforced server-side in two layers:
1. `requireAuth` middleware loads `req.currentUser` with the role from the DB.
2. `requireRole('writer', 'admin')` middleware is applied to writer routes; `requireRole('admin')` to admin routes.

The client can never supply or escalate its own role — the API always reads it from the database.

---

## How the Book Lifecycle Works

```
Draft → Submitted → Published (or Rejected back to Draft)
                 ↓
              Archived
```

1. **Writer creates a book** — starts as `draft`. Writer can edit freely.
2. **Writer submits** — status changes to `submitted`. Writer can no longer edit or delete chapters while under review.
3. **Admin approves** — status changes to `published`, `publishedAt` is set. Appears in public catalogue.
4. **Admin rejects** — status goes back to `rejected`. Writer can edit and resubmit.
5. **Admin or writer archives** — published books are never hard-deleted, only archived.

A book must have a title, description, cover image, at least one genre, and at least one published chapter before it can be submitted.

---

## How Content Access Works

Books have an `accessTier`: `free` or `premium`.

- **Free books**: all chapters open to anyone.
- **Premium books**: chapter metadata (title, number, word count) is visible to all, but body content is locked behind a subscription check.
  - Preview chapters (`isPreview: true`) are always readable, even on premium books.
  - Non-preview chapters on premium books require an `active` or `trialing` subscription in the database.

Unauthenticated users can only see books with `visibility: 'public'`. Books set to `private` by the writer are invisible to the public catalogue.

---

## How Reading Progress and Streaks Work

### Progress
`PUT /api/v1/books/:bookId/progress` upserts a `ReadingProgress` document per user per book. It records which chapter the user is on, their scroll position, percentage complete, and whether they've finished the book.

### Streaks
Every time reading progress is updated, `updateStreak()` is called. It uses an atomic MongoDB `findOneAndUpdate` with an optimistic concurrency check to avoid race conditions. A streak increments when a user reads on consecutive days. If they miss a day, it resets to 1. The longest streak is always preserved.

The `activityDates` array is bounded to 400 entries (~13 months) via `$push $slice` to prevent unbounded document growth.

### Reading Events
`POST /api/v1/reading-events` accepts batches of up to 50 events (session start/end, chapter complete, book complete). Each event has a client-supplied `idempotencyKey` that prevents duplicate processing. The events are stored in an append-only collection and used for the reading analytics dashboard.

---

## How the Admin System Works

All `/admin/*` routes require `role: 'admin'`. Every mutation writes an entry to the `AuditLog` collection with:
- Who performed the action (`actorId`)
- What they did (`action` — e.g. `USER_SUSPENDED`, `BOOK_STATUS_PUBLISHED`)
- What it was done to (`targetType`, `targetId`)
- The before/after state
- An optional reason

Admins cannot suspend or delete other admin accounts. Admins cannot modify their own account status. The audit log is append-only and searchable via `GET /api/v1/admin/audit-logs`.

---

## API Conventions

- **Base path**: `/api/v1`
- **Auth**: `Authorization: Bearer <clerk-session-token>` on all protected endpoints
- **List responses**: `{ data: [...], pagination: { page, limit, total, totalPages, hasNextPage, hasPrevPage } }`
- **Error responses**: `{ message: "...", code: "STABLE_ERROR_CODE", details: {}, requestId: "..." }`
- **Dates**: ISO-8601 UTC strings
- **Max page size**: 50 items

### Standard HTTP status codes
| Code | Meaning |
|---|---|
| 200 | Success (read / update) |
| 201 | Created |
| 204 | Deleted (no body) |
| 400 | Validation error |
| 401 | Missing or invalid auth token |
| 403 | Authenticated but not allowed (wrong role, suspended, insufficient entitlement) |
| 404 | Resource not found |
| 409 | Conflict (duplicate, wrong status for action) |
| 422 | Semantic validation failed (e.g. missing required chapters before submit) |
| 429 | Rate limited |
| 500 | Unexpected server error |

---

## Rate Limits

| Limiter | Max requests | Window | Applied to |
|---|---|---|---|
| Global | 200 | 15 min | All routes |
| Auth | 10 | 15 min | Register + Login + Social auth |
| Write | 30 | 15 min | Reviews, reading events, reports |
| Admin | 60 | 15 min | All admin mutations |

---

## Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
cp .env.example .env
```

Edit `.env`:
```
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/own-a-book
CLERK_SECRET_KEY=sk_test_...
CLERK_PUBLISHABLE_KEY=pk_test_...
```

Get Clerk keys from [dashboard.clerk.com](https://dashboard.clerk.com) → your app → API Keys.

### 3. Start dev server
```bash
npm run dev
```

Swagger UI: `http://localhost:5000/docs`

### 4. Build for production
```bash
npm run build
npm start
```

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `MONGO_URI` | Yes | MongoDB connection string |
| `CLERK_SECRET_KEY` | Yes | Clerk secret key — used to verify tokens |
| `CLERK_PUBLISHABLE_KEY` | Yes | Clerk publishable key |
| `PORT` | No | Server port (default: 5000) |
| `NODE_ENV` | No | `development` or `production` |
| `ALLOWED_ORIGINS` | Production only | Comma-separated CORS origins (e.g. `https://yourapp.com`) |
| `DEV_TESTING` | Dev only | `true` enables the `x-dev-user-id` bypass for local testing without Clerk tokens. **Crashes the process if set in production.** |

---

## Deployment (Render)

- **Build command**: `npm run build`
- **Start command**: `npm start`
- Set all required environment variables in Render's dashboard.
- Set `NODE_ENV=production` — this disables Swagger UI, enforces `ALLOWED_ORIGINS`, and blocks `DEV_TESTING`.
- Set `ALLOWED_ORIGINS=https://yourapp.com` to lock down CORS.

The API handles `SIGTERM` gracefully — it closes the HTTP server and MongoDB connection cleanly before exit, which works well with Render's container lifecycle.

---

## All Endpoints

### Auth
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/auth/register` | Public | Create account (email/password) |
| POST | `/api/v1/auth/login` | Public | Login with email/password |
| POST | `/api/v1/auth/social` | Public | Social login (Google/Facebook via Clerk token) |
| GET | `/api/v1/auth/profile` | Required | Get own profile |
| PATCH | `/api/v1/auth/profile` | Required | Update own profile |
| DELETE | `/api/v1/auth/profile` | Required | Soft-delete own account |
| GET | `/api/v1/users/:username` | Public | Public user profile |

### Home
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/home` | Optional | Featured books, recommendations, continue reading, micro-learning |

### Books (Public Catalogue)
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/books` | Optional | Browse/search with filters (genre, accessTier, sort, q) |
| GET | `/api/v1/books/featured` | Public | Featured books (cover + minimal metadata) |
| GET | `/api/v1/books/genres` | Public | All available genres |
| GET | `/api/v1/books/recommendations` | Required | Personalised book recommendations |
| GET | `/api/v1/books/:bookId` | Optional | Book detail with author, chapters count, recent reviews |
| GET | `/api/v1/books/:bookId/chapters` | Optional | Chapter list (metadata only — no body content) |
| GET | `/api/v1/books/:bookId/chapters/:chapterId` | Optional* | Chapter body (*premium requires subscription) |
| GET | `/api/v1/books/:bookId/reviews` | Public | Paginated reviews + rating distribution |
| POST | `/api/v1/books/:bookId/reviews` | Required | Submit a review (one per user per book) |
| PATCH | `/api/v1/books/reviews/:reviewId` | Owner/Admin | Edit a review |
| DELETE | `/api/v1/books/reviews/:reviewId` | Owner/Admin | Remove a review |

### Reader Personal
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/me/profile` | Required | Profile with stats, streak summary, subscription |
| GET | `/api/v1/me/bookmarks` | Required | Bookmarked books/chapters |
| POST | `/api/v1/books/:bookId/bookmarks` | Required | Add/update bookmark |
| DELETE | `/api/v1/books/:bookId/bookmarks` | Required | Remove bookmark |
| GET | `/api/v1/me/favourites` | Required | Favourite books |
| PUT | `/api/v1/books/:bookId/favourite` | Required | Toggle favourite (idempotent) |
| PUT | `/api/v1/books/:bookId/progress` | Required | Update reading progress |
| GET | `/api/v1/me/progress` | Required | Continue reading list |
| POST | `/api/v1/reading-events` | Required | Batch ingest reading events (max 50, idempotent) |
| GET | `/api/v1/me/reading-analytics` | Required | Reading time, completions, daily activity chart |
| GET | `/api/v1/me/notifications` | Required | Paginated notifications |
| PATCH | `/api/v1/me/notifications/:id/read` | Required | Mark one notification read |
| POST | `/api/v1/me/notifications/read-all` | Required | Mark all notifications read |
| GET | `/api/v1/me/streak` | Required | Streak + 90-day calendar |
| GET | `/api/v1/me/badges` | Required | Badge catalogue with earned/locked state |
| GET | `/api/v1/me/subscription` | Required | Current subscription status |

### Writer
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/writer/home` | Writer | Welcome, stats, categories, recent drafts |
| GET | `/api/v1/writer/profile` | Writer | Profile with writing goal progress |
| GET | `/api/v1/writer/analytics` | Writer | Views, reviews, per-book breakdown |
| GET | `/api/v1/writer/books` | Writer | Library (filterable by status) |
| POST | `/api/v1/writer/books` | Writer | Create new book (starts as draft) |
| GET | `/api/v1/writer/books/:bookId` | Writer | Book detail with full chapter list |
| PATCH | `/api/v1/writer/books/:bookId` | Writer | Edit draft book metadata |
| DELETE | `/api/v1/writer/books/:bookId` | Writer | Delete draft / archive published book |
| POST | `/api/v1/writer/books/:bookId/chapters` | Writer | Add a chapter |
| PATCH | `/api/v1/writer/books/:bookId/chapters/:chapterId` | Writer | Edit chapter |
| DELETE | `/api/v1/writer/books/:bookId/chapters/:chapterId` | Writer | Delete chapter |
| POST | `/api/v1/writer/books/:bookId/submit` | Writer | Submit book for admin review |
| POST | `/api/v1/writer/books/:bookId/publish` | Writer | Set visibility after admin approval |

### Admin
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/admin/dashboard` | Admin | KPIs + recent users/books |
| GET | `/api/v1/admin/users` | Admin | Search/filter users |
| GET | `/api/v1/admin/users/:id` | Admin | User detail with stats |
| PATCH | `/api/v1/admin/users/:id/status` | Admin | Suspend / reactivate / delete user |
| GET | `/api/v1/admin/books` | Admin | All books with filters |
| PATCH | `/api/v1/admin/books/:id/status` | Admin | Approve / reject / feature / archive book |
| GET | `/api/v1/admin/reports` | Admin | Moderation report queue |
| PATCH | `/api/v1/admin/reports/:id` | Admin | Resolve / dismiss a report |
| GET | `/api/v1/admin/analytics` | Admin | Platform-wide analytics (30-day) |
| GET | `/api/v1/admin/audit-logs` | Admin | Searchable immutable audit trail |

---

## Security Highlights

- All input validated with Zod before reaching controllers
- Clerk token verification on every protected request
- Role and ownership checks enforced server-side — the client cannot supply its own role
- Premium content gated by subscription verification — unauthenticated users get 403 with `ENTITLEMENT_REQUIRED`
- Private books invisible to public catalogue and individual book detail
- Admin regex search is ReDoS-safe (input escaped before use in MongoDB `$regex`)
- Admin cannot suspend themselves or other admins
- Every admin mutation writes to an immutable audit log
- Rate limiting on all routes, stricter on auth and write endpoints
- `ALLOWED_ORIGINS` required in production — CORS cannot default to `*`
- `DEV_TESTING` bypass crashes the process in production — impossible to accidentally deploy

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start dev server with ts-node |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled production server |
| `npm run lint` | Type-check without emitting |
