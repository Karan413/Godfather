import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db, schema } from "../db/index.ts";
import { parseLeadEmail } from "../ai/emailParser.ts";
import { intakeLead } from "../domain/leadIntake.ts";
import { config } from "../config.ts";

/**
 * Postmark/Resend inbound webhook. Portal lead-alert emails forwarded to a dedicated
 * inbox land here -> Claude Haiku extracts the lead -> standard intake pipeline.
 * Secured by a shared key in the URL: POST /webhooks/email?key=...
 */
export const inboundEmailRoute = new Hono();

inboundEmailRoute.post("/", async (c) => {
  if (config.INBOUND_EMAIL_KEY && c.req.query("key") !== config.INBOUND_EMAIL_KEY) {
    return c.text("forbidden", 403);
  }

  const payload = (await c.req.json()) as PostmarkInbound;
  const externalId = payload.MessageID ?? crypto.randomUUID();
  const subject = payload.Subject ?? "";
  const body = payload.TextBody || payload.HtmlBody || "";

  // Store-first: even if parsing fails, the raw email is recoverable.
  const stored = await db
    .insert(schema.webhookEvents)
    .values({
      source: "email",
      externalId,
      payload: { subject, from: payload.From, body: body.slice(0, 20000) },
    })
    .onConflictDoNothing()
    .returning({ id: schema.webhookEvents.id });
  if (stored.length === 0) return c.json({ ok: true, duplicate: true });
  const eventId = stored[0]!.id;

  try {
    const parsed = await parseLeadEmail(subject, body);
    if (!parsed.phone) {
      await markEvent(eventId, "no phone number found in email");
      return c.json({ ok: false, reason: "no phone" });
    }

    const projectId = await matchProject(parsed.projectHint);
    if (!projectId) {
      await markEvent(eventId, `project unmatched (hint: ${parsed.projectHint ?? "none"})`);
      return c.json({ ok: false, reason: "project unmatched" });
    }

    const result = await intakeLead({
      projectId,
      phone: parsed.phone,
      name: parsed.name,
      email: parsed.email,
      source: `portal_${parsed.portal === "other" ? "unknown" : parsed.portal}`,
      sourceMeta: { emailSubject: subject, portalMessage: parsed.message },
    });

    await markEvent(eventId, null);
    return c.json({ ok: true, ...result });
  } catch (err) {
    await markEvent(eventId, err instanceof Error ? err.message : "unknown error");
    throw err;
  }
});

async function markEvent(id: string, error: string | null): Promise<void> {
  await db
    .update(schema.webhookEvents)
    .set({ processedAt: new Date(), error })
    .where(eq(schema.webhookEvents.id, id));
}

/** Fuzzy project match on the email's project hint; falls back to the only active project. */
async function matchProject(hint: string | null): Promise<string | null> {
  const active = await db.query.projects.findMany({ where: eq(schema.projects.status, "active") });
  if (active.length === 0) return null;

  if (hint) {
    const h = hint.toLowerCase();
    const hit = active.find((p) => h.includes(p.name.toLowerCase()) || p.name.toLowerCase().includes(h));
    if (hit) return hit.id;
  }
  return active.length === 1 ? active[0]!.id : null;
}

interface PostmarkInbound {
  MessageID?: string;
  From?: string;
  Subject?: string;
  TextBody?: string;
  HtmlBody?: string;
}
