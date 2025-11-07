# Own A Book API

Backend for the Own A Book mobile app (MENT stack).

## Stack
- Node.js + Express + TypeScript
- MongoDB via Mongoose
- JWT authentication
- Swagger UI (`/docs`)

## Setup
1. Install deps: `npm install`
2. Copy `.env.example` to `.env` and set:
   ```
   PORT=5000
   MONGO_URI=your-mongodb-connection-string
   JWT_SECRET=generated-64-byte-hex
   ```
3. Dev server: `npm run dev`
4. Build: `npm run build`
5. Production: `npm start`

## Deployment (Render)
- Build command: `npm run build`
- Start command: `npm start`
- Define `PORT`, `MONGO_URI`, `JWT_SECRET` as Render env vars.

## API Overview

### Base URLs
- Prod: `https://your-render-app.onrender.com`
- Local: `http://localhost:5000`
- Prefix: `/api`

### Health Check
`GET /health` → `{ "status": "ok" }`

### Register
`POST /api/auth/register`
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
Responses:
- `201` user profile (no password)
- `409` duplicate email/username
- `500` failure

### Login
`POST /api/auth/login`
```json
{
  "emailOrUsername": "johnny",
  "password": "Password123!"
}
```
Responses:
- `200` JWT token + profile
- `401` invalid credentials
- `500` failure

### Swagger
Visit `GET /docs` for interactive documentation.

## Mobile Integration Notes
- Send and store JWT as `Authorization: Bearer <token>`.
- Use ISO-8601 dates (e.g., `YYYY-MM-DD`).
- Optional fields (`favoriteGenres`, `gender`, etc.) may be omitted.
- Handle 409 responses by prompting for a different email/username.

## Project Structure
```
src/
  controllers/
  models/
  routes/
docs/openapi.yaml
```

## Scripts
- `npm run dev` – nodemon + ts-node
- `npm run build` – compile to `dist/`
- `npm start` – run compiled server
- `npm run lint` – type-check