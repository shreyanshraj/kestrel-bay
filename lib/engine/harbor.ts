// 6.10 Move from Harbor: which sellable stock at Harbor Cold Storage should come back to
// New Bedford / Providence, and how soon. Stuck stock is left out: it should be sold, not moved.

import { addDays, type ISODate } from "../dates";
import type { ItemAnalysis } from "./analyze";
import { forecastOver, makeForecast } from "./demand";
import { seasonOn, type SeasonKey } from "./seasons";
import { palletsFor } from "./stuck";

export type MoveWhen = "now" | "this_week" | "by_date" | "room";

export type HarborMove = {
  when: MoveWhen;
  /** For "by_date": when New Bedford + Providence run out at the expected pace. */
  byDate: ISODate | null;
  /** For "by_date": the season that makes it urgent. */
  season: SeasonKey | null;
  atHarbor: number;
  /** Sellable stock in New Bedford and Providence. */
  near: number;
  committed: number;
  /** Normal sales over the next two weeks. */
  twoWeeks: number;
  pallets: number;
};

const NEAR = ["NB", "PVD"];

/** The first day a season starts in (asOf, asOf + days], if any. */
function seasonStarting(asOf: ISODate, days: number): { key: SeasonKey; start: ISODate } | null {
  for (let i = 1; i <= days; i++) {
    const d = addDays(asOf, i);
    const s = seasonOn(d);
    if (s && seasonOn(addDays(d, -1)) !== s) return { key: s, start: d };
  }
  return null;
}

export function harborMove(a: ItemAnalysis, asOf: ISODate, casesPerPallet: number): HarborMove | null {
  const atHarbor = a.stock.byLocation.HCS ?? 0;
  if (atHarbor <= 0 || a.stuck.atRiskQty > 0 || a.item.status !== "active") return null;

  const near = NEAR.reduce((t, loc) => t + (a.stock.byLocation[loc] ?? 0), 0);
  const committed = a.stock.committed;
  const free = near - committed;
  const forecast = makeForecast(a.baselineWeekly, a.factors);
  const twoWeeks = forecastOver(forecast, asOf, 14);
  const fourWeeks = forecastOver(forecast, asOf, 28);
  const pallets = palletsFor(atHarbor, a.item, casesPerPallet);
  const base = { atHarbor, near, committed, twoWeeks, pallets, byDate: null, season: null };

  if (near < committed) return { ...base, when: "now" };
  if (free < twoWeeks) return { ...base, when: "this_week" };
  const season = seasonStarting(asOf, 28);
  if (season && free < fourWeeks) {
    // The day the stock already in New Bedford and Providence runs out at the expected pace.
    let left = free;
    let day = asOf;
    for (let i = 0; i < 28 && left > 0; i++) {
      day = addDays(asOf, i);
      left -= forecast(day);
    }
    return { ...base, when: "by_date", byDate: day, season: season.key };
  }
  const cases = a.item.sellUom === "LB" ? (a.item.lbPerCase ? atHarbor / a.item.lbPerCase : Infinity) : atHarbor;
  if (cases < casesPerPallet) return { ...base, when: "room" };
  return null;
}

export const MOVE_ORDER: Record<MoveWhen, number> = { now: 0, this_week: 1, by_date: 2, room: 3 };
