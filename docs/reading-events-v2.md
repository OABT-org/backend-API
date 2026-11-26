# Reading-events contract v2

**Status:** Implemented in API 1.1.0 · **Endpoint:** `POST /api/v1/reading-events` · **Auth:** Bearer (Clerk)

v2 replaces "one big `session_end` with the total duration" with **heartbeats**. Reading time
survives the app being killed mid-session, days are counted in the reader's **local time zone**,
and EPUB reading (no chapter IDs) is supported. **v1 is still accepted unchanged**: a body
without `schemaVersion` is treated as v1.

## Request

```json
{
  "schemaVersion": 2,
  "timezone": "Africa/Lagos",
  "device": { "id": "c0ffee-device-uuid", "platform": "android", "appVersion": "1.4.0" },
  "events": [
    {
      "eventId": "0b7c6f0e-6a3e-4c55-9b0f-1d7b1f2b9a10",
      "type": "session_start",
      "bookId": "64b000000000000000000001",
      "chapterId": "64b000000000000000000002",
      "sessionId": "5f3e1c2a-session-uuid",
      "occurredAt": "2026-11-26T19:00:00.000Z",
      "source": "in_app"
    },
    {
      "eventId": "8d1e3f5a-2b4c-4d6e-8f0a-1b2c3d4e5f60",
      "type": "heartbeat",
      "bookId": "64b000000000000000000001",
      "sessionId": "5f3e1c2a-session-uuid",
      "occurredAt": "2026-11-26T19:01:00.000Z",
      "durationSeconds": 60,
      "source": "epub",
      "locator": { "cfi": "epubcfi(/6/14!/4/2/1:0)", "totalProgression": 0.18 }
    }
  ]
}
```

| Field | Required | Notes |
|---|---|---|
| `schemaVersion` | yes | Must be `2` |
| `timezone` | yes | IANA zone of the device (`Intl.DateTimeFormat().resolvedOptions().timeZone`). Each event is assigned to a calendar day in this zone. |
| `device` | no | `id`, `platform` (`ios`/`android`/`web`), `appVersion`. Used for support and debugging. |
| `events` | yes | 1–100 per request |
| `events[].eventId` | yes | Client-generated UUID. **The deduplication key**: resending the same event is safe and counted as `duplicate`. |
| `events[].type` | yes | `session_start`, `heartbeat`, `page_turn`, `chapter_complete`, `book_complete`, `session_end` |
| `events[].bookId` | yes | |
| `events[].chapterId` | no | In-app reader only. EPUB reading sends `locator` instead. |
| `events[].sessionId` | yes | New UUID each time the reader opens a book |
| `events[].occurredAt` | yes | ISO-8601. Not in the future, not older than **30 days** |
| `events[].durationSeconds` | heartbeat / session_end | **Active** reading seconds *since the previous event in this session*. Do not send cumulative totals. |
| `events[].source` | no | `in_app` or `epub` |
| `events[].locator` | no | `{ cfi, href, progression, totalProgression }` |

## Client rules

1. **Heartbeat every 60 s of active reading.** Pause the timer when the app is backgrounded, the
   screen is off, or there's been no interaction for 2 minutes.
2. `durationSeconds` = active time since the last heartbeat (or `session_start`). At most **300 s**
   per event is counted. Anything above that is cut to 300.
3. On close, send `session_end` with the remaining seconds since the last heartbeat.
4. **Queue events offline** and flush in batches (on app foreground, every few minutes, or when
   the queue reaches 50). Keep each event's original `eventId` when retrying.
5. Treat a `200` as success even if some events are counted as `duplicate`. Retry the whole
   batch on network errors or `5xx`. Drop events that fail validation (`400`).

## Response

```json
{ "message": "Events processed", "schemaVersion": 2, "results": { "accepted": 2, "duplicate": 0, "invalid": 0 } }
```

## How reading time is counted

Each stored event gets `activeSeconds`:

| | Counts toward reading time |
|---|---|
| v2 `heartbeat`, `session_end` | `min(durationSeconds, 300)` |
| v2 other types | 0 |
| v1 `session_end` | `durationSeconds` |
| v1 other types | 0 |

The **daily-minutes job** sums `activeSeconds` per user per local day into `DailyReadingMinutes`,
capped at 24 h per day. Results are served by `GET /api/v1/me/reading-minutes`. The job runs hourly
and recomputes the last 3 days, so events synced late from offline devices are included.

## Migrating a v1 client

| v1 | v2 |
|---|---|
| `idempotencyKey` | `eventId` |
| `eventType` | `type` |
| `chapterId` required | optional |
| one `session_end` with the whole duration | heartbeats every 60 s + final `session_end` with the remainder |
| no time zone (UTC days) | `timezone` on the batch |
| — | `sessionId`, `source`, `locator`, `device` |
