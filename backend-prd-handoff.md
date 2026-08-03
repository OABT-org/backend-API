# Own A Book — Backend PRD and Takeover Handoff

**Status:** Draft for backend implementation  
**Audience:** Incoming backend developer, mobile/web developers, QA  
**Repository:** `Own-A-Book-API`  
**Last updated:** 2026-08-01

## 1. Product summary

Own A Book is a reading and publishing platform with three experiences:

- **Reader mobile app:** discover books, read chapters, bookmark/favourite books, review content, track streaks and reading analytics, receive notifications, and manage subscription access.
- **Writer mobile app:** maintain a library, publish books, manage publishing status, view reader activity and author analytics.
- **Admin panel:** manage books, users, writers, subscriptions, reports/moderation, and platform settings.

The screenshots are product direction, not a complete API contract. Where a behavior is inferred from the designs, this PRD marks it as an assumption that should be confirmed with product/design before implementation.

## 2. Current repository baseline

The codebase currently contains:

- Express + TypeScript API, MongoDB/Mongoose, Clerk authentication, Swagger UI, Helmet/CORS/rate limiting.
- `POST /api/v1/auth/register` in the route mounted at `/api/v1`.
- Authenticated `GET /api/v1/auth/profile`.
- Authenticated `PUT /api/v1/auth/profile` (upsert behavior).
- `User` fields: Clerk user ID, email, name, username, role (`reader`/`writer`), gender, nationality, telephone, date of birth, and favourite genres.
- `GET /health` and `GET /docs`.

### Baseline issues to resolve before feature work

1. The README describes `/api/auth/*` and a JWT login endpoint, while the running routes are `/api/v1/auth/*` and use Clerk. Choose Clerk as the source of truth unless product explicitly requires a separate login implementation.
2. The README says `GET /api/auth/profile`; the actual path is `/api/v1/auth/profile`.
3. `register` currently returns internal Mongoose fields and has broad error handling. Return a documented public user DTO and map duplicate/validation/Clerk errors to stable status codes.
4. `PUT /profile` accepts arbitrary body fields. Introduce an allowlist, validation, and immutable-field rules.
5. Add request validation, pagination conventions, structured error responses, tests, and an API versioning policy.
6. Add indexes and uniqueness rules for user email/username and all future high-volume query fields.

## 3. Goals and non-goals

### Goals

- Provide a stable API for the reader, writer, and admin clients shown in the designs.
- Make books and chapters searchable, readable, reviewable, bookmarkable, and publishable.
- Enforce role-based access and subscription entitlements server-side.
- Record auditable reading, publishing, moderation, subscription, and administrative activity.
- Make list endpoints safe for mobile clients through cursor/page pagination and compact response DTOs.
- Keep OpenAPI, implementation, and client-facing examples synchronized.

### Non-goals for the first backend delivery

- Building the mobile/web UI.
- Implementing a full recommendation/ML platform; initial recommendations may be rule-based.
- Processing payments directly if a payment provider integration is not yet selected.
- Social messaging or real-time chat; notification delivery may begin as in-app notifications.

## 4. Roles and access model

| Role | Primary capabilities |
|---|---|
| Reader | Browse public books, read entitled content, bookmark/favourite, review, track reading, manage own profile/subscription |
| Writer | All permitted reader capabilities plus create/edit/submit/publish own books, manage chapters, view own analytics |
| Admin | Manage users, books, writers, reports, subscriptions, badges, recommendations, and platform configuration |

Clerk remains the identity provider. Every protected request must use `Authorization: Bearer <Clerk session token>`. The API must derive the caller identity from Clerk and load role/status from the local user record. Never trust a client-supplied role, owner ID, subscription status, or moderation status.

## 5. Core domain model

The exact schema may be refined during implementation, but the following entities and relationships are required.

| Entity | Required fields / behavior |
|---|---|
| User | `id`, `clerkUserId`, `email`, `username`, `name`, `role`, profile fields, avatar, bio, status (`active`, `suspended`, `deleted`), timestamps |
| Book | `id`, `title`, `slug`, `description`, `coverImage`, `authorId`, `genres`, `status` (`draft`, `submitted`, `published`, `rejected`, `archived`), visibility/access tier, published date, average rating, review count |
| Chapter | `id`, `bookId`, `title`, ordered chapter number, body/content reference, preview flag, status, timestamps |
| Bookmark | `userId`, `bookId`, optional `chapterId`, optional position/anchor, timestamps; unique per user/book/chapter/position as appropriate |
| Favourite | `userId`, `bookId`, timestamps; unique user/book |
| Review | `userId`, `bookId`, rating 1–5, title/body, status, timestamps; one active review per user/book unless product approves review history |
| ReadingProgress | `userId`, `bookId`, `chapterId`, position, percent complete, last read time, completed flag |
| ReadingEvent | user/book/chapter, event type, duration/pages/words where available, occurred-at; append-only for analytics |
| Subscription | `userId`, provider, provider customer/subscription IDs, plan, status, period dates, entitlement snapshot |
| Notification | `userId`, type, title, body, payload, read state, timestamps |
| Badge / UserBadge | badge definition plus award record and award reason/date |
| Report | reporter, target type/id, reason, details, status, moderator, resolution, timestamps |
| Recommendation | user or segment, book IDs, reason/score, expiry; may be generated on demand initially |

Store book/chapter body content separately from list metadata where practical. Never return private draft content or premium chapter content to an unauthorised caller.

## 6. API conventions

- Base path: `/api/v1`.
- JSON responses use a stable public DTO; never expose passwords, Clerk secrets, raw provider payloads, or unrestricted database documents.
- List endpoints return `{ data, pagination }`, with `limit` capped at 50. Prefer cursor pagination for feeds and reading lists.
- Dates are ISO-8601 UTC strings.
- Standard errors: `{ "message": "...", "code": "STABLE_ERROR_CODE", "details": {} }`.
- Suggested status codes: `200` read/update, `201` create, `204` delete, `400` invalid input, `401` unauthenticated, `403` forbidden/insufficient entitlement, `404` missing, `409` conflict, `422` semantic validation, `429` rate limited.
- All mutations must validate request bodies and enforce ownership/role in the service layer.
- Support idempotency for subscription webhooks and other externally retried mutations.

## 7. Endpoint requirements

### 7.1 Authentication and profile — complete/harden

| Method | Endpoint | Access | Requirement |
|---|---|---|---|
| POST | `/auth/register` | Public | Create Clerk identity and local profile; reject duplicate email/username; return public user DTO |
| GET | `/auth/profile` | Authenticated | Return caller profile, role, status, subscription summary, badges summary, and streak summary |
| PATCH | `/auth/profile` | Authenticated | Update allowlisted profile fields; email/password changes go through Clerk; reject role/status changes |
| DELETE | `/auth/profile` | Authenticated | Soft-delete/deactivate account and revoke access; define retention policy with product |
| GET | `/users/:username` | Public/authenticated | Public author/reader profile according to visibility settings; never expose private contact data |

Acceptance: unauthenticated profile requests return `401`; a reader cannot elevate to writer/admin; duplicate fields return `409`; responses do not contain passwords or provider secrets.

### 7.2 Discovery and catalogue — reader

| Method | Endpoint | Access | Requirement |
|---|---|---|---|
| GET | `/books` | Public | Paginated catalogue with search, genre, author, rating, status/visibility, and sort filters |
| GET | `/books/featured` | Public | Featured/picks feed for home screen |
| GET | `/books/recommendations` | Authenticated | Personalised or rule-based recommendations; include reason and entitlement state |
| GET | `/books/:bookId` | Public/authenticated | Book detail, author summary, rating/review summary, access tier, related books |
| GET | `/books/:bookId/chapters` | Public/authenticated | Ordered chapter list with preview/lock metadata; do not return locked body content |
| GET | `/books/:bookId/chapters/:chapterId` | Authenticated | Return chapter content only when preview, free, or entitled; include next/previous chapter metadata |
| GET | `/genres` | Public | Supported genres for search, registration, and filters |

Acceptance: catalogue cards can render without a second author request; search is case-insensitive; unpublished/draft books are invisible to public users; locked content produces a machine-readable entitlement error.

### 7.3 Bookmarks, favourites, reviews, and reading

| Method | Endpoint | Access | Requirement |
|---|---|---|---|
| GET | `/me/bookmarks` | Authenticated | List saved books/chapters with pagination |
| POST | `/books/:bookId/bookmarks` | Authenticated | Create/update bookmark and optional reading position |
| DELETE | `/books/:bookId/bookmarks` | Authenticated | Remove bookmark |
| GET | `/me/favourites` | Authenticated | List favourite books |
| PUT | `/books/:bookId/favourite` | Authenticated | Idempotently favourite/unfavourite; response includes current state |
| GET | `/books/:bookId/reviews` | Public | Paginated approved reviews and rating distribution |
| POST | `/books/:bookId/reviews` | Authenticated | Create one review per reader/book; validate rating and body length |
| PATCH | `/reviews/:reviewId` | Owner/admin | Edit own review or moderate as admin |
| DELETE | `/reviews/:reviewId` | Owner/admin | Remove or soft-delete review |
| PUT | `/books/:bookId/progress` | Authenticated | Upsert chapter, position, percentage, and completion state |
| GET | `/me/progress` | Authenticated | Continue-reading list and progress summary |
| POST | `/reading-events` | Authenticated | Record batched reading events with deduplication/idempotency |
| GET | `/me/reading-analytics` | Authenticated | Reading time, books/chapters completed, streak inputs, and date-range summaries |

Acceptance: duplicate favourite requests are safe; readers only edit/delete their own reviews; progress is monotonic unless an explicit rewind is requested; event ingestion cannot be used to award unlimited progress or badges.

### 7.4 Writer library and publishing

| Method | Endpoint | Access | Requirement |
|---|---|---|---|
| GET | `/writer/books` | Writer | List own books by draft/submitted/published status |
| POST | `/writer/books` | Writer | Create draft book and metadata |
| GET | `/writer/books/:bookId` | Owner writer/admin | Return editable book and chapter metadata |
| PATCH | `/writer/books/:bookId` | Owner writer/admin | Update draft metadata; restrict changes after publication as configured |
| DELETE | `/writer/books/:bookId` | Owner writer/admin | Archive draft or request takedown; do not hard-delete published content |
| POST | `/writer/books/:bookId/chapters` | Owner writer/admin | Create chapter |
| PATCH | `/writer/books/:bookId/chapters/:chapterId` | Owner writer/admin | Edit chapter content/order |
| DELETE | `/writer/books/:bookId/chapters/:chapterId` | Owner writer/admin | Remove/archive chapter according to publication rules |
| POST | `/writer/books/:bookId/submit` | Owner writer | Submit complete draft for review; validate required metadata/chapters |
| GET | `/writer/analytics` | Writer | Own book views, reads, completions, ratings, followers, and publishing metrics |

Acceptance: writers can only mutate owned books; submitted/published content follows a defined edit/versioning rule; submission fails with actionable validation errors; admin moderation decisions are visible to the writer.

### 7.5 Subscription and entitlements

| Method | Endpoint | Access | Requirement |
|---|---|---|---|
| GET | `/subscription/plans` | Public | Return available plans, price display metadata, and included entitlements |
| GET | `/me/subscription` | Authenticated | Return current status, plan, period, cancellation state, and entitlements |
| POST | `/me/subscription/checkout` | Authenticated | Create provider checkout session when payment provider is selected |
| POST | `/webhooks/subscriptions/:provider` | Provider | Verify signature and idempotently update subscription state |
| POST | `/me/subscription/cancel` | Authenticated | Request cancellation; preserve access until period end where provider supports it |

Subscription state is authoritative from the payment provider/webhook, not from the mobile client. Define the payment provider, currency, grace period, refunds, and test-mode behavior before implementation.

### 7.6 Notifications, badges, streaks, and micro-learning

| Method | Endpoint | Access | Requirement |
|---|---|---|---|
| GET | `/me/notifications` | Authenticated | Paginated in-app notifications |
| PATCH | `/me/notifications/:id/read` | Authenticated | Mark one notification read; enforce ownership |
| POST | `/me/notifications/read-all` | Authenticated | Mark all current notifications read |
| GET | `/badges` | Authenticated | Badge catalogue and earned/locked state |
| GET | `/me/streak` | Authenticated | Current/longest streak, calendar activity, and next milestone |
| GET | `/micro-learning` | Authenticated | Daily/featured short reading or learning content, if product confirms feature |
| POST | `/micro-learning/:id/complete` | Authenticated | Record completion once and feed streak/analytics rules |

Acceptance: badge and streak awards are deterministic and server-calculated; notification endpoints are paginated; all award actions are auditable and idempotent.

### 7.7 Admin panel

Admin routes require an admin role and should be isolated under `/admin` with audit logging.

| Method | Endpoint | Requirement |
|---|---|---|
| GET | `/admin/dashboard` | KPI cards, trends, recent activity, and system health summary |
| GET | `/admin/users` | Search/filter/paginate users by role, status, date, and activity |
| GET | `/admin/users/:id` | User detail, books, subscription, reports, and activity summary |
| PATCH | `/admin/users/:id/status` | Suspend/reactivate/deactivate with reason and audit record |
| GET | `/admin/books` | Search/filter books by author, status, genre, rating, and date |
| PATCH | `/admin/books/:id/status` | Approve, reject, feature, archive, or unpublish with reason |
| GET | `/admin/reports` | Moderation queue for review/book/user reports |
| PATCH | `/admin/reports/:id` | Assign, resolve, dismiss, or escalate a report |
| GET | `/admin/subscriptions` | Subscription status, plan, churn, and payment exception views |
| GET | `/admin/analytics` | Platform reading, publishing, user, and revenue metrics |
| GET/PATCH | `/admin/settings` | Read/update controlled platform settings with audit trail |
| GET | `/admin/audit-logs` | Searchable immutable record of privileged actions |

Acceptance: non-admins receive `403`; every privileged mutation records actor, target, action, before/after summary, reason, and timestamp; admin list views are paginated and filterable.

## 8. Cross-cutting requirements

### Security and privacy

- Validate and sanitize all input; enforce maximum body and chapter-content sizes.
- Apply stricter rate limits to registration, reviews, reading-event ingestion, and admin mutations.
- Verify Clerk identity and webhook signatures.
- Use soft deletion for users/books where legal and product requirements require recovery/auditability.
- Do not expose private email, telephone, date of birth, payment details, or admin-only data in public profile/book responses.
- Add authorization tests for reader, writer, admin, owner, and non-owner cases.

### Reliability and observability

- Add request IDs, structured logs, error tracking, and health/readiness checks.
- Use transactions or compensating actions for multi-record workflows such as registration, publishing, and subscription updates.
- Add indexes for `clerkUserId`, email, username, book slug/status/author, review book/status, progress user/lastReadAt, notifications user/read, and event occurred-at.
- Define retention/aggregation rules for reading events and audit logs.

### API documentation and testing

- Update `docs/openapi.yaml` as each endpoint is delivered; generated examples must match actual routes.
- Add unit tests for services and integration tests against a test database or isolated Mongo instance.
- Add contract tests for the mobile client’s critical paths: register/profile, home/discovery, book detail/read, bookmark, review, writer publish, and subscription entitlement.
- Add seed fixtures for a reader, writer, admin, free book, premium book, draft, rejected book, review, notification, and active subscription.

## 9. Suggested delivery sequence

### Phase 0 — takeover and stabilization

Reconcile route/documentation mismatch, harden register/profile, add validation/error conventions, role middleware, OpenAPI baseline, tests, indexes, and environment documentation.

### Phase 1 — reader MVP

Books/catalogue, book detail/chapters, bookmarks/favourites, reviews, reading progress, continue reading, and basic rule-based recommendations.

### Phase 2 — writer MVP

Writer library, draft/chapter CRUD, submit-for-review workflow, admin approval/rejection, and basic writer analytics.

### Phase 3 — engagement and monetization

Subscriptions/entitlements, notifications, streaks, badges, reading analytics, and micro-learning if confirmed.

### Phase 4 — admin operations and scale

Full admin dashboard, moderation/reporting, audit logs, platform settings, advanced analytics, caching/search, and recommendation improvements.

## 10. Definition of done for takeover

The incoming backend developer should be able to demonstrate:

- Local setup and deployment instructions work from a clean checkout.
- Every implemented route appears in OpenAPI and has authentication/authorization behavior documented.
- Existing register/profile flows pass automated tests and return stable DTOs/errors.
- A seeded reader can discover a book, open an entitled chapter, bookmark it, submit a review, and see progress reflected in their profile.
- A seeded writer can create a draft, add chapters, submit it, and see an admin decision.
- A seeded admin can manage users/books/reports and every privileged action appears in audit logs.
- Premium content is inaccessible without a valid entitlement, including by direct chapter ID.
- No endpoint permits client-side role escalation, ownership bypass, duplicate award, duplicate webhook processing, or unbounded list/event ingestion.

## 11. Decisions required from product before implementation

1. Is Clerk the only authentication system, and should the documented JWT login endpoint be removed?
2. Which payment provider, plans, currency, trial/grace-period rules, and entitlement rules apply?
3. Are books uploaded as files, imported from another source, or entered as text? Which object-storage provider will hold covers/content?
4. What content moderation workflow and SLAs apply to writer submissions and user reports?
5. Which book content is free, preview-only, subscriber-only, or writer-specific?
6. What privacy/visibility controls apply to reader profiles, reading activity, and reviews?
7. Are followers, comments, sharing, and social login in scope? The screenshots suggest some of these may be future features but do not define their rules.
8. What exact badge, streak, recommendation, and analytics calculations should be used?

## 12. Existing file handoff map

- Auth routes: `src/routes/authRoutes.ts`
- Auth controllers: `src/controllers/authControllers.ts`
- User schema: `src/models/User.ts`
- App/bootstrap and middleware: `src/index.ts`
- Error handler: `src/middleware/errorHandler.ts`
- API documentation: `docs/openapi.yaml`

This document should become the working backlog: each endpoint is a ticket with schema, authorization, tests, OpenAPI changes, and acceptance evidence attached.
