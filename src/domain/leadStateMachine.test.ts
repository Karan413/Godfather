import { describe, expect, test } from "bun:test";
import {
  canTransition,
  HUMAN_SETTABLE,
  isLeadStatus,
  isQualified,
  LEAD_STATUSES,
  QUALIFIED_THRESHOLD,
  scoreLead,
} from "./leadStateMachine.ts";

describe("lead state machine", () => {
  test("happy path: new -> closed_won", () => {
    expect(canTransition("new", "contacted", "auto")).toBe(true);
    expect(canTransition("contacted", "qualifying", "auto")).toBe(true);
    expect(canTransition("qualifying", "qualified", "auto")).toBe(true);
    expect(canTransition("qualified", "engaged", "human")).toBe(true);
    expect(canTransition("engaged", "visit_scheduled", "human")).toBe(true);
    expect(canTransition("visit_scheduled", "visit_done", "human")).toBe(true);
    expect(canTransition("visit_done", "negotiation", "human")).toBe(true);
    expect(canTransition("negotiation", "booked", "human")).toBe(true);
    expect(canTransition("booked", "closed_won", "human")).toBe(true);
  });

  test("no human touches a lead before qualified", () => {
    expect(canTransition("qualifying", "qualified", "human")).toBe(false);
    expect(canTransition("new", "contacted", "human")).toBe(false);
    expect(canTransition("contacted", "qualifying", "human")).toBe(false);
  });

  test("money transitions are never automated", () => {
    expect(canTransition("negotiation", "booked", "auto")).toBe(false);
    expect(canTransition("booked", "closed_won", "auto")).toBe(false);
    expect(canTransition("qualified", "engaged", "auto")).toBe(false);
  });

  test("unresponsive leads revive on reply, nurture resurfaces", () => {
    expect(canTransition("unresponsive", "qualifying", "auto")).toBe(true);
    expect(canTransition("nurture", "qualifying", "auto")).toBe(true);
  });

  test("closed_won is terminal; lost resurrection is human-only", () => {
    for (const to of LEAD_STATUSES) {
      expect(canTransition("closed_won", to, "auto")).toBe(false);
      expect(canTransition("closed_won", to, "human")).toBe(false);
    }
    expect(canTransition("lost", "qualifying", "auto")).toBe(false);
    expect(canTransition("lost", "qualifying", "human")).toBe(true);
  });

  test("status guard", () => {
    expect(isLeadStatus("qualified")).toBe(true);
    expect(isLeadStatus("garbage")).toBe(false);
    expect(HUMAN_SETTABLE).toContain("engaged");
    expect(HUMAN_SETTABLE).not.toContain("contacted");
  });
});

describe("deterministic scoring", () => {
  test("budget fit + near timeline + visit intent crosses threshold", () => {
    const score = scoreLead({ budgetFit: true, timelineMonths: 2, visitIntent: true, engagementTurns: 3 });
    expect(score).toBeGreaterThanOrEqual(QUALIFIED_THRESHOLD);
    expect(score).toBe(96);
  });

  test("budget mismatch or missing visit intent never qualifies, regardless of score", () => {
    expect(isQualified({ budgetFit: false, timelineMonths: 2, visitIntent: true, engagementTurns: 5 })).toBe(false);
    expect(isQualified({ budgetFit: true, timelineMonths: 2, visitIntent: false, engagementTurns: 5 })).toBe(false);
    expect(isQualified({ budgetFit: true, timelineMonths: 2, visitIntent: true, engagementTurns: 0 })).toBe(true);
  });

  test("score is capped at 100 and empty slots score low", () => {
    expect(scoreLead({ budgetFit: true, timelineMonths: 1, visitIntent: true, engagementTurns: 99 })).toBe(100);
    expect(scoreLead({})).toBe(0);
  });
});
