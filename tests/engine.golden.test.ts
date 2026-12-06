// The engine on the real exports, against the build spec's expected results (section 9).
// Skips when data/ is absent (the CSVs aren't in git).

import { describe, expect, it } from "vitest";
import { analyze, buildContexts, byUrgency, type ItemAnalysis } from "@/lib/engine/analyze";
import { baselineWeekly, demandBetween } from "@/lib/engine/demand";
import { promiseCheck } from "@/lib/engine/promise";
import { ASOF, cleanData, hasData, realInput } from "./helpers/realData";

describe.skipIf(!hasData)("engine on the real exports", () => {
  const all: ItemAnalysis[] = hasData ? analyze(realInput()).sort(byUrgency) : [];
  const get = (code: string) => all.find((a) => a.code === code)!;
  const codes = (pred: (a: ItemAnalysis) => boolean) => all.filter(pred).map((a) => a.code).sort();

  it("leaves fresh fish out entirely", () => {
    expect(all.some((a) => a.code.startsWith("FR-"))).toBe(false);
  });

  it("Short: SHR-1620 and LOB-T56", () => {
    expect(codes((a) => a.primary === "short")).toEqual(["LOB-T56", "SHR-1620"]);
  });

  it("SHR-1620 runs out about Dec 26; the 600-case order lands Jan 25; Short only, never 'Order today: 0'", () => {
    const a = get("SHR-1620");
    expect(a.projection.runOut! >= "2026-12-22" && a.projection.runOut! <= "2026-12-30").toBe(true);
    expect(a.projection.nextArrival).toEqual({ date: "2027-01-25", qty: 600 });
    expect(a.order).toBeNull();
    expect(a.status.orderByDate! > "2026-11-30").toBe(true); // about Dec 22: not within two weeks
  });

  it("LOB-T56 runs out about Dec 2 and also needs ordering today (lands Dec 7)", () => {
    const a = get("LOB-T56");
    expect(a.projection.runOut! >= "2026-11-30" && a.projection.runOut! <= "2026-12-04").toBe(true);
    expect(a.order).toBe("now");
    expect(a.status.arrivalIfOrdered).toBe("2026-12-07");
    expect(a.status.suggestedQty).toBeGreaterThan(0);
  });

  it("Covered only by a late shipment: SHR-2125, by PO-260394's 800 cases (Call supplier)", () => {
    expect(codes((a) => a.primary === "late_covered")).toEqual(["SHR-2125"]);
    const a = get("SHR-2125");
    expect(a.projection.runOut! >= "2026-11-28" && a.projection.runOut! <= "2026-12-04").toBe(true);
    expect(a.latePos.map((p) => [p.poNo, p.openQty])).toEqual([["PO-260394", 800]]);
    expect(a.status.callSupplier).toBe(true);
  });

  it("Order today: LOB-T56 and LOB-MEAT", () => {
    expect(codes((a) => a.order === "now")).toEqual(["LOB-MEAT", "LOB-T56"]);
    expect(get("SHR-2125").order).toBeNull(); // "Call supplier" instead
  });

  it("Order soon: CRAB-SNW5, HAD-FIL, POL-FIL, SAL-CHO6, SAL-SIDE-SK, SHR-1215, CAL-RING (Call supplier)", () => {
    expect(codes((a) => a.primary === "soon")).toEqual(
      ["CAL-RING", "CRAB-SNW5", "HAD-FIL", "POL-FIL", "SAL-CHO6", "SAL-SIDE-SK", "SHR-1215"].sort(),
    );
    expect(get("CAL-RING").status.callSupplier).toBe(true);
    expect(get("SAL-SIDE-SK").status.suggestedQty! % 100).toBe(0); // pounds, in 100s
  });

  it("no Order today / soon row ever suggests 0", () => {
    for (const a of all.filter((x) => x.order)) expect(a.status.suggestedQty, a.code).toBeGreaterThan(0);
  });

  it("Selling older stock: SAL-POR6 and SAL-POR8, with no suggestion", () => {
    expect(codes((a) => a.primary === "older_stock")).toEqual(["SAL-POR6", "SAL-POR8"]);
    for (const c of ["SAL-POR6", "SAL-POR8"]) expect(get(c).status.suggestedQty).toBeNull();
  });

  it("Covered: COD-FIL, POL-BLK, PAN-0709, SCL-U10 (PO lands Nov 26), PAN-0507 (PO lands Dec 28)", () => {
    for (const c of ["COD-FIL", "POL-BLK", "PAN-0709", "SCL-U10", "PAN-0507"]) expect(get(c).primary, c).toBe("ok");
    expect(get("SCL-U10").projection.nextArrival).toEqual({ date: "2026-11-26", qty: 150 });
    expect(get("PAN-0507").projection.nextArrival).toEqual({ date: "2026-12-28", qty: 600 });
  });

  it("not on the order list: PAN-1012, SHR-6170, TIL-FIL; the last two show as Not selling", () => {
    for (const c of ["PAN-1012", "SHR-6170", "TIL-FIL"]) {
      expect(get(c).order, c).toBeNull();
      expect(["stopped", "no_demand"]).toContain(get(c).primary);
      expect(get(c).baselineWeekly).toBe(0);
    }
    expect(get("SHR-6170").stuck).toMatchObject({ notSelling: true, atRiskQty: 60 });
    expect(get("TIL-FIL").stuck).toMatchObject({ notSelling: true, atRiskQty: 140 });
  });

  it("available for new orders: SAL-POR6 nothing; SAL-POR8 320, and it sells the old stock first", () => {
    expect(get("SAL-POR6").stock.onHand).toBe(0);
    const p8 = get("SAL-POR8");
    expect(p8.stock).toMatchObject({ onHand: 320, pastLine: 380, expired: 60 });
    // Its old stock covers it, so the dates count that stock until it expires instead of dropping it at the 6-month line.
    expect(p8.countsOldStock).toBe(true);
    const nov30 = p8.projection.days.find((d) => d.date === "2026-11-30")!;
    expect(nov30.stock).toBeGreaterThan(0);
  });

  it("stuck: SAL-POR6 all 1,350 cases ≈ $81,232 too old; SAL-POR8 past-line, expired and leftover", () => {
    expect(get("SAL-POR6").stuck).toMatchObject({ atRiskQty: 1350, atRiskValue: 81232.5 });
    expect(get("SAL-POR6").stuck.harbor).toMatchObject({ qty: 1050, pallets: 18 });
    const r8 = get("SAL-POR8").stuck.byReason;
    expect(r8.too_old?.qty).toBe(380);
    expect(r8.expired?.qty).toBe(60);
    expect(r8.getting_old!.qty).toBeGreaterThan(250); // most of the 320 at New Bedford won't sell by Nov 30
    expect(get("SHR-4150").stuck.byReason.expired?.qty).toBe(18);
    for (const zz of all.filter((a) => a.code.startsWith("ZZ-") && a.stuck.atRiskQty > 0)) {
      expect(Object.keys(zz.stuck.byReason)).toEqual(["write_off"]);
    }
  });

  it("seasonal factors: SHR-1620 holidays ≈ 1.6 (stock-out weeks skipped), HAD-FIL Lent ≈ 2.0", () => {
    const shr = get("SHR-1620").factors.holidays;
    expect(shr.source).toBe("item");
    expect(shr.weeksSkipped).toBeGreaterThan(0);
    expect(Math.abs(shr.factor - 1.6)).toBeLessThan(0.1);
    expect(Math.abs(get("HAD-FIL").factors.lent.factor - 2.0)).toBeLessThan(0.1);
  });

  it("returns: SHR-6170 14.3%, TIL-FIL 11.3%, PAN-1012 11.3%; no active item flagged (highest LOB-MEAT 0.6%)", () => {
    const pct = (c: string) => Math.round(get(c).returns.pct! * 10) / 10;
    expect([pct("SHR-6170"), pct("TIL-FIL"), pct("PAN-1012")]).toEqual([14.3, 11.3, 11.3]);
    expect(get("SHR-6170").returns).toMatchObject({ returned: 29, sold: 203, high: true });
    expect(codes((a) => a.returns.high)).toEqual(["PAN-1012", "SHR-6170", "TIL-FIL"]);
    const active = all.filter((a) => a.item.status === "active" && a.returns.pct !== null);
    const top = active.reduce((m, a) => (a.returns.pct! > m.returns.pct! ? a : m));
    expect([top.code, Math.round(top.returns.pct! * 10) / 10]).toEqual(["LOB-MEAT", 0.6]);
  });

  it("backtest baselines (as of Oct 19, by ship date) match the spec within 0.1 a week", () => {
    const expected: Record<string, [number, number]> = {
      "SHR-1620": [54.9, 57.2],
      "SHR-2125": [39.0, 42.0],
      "CRAB-SNW5": [42.6, 37.5],
      "LOB-T56": [33.0, 32.5],
      "HAD-FIL": [39.0, 39.8],
      "SCL-U10": [33.2, 30.8],
      "COD-FIL": [30.8, 25.8],
      "POL-BLK": [902.3, 890.5],
      "PAN-0709": [30.5, 26.0],
    };
    const sales = cleanData().salesLines;
    for (const [code, [exp, sold]] of Object.entries(expected)) {
      const s = sales.filter((l) => l.itemCode === code);
      expect(Math.abs(baselineWeekly(s, "2026-10-19") - exp), code).toBeLessThanOrEqual(0.11);
      expect(Math.abs(demandBetween(s, "2026-10-19", "2026-11-15") / 4 - sold), code).toBeLessThanOrEqual(0.11);
    }
  });

  it("releasing HAD-FIL's 300-case quality hold pushes its order date back", () => {
    const before = get("HAD-FIL");
    const after = analyze(realInput({ releasedLots: ["L261102-01"] })).find((a) => a.code === "HAD-FIL")!;
    expect(after.stock.onHand).toBe(before.stock.onHand + 300);
    expect(after.status.orderByDate! > before.status.orderByDate!).toBe(true);
  });

  it("promise check on SHR-2125: nothing free, the late PO is mentioned", () => {
    const ctx = buildContexts(realInput()).get("SHR-2125")!;
    const r = promiseCheck(ctx, 20, "2026-11-20");
    expect(r.answer).toBe("no");
    expect(r.newOrderArrives).toBe("2027-02-08");
    expect(r.message).toContain("A shipment of 800 cases is late");
  });

  it("analyzes every item in well under a second", () => {
    const t = performance.now();
    analyze(realInput());
    expect(performance.now() - t).toBeLessThan(1000);
    expect(ASOF).toBe("2026-11-16");
  });
});
