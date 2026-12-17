import { describe, expect, it } from "vitest";
import { cleanMerchant, looksRaw, peerMemo, pickMerchant } from "../merchant";

describe("cleanMerchant", () => {
  it.each([
    ["TST*PIGYA", "Pigya"],
    ["TST* BLUE DOOR CAFE", "Blue Door Cafe"],
    ["TST*CORNER BISTRO - DOWNTWN", "Corner Bistro"],
    ["SQ *SUNNY BAKERY 0423 AUSTIN TX", "Sunny Bakery"],
    ["DD *DOORDASH NOODLEHUT DOORDASH.COM", "Noodlehut"],
    ["UEP*12 NOODLE HOUSE", "12 Noodle House"],
    ["FSP*HILLTOP WINERY", "Hilltop Winery"],
    ["CHECKCARD 0412 MAPLE DINER SPRINGFIELD IL 24001234567890", "Maple Diner Springfield"],
    ["PURCHASE 1123 AMAZON DIGITAL WWW.AMAZON.COWA 12345", "Amazon"],
    ["AMAZON MKTPL*2J4HA6DF3 Amzn.com/billWA", "Amazon"],
    ["GREEN GROCER #12", "Green Grocer"],
    ["JUNIPER TEA 131-27305592", "Juniper Tea"],
    ["ACME CORP DES:PAYROLL ID:XXXXX1234 INDN:DOE JANE CO ID:XXXXX5678 PPD", "Acme Corp"],
    ["Zelle payment from SAM LEE Conf# 0K59", "Zelle from Sam Lee"],
    ['Sam Lee "pizza 🍕 (on splitwise.com)"', "Sam Lee"],
    ["BANK ATM 08/01 #XXXXX6659 WITHDRWL MAIN AND 3RD", "ATM withdrawal"],
    ["BANK MOBILE 02/24 XXXXX88392 DEPOSIT *MOBILE", "Mobile deposit"],
    ["JOE'S PIZZA", "Joe's Pizza"],
    ["CORNER CAFE OF LA", "Corner Cafe of La"],
    ["UCLA STORE", "UCLA Store"],
    ["Blue Bottle Coffee", "Blue Bottle Coffee"],
  ])("%s → %s", (raw, want) => expect(cleanMerchant(raw)).toBe(want));
});

describe("pickMerchant", () => {
  it("keeps the bank's merchant when it's a real name", () => {
    expect(pickMerchant("TST*PIGYA 123", "Pigya Kitchen")).toBe("Pigya Kitchen");
  });
  it("ignores a bank merchant that is still raw text", () => {
    expect(pickMerchant("TST*PIGYA", "Tst*Pigya")).toBe("Pigya");
    expect(pickMerchant("CHECKCARD 1202 BUN SHOP AUSTIN TX", "Checkcard")).toBe("Bun Shop Austin");
  });
  it("flags raw text, not names", () => {
    expect(looksRaw("Tst*Pigya")).toBe(true);
    expect(looksRaw("Gelson's Markets")).toBe(false);
    expect(looksRaw("7-Eleven")).toBe(false);
  });
});

describe("peerMemo", () => {
  it.each([
    ['Sam Lee "pizza 🍕"', "pizza 🍕"],
    ['Sam Lee "For bills (on splitwise.com)"', "For bills"],
    ['Ana Ruiz "2 x partiful.com 🎟 for "Game Night" 🎉"', "Game Night"],
    ["Zelle payment from SAM LEE Conf# 123", null],
    ["BLUE DOOR CAFE", null],
  ])("%s → %s", (name, want) => expect(peerMemo(name)).toBe(want));
});

describe("pickMerchant middlemen", () => {
  it("prefers the restaurant over the delivery app the bank named", () => {
    expect(pickMerchant("DD *DOORDASH NOODLEHUT DOORDASH.COM", "DoorDash")).toBe("Noodlehut");
    expect(pickMerchant("EB *SPRING FAIR 2026", "Eventbrite")).toBe("Spring Fair");
  });
});
