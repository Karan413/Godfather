# GodFather — Real Estate Sales & Marketing OS (Product Plan v1)

## Context

The 90% of Indian real estate developers can build property but can't market or sell it — no CMO, no funnel, no tech. The founder's company already solves this manually under a **sole/co-selling mandate model (2–4% commission per unit)**: creating ad content, running Meta campaigns, receiving leads into an off-the-shelf CRM it can't customize, calling manually, updating statuses by hand.

**GodFather is the internal operating system that scales this proven workflow** so one person can run an entire project end-to-end and the company can stack many mandates. It is NOT a SaaS for developers (not yet) — it's the company's weapon. Every phase must be used in live operations within weeks.

**Validated parameters:**
- Revenue: commission per sale (mandate). Launch: founder's city, warm developer contacts.
- Market: India, Hindi + English leads.
- Scale today: <₹1L/month ad spend per project, <300 leads/month per project.
- Builder: founder + Claude Code, self-funded → one TypeScript stack, one repo, managed services, near-zero ops.
- Top 3 pains (in priority order): **(a) slow first response → leads go cold, (b) calling time wasted on junk leads, (c) ad creative/copy production speed.**

**Strategic angles (founder asked for these):**
1. **The moat is the outcome data, not the AI.** Ads Manager knows CPL; only GodFather will know cost-per-*qualified*-lead, per site visit, per booking — because it owns the funnel end-to-end. After 5–10 projects, that dataset powers the "AI channel strategy layer" with the company's own historicals instead of LLM guesswork. Build the metrics pipeline early (Phase 2), build the strategy AI late (Phase 4).
2. **The "no human touches a lead before QUALIFIED" rule is the business model.** One person per project only works if the platform enforces it structurally — the salesperson's home screen is the qualified queue, nothing else.
3. **WhatsApp-bot qualification before voice AI.** At <300 leads/month, WhatsApp is ~₹1–3/conversation vs ₹5–15/min for voice, lightly regulated, async, and self-documenting. Voice AI is Phase 4, only for the non-responder slice.
4. **Human-approves-AI-drafts, not full autopilot** — for campaigns (created PAUSED, founder publishes) and for prices (bot quotes only from curated project knowledge, never invents numbers). A hallucinating bot quoting wrong prices destroys mandate relationships.
5. **SaaS optionality preserved, not pursued**: clean multi-project data model means if the platform proves itself across 10+ mandates, licensing it to other agencies/developers is a future pivot — but building multi-tenancy now would kill velocity.

---

## The CRM Application (the core product everything plugs into)

GodFather's center of gravity is a custom CRM web app — the thing your current off-the-shelf CRM can't be. All integrations (Meta, WhatsApp, portals, voice) feed it; all automation runs through it. Its screens, by module:

| Module | Screens / capabilities | Phase |
|---|---|---|
| **Lead Pipeline** | Kanban/table of all leads by state; filters by project, source, score; full timeline per lead (every message, call, status change) | 0–1 |
| **Qualified Queue** | The salesperson's home screen — only bot-qualified leads, sorted by score, with one-tap call + qualification summary (budget, timeline, config, visit intent) | 1 |
| **Chat Center** | WhatsApp-style inbox inside the CRM; watch bot conversations live, one toggle to take over and chat as a human | 1 |
| **Tasks & Follow-ups** | Today's calls, due follow-ups, reminders; call outcome + notes logging | 1 |
| **Project Hub** | Project onboarding (details, units, pricing, RERA cert, brochures, USPs), knowledge base the AI quotes from, portal-listing SOP checklist | 1–2 |
| **Campaign Studio** | Ad copy variants, creative previews, campaign drafts → publish; per-campaign CPL-qualified metrics | 2 |
| **Site Visits** | Slot calendar, confirmations, reminders, no-show reschedules | 3 |
| **Inventory & Bookings** | Unit availability grid, price revisions, booking records, commission ledger | 3 |
| **Reports** | Funnel dashboard per project; developer-facing monthly report | 2–3 |
| **Admin** | Users/roles, WhatsApp template library, audit of webhook events | 1–3 |

One responsive web app (works on phone), login-protected, internal users only.

---

## Phased Roadmap

### Phase 0 — Foundations + Stop the Bleeding (Weeks 1–2)
**Goal: every lead gets a WhatsApp response within 60 seconds, regardless of source.** Kills pain (a) before any Meta app review completes.

1. Repo + deploy skeleton: Bun + Hono monolith, Postgres, Railway. CI = git push.
2. Core schema: `projects, leads, conversations, messages, activities, users, webhook_events, wa_templates`.
3. Lead intake, three doors:
   - Manual quick-add form (5 seconds: phone + project).
   - CSV import (99acres/MagicBricks panel exports), dedup on phone+project.
   - **Email parsing**: portal lead-alert emails forwarded to a dedicated inbox → Postmark/Resend inbound webhook → Claude Haiku extracts `{name, phone, project, portal}` → standard pipeline. One LLM prompt handles all three portals; beats brittle regex.
4. **Instant WhatsApp auto-response**: lead created → approved utility template within seconds (bilingual, project-specific, brochure attached, ends with a question that invites a reply).
5. Lead list UI: newest-first table, status, source, click-to-WhatsApp/call. Crude is fine.
6. **Start the slow clocks on Day 1 (parallel):** Meta Business verification; Meta app creation + permission requests (`leads_retrieval`, `whatsapp_business_messaging`, etc.); WhatsApp Cloud API number registration + first template submissions (expect rejections, submit variants); DLT entity/header registration (gates future SMS/voice).

> **De-risk note:** a Meta app in dev mode can already receive leadgen webhooks and retrieve leads for Pages the founder admins under his own Business Manager. App review (2–6 weeks) is NOT a launch blocker for own pages — file it anyway for advanced access.

### Phase 1 — Meta Pipe + AI Qualification Bot (Weeks 3–6)
**Goal: kill pain (b) — humans only call bot-qualified leads.**

1. **Meta Lead Ads webhook**: leads in Postgres seconds after form submit; auto-response fires. Nightly reconciliation poll catches dropped webhooks (Meta retains leads 90 days via API).
2. **WhatsApp qualification bot**: template opener → lead reply opens 24h session → Claude Sonnet slot-filling conversation (budget, timeline, purpose, configuration, visit intent). Hindi/Hinglish/English mirroring. Tools: `update_qualification`, `send_media`, `propose_site_visit`, `escalate_to_human`, `mark_unqualified`. Grounded ONLY in curated `projects.knowledge` — never invents prices.
3. **Deterministic scoring** (not LLM vibes): budget fit 40%, timeline 25%, visit intent 25%, engagement 10%. Score ≥ threshold → QUALIFIED → instant notification to salesperson.
4. **Lead state machine + qualified queue** (below) — the human home screen.
5. **Follow-up ladder**: re-engagement templates at +24h, +72h, +7d for unresponsive leads; max 3 touches; instant opt-out honoring.
6. **Human takeover**: one toggle silences the bot; chat UI inside GodFather sends via Cloud API. Non-negotiable.
7. Activity log, call outcomes, notes, next-action reminders, daily task view.

### Phase 2 — Creative Studio + Campaign Automation (Weeks 7–12)
**Goal: kill pain (c) — brief → live campaign in an hour, plus the metrics moat.**

1. **Project knowledge base**: structured onboarding (units, pricing, amenities, RERA no., USPs) + brochure/floor-plan ingestion (parsed once by Claude into structured fields). Single source of truth for every AI feature.
2. **Ad copy generator**: N variants per angle (price-led, lifestyle, location, urgency, investor) × language (Hindi/English/Hinglish), RERA line auto-stamped. Human picks/edits.
3. **Creative rendering**: HTML/CSS templates → PNG (satori + resvg), 5–6 layouts over real project photos with per-project brand kit. Templating, not generative art — RE ads need real photos, and RERA text becomes impossible to omit.
4. **Marketing API, draft-first**: campaign → ad set (geo radius, budget, audience) → creatives created **PAUSED**; founder reviews and publishes. No autopilot.
5. **Metrics ingestion**: nightly spend/CTR/CPL per ad joined with lead outcomes → **cost per qualified lead / site visit / booking**. The strategic dataset.
6. Daily WhatsApp digest to founder: leads, qualified, spend, CPL-qualified, tasks due.

### Phase 3 — Full-Funnel Ops (Months 4–6)
1. **Site visit pipeline**: bot offers slots → confirmation → T-1/T-3h reminders → no-show auto-reschedule → post-visit feedback. (No-shows are the silent funnel killer.)
2. **Inventory**: unit-level availability + price revisions; bot and humans always quote current data.
3. **Booking + commission ledger**: token → agreement milestones → commission invoice per mandate.
4. **Nurture drips** for 6+ month timelines (construction updates, price revisions), auto-resurface when timeline nears.
5. **Multi-user + roles** as first hires arrive; per-project assignment.
6. **Developer-facing monthly report** (leads/visits/bookings/spend) — also the sales tool for winning the next mandate.

### Phase 4 — Voice AI + AI Strategy Layer (Month 6+, gated)
1. **Voice AI** for WhatsApp non-responders only. Buy: Bolna or Sarvam AI (Hindi-native) + Exotel telephony. Gate: build only when non-responders × volume > ~150/month and dialing is the proven bottleneck. Scope: 90-second confirm-interest + 3 questions + offer visit. Compliance: consent evidence per lead, DND scrub, 9:00–21:00 only, automated-assistant disclosure, opt-out honored.
2. **AI channel analysis layer** (founder's step 2 of his vision) — deliberately last. For the first ~10 projects the founder IS the strategist; Phase 2's metrics quietly build the training data. Then: "given this new project, here's the channel mix and budget split based on YOUR historicals."
3. Budget optimization *suggestions* with one-click apply — never auto-actions.

### Explicitly NOT building
- Portal auto-posting bots (ToS violation, brittle; listings change rarely — manual SOP with in-app checklist).
- Multi-tenant SaaS / billing / public signup (until the business proves it).
- Mobile app (responsive web + WhatsApp digest), custom analytics warehouse (Postgres views suffice for years).

---

## Architecture

**Topology: ONE Bun process on Railway** — Hono HTTP + pg-boss workers + cron, one Postgres for data AND queue. Everything async (WhatsApp sends, LLM calls, parsing, rendering) goes through pg-boss → retries + dead-letter for free, webhooks return <1s.

| Layer | Choice |
|---|---|
| Runtime / framework | Bun + Hono (serves API + SPA from one process) |
| DB / ORM | PostgreSQL (Railway) + Drizzle |
| Queue/cron | **pg-boss** (Postgres-backed, in-process — no Redis, no second datastore) |
| Frontend | React + Vite + TanStack Router/Query + shadcn/ui + Tailwind (SPA, no SSR) |
| Auth | better-auth (email+password, 1–5 internal users) |
| Files | Cloudflare R2 (brochures, creatives, WA media) |
| LLM | Claude API — Haiku (parsing/classification), Sonnet (bot conversations, ad copy) |
| Creative render | satori + resvg (HTML→PNG) |
| Inbound email | Postmark/Resend inbound webhook |
| Monitoring | Sentry free tier + healthchecks.io dead-man's switch |
| Validation | Zod everywhere (API, webhooks, LLM tool outputs) |

### Core data model
`users` · `projects` (incl. `rera_number`, `commission_pct`, `mandate_type`, curated `knowledge` jsonb — the only thing AI is allowed to quote from) · `unit_types` / `units` (Phase 3) · `documents` · `campaigns` / `ad_creatives` / `campaign_metrics_daily` · `leads` (phone unique per project, `source`, `status`, deterministic `score`, `qualification` jsonb, `opt_in_whatsapp`, `next_followup_at`) · `conversations` (24h `session_expires_at`, `mode: bot|human`, `bot_state`) · `messages` (direction, WA delivery status, template name) · `activities` · `site_visits` / `bookings` (Phase 3) · `wa_templates` · `webhook_events` (raw payload archive, unique external_id = idempotency + replay backbone).

### Lead lifecycle state machine
```
RAW → NEW → CONTACTED → QUALIFYING → QUALIFIED → ENGAGED → VISIT_SCHEDULED
 auto   auto   auto(<60s)   auto(bot)    auto      HUMAN       human
                  ↓ no reply    ↓ bot verdict                    ↓
             UNRESPONSIVE   UNQUALIFIED / NURTURE         VISIT_DONE/NO_SHOW
             (re-engage          (archive / drip,           → NEGOTIATION
              ladder; voice       auto-resurface)            → BOOKED → CLOSED_WON
              AI in Phase 4)                                 (money stays HUMAN, always)
```
Hard rule enforced by the UI: **no human touches a lead before QUALIFIED** (except explicit takeover). Weekly human spot-check of bot UNQUALIFIED verdicts — false-negative rate is a KPI.

### Integration decisions
- **WhatsApp: Cloud API direct, no BSP.** Founder is technical; BSPs add margin + a UI GodFather replaces. Mitigations: dedicated number (never personal), respect tier limits (250 unique/day at start — fine at this scale), watch quality rating weekly, abstract transport behind `src/integrations/whatsapp/client.ts` with AiSensy as named fallback if the number gets flagged.
- **Meta Lead Ads**: webhook (signature-verified, idempotent via `webhook_events`) → async fetch full lead → upsert → auto-response. Nightly reconciliation poll is mandatory (webhooks drop). Lead forms include budget/timeline dropdowns (free pre-qualification) + WhatsApp opt-in disclosure.
- **Portals (99acres/MagicBricks/Housing)**: email parsing primary, CSV secondary, manual tertiary. Never scrape panels.
- **Voice AI**: buy (Bolna/Sarvam + Exotel), two webhooks (initiate with context, receive transcript + disposition).

---

## Compliance Checklist
- **RERA**: registration number hard-coded into every creative template (impossible to omit); verify project RERA cert at onboarding (upload required); confirm company holds **RERA agent registration** in operating state — required to sell others' projects for commission.
- **Meta/WA**: business verification Day 1; app review filed early (2–6 weeks, expect one rejection); template library pre-approved in both languages; opt-in at lead form; frequency caps; instant opt-out; backup ad account.
- **TRAI/DLT**: DLT registration in Phase 0 (gates SMS/voice later); WhatsApp is outside DLT, calls/SMS are not; consent records (timestamp, source, form text) stored per lead.
- **DPDP Act 2023**: privacy notice at collection; purpose limitation; admin delete/export-lead endpoint (Phase 1); no hoarding of PAN/Aadhaar pre-booking.
- **Solo-founder ops**: nightly Postgres backups + weekly pg_dump to R2; Sentry + dead-man's-switch ("no lead processed in 12h during live campaign" alert); WhatsApp send-failure alert to founder's phone; `SETUP.md` + env vars documented.

## Build-vs-Buy (one line each)
BUILD: CRM/pipeline (the product itself), bot logic, creative templates, campaign drafts, SQL-view analytics, visit slots. BUY: WhatsApp transport (Cloud API), voice AI (Bolna/Sarvam), inbound email (Postmark), LLM (Claude API), auth (better-auth), queue (pg-boss), monitoring (Sentry). NEITHER: portal posting (manual SOP).

---

## Phase 0/1 Build Order (first files)
1. `bun create hono` skeleton → Drizzle + Railway Postgres → deployed hello-world (Day 1).
2. `src/db/schema.ts` — migration 001 with core entities.
3. pg-boss bootstrap + Sentry + healthcheck cron.
4. Lead intake: manual POST, CSV upload, Postmark webhook + Haiku parser.
5. `src/integrations/whatsapp/client.ts` — template/text/media send, inbound webhook, signature verify.
6. Auto-response job (lead created → template → CONTACTED → failure alert).
7. Lead list UI (table + detail drawer with chat view).
8. `src/integrations/meta/leadgenWebhook.ts` + nightly reconciliation.
9. `src/ai/qualifier.ts` — bot loop, slot tools, deterministic scoring + qualified queue UI + takeover.
10. Follow-up ladder cron.

**Key anchor files**: `src/db/schema.ts` · `src/domain/leadStateMachine.ts` · `src/integrations/meta/leadgenWebhook.ts` · `src/integrations/whatsapp/client.ts` · `src/ai/qualifier.ts`

## Verification
- **Phase 0 acceptance**: forward a real portal email / submit a test CSV / quick-add → lead appears in UI and a WhatsApp template lands on a test phone in <60s; duplicate phone is deduped; failure path alerts.
- **Phase 1 acceptance**: submit a test Meta lead form → lead in DB within seconds; run 10 scripted qualification chats (Hindi, Hinglish, English, one-word replier, voice note) → correct slots + scores; takeover toggle silences bot mid-chat; +24h follow-up fires.
- **Ongoing**: weekly bot transcript review (15 min sample), false-negative spot checks, WhatsApp quality rating check.
