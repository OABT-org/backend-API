import ReadingEvent from '../models/ReadingEvent';
import DailyReadingMinutes from '../models/DailyReadingMinutes';
import { utcDateDaysAgo } from '../utils/time';

const SECONDS_PER_DAY = 86_400;

/**
 * F13 — daily-minutes job.
 *
 * Rebuilds DailyReadingMinutes for each given local date from ReadingEvent.activeSeconds.
 * Idempotent: re-running for the same date recomputes and overwrites the rows, so late
 * offline events are picked up on the next run.
 */
export async function computeDailyMinutes(dates: string[]): Promise<{ date: string; users: number }[]> {
  const summary: { date: string; users: number }[] = [];

  for (const date of dates) {
    const rows: { _id: unknown; seconds: number; books: unknown[]; eventCount: number }[] =
      await ReadingEvent.aggregate([
        { $match: { localDate: date } },
        {
          $group: {
            _id: '$userId',
            seconds: { $sum: '$activeSeconds' },
            books: { $addToSet: '$bookId' },
            eventCount: { $sum: 1 }
          }
        }
      ]);

    const computedAt = new Date();
    if (rows.length) {
      await DailyReadingMinutes.bulkWrite(
        rows.map((r) => {
          const seconds = Math.min(r.seconds ?? 0, SECONDS_PER_DAY);
          return {
            updateOne: {
              filter: { userId: r._id, date },
              update: {
                $set: {
                  seconds,
                  minutes: Math.floor(seconds / 60),
                  books: r.books,
                  eventCount: r.eventCount,
                  computedAt
                }
              },
              upsert: true
            }
          };
        }),
        { ordered: false }
      );
    }
    summary.push({ date, users: rows.length });
  }

  return summary;
}

/**
 * Default window: the last `days` calendar days (UTC dates, plus tomorrow to cover
 * readers in time zones ahead of UTC). Recomputing a short window each run absorbs
 * late-syncing offline readers.
 */
export function defaultJobDates(days = 3, now: Date = new Date()): string[] {
  const dates = [utcDateDaysAgo(-1, now)];
  for (let i = 0; i < days; i++) dates.push(utcDateDaysAgo(i, now));
  return dates;
}

export async function runDailyMinutesJob(days = 3) {
  const started = Date.now();
  const summary = await computeDailyMinutes(defaultJobDates(days));
  console.log(
    `[JOB] daily-minutes done in ${Date.now() - started}ms:`,
    summary.map((s) => `${s.date}=${s.users}`).join(', ')
  );
  return summary;
}
