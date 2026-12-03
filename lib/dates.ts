// Dates are plain ISO strings ("2026-11-16") everywhere. All arithmetic is done in UTC
// so the machine's time zone and clock never matter.

export type ISODate = string;

const DAY_MS = 86_400_000;

export function toUTC(d: ISODate): number {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day);
}

export function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUTC(toUTC(d) + n * DAY_MS);
}

/** Whole days from a to b (b − a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / DAY_MS);
}

/** Subtract calendar months, clamping the day (Aug 31 − 6 months = Feb 28/29). */
export function minusMonths(d: ISODate, months: number): ISODate {
  const [y, m, day] = d.split("-").map(Number);
  let year = y;
  let month = m - months;
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return fromUTC(Date.UTC(year, month - 1, Math.min(day, last)));
}

/** Six-month line: customers won't take frozen stock with less than six months left. */
export function sixMonthLine(expiry: ISODate): ISODate {
  return minusMonths(expiry, 6);
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return a < b ? a : b;
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a > b ? a : b;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Nov 30" (adds the year when it differs from the reference year). */
export function fmtShort(d: ISODate, refYear?: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const base = `${MONTHS[m - 1]} ${day}`;
  return refYear !== undefined && y !== refYear ? `${base}, ${y}` : base;
}

/** "Monday, November 16, 2026" */
export function fmtLong(d: ISODate): string {
  const [y, m, day] = d.split("-").map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, day)).getUTCDay()];
  return `${wd}, ${MONTHS_LONG[m - 1]} ${day}, ${y}`;
}

/** "Feb 2027" */
export function fmtMonthYear(d: ISODate): string {
  const [y, m] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** "Aug 10, 2026" */
export function fmtFull(d: ISODate): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}

export function weekdayName(d: ISODate): string {
  return WEEKDAYS[new Date(toUTC(d)).getUTCDay()];
}
