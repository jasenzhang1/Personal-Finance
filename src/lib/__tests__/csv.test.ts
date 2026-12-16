import { describe, expect, it } from "vitest";
import { parseMoney, parseStatement } from "../csv";

describe("parseMoney", () => {
  it("handles the formats banks use", () => {
    expect(parseMoney("$1,234.56")).toBe(1234.56);
    expect(parseMoney("- $15.00")).toBe(-15);
    expect(parseMoney("+ $20.00")).toBe(20);
    expect(parseMoney("(42.10)")).toBe(-42.1);
    expect(parseMoney("-$3.50")).toBe(-3.5);
    expect(parseMoney("")).toBeNull();
  });
});

describe("parseStatement", () => {
  it("reads a Venmo statement with title rows above the header", () => {
    const csv = [
      "Account Statement - (@jz) ,,,,,,,,,",
      "Account Activity,,,,,,,,,",
      ",ID,Datetime,Type,Status,Note,From,To,Amount (total),Amount (tip),Funding Source,Destination",
      ',4012,2026-11-03T19:22:11,Payment,Complete,"sushi 🍣",Alex Chen,Jason Z,+ $40.00,,,Venmo balance',
      ",4013,2026-11-04T10:00:00,Payment,Complete,rent share,Jason Z,Jordan Lee,- $25.50,,Venmo balance,",
      ",4014,2026-11-05T10:00:00,Standard Transfer,Issued,,,,- $14.50,,,Bank",
      ",4015,2026-11-06T10:00:00,Payment,Pending,,Sam,Jason Z,+ $5.00,,,",
    ].join("\n");
    const r = parseStatement(csv);
    expect(r.format).toBe("venmo");
    expect(r.rows).toHaveLength(3);
    expect(r.rows[0]).toMatchObject({ date: "2026-11-03", amount: 40, name: "Venmo from Alex Chen", notes: "sushi 🍣", externalId: "venmo-4012" });
    expect(r.rows[1]).toMatchObject({ amount: -25.5, name: "Venmo to Jordan Lee" });
    expect(r.rows[2].name).toBe("Venmo transfer");
    expect(r.skipped).toBe(1);
  });

  it("reads a Bank of America style export", () => {
    const csv = 'Posted Date,Reference Number,Payee,Address,Amount\n11/03/2026,2469216,"TRADER JOE\'S #022","LOS ANGELES CA",-54.12\n11/05/2026,2469217,"PAYMENT - THANK YOU","",500.00\n';
    const r = parseStatement(csv);
    expect(r.format).toBe("generic");
    expect(r.rows).toMatchObject([
      { date: "2026-11-03", amount: -54.12, name: "TRADER JOE'S #022", externalId: "csv-2469216" },
      { date: "2026-11-05", amount: 500, name: "PAYMENT - THANK YOU", externalId: "csv-2469217" },
    ]);
    // Every column the statement had is kept, e.g. the address, for "What the bank says".
    expect(r.rows[0].raw).toMatchObject({ Address: "LOS ANGELES CA", "Reference Number": "2469216" });
    expect(r.rows[1].raw).not.toHaveProperty("Address"); // empty columns are dropped
  });

  it("reads debit/credit columns and can flip card exports", () => {
    const csv = "Date,Description,Debit,Credit\n2026-11-01,Coffee,4.50,\n2026-11-02,Refund,,10.00\n";
    expect(parseStatement(csv).rows.map((r) => r.amount)).toEqual([-4.5, 10]);
    const card = "Date,Description,Amount\n2026-11-01,Coffee,4.50\n";
    expect(parseStatement(card, { flipSign: true }).rows[0].amount).toBe(-4.5);
  });

  it("reads PayPal and skips its funding rows", () => {
    const csv = [
      '"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","Transaction ID"',
      '"11/02/2026","10:00:00","PST","Etsy","Express Checkout Payment","Completed","USD","-24.00","0.00","-24.00","AAA"',
      '"11/02/2026","10:00:00","PST","","Bank Deposit to PP Account","Completed","USD","24.00","0.00","24.00","BBB"',
    ].join("\n");
    const r = parseStatement(csv);
    expect(r.format).toBe("paypal");
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ amount: -24, name: "Etsy", externalId: "paypal-AAA" });
  });
});
