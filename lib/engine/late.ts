// 6.9 Late shipments: open PO lines whose supplier date has passed, most urgent first.

import { diffDays, type ISODate } from "../dates";
import type { ItemAnalysis } from "./analyze";
import type { PoView } from "./orders";

export type LateLine = {
  analysis: ItemAnalysis;
  po: PoView;
  /** Whole weeks since the supplier's date. */
  weeksLate: number;
  /** Customers have ordered everything there is, or the item runs out before a new order could land. */
  urgent: boolean;
  /** Free to sell ÷ normal weekly sales; null when nothing sells. */
  weeksOfCover: number | null;
};

export function lateLines(analyses: ItemAnalysis[], asOf: ISODate): LateLine[] {
  const out: LateLine[] = [];
  for (const a of analyses) {
    for (const po of a.pos) {
      if (!po.late || !po.vendorExpectedDate) continue;
      out.push({
        analysis: a,
        po,
        weeksLate: Math.max(1, Math.round(diffDays(po.vendorExpectedDate, asOf) / 7)),
        urgent: a.stock.available <= 0 || a.primary === "short" || a.primary === "late_covered",
        weeksOfCover: a.baselineWeekly > 0 ? Math.max(0, a.stock.available) / a.baselineWeekly : null,
      });
    }
  }
  // Urgent first, then the least cover, then the oldest promise.
  return out.sort(
    (x, y) =>
      Number(y.urgent) - Number(x.urgent) ||
      (x.weeksOfCover ?? Infinity) - (y.weeksOfCover ?? Infinity) ||
      (x.po.vendorExpectedDate! < y.po.vendorExpectedDate! ? -1 : 1),
  );
}

/** Dana has dealt with it: marked cancelled or arrived. Still listed (so she can undo), not counted as open. */
export function isSettled(po: PoView): boolean {
  return po.followup?.status === "cancelled" || po.followup?.status === "arrived";
}
