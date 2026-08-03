import * as dotenv from 'dotenv';
dotenv.config();

// Config must be imported after dotenv.config() — it validates env vars at import time
import { MONGO_URI, PORT, ALLOWED_ORIGINS, IS_PRODUCTION } from './config';

import express from 'express';
import mongoose from 'mongoose';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yamljs';

import { requestId } from './middleware/requestId';
import { globalLimiter } from './middleware/rateLimiters';
import { errorHandler } from './middleware/errorHandler';

import rootRoutes from './routes';
import authRoutes from './routes/authRoutes';
import homeRoutes from './routes/homeRoutes';
import bookRoutes from './routes/bookRoutes';
import readerRoutes from './routes/readerRoutes';
import writerRoutes from './routes/writerRoutes';
import adminRoutes from './routes/adminRoutes';

const app = express();

// ─── Trust proxy ──────────────────────────────────────────────────────────────
// Required so rate limiters use the real client IP behind a reverse proxy
// (nginx, AWS ALB, Render, Railway, etc.)
app.set('trust proxy', 1);

// ─── Security middleware ──────────────────────────────────────────────────────

app.use(helmet());

app.use(
  cors({
    // In dev ALLOWED_ORIGINS is '*' — credentials: true + '*' is rejected by browsers,
    // so we use 'origin: true' (reflect request origin) which allows credentials safely.
    // In production ALLOWED_ORIGINS is a specific list of domains.
    origin: ALLOWED_ORIGINS === '*' ? true : ALLOWED_ORIGINS,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    // Include all custom headers this API reads or sets
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID', 'x-dev-user-id'],
    exposedHeaders: ['X-Request-ID'],
    credentials: true
  })
);

app.use(requestId);
app.use(globalLimiter);
app.use(compression());
app.use(express.json({ limit: '2mb' }));

// ─── API Docs (disabled in production) ───────────────────────────────────────
if (!IS_PRODUCTION) {
  const swaggerDocument = YAML.load('./docs/openapi.yaml');
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime())
  });
});

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/', rootRoutes);
app.use('/api/v1', authRoutes);
app.use('/api/v1/home', homeRoutes);
app.use('/api/v1/books', bookRoutes);
app.use('/api/v1', readerRoutes);
app.use('/api/v1/writer', writerRoutes);
app.use('/api/v1/admin', adminRoutes);

// ─── 404 — unknown routes ─────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ message: 'Not found', code: 'NOT_FOUND' });
});

// ─── Global error handler ─────────────────────────────────────────────────────
app.use(errorHandler);

// ─── Database + Server ────────────────────────────────────────────────────────
let server: ReturnType<typeof app.listen>;

mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log('[DB] MongoDB connected');
    server = app.listen(PORT, () => {
      console.log(`[SERVER] API running on port ${PORT} (${IS_PRODUCTION ? 'production' : 'development'})`);
      if (!IS_PRODUCTION) {
        console.log(`[DOCS]   http://localhost:${PORT}/docs`);
      }
    });
  })
  .catch((err: Error) => {
    console.error('[DB] Connection failed:', err.message);
    process.exit(1);
  });

// ─── Graceful shutdown ────────────────────────────────────────────────────────
const shutdown = async (signal: string) => {
  console.log(`[SHUTDOWN] ${signal} received — closing server gracefully`);
  server?.close(async () => {
    await mongoose.connection.close();
    console.log('[SHUTDOWN] MongoDB connection closed');
    process.exit(0);
  });
  // Force exit after 10s if draining takes too long
  setTimeout(() => {
    console.error('[SHUTDOWN] Timeout — forcing exit');
    process.exit(1);
  }, 10_000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

export default app;
