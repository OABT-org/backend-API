/**
 * Pure-logic tests for F6 (age), F12 (event normalisation/validation) and F13 (job windows).
 */
import { ageFrom, isMinor } from '../src/utils/age';
import { localDateIn, isValidTimeZone } from '../src/utils/time';
import { normalizeReadingEvents } from '../src/controllers/readerControllers';
import { readingEventsV1Schema, readingEventsV2Schema } from '../src/validation/readingEvent.schemas';
import { defaultJobDates } from '../src/jobs/dailyMinutes';

const BOOK = '64b000000000000000000001';
const CHAPTER = '64b000000000000000000002';

describe('age helpers', () => {
  it('counts birthdays correctly', () => {
    const now = new Date('2026-11-26T12:00:00Z');
    expect(ageFrom(new Date('2008-11-26'), now)).toBe(18);
    expect(ageFrom(new Date('2008-11-27'), now)).toBe(17);
    expect(isMinor(new Date('2010-01-01'), now)).toBe(true);
    expect(isMinor(undefined, now)).toBe(false);
  });
});

describe('time helpers', () => {
  it('computes the local calendar day in the reader time zone', () => {
    const lateUtc = new Date('2026-11-26T23:30:00Z');
    expect(localDateIn(lateUtc, 'UTC')).toBe('2026-11-26');
    expect(localDateIn(lateUtc, 'Africa/Lagos')).toBe('2026-11-27'); // UTC+1
    expect(localDateIn(lateUtc, 'America/New_York')).toBe('2026-11-26');
  });

  it('validates IANA zones', () => {
    expect(isValidTimeZone('Africa/Lagos')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});

describe('reading events v1 (backwards compatible)', () => {
  it('only session_end contributes reading time', () => {
    const docs = normalizeReadingEvents({
      events: [
        { bookId: BOOK, chapterId: CHAPTER, eventType: 'session_start', idempotencyKey: 'a', occurredAt: '2026-11-26T10:00:00Z' },
        { bookId: BOOK, chapterId: CHAPTER, eventType: 'session_end', durationSeconds: 900, idempotencyKey: 'b', occurredAt: '2026-11-26T10:15:00Z' }
      ]
    });
    expect(docs.map((d) => d.activeSeconds)).toEqual([0, 900]);
    expect(docs[1]).toMatchObject({ schemaVersion: 1, localDate: '2026-11-26', idempotencyKey: 'b' });
  });

  it('existing v1 payloads still validate', () => {
    const res = readingEventsV1Schema.safeParse({
      body: { events: [{ bookId: BOOK, chapterId: CHAPTER, eventType: 'session_end', durationSeconds: 60, idempotencyKey: 'k1', occurredAt: '2026-11-25T10:00:00Z' }] }
    });
    expect(res.success).toBe(true);
  });
});

describe('reading events v2', () => {
  const now = Date.now();
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  const batch = (events: object[], extra: object = {}) => ({
    body: { schemaVersion: 2, timezone: 'Africa/Lagos', device: { platform: 'android', appVersion: '1.4.0' }, events, ...extra }
  });

  it('accepts heartbeats without a chapter (EPUB reading)', () => {
    const res = readingEventsV2Schema.safeParse(
      batch([{ eventId: 'evt-00000001', type: 'heartbeat', bookId: BOOK, sessionId: 's1', occurredAt: iso(60_000), durationSeconds: 60, source: 'epub', locator: { cfi: 'epubcfi(/6/4!/4/2)' } }])
    );
    expect(res.success).toBe(true);
  });

  it('rejects unknown time zones and stale events', () => {
    const ev = { eventId: 'evt-00000002', type: 'heartbeat', bookId: BOOK, sessionId: 's1', occurredAt: iso(60_000), durationSeconds: 60 };
    expect(readingEventsV2Schema.safeParse(batch([ev], { timezone: 'Nowhere/City' })).success).toBe(false);
    expect(readingEventsV2Schema.safeParse(batch([{ ...ev, occurredAt: iso(40 * 86_400_000) }])).success).toBe(false);
  });

  it('caps per-event reading time and uses the reader local date', () => {
    const docs = normalizeReadingEvents({
      schemaVersion: 2,
      timezone: 'Africa/Lagos',
      events: [
        { eventId: 'evt-1', type: 'heartbeat', bookId: BOOK, sessionId: 's1', occurredAt: '2026-11-26T23:30:00Z', durationSeconds: 60 },
        { eventId: 'evt-2', type: 'heartbeat', bookId: BOOK, sessionId: 's1', occurredAt: '2026-11-26T23:31:00Z', durationSeconds: 3600 },
        { eventId: 'evt-3', type: 'page_turn', bookId: BOOK, sessionId: 's1', occurredAt: '2026-11-26T23:31:10Z', durationSeconds: 999 }
      ]
    });
    expect(docs.map((d) => d.activeSeconds)).toEqual([60, 300, 0]);
    expect(docs[0]).toMatchObject({ schemaVersion: 2, localDate: '2026-11-27', idempotencyKey: 'evt-1', timezone: 'Africa/Lagos' });
  });
});

describe('daily-minutes job window', () => {
  it('covers tomorrow (UTC+ zones) plus the last N days', () => {
    expect(defaultJobDates(3, new Date('2026-11-26T05:00:00Z'))).toEqual([
      '2026-11-27', '2026-11-26', '2026-11-25', '2026-11-24'
    ]);
  });
});
