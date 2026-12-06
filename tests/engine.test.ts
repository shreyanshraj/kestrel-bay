// Engine rules on small hand-made fixtures (no database, no CSVs).
// Default fixture: one Canadian item (lead 14 days, safety 7, order cycle 21) selling a steady
// 10 cases a day, with no seasonal history, so its forecast is a flat 10 a day.

import { describe, expect, it } from "vitest";
import { addDays, type ISODate } from "@/lib/dates";
import { analyzeItem, buildContexts, projectItem, type ItemAnalysis } from "@/lib/engine/analyze";
import { backtest, isClose } from "@/lib/engine/accuracy";
import { baselineWeekly, seasonalFactors, weeklyRateSkippingStockouts } from "@/lib/engine/demand";
import { harborMove } from "@/lib/engine/harbor";
import { project } from "@/lib/engine/projection";
import { promiseCheck } from "@/lib/engine/promise";
import { returnsFor } from "@/lib/engine/returns";
import { judgeStatus, roundOrder } from "@/lib/engine/status";
import { manualOrderRetired } from "@/lib/engine/orders";
import { easter, lentWindow } from "@/lib/engine/seasons";
import type { EItem, ELot, EngineInput, EPo, ESale } from "@/lib/engine/types";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { diffWords } from "@/lib/views/extras";

const ASOF = "2026-11-16";
const CODE = "TEST-1";

function item(extra: Partial<EItem> = {}): EItem {
  return {
    code: CODE,
    displayName: "Test item",
    category: "Test",
    sellUom: "CS",
    lbPerCase: 10,
    vendorCode: "MNP",
    status: "active",
    isFresh: false,
    ...extra,
  };
}

let lotN = 0;
function lot(qty: number, extra: Partial<ELot> = {}): ELot {
  return {
    lotNo: `L${++lotN}`,
    itemCode: CODE,
    location: "NB",
    qty,
    expiryDate: "2029-01-01",
    unitCost: 10,
    bucket: "sellable",
    ...extra,
  };
}

/** One counted sale a day for the `days` days before `asOf`. */
function steadySales(perDay: number, days = 56, code = CODE, until: ISODate = ASOF): ESale[] {
  return Array.from({ length: days }, (_, i) => ({
    orderNo: `S-${code}-${until}-${i}`,
    itemCode: code,
    shipDate: addDays(until, -1 - i),
    qty: perDay,
    demandFlag: "counted" as const,
  }));
}

function openSale(qty: number, shipDate: ISODate): ESale {
  return { orderNo: `OPEN-${shipDate}-${qty}`, itemCode: CODE, shipDate, qty, demandFlag: "open" };
}

function po(openQty: number, extra: Partial<EPo> = {}): EPo {
  return {
    poNo: "PO-1",
    lineNo: 1,
    vendorCode: "MNP",
    itemCode: CODE,
    orderDate: "2026-11-10",
    vendorExpectedDate: "2026-11-30",
    openQty,
    status: "open",
    containerNo: null,
    ...extra,
  };
}

function input(over: Partial<EngineInput> = {}): EngineInput {
  return {
    asOf: ASOF,
    settings: structuredClone(DEFAULT_SETTINGS),
    items: [item()],
    lots: [lot(1000)],
    sales: steadySales(10),
    poLines: [],
    releasedLots: [],
    manualOrders: [],
    expectedOrders: [],
    followups: [],
    snoozes: [],
    ...over,
  };
}

const ctxOf = (inp: EngineInput, code = CODE) => buildContexts(inp).get(code)!;
const run = (over: Partial<EngineInput> = {}): ItemAnalysis => analyzeItem(ctxOf(input(over)));
const day = (a: ItemAnalysis, date: ISODate) => a.projection.days.find((d) => d.date === date)!;

describe("demand", () => {
  it("normal weekly sales are counted demand over the last 8 weeks, by ship date", () => {
    const sales: ESale[] = [
      ...steadySales(10),
      { orderNo: "X1", itemCode: CODE, shipDate: addDays(ASOF, -3), qty: 500, demandFlag: "transfer" },
      { orderNo: "X2", itemCode: CODE, shipDate: addDays(ASOF, -3), qty: -50, demandFlag: "credit" },
      { orderNo: "X3", itemCode: CODE, shipDate: addDays(ASOF, -57), qty: 999, demandFlag: "counted" },
      { orderNo: "X4", itemCode: CODE, shipDate: ASOF, qty: 999, demandFlag: "counted" },
    ];
    expect(baselineWeekly(sales, ASOF)).toBe(70);
  });

  it("skips stock-out weeks when working out a seasonal factor", () => {
    // Base: Nov 3–30, 2025 at 10 a day. Holidays (Dec 1–24, 2025): 20 a day, but out of stock Dec 15–21.
    const sales: ESale[] = [
      ...steadySales(10, 28, CODE, "2025-12-01"),
      ...steadySales(20, 24, CODE, "2025-12-25").filter((s) => s.shipDate < "2025-12-15" || s.shipDate > "2025-12-21"),
    ];
    const rate = weeklyRateSkippingStockouts(sales, "2025-12-01", "2025-12-24");
    expect(rate).toMatchObject({ weekly: 140, weeksSkipped: 1, weeksUsed: 3 });
    const f = seasonalFactors([{ code: CODE, category: "Test" }], new Map([[CODE, sales]]), ASOF).get(CODE)!;
    expect(f.holidays).toMatchObject({ factor: 2, source: "item", weeksSkipped: 1 });
    // Counting the stock-out week would have said ~1.4.
    expect(rate.rawWeekly / 70).toBeCloseTo(1.42, 1);
  });

  it("a slow item takes the mean of its category's item factors (not a ratio of totals)", () => {
    const base = (perDay: number, code: string) => steadySales(perDay, 28, code, "2025-12-01");
    const hol = (perDay: number, code: string) => steadySales(perDay, 24, code, "2025-12-25");
    const sales = new Map<string, ESale[]>([
      ["A", [...base(10, "A"), ...hol(20, "A")]], // 2.0, in cases
      ["C", [...base(1000, "C"), ...hol(1000, "C")]], // 1.0, in pounds: would swamp a ratio of totals
      ["SLOW", [...base(0.5, "SLOW"), ...hol(5, "SLOW")]], // 3.5 a week: too few for its own factor
    ]);
    const items = ["A", "C", "SLOW"].map((code) => ({ code, category: "Fish" }));
    const f = seasonalFactors(items, sales, ASOF);
    expect(f.get("A")!.holidays.factor).toBe(2);
    expect(f.get("C")!.holidays.factor).toBe(1);
    expect(f.get("SLOW")!.holidays).toMatchObject({ factor: 1.5, source: "category" });
  });

  it("clamps factors to 0.5–3.0 and uses 1 with no history at all", () => {
    const sales = [...steadySales(10, 28, CODE, "2025-12-01"), ...steadySales(100, 24, CODE, "2025-12-25")];
    const f = seasonalFactors([{ code: CODE, category: "Test" }], new Map([[CODE, sales]]), ASOF).get(CODE)!;
    expect(f.holidays.factor).toBe(3);
    expect(f.lent).toMatchObject({ factor: 1, source: "none" });
  });
});

describe("available stock", () => {
  it("free to sell = sellable on hand − promised; hold, damaged, past-line and expired don't count", () => {
    const a = run({
      lots: [
        lot(100),
        lot(-5, { lotNo: "ADJ-1", bucket: "adjustment", expiryDate: null }),
        lot(50, { bucket: "hold", location: "QA-HOLD" }),
        lot(7, { bucket: "damaged", location: "DAMAGED" }),
        lot(30, { bucket: "past_line" }),
        lot(20, { bucket: "expired" }),
      ],
      sales: [...steadySales(10), openSale(120, addDays(ASOF, 2))],
    });
    expect(a.stock).toMatchObject({ onHand: 95, committed: 120, available: -25, hold: 50, pastLine: 30, expired: 20, damaged: 7 });
  });

  it("counts a quality-hold lot only once Dana marks it released", () => {
    const held = lot(50, { lotNo: "HOLD-1", bucket: "hold", location: "QA-HOLD" });
    expect(run({ lots: [lot(100), held] }).stock.onHand).toBe(100);
    const released = run({ lots: [lot(100), held], releasedLots: ["HOLD-1"] });
    expect(released.stock.onHand).toBe(150);
    expect(released.projection.start).toBe(150);
  });
});

describe("projection", () => {
  it("adds an open PO on order date + lead time, not the supplier's date", () => {
    const a = run({ lots: [lot(1000)], poLines: [po(200)] }); // ordered Nov 10 + 14 days
    expect(day(a, "2026-11-24").arrived).toBe(200);
    expect(day(a, "2026-11-30").arrived).toBe(0);
    expect(a.projection.nextArrival).toEqual({ date: "2026-11-24", qty: 200 });
  });

  it("doesn't count a late PO, even 'still coming', until Dana gives it a date", () => {
    const late = po(200, { vendorExpectedDate: "2026-11-01" });
    expect(run({ poLines: [late] }).projection.nextArrival).toBeNull();
    const stillComing = { poNo: "PO-1", status: "still_coming" as const, etaOverride: null };
    expect(run({ poLines: [late], followups: [stillComing] }).projection.nextArrival).toBeNull();
    const dated = { ...stillComing, etaOverride: "2026-12-05" };
    expect(run({ poLines: [late], followups: [dated] }).projection.nextArrival).toEqual({ date: "2026-12-05", qty: 200 });
    const cancelled = { poNo: "PO-1", status: "cancelled" as const, etaOverride: "2026-12-05" };
    expect(run({ poLines: [po(200)], followups: [cancelled] }).projection.nextArrival).toBeNull();
  });

  it("adds an order Dana placed by phone on her date, unless she cleared it", () => {
    const m = { id: 1, itemCode: CODE, qty: 80, eta: "2026-12-01", clearedAt: null, placedOn: ASOF };
    expect(day(run({ manualOrders: [m] }), "2026-12-01").arrived).toBe(80);
    expect(day(run({ manualOrders: [{ ...m, clearedAt: new Date() }] }), "2026-12-01").arrived).toBe(0);
  });

  it("takes an expected big order out on its needed-by date", () => {
    const a = run({ expectedOrders: [{ id: 1, itemCode: CODE, qty: 300, neededBy: "2026-11-25", customer: "Hotel" }] });
    expect(day(a, "2026-11-25").booked).toBe(300);
  });

  it("a week's demand is the larger of forecast and promised orders, not the sum", () => {
    const week = (a: ItemAnalysis) => a.projection.days.slice(0, 7).reduce((s, d) => s + d.demand, 0);
    expect(week(run())).toBeCloseTo(70); // forecast only
    const small = run({ sales: [...steadySales(10), openSale(30, "2026-11-18")] });
    expect(week(small)).toBeCloseTo(70); // 30 promised is part of the 70
    expect(day(small, "2026-11-18").booked).toBe(30);
    const big = run({ sales: [...steadySales(10), openSale(100, "2026-11-18")] });
    expect(week(big)).toBeCloseTo(100); // promised beats forecast
  });

  it("past-due promised orders leave today", () => {
    const a = run({ sales: [...steadySales(10), openSale(40, "2026-11-10")] });
    expect(a.projection.days[0].booked).toBe(40);
  });

  it("never goes below 0: forecast sales are lost, promised ones become a shortfall", () => {
    const a = run({ lots: [lot(20)], sales: [...steadySales(10), openSale(30, ASOF)] });
    expect(a.projection.days[0]).toMatchObject({ stock: 0, booked: 30, sold: 20 });
    expect(a.projection.bookedShortfall).toBe(10);
    expect(a.projection.lostSales).toBeGreaterThan(0);
    expect(a.projection.runOut).toBe(ASOF);
    expect(a.projection.days.every((d) => d.stock >= 0)).toBe(true);
  });

  it("lots leave on their six-month line date, oldest sold first", () => {
    // Expires 2027-06-01, so the line is 2026-12-01.
    const a = run({ lots: [lot(1000, { expiryDate: "2027-06-01" }), lot(500)] });
    const before = day(a, "2026-11-30").stock;
    const on = day(a, "2026-12-01");
    expect(on.crossedLine).toBe(1000 - 15 * 10); // 15 days sold from the oldest lot first
    expect(on.stock).toBe(before - on.crossedLine - 10);
  });

  it("is a pure function of its input", () => {
    const pool = [{ ref: "A", src: 0, qty: 50, expiryDate: null, lineDate: null }];
    project({ asOf: ASOF, pool, arrivals: [], booked: [], forecast: () => 10 });
    expect(pool[0].qty).toBe(50);
  });
});

describe("status", () => {
  it("short: runs out before a new order could arrive; also Order today", () => {
    const a = run({ lots: [lot(50)] }); // out in 5 days, earliest arrival in 14
    expect(a.status.short).toBe(true);
    expect(a.primary).toBe("short");
    expect(a.order).toBe("now");
    expect(a.status.suggestedQty).toBeGreaterThan(0);
  });

  it("covered only by a late shipment: short without it, fine with it; 'still coming' alone doesn't count it", () => {
    const late = po(500, { vendorExpectedDate: "2026-11-01" });
    const a = run({ lots: [lot(50)], poLines: [late] });
    expect(a.status).toMatchObject({ short: false, lateCovered: true, callSupplier: true });
    expect(a.primary).toBe("late_covered");
    expect(a.latePos.map((p) => [p.poNo, p.openQty])).toEqual([["PO-1", 500]]);

    const still = run({ lots: [lot(50)], poLines: [late], followups: [{ poNo: "PO-1", status: "still_coming", etaOverride: null }] });
    expect(still.primary).toBe("late_covered");

    const dated = run({ lots: [lot(50)], poLines: [late], followups: [{ poNo: "PO-1", status: "still_coming", etaOverride: ASOF }] });
    expect(dated.status).toMatchObject({ short: false, lateCovered: false, callSupplier: false });
  });

  it("a late PO that wouldn't rescue the item leaves it Short", () => {
    const a = run({ lots: [lot(50)], poLines: [po(5, { vendorExpectedDate: "2026-11-01" })] });
    expect(a.primary).toBe("short");
    expect(a.status.callSupplier).toBe(true);
  });

  it("Order today / Order soon / Covered from when stock drops below safety after the earliest arrival", () => {
    // 10 a day, safety 7 days = 70, lead 14.
    expect(run({ lots: [lot(200)] }).order).toBe("now");
    const soon = run({ lots: [lot(310)] }); // below 70 on day 24 → order by day 10
    expect([soon.primary, soon.status.orderByDate]).toEqual(["soon", addDays(ASOF, 10)]);
    const ok = run({ lots: [lot(410)] }); // order by day 20
    expect([ok.primary, ok.status.orderByDate, ok.status.suggestedQty]).toEqual(["ok", addDays(ASOF, 20), null]);
  });

  it("suggests one order cycle plus safety stock of demand (Bien Xanh ≈ 8 weeks + 2)", () => {
    const mnp = run({ lots: [lot(200)] }); // arrives day 14 with 60 left
    expect(mnp.status.suggestedQty).toBe(28 * 10 - 60);
    const bxe = run({ items: [item({ vendorCode: "BXE" })], lots: [lot(100)] });
    expect(bxe.status).toMatchObject({ order: "now", suggestedQty: (56 + 14) * 10, arrivalIfOrdered: addDays(ASOF, 84) });
  });

  it("adds promised orders that couldn't be filled to the suggestion", () => {
    const a = run({ lots: [lot(20)], sales: [...steadySales(10), openSale(30, ASOF)] });
    expect(a.status.suggestedQty).toBe(28 * 10 + 10);
  });

  it("doesn't add a promised order due after the order lands: the forecast already covers it", () => {
    // Runs out on day 5; a 30-case order due on day 20 can't be filled in the projection,
    // but day 20 is inside the 28 days the new order covers (days 14–41).
    const a = run({ lots: [lot(50)], sales: [...steadySales(10), openSale(30, addDays(ASOF, 20))] });
    expect(a.projection.bookedShortfall).toBe(30);
    expect(a.status.suggestedQty).toBe(28 * 10);
  });

  it("rounds up to whole cases or 100 lb, never negative", () => {
    expect(roundOrder(12.1, "CS")).toBe(13);
    expect(roundOrder(12, "CS")).toBe(12);
    expect(roundOrder(1201, "LB")).toBe(1300);
    expect(roundOrder(-40, "CS")).toBe(0);
  });

  it("never shows Order today / soon with 0: treats it as covered", () => {
    const ctx = ctxOf(input({ lots: [lot(200)] }));
    const p = projectItem(ctx);
    // Fake: stock dips below safety on the earliest arrival day, but plenty is on hand the day before.
    const days = p.days.map((d, i) => ({ ...d, stock: i === 13 ? 10_000 : i === 14 ? 0 : d.stock }));
    const s = judgeStatus({
      asOf: ASOF,
      uom: "CS",
      baselineWeekly: 70,
      pastLineQty: 0,
      forecast: ctx.forecast,
      leadDays: 14,
      cycleDays: 21,
      safetyDays: 7,
      projection: { ...p, days, bookedShortfall: 0 },
      bestCase: null,
      hasUnresolvedLate: false,
    });
    expect(s.orderByDate).toBe(ASOF);
    expect(s).toMatchObject({ order: "ok", suggestedQty: null });
  });

  it("sell old stock first: only at ≥ 2 weeks of demand, and only when that stock really lasts", () => {
    const little = run({ lots: [lot(50), lot(130, { bucket: "past_line" })] }); // 130 < 140
    expect(little.primary).toBe("short");
    // 2 weeks of old stock, but it doesn't last until a new order is due: order it, don't show purple.
    const notEnough = run({ lots: [lot(50), lot(140, { bucket: "past_line" })] });
    expect(notEnough.countsOldStock).toBe(true);
    expect(notEnough.primary).not.toBe("older_stock");
    expect(notEnough.order).not.toBeNull();
    // Plenty of old stock: sell it first, nothing to order yet.
    const lots = run({ lots: [lot(50), lot(2000, { bucket: "past_line" })] });
    expect(lots.primary).toBe("older_stock");
    expect(lots.status).toMatchObject({ short: false, order: null, suggestedQty: null });
    expect(lots.order).toBeNull();
  });

  it("an item with no recent sales is never on the order list", () => {
    const a = run({ sales: [], lots: [lot(10)] });
    expect(a.primary).toBe("no_demand");
    expect(a.order).toBeNull();
  });

  it("a stopped item is never on the order list", () => {
    expect(run({ items: [item({ status: "discontinued" })], lots: [lot(10)] }).primary).toBe("stopped");
  });

  it("handled once Dana has told the app she ordered it, but never hides Short; snoozes are reported", () => {
    const m = { id: 1, itemCode: CODE, qty: null, eta: "2026-11-30", clearedAt: null, placedOn: ASOF };
    const a = run({ lots: [lot(50)], manualOrders: [m], snoozes: [{ itemCode: CODE, until: "2026-11-23" }] });
    // No amount, so nothing is counted as coming: it still runs out first, and says so.
    expect(a.primary).toBe("short");
    expect(a.status.short).toBe(true);
    // With enough coming in time, it's handled.
    expect(run({ lots: [lot(500)], manualOrders: [{ ...m, qty: 2000 }] }).primary).toBe("handled");
    expect(a.snoozedUntil).toBe("2026-11-23");
    expect(run({ snoozes: [{ itemCode: CODE, until: ASOF }] }).snoozedUntil).toBeNull();
  });

  it("flags an open PO line that couldn't be converted, and doesn't count it", () => {
    const a = run({ poLines: [po(0, { openQty: null })] });
    expect(a.unconvertedOpenPos.map((p) => p.poNo)).toEqual(["PO-1"]);
    expect(a.projection.nextArrival).toBeNull();
  });
});

describe("stuck stock", () => {
  it("expired, past-line and leftover-at-the-line stock is at risk; the rest sells first", () => {
    const a = run({
      lots: [
        lot(100, { lotNo: "SOON", expiryDate: "2027-05-21", unitCost: 2 }), // line Nov 21: 5 days × 10 sold, 50 left
        lot(200, { lotNo: "FAR" }),
        lot(30, { lotNo: "OLD", bucket: "past_line", expiryDate: "2027-01-01", unitCost: 3 }),
        lot(20, { lotNo: "GONE", bucket: "expired", expiryDate: "2026-10-01", unitCost: 4 }),
        lot(5, { lotNo: "HOLD", bucket: "hold", location: "QA-HOLD" }),
      ],
    });
    const risk = Object.fromEntries(a.stuck.lots.map((l) => [l.lotNo, [l.atRisk, l.reason]]));
    expect(risk).toEqual({ SOON: [50, "getting_old"], FAR: [0, null], OLD: [30, "too_old"], GONE: [20, "expired"] });
    expect(a.stuck.byReason).toEqual({
      getting_old: { qty: 50, value: 100 },
      too_old: { qty: 30, value: 90 },
      expired: { qty: 20, value: 80 },
    });
    expect(a.stuck.atRiskValue).toBe(270);
  });

  it("an item with no sales in 8 weeks: everything is at risk, 'Not selling'", () => {
    const a = run({ sales: [], lots: [lot(60, { unitCost: 5 })] });
    expect(a.stuck).toMatchObject({ notSelling: true, atRiskQty: 60, atRiskValue: 300, weeksOfCover: null });
  });

  it("a dead item is a write-off", () => {
    const a = run({ items: [item({ status: "dead" })], sales: [], lots: [lot(12, { bucket: "dead", location: "HCS" })] });
    expect(a.stuck.byReason).toEqual({ write_off: { qty: 12, value: 120 } });
  });

  it("weeks of cover and Harbor pallets", () => {
    const a = run({ lots: [lot(130, { location: "HCS" }), lot(80)] });
    expect(a.stuck.weeksOfCover).toBeCloseTo(210 / 70);
    expect(a.stuck.harbor).toEqual({ qty: 130, pallets: 3, rent: null });
    const s = input({ lots: [lot(130, { location: "HCS" })] });
    s.settings.harbor_rate_per_pallet = 25;
    expect(analyzeItem(ctxOf(s)).stuck.harbor.rent).toBe(75);
  });
});

describe("returns", () => {
  it("percent of what sold that came back, flagged over the threshold", () => {
    const sales: ESale[] = [
      ...steadySales(10, 10), // 100 sold
      { orderNo: "CM-1", itemCode: CODE, shipDate: "2026-11-01", qty: -5, demandFlag: "credit" },
    ];
    expect(returnsFor(sales, ASOF, 3)).toEqual({ returned: 5, sold: 100, pct: 5, high: true });
    expect(returnsFor(sales, ASOF, 5).high).toBe(false);
    expect(returnsFor(steadySales(10, 10), ASOF, 3)).toMatchObject({ returned: 0, pct: 0, high: false });
  });

  it("credits never reduce demand or add stock", () => {
    const credit: ESale = { orderNo: "CM-1", itemCode: CODE, shipDate: "2026-11-10", qty: -50, demandFlag: "credit" };
    const without = run();
    const withCredit = run({ sales: [...steadySales(10), credit] });
    expect(withCredit.baselineWeekly).toBe(without.baselineWeekly);
    expect(withCredit.stock.onHand).toBe(without.stock.onHand);
  });
});

describe("promise check", () => {
  it("yes when the quantity is free until a new order could land", () => {
    const ctx = ctxOf(input({ lots: [lot(300)] }));
    // Free on Nov 20 = lowest stock from Nov 20 to Dec 4 = 300 − 19 × 10 = 110.
    const r = promiseCheck(ctx, 50, "2026-11-20");
    expect(r).toMatchObject({ answer: "yes", free: 110 });
    expect(r.message).toBe("Yes. You can promise 50 cases for Nov 20; about 110 cases are free then. Pricing isn't included.");
  });

  it("partly, with the date the full quantity would be free", () => {
    const ctx = ctxOf(input({ lots: [lot(300)], poLines: [po(1000)] })); // 1,000 land Nov 24
    // Lowest point before the PO lands is Nov 23: 300 − 8 × 10 = 220.
    expect(promiseCheck(ctx, 200, "2026-11-17")).toMatchObject({ answer: "yes", free: 220 });
    const r = promiseCheck(ctx, 250, "2026-11-17");
    expect(r).toMatchObject({ answer: "partly", free: 220, fullQtyDate: "2026-11-24" });
    expect(r.message).toBe(
      "Partly. About 220 cases are free for Nov 17. The full 250 cases would be free from Nov 24. Pricing isn't included.",
    );
  });

  it("no, with when an order placed today would arrive, and the late-shipment flag", () => {
    const ctx = ctxOf(input({ lots: [lot(10)], poLines: [po(500, { vendorExpectedDate: "2026-11-01" })] }));
    const r = promiseCheck(ctx, 20, "2026-11-20");
    expect(r).toMatchObject({ answer: "no", free: 0, newOrderArrives: "2026-11-30", fullQtyDate: null });
    expect(r.message).toBe(
      "No. Nothing is free for Nov 20. A new order placed today would arrive about Nov 30. " +
        "A shipment of 500 cases is late, with no date from the supplier. Pricing isn't included.",
    );
  });

  it("only checks dates from today to 105 days out", () => {
    const ctx = ctxOf(input());
    expect(() => promiseCheck(ctx, 10, "2026-11-15")).toThrow(RangeError);
    expect(() => promiseCheck(ctx, 10, addDays(ASOF, 106))).toThrow(RangeError);
    expect(() => promiseCheck(ctx, 0, ASOF)).toThrow(RangeError);
    expect(promiseCheck(ctx, 10, addDays(ASOF, 105)).answer).toBeDefined();
  });
});

describe("snooze dates", () => {
  it("next Monday is always 1–7 days ahead", async () => {
    const { snoozeOptions } = await import("@/lib/views/rows");
    expect(snoozeOptions("2026-11-16").nextMonday).toBe("2026-11-23"); // a Monday → the one after
    expect(snoozeOptions("2026-11-18").nextMonday).toBe("2026-11-23"); // Wednesday
    expect(snoozeOptions("2026-11-22").nextMonday).toBe("2026-11-23"); // Sunday
  });
});

describe("move from Harbor", () => {
  // `near` cases in New Bedford, `harbor` at Harbor, selling 10 a day (140 in 2 weeks, 280 in 4).
  const move = (near: number, harbor: number, over: Partial<EngineInput> = {}, asOf: ISODate = ASOF) =>
    harborMove(run({ lots: [lot(near), lot(harbor, { location: "HCS" })], ...over }), asOf, 60);

  it("move now when customers have ordered more than New Bedford and Providence hold", () => {
    expect(move(50, 200, { sales: [...steadySales(10), openSale(100, "2026-11-18")] })).toMatchObject({ when: "now", near: 50, committed: 100 });
  });

  it("this week when the stock nearby covers less than 2 weeks (Providence counts as nearby)", () => {
    expect(move(100, 200)?.when).toBe("this_week");
    const a = run({ lots: [lot(60), lot(60, { location: "PVD" }), lot(200, { location: "HCS" })] });
    expect(harborMove(a, ASOF, 60)).toMatchObject({ when: "this_week", near: 120 });
  });

  it("by a date when it covers less than 4 weeks and a season starts within 4 weeks", () => {
    // The holidays start Dec 1. 200 cases at 10 a day last until Dec 5.
    expect(move(200, 300)).toMatchObject({ when: "by_date", season: "holidays", byDate: "2026-12-05" });
    // Same stock, no season coming: nothing to do.
    expect(move(200, 300, {}, "2026-06-01")).toBeNull();
  });

  it("when there's room for a part pallet, and not otherwise", () => {
    expect(move(1000, 30)).toMatchObject({ when: "room", pallets: 1 });
    expect(move(1000, 200)).toBeNull();
  });

  it("leaves out stuck stock: it should be sold, not moved", () => {
    // The Harbor lot hits its six-month line Dec 3, with 130 cases still unsold.
    const a = run({ lots: [lot(100), lot(300, { location: "HCS", expiryDate: "2027-06-03" })] });
    expect(a.stuck.atRiskQty).toBeGreaterThan(0);
    expect(harborMove(a, ASOF, 60)).toBeNull();
  });
});

describe("accuracy backtest", () => {
  const from = addDays(ASOF, -28);

  it("forecasts from the 8 weeks before Oct 19 and compares with Oct 19 – Nov 15", () => {
    const b = backtest(
      [item(), item({ code: "B" }), item({ code: "FRESH", isFresh: true }), item({ code: "NONE" })],
      [
        ...steadySales(10, 56, CODE, from),
        ...steadySales(12, 28, CODE, ASOF),
        { orderNo: "T1", itemCode: CODE, shipDate: addDays(ASOF, -5), qty: 500, demandFlag: "transfer" },
        ...steadySales(10, 56, "B", from),
        ...steadySales(8, 28, "B", ASOF),
        ...steadySales(10, 84, "FRESH", ASOF),
        ...steadySales(10, 56, "NONE", from),
      ],
      ASOF,
    );
    expect(b).toMatchObject({ from: "2026-10-19", baseline: ["2026-08-24", "2026-10-18"], test: ["2026-10-19", "2026-11-15"] });
    // B: expected 70, sold 56 → 25% high. TEST: expected 70, sold 84 (the transfer doesn't count) → 16.7% low.
    // Fresh items and items that sold nothing in the test weeks are left out.
    expect(b.rows.map((r) => [r.code, r.expectedWeekly, r.soldWeekly])).toEqual([
      ["B", 70, 56],
      [CODE, 70, 84],
    ]);
    expect(b.rows[0].diff).toBeCloseTo(0.25);
    expect(b.rows[1].diff).toBeCloseTo(-1 / 6);
    expect(b.meanAbsDiff).toBeCloseTo((0.25 + 1 / 6) / 2);
  });

  it("calls within ±10% close, and words the difference", () => {
    expect([isClose(0.1), isClose(-0.1), isClose(0.11), isClose(-0.2)]).toEqual([true, true, false, false]);
    expect(diffWords(0.04)).toBe("forecast was 4% high");
    expect(diffWords(-0.09)).toBe("forecast was 9% low");
  });
});

describe("phone orders retire, and Lent moves with Easter", () => {
  it("a phone order stops counting once it has arrived or a matching order is in BlueTide", () => {
    const m = { itemCode: CODE, eta: "2026-12-01", placedOn: "2026-11-16" };
    expect(manualOrderRetired(m, [], "2026-11-16")).toBeNull();
    expect(manualOrderRetired(m, [], "2026-12-01")).toBe("in_stock");
    expect(manualOrderRetired(m, [{ itemCode: CODE, orderDate: "2026-11-17", status: "open" }], "2026-11-20")).toBe("in_bluetide");
    // An older order, another item, or a cancelled one doesn't count.
    expect(manualOrderRetired(m, [{ itemCode: CODE, orderDate: "2026-11-01", status: "open" }], "2026-11-20")).toBeNull();
    expect(manualOrderRetired(m, [{ itemCode: "OTHER", orderDate: "2026-11-17", status: "open" }], "2026-11-20")).toBeNull();
    expect(manualOrderRetired(m, [{ itemCode: CODE, orderDate: "2026-11-17", status: "cancelled" }], "2026-11-20")).toBeNull();
  });

  it("works out Easter and Lent for any year", () => {
    expect(easter(2026)).toBe("2026-04-05");
    expect(easter(2027)).toBe("2027-03-28");
    expect(easter(2035)).toBe("2035-03-25");
    expect(lentWindow(2027)).toEqual(["2027-02-10", "2027-03-27"]); // Ash Wednesday to Holy Saturday
  });
});
