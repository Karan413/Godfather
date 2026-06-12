import { and, eq, lte } from "drizzle-orm";
import { db, schema } from "../db/index.ts";
import { whatsapp } from "../integrations/whatsapp/client.ts";

// Re-engagement ladder offsets from first contact: +24h, +72h, +7d. Max 3 touches.
const LADDER_OFFSETS_MS = [24, 72, 168].map((h) => h * 60 * 60 * 1000);
const PURPOSE_BY_STEP = ["followup_24h", "followup_72h", "followup_7d"] as const;

/** Cron sweep (every 10 min): send the next ladder touch to silent leads; exhaust -> unresponsive. */
export async function runFollowups(): Promise<void> {
  const due = await db
    .select()
    .from(schema.leads)
    .where(
      and(
        eq(schema.leads.status, "contacted"),
        eq(schema.leads.optedOut, false),
        lte(schema.leads.nextFollowupAt, new Date()),
      ),
    )
    .limit(100);

  for (const lead of due) {
    try {
      await sendNextTouch(lead);
    } catch (err) {
      console.error(`[followups] lead ${lead.id}:`, err);
    }
  }
}

type Lead = typeof schema.leads.$inferSelect;

async function sendNextTouch(lead: Lead): Promise<void> {
  const step = lead.followupsSent; // 0-based index of the touch we're about to send

  if (step >= LADDER_OFFSETS_MS.length) {
    await db
      .update(schema.leads)
      .set({ status: "unresponsive", nextFollowupAt: null, updatedAt: new Date() })
      .where(eq(schema.leads.id, lead.id));
    await db.insert(schema.activities).values({
      leadId: lead.id,
      type: "status_change",
      body: "Follow-up ladder exhausted; contacted -> unresponsive",
    });
    return;
  }

  const purpose = PURPOSE_BY_STEP[step]!;
  const lang = lead.language === "hi" ? "hi" : "en";
  const template =
    (await db.query.waTemplates.findFirst({
      where: and(
        eq(schema.waTemplates.purpose, purpose),
        eq(schema.waTemplates.status, "approved"),
        eq(schema.waTemplates.language, lang),
      ),
    })) ?? {
      name: `lead_${purpose}`,
      language: "en",
      body: "Hi {{1}}, just checking in about {{2}}. Reply if you'd like pricing or a site visit.",
    };

  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, lead.projectId) });

  const result = await whatsapp.sendTemplate(lead.phone, {
    name: template.name,
    language: template.language,
    bodyParams: [lead.name?.split(" ")[0] || "there", project?.name ?? "the project"],
  });

  const conversation = await db.query.conversations.findFirst({
    where: eq(schema.conversations.leadId, lead.id),
  });
  if (conversation) {
    await db.insert(schema.messages).values({
      conversationId: conversation.id,
      direction: "out",
      sender: "bot",
      templateName: template.name,
      body: template.body,
      waMessageId: result.waMessageId,
      waStatus: "sent",
    });
  }

  const nextStep = step + 1;
  const contactBase = lead.createdAt.getTime();
  const nextAt =
    nextStep < LADDER_OFFSETS_MS.length
      ? new Date(Math.max(contactBase + LADDER_OFFSETS_MS[nextStep]!, Date.now() + 60 * 60 * 1000))
      : new Date(Date.now() + 24 * 60 * 60 * 1000); // final sweep -> unresponsive next run after 24h

  await db
    .update(schema.leads)
    .set({ followupsSent: nextStep, nextFollowupAt: nextAt, updatedAt: new Date() })
    .where(eq(schema.leads.id, lead.id));

  await db.insert(schema.activities).values({
    leadId: lead.id,
    type: "system",
    body: `Re-engagement touch ${nextStep}/3 sent (${template.name})`,
  });
}
