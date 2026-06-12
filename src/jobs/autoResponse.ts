import { and, eq } from "drizzle-orm";
import { db, schema } from "../db/index.ts";
import { assertTransition } from "../domain/leadStateMachine.ts";
import { whatsapp } from "../integrations/whatsapp/client.ts";

const FOLLOWUP_FIRST_DELAY_MS = 24 * 60 * 60 * 1000;

/**
 * The <60s SLA job: lead created -> WhatsApp opener template -> status contacted.
 * pg-boss retries (5x, backoff) on any throw.
 */
export async function runAutoResponse(payload: { leadId: string }): Promise<void> {
  const lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, payload.leadId) });
  if (!lead) throw new Error(`Lead not found: ${payload.leadId}`);
  if (lead.status !== "new") return; // already contacted (retry/duplicate delivery)
  if (lead.optedOut || !lead.optInWhatsapp) {
    await db.insert(schema.activities).values({
      leadId: lead.id,
      type: "system",
      body: "Auto-response skipped: lead not opted in",
    });
    return;
  }

  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, lead.projectId) });
  if (!project) throw new Error(`Project not found for lead ${lead.id}`);

  const template = await pickOpenerTemplate(lead.language);
  const result = await whatsapp.sendTemplate(lead.phone, {
    name: template.name,
    language: template.language,
    bodyParams: [lead.name?.split(" ")[0] || "there", project.name],
  });

  const [conversation] = await db
    .insert(schema.conversations)
    .values({ leadId: lead.id, channel: "whatsapp", mode: "bot" })
    .returning({ id: schema.conversations.id });

  await db.insert(schema.messages).values({
    conversationId: conversation!.id,
    direction: "out",
    sender: "bot",
    templateName: template.name,
    body: template.body,
    waMessageId: result.waMessageId,
    waStatus: "sent",
  });

  assertTransition("new", "contacted", "auto");
  await db
    .update(schema.leads)
    .set({
      status: "contacted",
      nextFollowupAt: new Date(Date.now() + FOLLOWUP_FIRST_DELAY_MS),
      updatedAt: new Date(),
    })
    .where(eq(schema.leads.id, lead.id));

  await db.insert(schema.activities).values({
    leadId: lead.id,
    type: "status_change",
    body: `Auto-response sent (template: ${template.name}); new -> contacted`,
  });
}

async function pickOpenerTemplate(language: string | null) {
  const lang = language === "hi" ? "hi" : "en";
  const approved = await db.query.waTemplates.findFirst({
    where: and(
      eq(schema.waTemplates.purpose, "opener"),
      eq(schema.waTemplates.status, "approved"),
      eq(schema.waTemplates.language, lang),
    ),
  });
  if (approved) return approved;

  const anyApproved = await db.query.waTemplates.findFirst({
    where: and(eq(schema.waTemplates.purpose, "opener"), eq(schema.waTemplates.status, "approved")),
  });
  if (anyApproved) return anyApproved;

  // No approved template registered yet — dev/stub default. Cloud API would reject
  // an unapproved name, so this only ever fires against the stub transport.
  return {
    name: "lead_opener",
    language: "en",
    body: "Hi {{1}}, thanks for your interest in {{2}}. Reply 1 for pricing, 2 to book a site visit.",
  };
}
