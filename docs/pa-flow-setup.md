# Teams Reply PA Flow Setup

This flow receives bot replies from EMS `bot-reply.worker`.

## Required Security

First action must validate:
- `X-Bot-Reply-Timestamp` within 5 minutes.
- `X-Bot-Reply-Signature = sha256=HMAC_SHA256(BOT_TEAMS_REPLY_WEBHOOK_SECRET, timestamp + "." + rawBody)`.
- Reject invalid requests with `401` before reading `conversationId` or `replyText`.

## Dataverse Dedup Table

Create `BotReplyDedup`:

| Column | Requirement |
|---|---|
| `clientTraceId` | Text, required, unique |
| `createdAt` | DateTime, required |
| `status` | `PENDING`, `SENT`, `FAILED`, `STALE_PENDING` |
| `claimedAt` | DateTime, optional |

## Flow

1. Validate HMAC/timestamp.
2. Validate `clientTraceId`.
3. GET existing row by `clientTraceId` without a 1-hour filter.
4. If `PENDING` or `SENT`, return `200` skip.
5. If `FAILED`, PATCH to `PENDING` using ETag/If-Match; `412` means another retry won, return `200`.
6. If missing, CREATE row; duplicate-key/alternate-key conflict returns `200` skip.
7. Send Teams reply using `conversationId` and `replyText`.
8. Mark `SENT` or `FAILED`.

Run `npx tsx scripts/smoke-test-pa-dedup.ts` before enabling `BOT_TEAMS_PA_DEDUP_ENABLED=true`.
