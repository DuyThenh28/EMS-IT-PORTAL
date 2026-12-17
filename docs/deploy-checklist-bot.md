# Bot Integration Deploy Checklist

## Pre-Deploy

- Set `BOT_TEAMS_INBOUND_WEBHOOK_SECRET`.
- Set `BOT_TEAMS_REPLY_WEBHOOK_URL` and `BOT_TEAMS_REPLY_WEBHOOK_SECRET` before enabling Teams replies.
- Set `BOT_TEAMS_PA_DEDUP_ENABLED=true` only after PA dedup smoke passes.
- If Zalo is enabled, set `BOT_ZALO_OA_ID`, `BOT_ZALO_APP_ID`, `BOT_ZALO_APP_SECRET`, `BOT_ZALO_OA_ALLOWLIST`, `BOT_ZALO_OTP_PEPPER`, `BOT_OTP_EMAIL_FLOW_URL`, and `BOT_TOKEN_ENCRYPTION_KEY`.
- `BOT_ZALO_OTP_PEPPER` and `BOT_TOKEN_ENCRYPTION_KEY` must be 32-byte hex.
- Run `pnpm --filter @ctd/api exec prisma validate`.
- Run `pnpm --filter @ctd/api exec prisma migrate deploy`.
- Verify bot idempotency unique index exists:
  `SELECT indexname FROM pg_indexes WHERE tablename = 'BotInboundEvent';`

## Smoke

- Teams inbound: PA flow maps a stable `externalEventId`, signs `timestamp + "." + rawBody`, sends a message, and verifies `/api/bot/teams` returns `201` or `202`.
- Teams reply: run `npx tsx scripts/smoke-test-pa-dedup.ts`; duplicate `clientTraceId` must not create a second Teams message.
- Zalo: verify `X-ZEvent-Signature` against `SHA256(appId + rawBody + timestamp + appSecret)` and ensure `message.msg_id`/`event_id` is present, then run `/bind email`, receive OTP via Power Automate email, and `/verify 123456`.
- Zalo unbound text must not create a request; bot should reply with bind guidance.

## Monitor

- `bot.reply.mark_sent_lost_lease`
- `bot.event.exhausted`
- BullMQ queues: `bot-reply`, `bot-reconciler`, `bot-token`
- Power Automate reply flow failures and Dataverse duplicate-key branches
