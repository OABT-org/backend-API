/**
 * F1 — database migrations.
 *
 *   npm run migrate          # apply pending migrations (dev, via ts-node)
 *   npm run migrate:status   # list applied / pending
 *   npm run migrate:prod     # compiled version for staging/production deploys
 *
 * Applied migrations are recorded in the `migrations` collection. A lock document
 * stops two deploys from running migrations at the same time.
 */
import * as dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { migrations } from '../migrations';

const LOCK_ID = 'migration-lock';
const LOCK_TTL_MS = 15 * 60 * 1000; // a crashed run's lock expires after 15 minutes

async function acquireLock(db: mongoose.mongo.Db): Promise<boolean> {
  const locks = db.collection<{ _id: string; lockedAt: Date }>('migrations_lock');
  try {
    await locks.deleteOne({ _id: LOCK_ID, lockedAt: { $lt: new Date(Date.now() - LOCK_TTL_MS) } });
    await locks.insertOne({ _id: LOCK_ID, lockedAt: new Date() });
    return true;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return false;
    throw err;
  }
}

async function releaseLock(db: mongoose.mongo.Db) {
  await db.collection<{ _id: string }>('migrations_lock').deleteOne({ _id: LOCK_ID });
}

async function main() {
  const statusOnly = process.argv.includes('--status');
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is not set');

  await mongoose.connect(uri);
  const db = mongoose.connection.db!;
  const applied = db.collection<{ _id: string; description: string; appliedAt: Date; durationMs: number }>('migrations');

  try {
    const done = new Set((await applied.find().toArray()).map((m) => m._id));
    const pending = migrations.filter((m) => !done.has(m.id));

    if (statusOnly) {
      migrations.forEach((m) => console.log(`${done.has(m.id) ? '[x]' : '[ ]'} ${m.id}  ${m.description}`));
      console.log(`\n${done.size} applied, ${pending.length} pending`);
      return;
    }

    if (!pending.length) {
      console.log('[MIGRATE] Up to date — nothing to apply');
      return;
    }

    if (!(await acquireLock(db))) {
      console.log('[MIGRATE] Another migration run holds the lock — skipping');
      return;
    }

    try {
      for (const m of pending) {
        const started = Date.now();
        console.log(`[MIGRATE] → ${m.id}: ${m.description}`);
        await m.up();
        const durationMs = Date.now() - started;
        await applied.insertOne({ _id: m.id, description: m.description, appliedAt: new Date(), durationMs });
        console.log(`[MIGRATE] ✓ ${m.id} (${durationMs}ms)`);
      }
      console.log(`[MIGRATE] Applied ${pending.length} migration(s)`);
    } finally {
      await releaseLock(db);
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('[MIGRATE] failed:', err);
  process.exit(1);
});
