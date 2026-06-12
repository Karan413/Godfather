import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { canTransition } from "../../domain/leadStateMachine.ts";
import { normalizePhone } from "../../domain/phone.ts";
import { config } from "../../config.ts";
import { verifyMetaSignature } from "../meta/signature.ts";

const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;
const OPT_OUT_WORDS = /^(stop|unsubscribe|opt ?out|band karo|बंद करो)$/i;

export const whatsappWebhook = new Hono();

// Meta webhook verification handshake
whatsappWebhook.get("/", (c) => {
  const mode = c.req.query("hub.mode");
  const token = c.req.query("hub.verify_token");
  const challenge = c.req.query("hub.challenge");
  if (mode === "subscribe" && token === config.META_VERIFY_TOKEN && challenge) {
    return c.text(challenge);
  }
  return c.text("forbidden", 403);
});

whatsappWebhook.post("/", async (c) => {
  const rawBody = await c.req.text();

  if (config.META_APP_SECRET) {
    const ok = verifyMetaSignature(rawBody, c.req.header("x-hub-signature-256"), config.META_APP_SECRET);
    if (!ok) return c.text("invalid signature", 401);
  }

  const payload = JSON.parse(rawBody) as WaWebhookPayload;

  // Store-first, process inline (volumes are tiny; messages are idempotent on wa id).
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      for (const msg of value?.messages ?? []) {
        try {
          await db
            .insert(schema.webhookEvents)
            .values({ source: "whatsapp", externalId: msg.id, payload: msg as unknown as Record<string, unknown> })
            .onConflictDoNothing();
          await handleInboundMessage(msg);
        } catch (err) {
          console.error("[wa-webhook] message handling failed:", err);
        }
      }
      for (const status of value?.statuses ?? []) {
        try {
          await db
            .update(schema.messages)
            .set({ waStatus: status.status })
            .where(eq(schema.messages.waMessageId, status.id));
        } catch (err) {
          console.error("[wa-webhook] status update failed:", err);
        }
      }
    }
  }

  return c.json({ ok: true });
});

async function handleInboundMessage(msg: WaMessage): Promise<void> {
  const phone = normalizePhone(msg.from);
  if (!phone) return;

  const lead = await db.query.leads.findFirst({ where: eq(schema.leads.phone, phone) });
  if (!lead) {
    console.warn(`[wa-webhook] inbound from unknown number ${phone}`);
    return;
  }

  let conversation = await db.query.conversations.findFirst({
    where: eq(schema.conversations.leadId, lead.id),
  });
  if (!conversation) {
    const [created] = await db
      .insert(schema.conversations)
      .values({ leadId: lead.id, channel: "whatsapp", mode: "bot" })
      .returning();
    conversation = created!;
  }

  const body = msg.text?.body ?? (msg.type !== "text" ? `[${msg.type}]` : "");

  const inserted = await db
    .insert(schema.messages)
    .values({
      conversationId: conversation.id,
      direction: "in",
      sender: "lead",
      body,
      waMessageId: msg.id,
    })
    .onConflictDoNothing({ target: [schema.messages.waMessageId] })
    .returning({ id: schema.messages.id });
  if (inserted.length === 0) return; // duplicate webhook delivery

  // Every inbound message refreshes the 24h customer-service window.
  await db
    .update(schema.conversations)
    .set({ sessionExpiresAt: new Date(Date.now() + SESSION_WINDOW_MS) })
    .where(eq(schema.conversations.id, conversation.id));

  if (body && OPT_OUT_WORDS.test(body.trim())) {
    await db
      .update(schema.leads)
      .set({ optedOut: true, nextFollowupAt: null, updatedAt: new Date() })
      .where(eq(schema.leads.id, lead.id));
    await db.insert(schema.activities).values({
      leadId: lead.id,
      type: "system",
      body: "Lead opted out via WhatsApp — all automated messaging suppressed",
    });
    return;
  }

  // A reply moves the lead into the bot conversation. (Bot loop itself is Phase 1 —
  // until then replies surface in the Chat Center for manual handling.)
  if (canTransition(lead.status as never, "qualifying", "auto")) {
    await db
      .update(schema.leads)
      .set({ status: "qualifying", nextFollowupAt: null, updatedAt: new Date() })
      .where(eq(schema.leads.id, lead.id));
    await db.insert(schema.activities).values({
      leadId: lead.id,
      type: "status_change",
      body: `Lead replied on WhatsApp; ${lead.status} -> qualifying`,
    });
  }
}

interface WaMessage {
  id: string;
  from: string;
  type: string;
  text?: { body: string };
}

interface WaWebhookPayload {
  entry?: {
    changes?: {
      value?: {
        messages?: WaMessage[];
        statuses?: { id: string; status: string }[];
      };
    }[];
  }[];
}
