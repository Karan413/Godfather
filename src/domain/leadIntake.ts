import { and, eq } from "drizzle-orm";
import { db, schema } from "../db/index.ts";
import { enqueueAutoResponse } from "../jobs/queue.ts";
import { normalizePhone } from "./phone.ts";

export interface IntakeInput {
  projectId: string;
  phone: string;
  name?: string | null;
  email?: string | null;
  source: string;
  sourceMeta?: Record<string, unknown>;
}

export interface IntakeResult {
  leadId: string;
  created: boolean; // false = duplicate, merged into existing lead
}

/**
 * Single entry point for every lead, regardless of source (manual, CSV, email, Meta webhook).
 * Normalizes phone, dedupes on (project, phone), logs the inquiry, and fires the auto-response.
 */
export async function intakeLead(input: IntakeInput): Promise<IntakeResult> {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new IntakeError(`Unparseable phone number: "${input.phone}"`);

  const existing = await db.query.leads.findFirst({
    where: and(eq(schema.leads.projectId, input.projectId), eq(schema.leads.phone, phone)),
  });

  if (existing) {
    await db.insert(schema.activities).values({
      leadId: existing.id,
      type: "system",
      body: `Duplicate inquiry via ${input.source}`,
    });
    return { leadId: existing.id, created: false };
  }

  const [lead] = await db
    .insert(schema.leads)
    .values({
      projectId: input.projectId,
      phone,
      name: input.name ?? null,
      email: input.email ?? null,
      source: input.source,
      sourceMeta: input.sourceMeta ?? {},
      status: "new",
      optInAt: new Date(),
    })
    .onConflictDoNothing({
      target: [schema.leads.projectId, schema.leads.phone],
    })
    .returning({ id: schema.leads.id });

  if (!lead) {
    // Race with a concurrent insert — fetch the winner.
    const winner = await db.query.leads.findFirst({
      where: and(eq(schema.leads.projectId, input.projectId), eq(schema.leads.phone, phone)),
    });
    if (!winner) throw new IntakeError("Lead insert conflict but no existing row found");
    return { leadId: winner.id, created: false };
  }

  await db.insert(schema.activities).values({
    leadId: lead.id,
    type: "system",
    body: `Lead created via ${input.source}`,
  });

  await enqueueAutoResponse(lead.id);
  return { leadId: lead.id, created: true };
}

export class IntakeError extends Error {}
