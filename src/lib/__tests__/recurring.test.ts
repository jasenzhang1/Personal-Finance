import { describe, expect, it } from "vitest";
import { detectRecurring, type TxnLite } from "../recurring";

const monthly = (merchant: string, amounts: number[], start = "2026-05-18"): TxnLite[] =>
  amounts.map((a, i) => {
    const d = new Date(start + "T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + i);
    return { merchant, amount: -a, date: d.toISOString().slice(0, 10) };
  });

describe("detectRecurring", () => {
  it("finds a monthly subscription and predicts the next date", () => {
    const r = detectRecurring(monthly("Spotify", [11.99, 11.99, 11.99, 11.99]), "2026-09-01");
    expect(r).toHaveLength(1);
    expect(r[0].frequency).toBe("monthly");
    expect(r[0].nextDate).toBe("2026-09-18");
  });
  it("flags a price increase on a steady bill", () => {
    const r = detectRecurring(monthly("Netflix", [15.49, 15.49, 15.49, 17.99, 17.99]), "2026-10-01");
    expect(r[0].priceChanged).toBe(true);
    expect(r[0].previousAmount).toBe(15.49);
  });
  it("does not flag a variable utility bill as a price change", () => {
    const r = detectRecurring(monthly("LADWP", [61.2, 74.5, 58.9, 80.1, 66.4]), "2026-10-01");
    expect(r[0].priceChanged).toBe(false);
  });
  it("ignores irregular shopping", () => {
    const txns: TxnLite[] = ["2026-05-02", "2026-05-09", "2026-06-20", "2026-06-22", "2026-08-01"].map((date, i) => ({
      merchant: "Target",
      date,
      amount: -(20 + i * 17),
    }));
    expect(detectRecurring(txns, "2026-08-10")).toHaveLength(0);
  });
  it("drops subscriptions that stopped", () => {
    expect(detectRecurring(monthly("Hulu", [7.99, 7.99, 7.99], "2026-01-05"), "2026-09-01")).toHaveLength(0);
  });
});
