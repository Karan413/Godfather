import PgBoss from "pg-boss";
import { config } from "../config.ts";

export const QUEUES = {
  autoResponse: "lead.auto-response",
  followups: "leads.followups",
} as const;

let boss: PgBoss | null = null;

export async function startBoss(): Promise<PgBoss> {
  if (boss) return boss;
  boss = new PgBoss(config.DATABASE_URL);
  boss.on("error", (err) => console.error("[pg-boss]", err));
  await boss.start();

  for (const queue of Object.values(QUEUES)) {
    await boss.createQueue(queue);
  }

  // Follow-up ladder sweep every 10 minutes.
  await boss.schedule(QUEUES.followups, "*/10 * * * *");
  return boss;
}

export function getBoss(): PgBoss {
  if (!boss) throw new Error("pg-boss not started");
  return boss;
}

export async function enqueueAutoResponse(leadId: string): Promise<void> {
  await getBoss().send(QUEUES.autoResponse, { leadId }, { retryLimit: 5, retryBackoff: true });
}
