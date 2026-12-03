// 6.2 Demand forecast: normal weekly sales, adjusted per item for the holidays and Lent.
// Demand is always dated by ship date, and only "counted" sales lines are demand.

import { addDays, diffDays, type ISODate } from "../dates";
import { lastSeason, seasonOn, type SeasonKey } from "./seasons";
import type { ESale } from "./types";

export const BASELINE_DAYS = 56;
/** Below this many units a week in the base weeks, an item's own factor is too noisy. */
export const MIN_WEEKLY_FOR_OWN_FACTOR = 5;
export const FACTOR_MIN = 0.5;
export const FACTOR_MAX = 3.0;

/** Counted demand with a ship date in [start, end] (inclusive). */
export function demandBetween(sales: ESale[], start: ISODate, end: ISODate): number {
  let total = 0;
  for (const s of sales) {
    if (s.demandFlag === "counted" && s.shipDate >= start && s.shipDate <= end) total += s.qty;
  }
  return total;
}

/** Normal weekly sales: counted demand over the 8 weeks before `asOf`, per week. */
export function baselineWeekly(sales: ESale[], asOf: ISODate): number {
  return demandBetween(sales, addDays(asOf, -BASELINE_DAYS), addDays(asOf, -1)) / (BASELINE_DAYS / 7);
}

export type WeeklyRate = {
  /** Average per week over the weeks that had sales; null if none did. */
  weekly: number | null;
  /** Average per week over every day, stock-outs included. */
  rawWeekly: number;
  weeksUsed: number;
  weeksSkipped: number;
};

/**
 * Average weekly demand over [start, end], skipping stock-out weeks.
 * The range is cut into 7-day chunks from `start` (the last one may be shorter). A chunk with
 * no sales says nothing about demand (the item was out of stock), so it is left out.
 */
export function weeklyRateSkippingStockouts(sales: ESale[], start: ISODate, end: ISODate): WeeklyRate {
  const totalDays = diffDays(start, end) + 1;
  let qty = 0;
  let days = 0;
  let all = 0;
  let used = 0;
  let skipped = 0;
  for (let offset = 0; offset < totalDays; offset += 7) {
    const chunkDays = Math.min(7, totalDays - offset);
    const from = addDays(start, offset);
    const q = demandBetween(sales, from, addDays(from, chunkDays - 1));
    all += q;
    if (q > 0) {
      qty += q;
      days += chunkDays;
      used++;
    } else {
      skipped++;
    }
  }
  return {
    weekly: days > 0 ? (qty / days) * 7 : null,
    rawWeekly: (all / totalDays) * 7,
    weeksUsed: used,
    weeksSkipped: skipped,
  };
}

export type FactorInfo = {
  factor: number;
  /** item: from its own sales last year; category: mean of its category; none: no adjustment. */
  source: "item" | "category" | "none";
  window: [ISODate, ISODate];
  base: [ISODate, ISODate];
  /** Stock-out weeks left out of the item's own figures. */
  weeksSkipped: number;
};

export type ItemFactors = Record<SeasonKey, FactorInfo>;

export function clampFactor(f: number): number {
  return Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, f));
}

/**
 * Seasonal factors per item, in the item's own unit, from last year's sales.
 * An item selling under 5 a week in the base weeks (or with no sales in the season) takes the
 * mean of its category's own item factors, not a ratio of summed totals, which would mix
 * pounds with cases.
 */
export function seasonalFactors(
  items: { code: string; category: string }[],
  salesByItem: Map<string, ESale[]>,
  asOf: ISODate,
): Map<string, ItemFactors> {
  const out = new Map<string, ItemFactors>(items.map((i) => [i.code, {} as ItemFactors]));
  for (const key of ["holidays", "lent"] as SeasonKey[]) {
    const { window, base } = lastSeason(key, asOf);
    const own = new Map<string, { factor: number; skipped: number }>();
    const skippedBy = new Map<string, number>();
    for (const item of items) {
      const sales = salesByItem.get(item.code) ?? [];
      const b = weeklyRateSkippingStockouts(sales, base[0], base[1]);
      const w = weeklyRateSkippingStockouts(sales, window[0], window[1]);
      const skipped = b.weeksSkipped + w.weeksSkipped;
      skippedBy.set(item.code, skipped);
      if (b.rawWeekly >= MIN_WEEKLY_FOR_OWN_FACTOR && b.weekly && w.weekly) {
        own.set(item.code, { factor: clampFactor(w.weekly / b.weekly), skipped });
      }
    }
    const byCategory = new Map<string, number[]>();
    for (const item of items) {
      const f = own.get(item.code);
      if (f) byCategory.set(item.category, [...(byCategory.get(item.category) ?? []), f.factor]);
    }
    for (const item of items) {
      const f = own.get(item.code);
      const cat = byCategory.get(item.category);
      const info: FactorInfo = f
        ? { factor: f.factor, source: "item", window, base, weeksSkipped: f.skipped }
        : cat
          ? { factor: cat.reduce((s, x) => s + x, 0) / cat.length, source: "category", window, base, weeksSkipped: 0 }
          : { factor: 1, source: "none", window, base, weeksSkipped: 0 };
      out.get(item.code)![key] = info;
    }
  }
  return out;
}

export type Forecast = (d: ISODate) => number;

/** Daily forecast: normal weekly sales ÷ 7 × the seasonal factor for that day. */
export function makeForecast(weekly: number, factors: ItemFactors): Forecast {
  const daily = weekly / 7;
  return (d) => {
    const season = seasonOn(d);
    return season ? daily * factors[season].factor : daily;
  };
}

/** Forecast total over [start, start + days). */
export function forecastOver(forecast: Forecast, start: ISODate, days: number): number {
  let total = 0;
  for (let i = 0; i < days; i++) total += forecast(addDays(start, i));
  return total;
}
