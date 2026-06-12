// End-to-end smoke test against a RUNNING server (bun run dev) and the same database.
// Usage: bun run scripts/smoke.ts
// Exercises: intake (manual/CSV/email), <60s auto-response SLA, dedup, state machine
// enforcement, WhatsApp inbound (reply + opt-out), and the follow-up ladder.

import { sql } from "drizzle-orm";
import { eq } from "drizzle-orm";
import { db, schema, pool } from "../src/db/index.ts";
import { runFollowups } from "../src/jobs/followups.ts";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";
let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail = ""): void {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const text = await res.text();
  let body: T;
  try {
    body = JSON.parse(text) as T;
  } catch {
    body = text as unknown as T;
  }
  return { status: res.status, body };
}

async function waitForStatus(leadId: string, status: string, timeoutMs = 20000): Promise<number> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { body } = await api<{ lead: { status: string } }>(`/api/leads/${leadId}`);
    if (body.lead?.status === status) return Date.now() - start;
    await new Promise((r) => setTimeout(r, 500));
  }
  return -1;
}

console.log("── Reset: truncating all tables (dev database) ──");
await db.execute(sql`
  TRUNCATE webhook_events, messages, conversations, activities, leads,
           campaigns, unit_types, documents, wa_templates, projects, users CASCADE
`);

console.log("── 1. Health ──");
{
  const { status, body } = await api<{ ok: boolean; whatsapp: string }>("/health");
  check("server is up", status === 200 && body.ok === true);
  check("whatsapp transport is stub (no creds)", body.whatsapp === "stub", body.whatsapp);
}

console.log("── 2. Project creation ──");
const project = await api<{ id: string }>("/api/projects", {
  method: "POST",
  body: JSON.stringify({
    name: "Smoke Heights",
    slug: "smoke-heights",
    city: "Indore",
    reraNumber: "P-TEST-0001",
  }),
});
check("project created", project.status === 201 && Boolean(project.body.id));
const projectId = project.body.id;

console.log("── 3. Quick-add lead -> auto-response SLA ──");
const lead1 = await api<{ leadId: string; created: boolean }>("/api/leads", {
  method: "POST",
  body: JSON.stringify({ projectId, phone: "98765 43210", name: "Ravi Test" }),
});
check("lead created via quick-add", lead1.status === 201 && lead1.body.created === true);
{
  const ms = await waitForStatus(lead1.body.leadId, "contacted");
  check("auto-response sent, status new -> contacted", ms >= 0, ms >= 0 ? `${ms}ms (SLA <60s)` : "timed out");
  const { body } = await api<{ lead: { phone: string }; messages: unknown[] }>(`/api/leads/${lead1.body.leadId}`);
  check("phone normalized to E.164", body.lead.phone === "+919876543210", body.lead.phone);
  check("outbound template message logged", body.messages.length === 1);
}

console.log("── 4. Dedup ──");
{
  const dup = await api<{ created: boolean }>("/api/leads", {
    method: "POST",
    body: JSON.stringify({ projectId, phone: "+91-9876543210", name: "Ravi Again" }),
  });
  check("duplicate phone merged, not re-created", dup.status === 200 && dup.body.created === false);
  const bad = await api("/api/leads", {
    method: "POST",
    body: JSON.stringify({ projectId, phone: "12345" }),
  });
  check("garbage phone rejected", bad.status === 400);
}

console.log("── 5. CSV import ──");
{
  const csv = [
    "Name,Phone,Email",
    '"Asha Buyer",9123456701,asha@example.com',
    '"Vikram Buyer","+91 91234 56702",',
    '"Ravi Dup",9876543210,', // duplicate of lead1
    '"No Phone Row",,nophone@example.com',
  ].join("\n");
  const res = await fetch(`${BASE}/api/leads/import-csv?projectId=${projectId}`, {
    method: "POST",
    headers: { "Content-Type": "text/csv" },
    body: csv,
  });
  const summary = (await res.json()) as { created: number; duplicates: number; failed: unknown[] };
  check(
    "CSV: 2 created, 1 duplicate, 1 failed",
    summary.created === 2 && summary.duplicates === 1 && summary.failed.length === 1,
    JSON.stringify(summary),
  );
}

console.log("── 6. Portal email webhook (regex fallback parser) ──");
{
  const res = await api<{ ok: boolean; leadId?: string }>("/webhooks/email", {
    method: "POST",
    body: JSON.stringify({
      MessageID: `smoke-${Date.now()}`,
      From: "alerts@99acres.com",
      Subject: "New lead for your property on 99acres",
      TextBody:
        "You have received a new enquiry.\nName: Sunita Verma\nMobile: 9988776655\nProperty: Smoke Heights, Indore",
    }),
  });
  check("email lead ingested", res.status === 200 && res.body.ok === true, JSON.stringify(res.body));
  if (res.body.leadId) {
    const { body } = await api<{ lead: { source: string } }>(`/api/leads/${res.body.leadId}`);
    check("source tagged as 99acres portal", body.lead.source === "portal_99acres", body.lead.source);
  }
  const dupRes = await api<{ duplicate?: boolean; ok: boolean }>("/webhooks/email", {
    method: "POST",
    body: JSON.stringify({ MessageID: "fixed-id-1", Subject: "x", TextBody: "Mobile: 9911223344" }),
  });
  const dupRes2 = await api<{ duplicate?: boolean }>("/webhooks/email", {
    method: "POST",
    body: JSON.stringify({ MessageID: "fixed-id-1", Subject: "x", TextBody: "Mobile: 9911223344" }),
  });
  check("duplicate email delivery is idempotent", dupRes.status === 200 && dupRes2.body.duplicate === true);
}

console.log("── 7. State machine enforcement over HTTP ──");
{
  const leadId = lead1.body.leadId; // status: contacted
  const jump = await api(`/api/leads/${leadId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status: "engaged" }),
  });
  check("contacted -> engaged blocked for human (422)", jump.status === 422);
  const lostNoReason = await api(`/api/leads/${leadId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status: "lost" }),
  });
  check("lost without reason rejected (400)", lostNoReason.status === 400);
  const nurture = await api(`/api/leads/${leadId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status: "nurture" }),
  });
  check("contacted -> nurture allowed for human", nurture.status === 200);
  // restore for ladder test
  await db.update(schema.leads).set({ status: "contacted" }).where(eq(schema.leads.id, leadId));
}

console.log("── 8. WhatsApp inbound: reply -> qualifying; STOP -> opt-out ──");
{
  const waPayload = (from: string, text: string, id: string) => ({
    entry: [{ changes: [{ value: { messages: [{ id, from, type: "text", text: { body: text } }] } }] }],
  });
  // reply from the CSV lead Asha (+919123456701) — currently new/contacted
  await waitForStatus((await findLeadByPhone("+919123456701"))!, "contacted");
  await api("/webhooks/whatsapp", {
    method: "POST",
    body: JSON.stringify(waPayload("919123456701", "2bhk price?", "wamid.smoke1")),
  });
  const ashaId = (await findLeadByPhone("+919123456701"))!;
  const { body: asha } = await api<{ lead: { status: string }; messages: { direction: string }[] }>(
    `/api/leads/${ashaId}`,
  );
  check("reply moves lead to qualifying", asha.lead.status === "qualifying", asha.lead.status);
  check("inbound message stored", asha.messages.some((m) => m.direction === "in"));

  // STOP from Vikram (+919123456702)
  await waitForStatus((await findLeadByPhone("+919123456702"))!, "contacted");
  await api("/webhooks/whatsapp", {
    method: "POST",
    body: JSON.stringify(waPayload("919123456702", "STOP", "wamid.smoke2")),
  });
  const vikramId = (await findLeadByPhone("+919123456702"))!;
  const { body: vikram } = await api<{ lead: { optedOut: boolean } }>(`/api/leads/${vikramId}`);
  check("STOP sets opted-out", vikram.lead.optedOut === true);
}

console.log("── 9. Follow-up ladder ──");
{
  const leadId = lead1.body.leadId;
  await db
    .update(schema.leads)
    .set({ nextFollowupAt: new Date(Date.now() - 60_000), followupsSent: 0 })
    .where(eq(schema.leads.id, leadId));
  await runFollowups();
  let lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, leadId) });
  check("touch 1 sent, counter incremented", lead?.followupsSent === 1, `followupsSent=${lead?.followupsSent}`);
  check("next touch scheduled in future", (lead?.nextFollowupAt?.getTime() ?? 0) > Date.now());

  await db
    .update(schema.leads)
    .set({ nextFollowupAt: new Date(Date.now() - 60_000), followupsSent: 3 })
    .where(eq(schema.leads.id, leadId));
  await runFollowups();
  lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, leadId) });
  check("ladder exhausted -> unresponsive", lead?.status === "unresponsive", lead?.status);

  // opted-out leads are never touched
  const vikramId = (await findLeadByPhone("+919123456702"))!;
  await db
    .update(schema.leads)
    .set({ nextFollowupAt: new Date(Date.now() - 60_000), status: "contacted" })
    .where(eq(schema.leads.id, vikramId));
  await runFollowups();
  const vikram = await db.query.leads.findFirst({ where: eq(schema.leads.id, vikramId) });
  check("opted-out lead skipped by ladder", vikram?.followupsSent === 0);
}

async function findLeadByPhone(phone: string): Promise<string | undefined> {
  const lead = await db.query.leads.findFirst({ where: eq(schema.leads.phone, phone) });
  return lead?.id;
}

console.log(`\n══ SMOKE RESULT: ${passed} passed, ${failed} failed ══`);
await pool.end();
process.exit(failed > 0 ? 1 : 0);
