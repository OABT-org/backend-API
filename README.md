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

- Build command: `npm run build`
- Start command: `npm start`
- Set `PORT`, `MONGO_URI`, `CLERK_SECRET_KEY`, and `CLERK_PUBLISHABLE_KEY` as environment variables in Render.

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
  "favoriteGenres": ["Romance", "Science & Technology"]
}
```

Required fields: `email`, `name`, `username`, `password`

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

## Project Structure

```
src/
  controllers/      ← Route handler logic
  middleware/       ← Error handler, auth, validation
  models/           ← Mongoose schemas
  routes/           ← Express routers
  index.ts          ← App bootstrap and server entry
docs/
  openapi.yaml      ← OpenAPI 3.1 spec
  backend-prd-handoff.md ← Product PRD and roadmap
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start dev server with ts-node |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled server |
| `npm run lint` | Type-check without emitting |
