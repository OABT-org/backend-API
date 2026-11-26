import * as dotenv from 'dotenv';
dotenv.config();

// Config must be imported after dotenv.config() — it validates env vars at import time
import { MONGO_URI, PORT, IS_PRODUCTION, ENABLE_JOBS } from './config';

import mongoose from 'mongoose';
import app from './app';
import { startScheduler, stopScheduler } from './jobs/scheduler';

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
    if (ENABLE_JOBS) startScheduler();
  })
  .catch((err: Error) => {
    console.error('[DB] Connection failed:', err.message);
    process.exit(1);
  });

// ─── Graceful shutdown ────────────────────────────────────────────────────────
const shutdown = async (signal: string) => {
  console.log(`[SHUTDOWN] ${signal} received — closing server gracefully`);
  stopScheduler();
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
