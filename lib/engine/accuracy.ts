// 6.12 How accurate is this? A backtest: pretend today is four weeks ago, forecast each item
// the way the app does (8-week baseline, by ship date), and compare with what actually sold.

import { addDays, type ISODate } from "../dates";
import { baselineWeekly, demandBetween } from "./demand";
import type { EItem, ESale } from "./types";

export const BACKTEST_WEEKS = 4;

export type AccuracyRow = {
  code: string;
  expectedWeekly: number;
  soldWeekly: number;
  /** (expected − sold) ÷ sold: positive means the forecast was high. */
  diff: number;
};

export type Backtest = {
  /** The pretend "today" (asOf − 28 days). */
  from: ISODate;
  baseline: [ISODate, ISODate];
  test: [ISODate, ISODate];
  rows: AccuracyRow[];
  /** Mean of |diff| across the rows. */
  meanAbsDiff: number | null;
};

/** Every active item that sold something in the test weeks (a % of nothing means nothing). */
export function backtest(items: EItem[], sales: ESale[], asOf: ISODate): Backtest {
  const from = addDays(asOf, -7 * BACKTEST_WEEKS);
  const testEnd = addDays(asOf, -1);
  const byItem = new Map<string, ESale[]>();
  for (const s of sales) {
    const list = byItem.get(s.itemCode);
    if (list) list.push(s);
    else byItem.set(s.itemCode, [s]);
  }
  const rows: AccuracyRow[] = [];
  for (const item of items) {
    if (item.isFresh || item.status !== "active") continue;
    const s = byItem.get(item.code) ?? [];
    const expectedWeekly = baselineWeekly(s, from);
    const soldWeekly = demandBetween(s, from, testEnd) / BACKTEST_WEEKS;
    if (soldWeekly <= 0) continue;
    rows.push({ code: item.code, expectedWeekly, soldWeekly, diff: (expectedWeekly - soldWeekly) / soldWeekly });
  }
  rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  return {
    from,
    baseline: [addDays(from, -56), addDays(from, -1)],
    test: [from, testEnd],
    rows,
    meanAbsDiff: rows.length ? rows.reduce((t, r) => t + Math.abs(r.diff), 0) / rows.length : null,
  };
}

/** Within ±10% counts as close. */
export function isClose(diff: number): boolean {
  return Math.abs(diff) <= 0.1;
}
