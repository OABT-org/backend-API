import express, { RequestHandler } from 'express';
import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
dotenv.config();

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

// ─── Environment validation ───────────────────────────────────────────────────

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) throw new Error('MONGO_URI environment variable is missing');

const CLERK_SECRET_KEY = process.env.CLERK_SECRET_KEY;
if (!CLERK_SECRET_KEY) throw new Error('CLERK_SECRET_KEY environment variable is missing');

const PORT = process.env.PORT ?? 5000;

// ─── App ──────────────────────────────────────────────────────────────────────

const app = express();

// ─── Security middleware ──────────────────────────────────────────────────────

app.use(helmet());

app.use(
  cors({
    origin: process.env.ALLOWED_ORIGINS?.split(',') ?? '*',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);

app.use(requestId);
app.use(globalLimiter);
app.use(compression());
app.use(express.json({ limit: '2mb' }));

// ─── API Docs ─────────────────────────────────────────────────────────────────

const swaggerDocument = YAML.load('./docs/openapi.yaml');
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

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

// Auth & user public profiles
app.use('/api/v1', authRoutes);

// Reader home
app.use('/api/v1/home', homeRoutes);
app.use('/api/v1/books', bookRoutes);
app.use('/api/v1', readerRoutes);

// Writer — writer + admin role
app.use('/api/v1/writer', writerRoutes);

// Admin — admin role only
app.use('/api/v1/admin', adminRoutes);

// ─── Global error handler (must be last) ─────────────────────────────────────

app.use(errorHandler);

// ─── Database + Server ────────────────────────────────────────────────────────

mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log('[DB] MongoDB connected');
    app.listen(PORT, () => {
      console.log(`[SERVER] API running on port ${PORT}`);
      console.log(`[DOCS]   http://localhost:${PORT}/docs`);
    });
  })
  .catch((err: Error) => {
    console.error('[DB] Connection failed:', err.message);
    process.exit(1);
  });

export default app;
