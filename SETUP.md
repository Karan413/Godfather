# GodFather — Setup

The full product plan lives in [PLAN.md](PLAN.md). This file gets you from clone to running.

## Prerequisites

- [Bun](https://bun.sh) 1.3+ (only runtime needed — Node is not used)
- A PostgreSQL database. Any of:
  - **Railway** (production target): create a Postgres service, copy `DATABASE_URL`
  - **Neon** free tier (fast for dev)
  - Local install: [postgresql.org/download/windows](https://www.postgresql.org/download/windows/)

## First run

```powershell
# 1. Install deps (server + client)
bun install
cd client; bun install; cd ..

# 2. Configure
Copy-Item .env.example .env
# edit .env -> set DATABASE_URL (everything else is optional; missing
# WhatsApp/Claude keys switch those features to safe dev stubs)

# 3. Create tables
bun run db:migrate

# 4. Build the UI and start
bun run client:build
bun run dev          # serves API + UI on http://localhost:3000
```

For UI development with hot reload, run `bun run client:dev` in a second terminal
(Vite on :5173, proxying API calls to :3000).

## What runs where

One Bun process: Hono HTTP server + pg-boss workers + cron, all backed by the
single Postgres database (data and job queue). Deploy = push this repo to Railway
with `DATABASE_URL` set; start command `bun run start`.

## Dev-stub behavior (no credentials needed)

| Missing env | Behavior |
|---|---|
| `WA_ACCESS_TOKEN` / `WA_PHONE_NUMBER_ID` | WhatsApp sends are logged to console (`[wa-stub]`), not sent |
| `ANTHROPIC_API_KEY` | Portal emails parsed with regex fallback instead of Claude |
| `AUTH_PASSWORD` | Login disabled — open access (local dev only; ALWAYS set before deploying) |
| `META_APP_SECRET` | Webhook signature verification skipped (set in production) |

## Day-1 external clocks (start these in parallel — they take weeks)

1. **Meta Business verification** (GST/CIN docs) — gates everything Meta.
2. **Meta app**: create at developers.facebook.com → add Webhooks + WhatsApp products →
   request `leads_retrieval`, `whatsapp_business_messaging`, `whatsapp_business_management`,
   `pages_read_engagement`, `pages_manage_metadata`. Webhook URLs:
   - Leadgen: `https://<host>/webhooks/meta/leadgen` (verify token = `META_VERIFY_TOKEN`)
   - WhatsApp: `https://<host>/webhooks/whatsapp` (same token)
3. **WhatsApp Cloud API**: register a DEDICATED number (never personal), submit opener +
   follow-up templates in English AND Hindi (expect rejections — submit 2-3 phrasings each).
   Register approved names in the `wa_templates` table with the matching `purpose`
   (`opener`, `followup_24h`, `followup_72h`, `followup_7d`).
4. **DLT registration** (entity + headers) via Jio/Airtel DLT portal — gates future SMS/voice.
5. **Portal email forwarding**: point 99acres/MagicBricks/Housing lead alerts at a dedicated
   inbox; configure Postmark/Resend inbound to POST to
   `https://<host>/webhooks/email?key=<INBOUND_EMAIL_KEY>`.

## Verification

```powershell
bun run typecheck    # server types
bun test             # state machine + scoring tests
cd client; bun run typecheck; bun run build
```

Manual smoke (after DB is up): create a project in the UI → quick-add a lead with your
own number → lead appears with status `new` → within seconds flips to `contacted` and the
console shows the `[wa-stub]` template send (or a real WhatsApp lands if credentials are set).
