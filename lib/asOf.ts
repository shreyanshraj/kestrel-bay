import type { ISODate } from "./dates";

/** "Today" for the business logic. Fixed by AS_OF_DATE; the machine clock is never used. */
export function getAsOf(): ISODate {
  const v = process.env.AS_OF_DATE;
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error("AS_OF_DATE must be set, e.g. 2026-11-16");
  return v;
}
