/**
 * F13 — run the daily-minutes job once and exit (for a Render Cron Job or any scheduler).
 *
 *   npm run job:daily-minutes                 # recompute the last 3 days
 *   npm run job:daily-minutes -- --days 7     # recompute the last 7 days
 *   npm run job:daily-minutes -- --date 2026-11-20
 */
import * as dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { computeDailyMinutes, runDailyMinutesJob } from '../jobs/dailyMinutes';

async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is not set');

  const args = process.argv.slice(2);
  const dateIdx = args.indexOf('--date');
  const daysIdx = args.indexOf('--days');

  await mongoose.connect(uri);
  try {
    if (dateIdx >= 0) {
      const date = args[dateIdx + 1];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw new Error('--date must be YYYY-MM-DD');
      console.log('[JOB]', await computeDailyMinutes([date]));
    } else {
      await runDailyMinutesJob(daysIdx >= 0 ? Math.max(1, parseInt(args[daysIdx + 1], 10) || 3) : 3);
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('[JOB] daily-minutes failed:', err.message);
  process.exit(1);
});
