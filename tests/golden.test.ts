// Golden numbers from the build spec (section 9), checked against the real exports in data/.
// The CSVs are not in git (they hold customer data), so this suite skips when they're absent.

import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cleanAll, type Bucket, type CleanData } from "@/lib/clean/clean";
import { DATA_DIR, readRawFiles } from "@/lib/clean/readFiles";
import { sixMonthLine } from "@/lib/dates";

const ASOF = "2026-11-16";
const hasData = existsSync(path.join(DATA_DIR, "sales_lines.csv"));

describe.skipIf(!hasData)("golden numbers from the real exports", () => {
  const data: CleanData = hasData ? cleanAll(readRawFiles(DATA_DIR), { asOf: ASOF, oneOffCustomers: ["CRU01"] }) : (null as never);

  const report = (key: string) => {
    const r = data.report.find((e) => e.key === key);
    if (!r) throw new Error(`no load_report row ${key}`);
    return r;
  };
  const lotsOf = (code: string, buckets?: Bucket[]) =>
    data.lots.filter((l) => l.itemCode === code && (!buckets || buckets.includes(l.bucket)));
  const sum = (xs: { qty: number }[]) => Math.round(xs.reduce((s, x) => s + x.qty, 0) * 100) / 100;
  /** Sellable on hand: sellable + stock-count corrections. */
  const onHand = (code: string) => sum(lotsOf(code, ["sellable", "adjustment"]));
  const byLocation = (code: string) => {
    const out: Record<string, number> = {};
    for (const l of lotsOf(code, ["sellable", "adjustment"])) out[l.location] = (out[l.location] ?? 0) + l.qty;
    return out;
  };
  const openSales = (code: string) =>
    sum(data.salesLines.filter((l) => l.itemCode === code && l.demandFlag === "open"));

  it("uses the latest snapshot, reads US dates, merges item codes", () => {
    expect(data.snapshotDate).toBe("2026-11-15");
    expect(data.lots.every((l) => l.snapshotDate === "2026-11-15")).toBe(true);
    expect(report("sales_dates_us_format").value).toBe(51);
    expect(report("items_merged").value).toBe(3);
    expect(data.items.filter((i) => i.mergedFrom.length).map((i) => i.code).sort()).toEqual([
      "COD-LOIN",
      "SAL-POR6",
      "SHR-1620",
    ]);
  });

  it("SHR-1620: 480 sellable, 80 on hold, 201 promised, 279 free to sell", () => {
    expect(onHand("SHR-1620")).toBe(480);
    expect(byLocation("SHR-1620")).toEqual({ NB: 260, HCS: 140, PVD: 80 });
    expect(sum(lotsOf("SHR-1620", ["hold"]))).toBe(80);
    expect(openSales("SHR-1620")).toBe(201);
    expect(onHand("SHR-1620") - openSales("SHR-1620")).toBe(279);
  });

  it("SHR-2125: 90 on hand, 91 promised (free to sell −1)", () => {
    expect(onHand("SHR-2125")).toBe(90);
    expect(openSales("SHR-2125")).toBe(91);
  });

  it("CRAB-SNW5: 220 sellable, 2 damaged left out, 221 promised", () => {
    expect(onHand("CRAB-SNW5")).toBe(220);
    expect(byLocation("CRAB-SNW5")).toEqual({ NB: 150, HCS: 70 });
    expect(sum(lotsOf("CRAB-SNW5", ["damaged"]))).toBe(2);
    expect(openSales("CRAB-SNW5")).toBe(221);
  });

  it("LOB-T56: 45 cs + 220 lb + 160 lb = 83 cases, 68 promised", () => {
    expect(onHand("LOB-T56")).toBe(83);
    expect(lotsOf("LOB-T56").map((l) => l.qty).sort((a, b) => a - b)).toEqual([16, 22, 45]);
    expect(openSales("LOB-T56")).toBe(68);
  });

  it("HAD-FIL: 170 sellable, 300 on quality hold", () => {
    expect(onHand("HAD-FIL")).toBe(170);
    expect(sum(lotsOf("HAD-FIL", ["hold"]))).toBe(300);
  });

  it("POL-BLK: 8,478.5 lb including the stock-count correction, 709.4 lb promised", () => {
    expect(onHand("POL-BLK")).toBe(8478.5);
    expect(sum(lotsOf("POL-BLK", ["adjustment"]))).toBe(-40.5);
    expect(openSales("POL-BLK")).toBe(709.4);
  });

  it("SAL-POR6: 1,350 cases, 1,050 at Harbor, ≈ $81,232, all past the six-month line", () => {
    const lots = lotsOf("SAL-POR6");
    expect(sum(lots)).toBe(1350);
    expect(sum(lots.filter((l) => l.location === "HCS"))).toBe(1050);
    expect(lots.reduce((s, l) => s + l.qty * l.unitCost, 0)).toBeCloseTo(81232.5, 0);
    expect(lots.every((l) => l.bucket === "past_line")).toBe(true);
    expect(onHand("SAL-POR6")).toBe(0);
  });

  it("SAL-POR8: 320 sellable until Nov 30, 380 past the line at Harbor, 60 expired", () => {
    const sellable = lotsOf("SAL-POR8", ["sellable"]);
    expect(sum(sellable)).toBe(320);
    expect(sellable.map((l) => [l.location, sixMonthLine(l.expiryDate!)])).toEqual([["NB", "2026-11-30"]]);
    expect(sum(lotsOf("SAL-POR8", ["past_line"]))).toBe(380);
    expect(lotsOf("SAL-POR8", ["past_line"])[0].location).toBe("HCS");
    expect(sum(lotsOf("SAL-POR8", ["expired"]))).toBe(60);
  });

  it("Harbor holds 2,095 cases (case items, every bucket, ZZ included)", () => {
    const caseItems = new Set(data.items.filter((i) => i.sellUom === "CS").map((i) => i.code));
    expect(sum(data.lots.filter((l) => l.location === "HCS" && caseItems.has(l.itemCode)))).toBe(2095);
  });

  it("14 open PO lines after dedupe; 3 late, all Bien Xanh", () => {
    const open = data.poLines.filter((l) => l.status === "open");
    expect(open).toHaveLength(14);
    expect(report("po_duplicates").value).toBe(2);
    const late = open.filter((l) => l.vendorExpectedDate! < ASOF);
    expect(late.map((l) => [l.poNo, l.itemCode, l.openQty, l.vendorCode]).sort()).toEqual([
      ["PO-260376", "PAN-0709", 400, "BXE"],
      ["PO-260394", "SHR-2125", 800, "BXE"],
      ["PO-260407", "CAL-RING", 300, "BXE"],
    ]);
    expect(report("po_late").value).toBe(3);
  });

  it("LOB-T56's two pound PO lines become cases and keep what BlueTide recorded; every line is in its item's unit", () => {
    const lob = data.poLines.filter((l) => l.rawUom === "LB" && l.itemCode === "LOB-T56");
    expect(lob.map((l) => [l.poNo, l.rawQtyOrdered, l.qtyOrdered, l.uom])).toEqual([
      ["PO-260258", 900, 90, "CS"],
      ["PO-260271", 800, 80, "CS"],
    ]);
    const unitOf = new Map(data.items.map((i) => [i.code, i.sellUom]));
    expect(data.poLines.filter((l) => l.uom !== unitOf.get(l.itemCode) || l.qtyOrdered === null)).toEqual([]);
    expect(report("po_converted").value).toBe(2);
    expect(data.report.some((r) => r.key === "po_no_case_weight" || r.key === "sales_no_case_weight")).toBe(false);
  });

  it("transfers (5,444 cases) and the cruise order (570 cases) are left out of demand", () => {
    expect(report("sales_transfer").value).toBe(5444);
    expect(report("sales_one_off").value).toBe(570);
    const cruise = data.salesLines.filter((l) => l.demandFlag === "one_off");
    expect(cruise.map((l) => [l.itemCode, l.qty]).sort()).toEqual([
      ["SHR-1620", 330],
      ["SHR-2125", 240],
    ]);
  });

  it("returns: 98 of 40,443 cases sold", () => {
    expect(report("sales_credit").value).toBe(98);
    expect(report("sales_counted").value).toBe(40443);
  });

  it("stopped items are discontinued, ZZ items dead, fresh items flagged", () => {
    const status = (c: string) => data.items.find((i) => i.code === c)!.status;
    expect(["TIL-FIL", "SHR-6170", "PAN-1012"].map(status)).toEqual(["discontinued", "discontinued", "discontinued"]);
    expect(data.items.filter((i) => i.code.startsWith("ZZ-")).every((i) => i.status === "dead")).toBe(true);
    expect(data.items.filter((i) => i.isFresh).map((i) => i.code).sort()).toEqual([
      "FR-COD",
      "FR-FLK",
      "FR-HAD",
      "FR-HAL",
      "FR-SCAL",
      "FR-SWD",
    ]);
  });

  it("every active frozen item has a plain display name", () => {
    const active = data.items.filter((i) => i.status !== "dead" && !i.isFresh);
    expect(active.filter((i) => i.displayName === i.description)).toEqual([]);
    expect(data.items.find((i) => i.code === "SHR-1620")!.displayName).toBe("White shrimp 16/20");
  });

  it("every load_report row has a plain label", () => {
    for (const r of data.report) {
      expect(r.label.length, r.key).toBeGreaterThan(5);
      expect(Number.isFinite(r.value), r.key).toBe(true);
    }
  });
});
