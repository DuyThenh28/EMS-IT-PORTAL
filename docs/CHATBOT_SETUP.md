# Chatbot Setup Guide — Power Automate & n8n

## Overview

The IT Request Portal supports conversational chatbot interactions via:

| Channel | Inbound endpoint | Who calls it |
|---|---|---|
| **Microsoft Teams** | `POST /api/bot/teams` | Power Automate flow |
| **Zalo** | `POST /api/bot/zalo` | Zalo OA webhook |
| **n8n** | `POST /api/bot/n8n` | n8n workflow webhook node |

All replies are sent **asynchronously** from a BullMQ worker queue back to the channel's reply URL.

---

## Request Signing (HMAC)

All bot endpoints (Teams and n8n) use the same timestamp-HMAC scheme.

### Headers required on every inbound request:

```
X-Bot-Timestamp: <unix-timestamp-ms>       e.g. 1723478423000
X-Bot-Signature: sha256=<hmac-hex>         e.g. sha256=a3f2...
```

### How to compute the signature:

```
SIGNED_PAYLOAD = timestamp_string + "." + raw_body_bytes
SIGNATURE      = HMAC-SHA256(SECRET, SIGNED_PAYLOAD)
HEADER_VALUE   = "sha256=" + hex(SIGNATURE)
```

---

## Environment Variables

### Required for n8n

| Variable | Description |
|---|---|
| `BOT_N8N_INBOUND_WEBHOOK_SECRET` | HMAC secret n8n uses to sign requests to `/api/bot/n8n`. Generate: `openssl rand -hex 32` |
| `BOT_N8N_REPLY_WEBHOOK_URL` | n8n webhook URL the portal calls with async bot replies |

### Required for Teams (Power Automate)

| Variable | Description |
|---|---|
| `BOT_TEAMS_INBOUND_WEBHOOK_SECRET` | HMAC secret PA uses to sign requests to `/api/bot/teams` |
| `BOT_TEAMS_REPLY_WEBHOOK_URL` | PA flow HTTP trigger URL to receive async replies |
| `BOT_TEAMS_REPLY_WEBHOOK_SECRET` | HMAC secret the portal uses to sign reply payloads sent to PA |
| `PA_TEAMS_WEBHOOK_URL` | PA flow URL for proactive Teams notifications (status changes, SLA, etc.) |

---

## n8n — Inbound Payload Format

POST to `POST /api/bot/n8n` with this JSON body:

```json
{
  "channel": "N8N",
  "senderId": "<unique user identifier>",
  "email": "user@coteccons.vn",
  "displayName": "Nguyen Van A",
  "text": "May tinh bi loi man hinh",
  "externalEventId": "<unique message ID for dedup>",
  "conversationId": "<optional thread/conversation ID>"
}
```

---

## Testing with curl

```bash
SECRET="your-bot-n8n-inbound-webhook-secret"
TIMESTAMP=$(date +%s%3N)
BODY='{"channel":"N8N","senderId":"user123","email":"user@coteccons.vn","text":"May tinh bi loi","externalEventId":"evt001"}'
SIGNATURE=$(echo -n "${TIMESTAMP}.${BODY}" | openssl dgst -sha256 -hmac "$SECRET" | sed 's/.*= /sha256=/')

curl -X POST http://localhost:3001/api/bot/n8n \
  -H "Content-Type: application/json" \
  -H "X-Bot-Timestamp: $TIMESTAMP" \
  -H "X-Bot-Signature: $SIGNATURE" \
  -d "$BODY"
```

---

## Supported Bot Commands

| Command | Description |
|---|---|
| (free text) | Create a new IT request |
| `/status [id]` | Check status of most recent or specific request |
| `/list` | List up to 5 open requests |
| `/detail <id>` | View full request details + workflow steps |
| `/cancel <id>` | Cancel an open request |
| `/reopen <id>` | Reopen a resolved request |
| `/rate <id> <1-5> [comment]` | Rate a resolved request |
| `/bind <email>` | Link identity via OTP (Zalo only) |
| `/verify <code>` | Confirm OTP to complete identity linking |
| `/help` | Show all available commands |

---

## Troubleshooting

| Issue | Fix |
|---|---|
| `503 bot webhook disabled` | Set `BOT_N8N_INBOUND_WEBHOOK_SECRET` and restart API |
| `401 expired bot timestamp` | Ensure server clocks are synced (within 5-minute tolerance) |
| `401 invalid bot signature` | Verify signing formula: `HMAC(secret, timestamp + "." + body)` |
| `202` but no reply received | Check `BOT_N8N_REPLY_WEBHOOK_URL` is reachable from API server |
| `400 senderId required` | Include `senderId` in the JSON body |
| `400 externalEventId required` | Include a unique `externalEventId` per message (used for dedup) |
