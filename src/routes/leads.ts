import { Hono } from "hono";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db/index.ts";
import { intakeLead, IntakeError } from "../domain/leadIntake.ts";
import { canTransition, isLeadStatus, type LeadStatus } from "../domain/leadStateMachine.ts";

export const leadsRoute = new Hono();

leadsRoute.get("/", async (c) => {
  const projectId = c.req.query("projectId");
  const status = c.req.query("status");
  const rows = await db.query.leads.findMany({
    where: (l, { and, eq: eq_ }) => {
      const conds = [];
      if (projectId) conds.push(eq_(l.projectId, projectId));
      if (status) conds.push(eq_(l.status, status));
      return conds.length ? and(...conds) : undefined;
    },
    orderBy: [desc(schema.leads.createdAt)],
    limit: 500,
  });
  return c.json(rows);
});

leadsRoute.get("/:id", async (c) => {
  const id = c.req.param("id");
  const lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, id) });
  if (!lead) return c.json({ error: "not found" }, 404);

  const conversation = await db.query.conversations.findFirst({
    where: eq(schema.conversations.leadId, id),
  });
  const msgs = conversation
    ? await db.query.messages.findMany({
        where: eq(schema.messages.conversationId, conversation.id),
        orderBy: [schema.messages.createdAt],
      })
    : [];
  const acts = await db.query.activities.findMany({
    where: eq(schema.activities.leadId, id),
    orderBy: [desc(schema.activities.createdAt)],
  });
  return c.json({ lead, conversation, messages: msgs, activities: acts });
});

const quickAddSchema = z.object({
  projectId: z.string().min(1),
  phone: z.string().min(8),
  name: z.string().optional(),
  email: z.string().email().optional(),
  source: z.string().default("manual"),
});

leadsRoute.post("/", async (c) => {
  const parsed = quickAddSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  try {
    const result = await intakeLead(parsed.data);
    return c.json(result, result.created ? 201 : 200);
  } catch (err) {
    if (err instanceof IntakeError) return c.json({ error: err.message }, 400);
    throw err;
  }
});

// CSV import: text/csv body with a header row. Columns matched loosely:
// name, phone/mobile/contact, email, project (optional if ?projectId given).
leadsRoute.post("/import-csv", async (c) => {
  const projectId = c.req.query("projectId");
  if (!projectId) return c.json({ error: "projectId query param required" }, 400);

  const text = await c.req.text();
  const rows = parseCsv(text);
  if (rows.length === 0) return c.json({ error: "empty or unparseable CSV" }, 400);

  const summary = { created: 0, duplicates: 0, failed: [] as { row: number; reason: string }[] };
  for (const [i, row] of rows.entries()) {
    const phone = row.phone ?? row.mobile ?? row.contact ?? row["contact number"] ?? row["mobile number"];
    if (!phone) {
      summary.failed.push({ row: i + 2, reason: "no phone column value" });
      continue;
    }
    try {
      const result = await intakeLead({
        projectId,
        phone,
        name: row.name ?? row["client name"] ?? null,
        email: row.email ?? null,
        source: "csv",
        sourceMeta: { csvRow: row },
      });
      result.created ? summary.created++ : summary.duplicates++;
    } catch (err) {
      summary.failed.push({ row: i + 2, reason: err instanceof Error ? err.message : "unknown" });
    }
  }
  return c.json(summary);
});

const statusSchema = z.object({ status: z.string(), lostReason: z.string().optional() });

leadsRoute.patch("/:id/status", async (c) => {
  const id = c.req.param("id");
  const parsed = statusSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

  const { status: to, lostReason } = parsed.data;
  if (!isLeadStatus(to)) return c.json({ error: `unknown status: ${to}` }, 400);
  if (to === "lost" && !lostReason) return c.json({ error: "lostReason required" }, 400);

  const lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, id) });
  if (!lead) return c.json({ error: "not found" }, 404);

  const from = lead.status as LeadStatus;
  if (!canTransition(from, to, "human")) {
    return c.json({ error: `invalid transition ${from} -> ${to} for human actor` }, 422);
  }

  await db
    .update(schema.leads)
    .set({ status: to, lostReason: lostReason ?? lead.lostReason, updatedAt: new Date() })
    .where(eq(schema.leads.id, id));
  await db.insert(schema.activities).values({
    leadId: id,
    type: "status_change",
    body: `${from} -> ${to}${lostReason ? ` (${lostReason})` : ""}`,
  });
  return c.json({ ok: true, status: to });
});

const noteSchema = z.object({ type: z.enum(["note", "call"]), body: z.string().min(1), outcome: z.string().optional() });

leadsRoute.post("/:id/activities", async (c) => {
  const id = c.req.param("id");
  const parsed = noteSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const [activity] = await db
    .insert(schema.activities)
    .values({ leadId: id, type: parsed.data.type, body: parsed.data.body, outcome: parsed.data.outcome })
    .returning();
  return c.json(activity, 201);
});

/** Minimal CSV parser: handles quoted fields and commas inside quotes. Header row required. */
function parseCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0]!).map((h) => h.trim().toLowerCase());
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    header.forEach((h, i) => {
      const v = cells[i]?.trim();
      if (h && v) row[h] = v;
    });
    return row;
  });
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}
