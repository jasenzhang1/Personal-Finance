import { describe, expect, it } from "vitest";
import { claimStatus, scoreMatch, splitEvenly, suggestMatches, type OpenClaim } from "../reimbursement-logic";

const claim = (over: Partial<OpenClaim> = {}): OpenClaim => ({
  id: 1,
  personName: "Alex Chen",
  aliases: ["@alex-chen-22"],
  remaining: 40,
  expenseDate: "2026-11-01",
  expenseLabel: "Sugarfish sushi dinner",
  ...over,
});

describe("claimStatus", () => {
  it("derives status from what came back", () => {
    expect(claimStatus(40, 0, "open")).toBe("outstanding");
    expect(claimStatus(40, 15, "open")).toBe("partial");
    expect(claimStatus(40, 40, "open")).toBe("resolved");
    expect(claimStatus(40, 39.999, "open")).toBe("resolved");
  });
  it("respects manual overrides", () => {
    expect(claimStatus(40, 0, "settled")).toBe("resolved");
    expect(claimStatus(40, 10, "forgiven")).toBe("forgiven");
  });
});

describe("splitEvenly", () => {
  it("never loses a cent", () => {
    const s = splitEvenly(100, 3);
    expect(s).toEqual([33.34, 33.33, 33.33]);
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10);
  });
  it("handles negative totals as absolute", () => {
    expect(splitEvenly(-10, 2)).toEqual([5, 5]);
  });
});

describe("scoreMatch", () => {
  it("scores name + exact amount + timing highly", () => {
    const r = scoreMatch(claim(), { id: 9, date: "2026-11-03", remaining: 40, text: "Venmo from Alex Chen sushi 🍣" });
    expect(r.score).toBeGreaterThanOrEqual(85);
    expect(r.reasons).toContain("exact amount");
  });
  it("recognizes aliases like a Venmo handle", () => {
    const r = scoreMatch(claim({ personName: "Alexander C" }), { id: 9, date: "2026-11-03", remaining: 40, text: "payment from @alex-chen-22" });
    expect(r.reasons.some((x) => x.startsWith("from"))).toBe(true);
  });
  it("rejects payments well before the expense", () => {
    expect(scoreMatch(claim(), { id: 9, date: "2026-10-01", remaining: 40, text: "Alex Chen" }).score).toBe(0);
  });
  it("is weak for a stranger with a different amount", () => {
    expect(scoreMatch(claim(), { id: 9, date: "2026-11-03", remaining: 12, text: "Venmo from Priya Shah" }).score).toBeLessThan(50);
  });
});

describe("suggestMatches", () => {
  it("does not let one payment pay back two claims twice", () => {
    const claims = [claim({ id: 1 }), claim({ id: 2, expenseDate: "2026-11-02" })];
    const s = suggestMatches(claims, [{ id: 7, date: "2026-11-04", remaining: 40, text: "Venmo from Alex Chen" }]);
    expect(s).toHaveLength(1);
    expect(s[0].amount).toBe(40);
  });
  it("splits one big payment across several claims", () => {
    const claims = [claim({ id: 1, remaining: 25 }), claim({ id: 2, remaining: 15, expenseDate: "2026-11-02" })];
    const s = suggestMatches(claims, [{ id: 7, date: "2026-11-04", remaining: 40, text: "Venmo from Alex Chen" }]);
    expect(s.map((x) => x.amount).sort()).toEqual([15, 25]);
  });
});
