// The optional extras (late shipments, order sheet, Harbor, accuracy, what changed) on the real exports.
import { describe, expect, it } from "vitest";
import { backtest } from "@/lib/engine/accuracy";
import { analyze } from "@/lib/engine/analyze";
import { buildDashboard } from "@/lib/views/dashboard";
import { ASOF, hasData, realWorld } from "./helpers/realData";

describe.skipIf(!hasData)("extras on the real data", () => {
  const w = realWorld();
  const d = buildDashboard(w, analyze(w.input));

  it("late shipments: the three Bien Xanh lines, the out-of-stock item first", () => {
    expect(d.late.map((g) => [g.supplier.code, g.open, g.chased])).toEqual([["BXE", 3, "Not chased yet"]]);
    expect(d.late[0].rows.map((r) => [r.poNo, r.code, r.qty, r.said, r.weeksLate])).toEqual([
      ["PO-260394", "SHR-2125", "800 cases", "Oct 5", "6 weeks late"],
      ["PO-260407", "CAL-RING", "300 cases", "Oct 19", "4 weeks late"],
      ["PO-260376", "PAN-0709", "400 of 1,000 cases", "Sep 14", "9 weeks late"],
    ]);
    expect(d.late[0].rows[0].impact).toMatch(/^Urgent: customers have already ordered all/);
    expect(d.late[0].rows.every((r) => r.countedText === "Not counted until you get a new date")).toBe(true);
    const { subject, body } = d.late[0].email;
    expect(subject).toBe("Kestrel Bay Seafood: update on 3 late orders");
    for (const po of ["PO-260394", "PO-260407", "PO-260376"]) expect(body).toContain(po);
  });

  it("order sheet: Order today and Order soon items by supplier, with Call supplier for CAL-RING", () => {
    expect(d.orderSheet.map((g) => [g.supplier.code, g.arrives, g.lines.map((l) => [l.code, l.statusLabel, l.suggested, l.unit])])).toEqual([
      // Most urgent supplier first (Order today), then by supplier name.
      ["DLC", "Dec 7", [["LOB-MEAT", "Order today", 44, "cases"], ["LOB-T56", "Order today", 209, "cases"]]],
      ["ASP", "Dec 14", [["POL-FIL", "Order soon", 156, "cases"]]],
      ["AFS", "Dec 28", [["SAL-CHO6", "Order soon", 83, "cases"], ["SAL-SIDE-SK", "Order soon", 2300, "lb"]]],
      ["BXE", "Feb 8, 2027", [["CAL-RING", "Order soon", null, "cases"], ["SHR-1215", "Order soon", 93, "cases"]]],
      ["MNP", "Nov 30", [["HAD-FIL", "Order soon", 118, "cases"], ["CRAB-SNW5", "Order soon", 198, "cases"]]],
    ]);
    const bxe = d.orderSheet.find((g) => g.supplier.code === "BXE")!;
    expect(bxe.lines[0].callSupplier).toBe(true);
    expect(bxe.note).toMatch(/^Ocean freight: check whether this fills a container/);
    expect(d.orderSheet.every((g) => !g.done)).toBe(true);
  });

  it("move from Harbor: most urgent first, stuck items told to stay", () => {
    expect(d.harbor.rows.map((r) => [r.code, r.whenLabel, r.qty])).toEqual([
      ["CRAB-SNW5", "Move now", "70 cases"],
      ["SCL-U10", "This week", "73 cases"],
      ["SHR-1620", "By Dec 2", "140 cases"],
      ["CRAB-MEAT", "By Dec 10", "28 cases"],
      ["SHR-3140C", "When there’s room", "27 cases"],
      ["COD-FIL", "When there’s room", "8 cases"],
    ]);
    expect(d.harbor.dontMove.slice(0, 2).map((x) => [x.code, x.qty])).toEqual([
      ["SAL-POR6", "1,050 cases"],
      ["SAL-POR8", "440 cases"],
    ]);
  });

  it("accuracy: the spec's backtest numbers, about 8% off on average", () => {
    const b = backtest(w.input.items, w.input.sales, ASOF);
    const spec: [string, number, number][] = [
      ["SHR-1620", 54.9, 57.2],
      ["SHR-2125", 39.0, 42.0],
      ["CRAB-SNW5", 42.6, 37.5],
      ["LOB-T56", 33.0, 32.5],
      ["HAD-FIL", 39.0, 39.8],
      ["SCL-U10", 33.2, 30.8],
      ["COD-FIL", 30.8, 25.8],
      ["POL-BLK", 902.3, 890.5],
      ["PAN-0709", 30.5, 26.0],
    ];
    const diffs = spec.map(([code, expected, sold]) => {
      const r = b.rows.find((x) => x.code === code)!;
      expect(r.expectedWeekly, code).toBeCloseTo(expected, 0);
      expect(r.soldWeekly, code).toBeCloseTo(sold, 0);
      return Math.abs(r.diff);
    });
    const nine = diffs.reduce((t, x) => t + x, 0) / diffs.length;
    expect(nine).toBeGreaterThan(0.07);
    expect(nine).toBeLessThan(0.09);
    expect(d.accuracy.headline).toBe("On average, the forecast was off by about 8%.");
    expect(d.accuracy.method).toContain("(Aug 24 – Oct 18)");
    expect(d.accuracy.method).toContain("(Oct 19 – Nov 15)");
  });

  it("what changed: arrivals, new orders and nothing newly overdue in Nov 9 – 15", () => {
    expect(d.changes.window).toBe("Nov 9 – 15");
    expect(d.changes.arrived.map((a) => [a.code, a.text, a.note])).toEqual([
      ["COD-FIL", "156 cases, Nov 9", null],
      ["CRAB-SNW8", "40 cases, Nov 9", "waiting on a quality check"],
    ]);
    expect(d.changes.ordered.map((g) => [g.title, g.lines.map((l) => l.code)])).toEqual([
      ["4 orders from Maritime Northern, Nov 9 – 12", ["HAD-LOIN", "CRAB-SNW8", "COD-FIL", "SCL-U10"]],
    ]);
    expect(d.changes.due).toEqual([]);
    expect(d.changes.olderLate).toBe(3);
  });
});
