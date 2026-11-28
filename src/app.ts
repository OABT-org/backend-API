import { ALLOWED_ORIGINS, IS_PRODUCTION } from './config';

import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yamljs';
import path from 'path';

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

/**
 * Builds the Express application without connecting to the database or
 * listening on a port — so tests can mount it with supertest.
 */
const app = express();

// Required so rate limiters use the real client IP behind a reverse proxy (Render etc.)
app.set('trust proxy', 1);

// ─── Security middleware ──────────────────────────────────────────────────────
app.use(helmet());

app.use(
  cors({
    // In dev ALLOWED_ORIGINS is '*' — credentials: true + '*' is rejected by browsers,
    // so we reflect the request origin instead. In production it is an explicit list.
    origin: ALLOWED_ORIGINS === '*' ? true : ALLOWED_ORIGINS,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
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
  const swaggerDocument = YAML.load(path.join(__dirname, '..', 'docs', 'openapi.yaml'));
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

export default app;
