import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { intakeLead } from "../../domain/leadIntake.ts";
import { config, GRAPH_API } from "../../config.ts";
import { verifyMetaSignature } from "./signature.ts";

/**
 * Meta Lead Ads pipeline: webhook (verify -> signature -> idempotent store -> 200 fast)
 * then async fetch of the full lead via Graph API. A nightly reconciliation poll
 * (Phase 1 TODO) catches dropped webhooks — Meta retains leads only 90 days via API.
 */
export const leadgenWebhook = new Hono();

leadgenWebhook.get("/", (c) => {
  const mode = c.req.query("hub.mode");
  const token = c.req.query("hub.verify_token");
  const challenge = c.req.query("hub.challenge");
  if (mode === "subscribe" && token === config.META_VERIFY_TOKEN && challenge) {
    return c.text(challenge);
  }
  return c.text("forbidden", 403);
});

leadgenWebhook.post("/", async (c) => {
  const rawBody = await c.req.text();

  if (config.META_APP_SECRET) {
    const ok = verifyMetaSignature(rawBody, c.req.header("x-hub-signature-256"), config.META_APP_SECRET);
    if (!ok) return c.text("invalid signature", 401);
  }

  const payload = JSON.parse(rawBody) as LeadgenPayload;

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "leadgen" || !change.value?.leadgen_id) continue;
      const value = change.value;
      const stored = await db
        .insert(schema.webhookEvents)
        .values({
          source: "meta_leadgen",
          externalId: value.leadgen_id,
          payload: value as unknown as Record<string, unknown>,
        })
        .onConflictDoNothing()
        .returning({ id: schema.webhookEvents.id });
      if (stored.length === 0) continue; // duplicate delivery

      // Process inline but never fail the webhook response — Meta retries on non-200,
      // and the raw event is already stored for replay.
      processLeadgenEvent(stored[0]!.id, value).catch((err) =>
        console.error("[leadgen] processing failed:", err),
      );
    }
  }

  return c.json({ ok: true });
});

async function processLeadgenEvent(eventId: string, value: LeadgenValue): Promise<void> {
  try {
    if (!config.META_PAGE_ACCESS_TOKEN) {
      throw new Error("META_PAGE_ACCESS_TOKEN not configured — lead stored, fetch skipped");
    }

    const res = await fetch(
      `${GRAPH_API}/${value.leadgen_id}?fields=field_data,campaign_id,ad_id,form_id,created_time&access_token=${config.META_PAGE_ACCESS_TOKEN}`,
    );
    if (!res.ok) throw new Error(`Graph API ${res.status}: ${await res.text()}`);
    const lead = (await res.json()) as MetaLead;

    const fields = new Map(
      (lead.field_data ?? []).map((f) => [f.name.toLowerCase(), f.values?.[0] ?? ""]),
    );
    const phone = fields.get("phone_number") ?? fields.get("phone") ?? "";
    const name = fields.get("full_name") ?? fields.get("name") ?? null;
    const email = fields.get("email") ?? null;

    const campaign = lead.campaign_id
      ? await db.query.campaigns.findFirst({ where: eq(schema.campaigns.externalId, lead.campaign_id) })
      : undefined;

    const projectId = campaign?.projectId ?? (await fallbackProject());
    if (!projectId) throw new Error("no project to attach Meta lead to");

    await intakeLead({
      projectId,
      phone,
      name,
      email,
      source: "meta",
      sourceMeta: {
        leadgenId: value.leadgen_id,
        campaignId: lead.campaign_id,
        adId: lead.ad_id,
        formId: lead.form_id,
        formAnswers: Object.fromEntries(fields),
      },
    });

    await db
      .update(schema.webhookEvents)
      .set({ processedAt: new Date(), error: null })
      .where(eq(schema.webhookEvents.id, eventId));
  } catch (err) {
    await db
      .update(schema.webhookEvents)
      .set({ processedAt: new Date(), error: err instanceof Error ? err.message : "unknown" })
      .where(eq(schema.webhookEvents.id, eventId));
    throw err;
  }
}

async function fallbackProject(): Promise<string | null> {
  const active = await db.query.projects.findMany({ where: eq(schema.projects.status, "active") });
  return active.length === 1 ? active[0]!.id : null;
}

interface LeadgenValue {
  leadgen_id: string;
  page_id?: string;
  form_id?: string;
  created_time?: number;
}

interface LeadgenPayload {
  entry?: { changes?: { field: string; value?: LeadgenValue }[] }[];
}

interface MetaLead {
  field_data?: { name: string; values?: string[] }[];
  campaign_id?: string;
  ad_id?: string;
  form_id?: string;
}
