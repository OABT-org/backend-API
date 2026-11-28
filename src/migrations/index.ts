import mongoose from 'mongoose';
import User from '../models/User';
import Book from '../models/Book';
import Chapter from '../models/Chapter';
import Review from '../models/Review';
import Bookmark from '../models/Bookmark';
import Favourite from '../models/Favourite';
import ReadingEvent from '../models/ReadingEvent';
import ReadingProgress from '../models/ReadingProgress';
import Notification from '../models/Notification';
import Streak from '../models/Streak';
import Badge from '../models/Badge';
import UserBadge from '../models/UserBadge';
import Subscription from '../models/Subscription';
import Report from '../models/Report';
import AuditLog from '../models/AuditLog';
import DailyReadingMinutes from '../models/DailyReadingMinutes';
import { computeDailyMinutes } from '../jobs/dailyMinutes';

export interface Migration {
  /** Unique, sortable id. Never rename or reorder one that has shipped. */
  id: string;
  description: string;
  up: () => Promise<void>;
}

const ALL_MODELS: mongoose.Model<any>[] = [
  User, Book, Chapter, Review, Bookmark, Favourite, ReadingEvent, ReadingProgress,
  Notification, Streak, Badge, UserBadge, Subscription, Report, AuditLog, DailyReadingMinutes
];

/**
 * Ordered list of schema/data migrations. Append new ones at the end.
 * Every migration must be safe to re-run (idempotent) in case a run is interrupted.
 */
export const migrations: Migration[] = [
  {
    id: '2026-11-26-001-create-indexes',
    description: 'Create all indexes declared on the Mongoose schemas (non-destructive)',
    up: async () => {
      for (const m of ALL_MODELS) await m.createIndexes();
    }
  },
  {
    id: '2026-11-26-002-user-consent-defaults',
    description: 'F6: default consent fields on existing users (terms stay unaccepted until they re-consent)',
    up: async () => {
      await User.updateMany({ marketingOptIn: { $exists: false } }, { $set: { marketingOptIn: false } });
      await User.updateMany(
        { 'parentalConsent.status': { $exists: false } },
        { $set: { parentalConsent: { status: 'not_required' } } }
      );
    }
  },
  {
    id: '2026-11-26-003-reading-events-v2-backfill',
    description: 'F12: backfill schemaVersion, activeSeconds and localDate on v1 reading events',
    up: async () => {
      await ReadingEvent.collection.updateMany(
        { schemaVersion: { $exists: false } },
        [
          {
            $set: {
              schemaVersion: 1,
              activeSeconds: {
                $cond: [{ $eq: ['$eventType', 'session_end'] }, { $ifNull: ['$durationSeconds', 0] }, 0]
              },
              localDate: { $dateToString: { format: '%Y-%m-%d', date: '$occurredAt' } }
            }
          }
        ]
      );
    }
  },
  {
    id: '2026-11-26-004-progress-client-updated-at',
    description: 'F11: backfill clientUpdatedAt = lastReadAt on reading progress',
    up: async () => {
      await ReadingProgress.collection.updateMany(
        { clientUpdatedAt: { $exists: false } },
        [{ $set: { clientUpdatedAt: '$lastReadAt' } }]
      );
    }
  },
  {
    id: '2026-11-26-005-daily-minutes-history',
    description: 'F13: compute DailyReadingMinutes for every day that already has reading events',
    up: async () => {
      const dates: string[] = await ReadingEvent.distinct('localDate');
      if (dates.length) await computeDailyMinutes(dates.sort());
    }
  }
];
