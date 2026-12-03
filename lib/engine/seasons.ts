// The two selling seasons that change demand: the holidays and Lent.

import { addDays, type ISODate } from "../dates";

export type SeasonKey = "holidays" | "lent";

export const SEASON_NAMES: Record<SeasonKey, string> = { holidays: "the holidays", lent: "Lent" };

/** Ash Wednesday through the Saturday before Easter. */
export const LENT: Record<number, [ISODate, ISODate]> = {
  2025: ["2025-03-05", "2025-04-19"],
  2026: ["2026-02-18", "2026-04-04"],
  2027: ["2027-02-10", "2027-03-27"],
  2028: ["2028-03-01", "2028-04-15"],
};

/** Holidays: Dec 1–24 every year. */
function holidayWindow(year: number): [ISODate, ISODate] {
  return [`${year}-12-01`, `${year}-12-24`];
}

/** Which season a day falls in, if any. */
export function seasonOn(d: ISODate): SeasonKey | null {
  const year = Number(d.slice(0, 4));
  const [hs, he] = holidayWindow(year);
  if (d >= hs && d <= he) return "holidays";
  const lent = LENT[year];
  if (lent && d >= lent[0] && d <= lent[1]) return "lent";
  return null;
}

export type SeasonHistory = {
  /** The season last year. */
  window: [ISODate, ISODate];
  /** The normal weeks just before it, to compare against. */
  base: [ISODate, ISODate];
};

/**
 * The most recent complete season before `asOf`, and the weeks before it.
 * Holidays: Dec 1–24 against the 4 weeks before (Nov 3–30, 2025).
 * Lent: Ash Wednesday → Easter against the 6 weeks before (Jan 7 – Feb 17, 2026).
 */
export function lastSeason(key: SeasonKey, asOf: ISODate): SeasonHistory {
  let window: [ISODate, ISODate];
  let baseDays: number;
  if (key === "holidays") {
    const year = Number(asOf.slice(0, 4));
    window = holidayWindow(asOf > `${year}-12-24` ? year : year - 1);
    baseDays = 28;
  } else {
    const past = Object.values(LENT).filter(([, end]) => end < asOf);
    if (!past.length) throw new Error(`No Lent dates known before ${asOf}`);
    window = past[past.length - 1];
    baseDays = 42;
  }
  return { window, base: [addDays(window[0], -baseDays), addDays(window[0], -1)] };
}
