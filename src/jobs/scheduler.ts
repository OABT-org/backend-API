import { runDailyMinutesJob } from './dailyMinutes';

/**
 * Minimal in-process scheduler (enabled with ENABLE_JOBS=true).
 *
 * Runs the daily-minutes job shortly after boot and then every hour; each run
 * recomputes the last few days, so the numbers stay fresh during the day and late
 * offline events are absorbed. For multi-instance deployments, disable this and
 * run `npm run job:daily-minutes` from a single cron instead.
 */
const INTERVAL_MS = 60 * 60 * 1000;
let timer: NodeJS.Timeout | null = null;
let running = false;

async function tick() {
  if (running) return; // never overlap runs
  running = true;
  try {
    await runDailyMinutesJob();
  } catch (err) {
    console.error('[JOB] daily-minutes failed:', (err as Error).message);
  } finally {
    running = false;
  }
}

export function startScheduler(): void {
  if (timer) return;
  console.log('[JOB] scheduler started — daily-minutes every 60 min');
  setTimeout(tick, 30_000).unref();
  timer = setInterval(tick, INTERVAL_MS);
  timer.unref();
}

export function stopScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
