// The two selling seasons that change demand: the holidays and Lent.

import { addDays, type ISODate } from "../dates";

export type SeasonKey = "holidays" | "lent";

export const SEASON_NAMES: Record<SeasonKey, string> = { holidays: "the holidays", lent: "Lent" };

/** Easter Sunday (Gregorian calendar), by the anonymous Gregorian algorithm. */
export function easter(year: number): ISODate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Lent: Ash Wednesday (Easter − 46 days) through the Saturday before Easter. */
export function lentWindow(year: number): [ISODate, ISODate] {
  const e = easter(year);
  return [addDays(e, -46), addDays(e, -1)];
}

/** Holidays: Dec 1–24 every year. */
export function holidayWindow(year: number): [ISODate, ISODate] {
  return [`${year}-12-01`, `${year}-12-24`];
}

/** Which season a day falls in, if any. */
export function seasonOn(d: ISODate): SeasonKey | null {
  const year = Number(d.slice(0, 4));
  const [hs, he] = holidayWindow(year);
  if (d >= hs && d <= he) return "holidays";
  const [ls, le] = lentWindow(year);
  if (d >= ls && d <= le) return "lent";
  return null;
}

/** The first day a season starts in (asOf, asOf + days], if any. */
export function seasonStarting(asOf: ISODate, days: number): { key: SeasonKey; start: ISODate } | null {
  for (let i = 1; i <= days; i++) {
    const d = addDays(asOf, i);
    const s = seasonOn(d);
    if (s && seasonOn(addDays(d, -1)) !== s) return { key: s, start: d };
  }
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
  const year = Number(asOf.slice(0, 4));
  let window: [ISODate, ISODate];
  let baseDays: number;
  if (key === "holidays") {
    window = holidayWindow(asOf > `${year}-12-24` ? year : year - 1);
    baseDays = 28;
  } else {
    const thisYear = lentWindow(year);
    window = thisYear[1] < asOf ? thisYear : lentWindow(year - 1);
    baseDays = 42;
  }
  return { window, base: [addDays(window[0], -baseDays), addDays(window[0], -1)] };
}
