// Single source of truth for the lead lifecycle.
// Hard business rule: no human touches a lead before QUALIFIED (except explicit takeover).

export const LEAD_STATUSES = [
  "new", // parsed + deduped, auto-response not yet sent
  "contacted", // WhatsApp opener sent (<60s SLA)
  "qualifying", // lead replied, bot conversation in progress
  "unresponsive", // no reply after follow-up ladder
  "qualified", // score >= threshold + intent — human queue
  "unqualified", // bot verdict: budget/location mismatch, broker, spam
  "engaged", // human logged first call
  "visit_scheduled",
  "visit_done",
  "visit_no_show",
  "negotiation",
  "booked",
  "closed_won",
  "nurture", // long timeline drip; auto-resurfaces
  "lost",
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export type Actor = "auto" | "human";

const TRANSITIONS: Record<LeadStatus, Partial<Record<LeadStatus, Actor[]>>> = {
  new: { contacted: ["auto"], qualifying: ["auto"], lost: ["human"] },
  contacted: {
    qualifying: ["auto"],
    unresponsive: ["auto"],
    nurture: ["auto", "human"],
    lost: ["human"],
  },
  qualifying: {
    qualified: ["auto"],
    unqualified: ["auto", "human"],
    unresponsive: ["auto"],
    nurture: ["auto", "human"],
    lost: ["human"],
  },
  unresponsive: {
    qualifying: ["auto"], // any reply to re-engagement
    nurture: ["auto", "human"],
    lost: ["auto", "human"], // auto only after ladder exhausted
  },
  qualified: { engaged: ["human"], nurture: ["human"], lost: ["human"] },
  unqualified: { qualifying: ["human"], nurture: ["human"], lost: ["auto", "human"] },
  engaged: { visit_scheduled: ["human"], nurture: ["human"], lost: ["human"] },
  visit_scheduled: {
    visit_done: ["human"],
    visit_no_show: ["auto", "human"],
    lost: ["human"],
  },
  visit_no_show: { visit_scheduled: ["auto", "human"], lost: ["human"] },
  visit_done: { negotiation: ["human"], visit_scheduled: ["human"], nurture: ["human"], lost: ["human"] },
  negotiation: { booked: ["human"], lost: ["human"] },
  booked: { closed_won: ["human"], lost: ["human"] },
  closed_won: {},
  nurture: { qualifying: ["auto", "human"], lost: ["auto", "human"] },
  lost: { qualifying: ["human"] }, // resurrection is always a human call
};

export function canTransition(from: LeadStatus, to: LeadStatus, actor: Actor): boolean {
  return TRANSITIONS[from]?.[to]?.includes(actor) ?? false;
}

export function assertTransition(from: LeadStatus, to: LeadStatus, actor: Actor): void {
  if (!canTransition(from, to, actor)) {
    throw new Error(`Invalid lead transition: ${from} -> ${to} by ${actor}`);
  }
}

export function isLeadStatus(value: string): value is LeadStatus {
  return (LEAD_STATUSES as readonly string[]).includes(value);
}

/** Statuses a human may set directly from the UI. */
export const HUMAN_SETTABLE: LeadStatus[] = LEAD_STATUSES.filter((to) =>
  (Object.keys(TRANSITIONS) as LeadStatus[]).some((from) =>
    TRANSITIONS[from]?.[to]?.includes("human"),
  ),
);

/** Deterministic qualification scoring — not LLM vibes. Weights per plan. */
export interface QualificationSlots {
  budgetFit?: boolean; // lead budget overlaps project price band
  timelineMonths?: number; // purchase horizon
  visitIntent?: boolean;
  engagementTurns?: number; // inbound messages from the lead
}

export const QUALIFIED_THRESHOLD = 60;

export function scoreLead(slots: QualificationSlots): number {
  let score = 0;
  if (slots.budgetFit) score += 40;
  if (slots.timelineMonths !== undefined) {
    if (slots.timelineMonths <= 3) score += 25;
    else if (slots.timelineMonths <= 6) score += 15;
    else score += 5;
  }
  if (slots.visitIntent) score += 25;
  score += Math.min(slots.engagementTurns ?? 0, 5) * 2; // max 10
  return Math.min(score, 100);
}

/** Qualification gate: score alone is not enough — budget fit and visit intent are hard requirements. */
export function isQualified(slots: QualificationSlots): boolean {
  return slots.budgetFit === true && slots.visitIntent === true && scoreLead(slots) >= QUALIFIED_THRESHOLD;
}
