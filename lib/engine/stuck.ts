// 6.6 Stuck stock: old or slow-moving stock.

import { addDays, sixMonthLine, type ISODate } from "../dates";
import type { Forecast } from "./demand";
import { byExpiry, effectiveBucket, sellablePool, takeFifo, tidy } from "./stock";
import type { EItem, ELot } from "./types";

export type StuckReason =
  | "write_off" // old "ZZ" item
  | "expired"
  | "too_old" // already under six months to expiry
  | "not_selling" // no sales in the last 8 weeks
  | "getting_old"; // will still be here when it crosses the six-month line

export type StuckLot = {
  lotNo: string;
  location: string;
  qty: number;
  unitCost: number;
  expiryDate: ISODate | null;
  lineDate: ISODate | null;
  /** How much of the lot is at risk, and why. */
  atRisk: number;
  reason: StuckReason | null;
};

export type StuckResult = {
  lots: StuckLot[];
  atRiskQty: number;
  /** What Dana paid for the at-risk stock. */
  atRiskValue: number;
  byReason: Partial<Record<StuckReason, { qty: number; value: number }>>;
  notSelling: boolean;
  /** Available for new orders ÷ normal weekly sales; null when nothing sells. */
  weeksOfCover: number | null;
  harbor: { qty: number; pallets: number; rent: number | null };
};

export type StuckInput = {
  asOf: ISODate;
  item: EItem;
  lots: ELot[];
  released: ReadonlySet<string>;
  baselineWeekly: number;
  forecast: Forecast;
  available: number;
  casesPerPallet: number;
  harborRatePerPallet: number | null;
};

/** Pallets for a quantity in the item's unit (pounds go through the case weight). */
export function palletsFor(qty: number, item: Pick<EItem, "sellUom" | "lbPerCase">, casesPerPallet: number): number {
  if (qty <= 0) return 0;
  const cases = item.sellUom === "LB" ? (item.lbPerCase ? qty / item.lbPerCase : 0) : qty;
  return Math.ceil(cases / casesPerPallet - 1e-9);
}

/**
 * Expired lots, dead items and lots already past the six-month line are 100% at risk.
 * An item with no sales in the last 8 weeks puts all its stock at risk ("Not selling").
 * Otherwise sell the oldest lots first at the forecast rate; whatever is left in a lot on its
 * line date is at risk.
 */
export function stuckStock(s: StuckInput): StuckResult {
  const { asOf, item } = s;
  const out: StuckLot[] = [];
  const notSelling = item.status !== "dead" && s.baselineWeekly <= 0;

  // Keyed by each lot's position in s.lots: the same lot number can appear in two places.
  const pool = sellablePool(s.lots, s.released, asOf);
  const risk = new Map<number, number>();
  if (!notSelling && item.status !== "dead" && pool.length) {
    const last = pool.reduce<ISODate | null>((m, l) => (l.lineDate && (!m || l.lineDate > m) ? l.lineDate : m), null);
    for (let d = asOf; last !== null && d <= last; d = addDays(d, 1)) {
      for (const lot of pool) {
        if (lot.qty > 0 && lot.lineDate !== null && lot.lineDate <= d) {
          risk.set(lot.src!, (risk.get(lot.src!) ?? 0) + lot.qty);
          lot.qty = 0;
        }
      }
      takeFifo(pool, s.forecast(d));
    }
  }
  const sellableLeft = new Map<number, number>();
  for (const l of pool) if (l.src !== null) sellableLeft.set(l.src, (sellableLeft.get(l.src) ?? 0) + l.qty);

  for (const [i, lot] of s.lots.entries()) {
    const bucket = effectiveBucket(lot, s.released, asOf);
    let reason: StuckReason | null = null;
    let atRisk = 0;
    if (item.status === "dead" || bucket === "dead") {
      reason = "write_off";
      atRisk = lot.qty;
    } else if (bucket === "expired") {
      reason = "expired";
      atRisk = lot.qty;
    } else if (bucket === "past_line") {
      reason = "too_old";
      atRisk = lot.qty;
    } else if (bucket === "sellable") {
      if (notSelling) {
        reason = "not_selling";
        atRisk = sellableLeft.get(i) ?? 0;
      } else if ((risk.get(i) ?? 0) > 1e-9) {
        reason = "getting_old";
        atRisk = risk.get(i)!;
      }
    } else {
      continue; // hold, damaged and count corrections aren't listed here
    }
    out.push({
      lotNo: lot.lotNo,
      location: lot.location,
      qty: lot.qty,
      unitCost: lot.unitCost,
      expiryDate: lot.expiryDate,
      lineDate: lot.expiryDate ? sixMonthLine(lot.expiryDate) : null,
      atRisk: tidy(atRisk),
      reason: atRisk > 1e-9 ? reason : null,
    });
  }

  const byReason: StuckResult["byReason"] = {};
  let atRiskQty = 0;
  let atRiskValue = 0;
  for (const l of out) {
    if (!l.reason) continue;
    const value = l.atRisk * l.unitCost;
    const r = (byReason[l.reason] ??= { qty: 0, value: 0 });
    r.qty = tidy(r.qty + l.atRisk);
    r.value = round2(r.value + value);
    atRiskQty += l.atRisk;
    atRiskValue += value;
  }

  const harborQty = tidy(s.lots.filter((l) => l.location === "HCS").reduce((sum, l) => sum + l.qty, 0));
  const pallets = palletsFor(harborQty, item, s.casesPerPallet);
  return {
    lots: out.sort(byExpiry),
    atRiskQty: tidy(atRiskQty),
    atRiskValue: round2(atRiskValue),
    byReason,
    notSelling,
    weeksOfCover: s.baselineWeekly > 0 ? Math.max(0, s.available) / s.baselineWeekly : null,
    harbor: {
      qty: harborQty,
      pallets,
      rent: s.harborRatePerPallet === null ? null : round2(pallets * s.harborRatePerPallet),
    },
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
