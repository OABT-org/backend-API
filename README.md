# Own A Book API

Backend for the Own A Book platform — a reading and publishing app for readers, writers, and admins.

## Stack

- Node.js + Express 5 + TypeScript
- MongoDB via Mongoose
- Clerk (authentication and identity)
- Swagger UI (`/docs`)
- Helmet, CORS, express-rate-limit, compression

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in your values:
   ```bash
   cp .env.example .env
   ```

   Required variables:
   ```
   PORT=5000
   MONGO_URI=your-mongodb-connection-string
   CLERK_SECRET_KEY=sk_test_...
   CLERK_PUBLISHABLE_KEY=pk_test_...
   ```

   Get Clerk keys from [https://dashboard.clerk.com](https://dashboard.clerk.com) → your app → API Keys.

3. Start dev server:
   ```bash
   npm run dev
   ```

4. Build for production:
   ```bash
   npm run build
   npm start
   ```

## Deployment (Render)

`render.yaml` defines two services: **staging** (deploys the `staging` branch) and **production** (deploys `main`).
Each deploy runs `npm run migrate:prod` before starting, so database migrations are applied automatically.

- Build: `npm ci && npm run build` · Pre-deploy: `npm run migrate:prod` · Start: `npm start`
- Use a separate MongoDB database and a Clerk *development* instance for staging.
- Seed staging once with `npm run seed:prod` from the Render shell.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `MONGO_URI` | yes | MongoDB connection string |
| `CLERK_SECRET_KEY` / `CLERK_PUBLISHABLE_KEY` | yes | Clerk keys |
| `ALLOWED_ORIGINS` | production | Comma-separated CORS origins |
| `ENABLE_JOBS` | no | `true` runs the hourly daily-minutes job in-process |
| `TERMS_VERSION` | no | Current terms version (default `1.0`); bumping it forces re-consent |
| `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | for EPUBs | Private S3-compatible bucket (S3, R2, Spaces, MinIO). Unset → EPUB endpoints return `503 STORAGE_NOT_CONFIGURED`. Bucket CORS must allow `PUT` from client origins. |
| `STORAGE_DOWNLOAD_TTL_SECONDS` / `STORAGE_UPLOAD_TTL_SECONDS` / `STORAGE_MAX_EPUB_BYTES` | no | Defaults 900 / 600 / 100 MB |

## API Overview

Mobile application integration details are documented in
[`docs/mobile-api-integration.md`](docs/mobile-api-integration.md). The complete
OpenAPI contract is available in [`docs/openapi.yaml`](docs/openapi.yaml).

### Base URLs

- Prod: `https://own-a-book-api.onrender.com`
- Local: `http://localhost:5000`
- Prefix: `/api/v1`

### Health Check

```
GET /health
→ { "status": "ok" }
```

### Swagger Docs

```
GET /docs
```

Interactive documentation for all endpoints.

---

### Auth Endpoints

#### Register

```
POST /api/v1/auth/register
```

Creates a Clerk identity and a local user profile.

**Request body:**
```json
{
  "email": "user@example.com",
  "name": "John Doe",
  "username": "johnny",
  "password": "Password123!",
  "role": "reader",
  "gender": "prefer_not_to_say",
  "nationality": "Nigerian",
  "telephone": "+2347012345678",
  "dateOfBirth": "1995-05-10",
  "favoriteGenres": ["Romance", "Science & Technology"],
  "acceptTerms": true,
  "marketingOptIn": false
}
```

Required fields: `email`, `name`, `username`, `password`, `acceptTerms: true`

Users aged 13–17 must also send `guardianEmail`; their account starts with `consent.parentalConsentStatus: "pending"`. Under 13 is rejected.

Responses:
- `201` — user profile (public fields only, no password)
- `409` — email or username already taken
- `500` — registration failed

---

#### Get Profile

```
GET /api/v1/auth/profile
Authorization: Bearer <clerk-session-token>
```

Returns the authenticated user's profile.

Responses:
- `200` — user profile
- `401` — missing or invalid token
- `404` — profile not found

---

#### Update Profile

```
PATCH /api/v1/auth/profile
Authorization: Bearer <clerk-session-token>
```

Updates allowlisted profile fields. Email and password changes must go through Clerk directly.

**Request body (all optional):**
```json
{
  "name": "John Updated",
  "gender": "male",
  "nationality": "Nigerian",
  "telephone": "+2347012345678",
  "dateOfBirth": "1995-05-10",
  "favoriteGenres": ["Thriller"]
}
```

Responses:
- `200` — updated profile
- `400` — validation error
- `401` — missing or invalid token

---

## Mobile Integration Notes

- Send the Clerk session token as `Authorization: Bearer <token>`.
- Use ISO-8601 dates (e.g., `YYYY-MM-DD`).
- Optional fields (`favoriteGenres`, `gender`, etc.) may be omitted on register.
- Handle `409` responses by prompting for a different email or username.
- **Consent:** if `consent.termsUpToDate` is `false` (social sign-ups, or after a terms update), show the terms and call `PATCH /api/v1/auth/consent` with `{ "acceptTerms": true }`.
- **Reading position:** call `GET /books/:bookId/progress` when opening a book; `PUT` it with `clientUpdatedAt` + `deviceId`. If the response has `applied: false`, another device is ahead, so jump to the returned position.
- **EPUB download:** `GET /books/:bookId/epub` returns a 15-minute signed URL. Download right away and request a new link each time.
- **Reading events:** use contract v2, see [docs/reading-events-v2.md](docs/reading-events-v2.md). Chart data: `GET /me/reading-minutes`.

### EPUB upload (writer app)

1. `POST /writer/books/:bookId/epub/upload-url` with `{ "sizeBytes": 1234567 }` → `{ key, upload: { url, method: "PUT", headers } }`
2. `PUT` the file to `upload.url` with those headers (direct to storage, not through the API)
3. `POST /writer/books/:bookId/epub/confirm` with `{ key }`

## Project Structure

```
src/
  app.ts            ← Express app (routes + middleware), imported by tests
  index.ts          ← DB connection, server start, job scheduler
  controllers/      ← Route handler logic
  jobs/             ← Daily-minutes job + in-process scheduler
  middleware/       ← Error handler, auth, validation, rate limits
  migrations/       ← Ordered, idempotent DB migrations
  models/           ← Mongoose schemas
  routes/           ← Express routers
  scripts/          ← migrate, seed, job runners
  services/         ← Object storage (EPUBs)
  validation/       ← Zod request schemas
data/seed/books.json ← Seed catalogue (replace with the real list; same format)
tests/              ← Jest + Supertest
docs/
  openapi.yaml           ← OpenAPI 3.1 spec
  reading-events-v2.md   ← Reading-events contract v2
render.yaml         ← Render blueprint (staging + production)
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start dev server with ts-node |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled server |
| `npm test` | Run the test suite |
| `npm run lint` | Type-check |
| `npm run migrate` / `migrate:status` | Apply / list database migrations (`migrate:prod` for compiled builds) |
| `npm run seed` | Load `data/seed/books.json` (`-- --file other.json`, `-- --dry-run`) |
| `npm run job:daily-minutes` | Recompute daily reading minutes once (`-- --days 7`, `-- --date YYYY-MM-DD`) |
| `npm run lint` | Type-check without emitting |
| `npm run lint` | Type-check without emitting |
