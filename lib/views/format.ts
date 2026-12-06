// Plain-language formatting for Dana: "279 cases", "takes about 12 weeks to arrive", "Dec 2".

import { diffDays, fmtShort, type ISODate } from "../dates";
import type { Uom } from "../engine/types";

export function qtyText(n: number, uom: Uom): string {
  const r = Math.round(n);
  if (uom === "LB") return `${r.toLocaleString("en-US")} lb`;
  return `${r.toLocaleString("en-US")} ${r === 1 ? "case" : "cases"}`;
}

/** "is"/"are" to agree with a quantity: "80 cases are", "1 case is", "300 lb is". */
export function isAre(n: number, uom: Uom): string {
  return uom === "CS" && Math.round(n) !== 1 ? "are" : "is";
}

export function hasHave(n: number, uom: Uom): string {
  return uom === "CS" && Math.round(n) !== 1 ? "have" : "has";
}

/** "cases" or "lb", for "a week" phrases. */
export function unitWord(uom: Uom): string {
  return uom === "LB" ? "lb" : "cases";
}

export function money(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

export function weeksText(days: number): string {
  const w = Math.round(days / 7);
  return w <= 1 ? "about a week" : `about ${w} weeks`;
}

/** "takes about 12 weeks to arrive" */
export function leadText(days: number): string {
  return `takes ${weeksText(days)} to arrive`;
}

/** "Dec 2" (with the year when it isn't the as-of year). */
export function dateText(d: ISODate, asOf: ISODate): string {
  return fmtShort(d, Number(asOf.slice(0, 4)));
}

/** How far ahead the projection looks, in words: "6 months" (180 days), "9 months"... */
export function horizonText(days: number): string {
  const months = Math.round(days / 30.4);
  return months === 1 ? "month" : `${months} months`;
}

/** "today", "yesterday", "5 days ago", "1 week ago", "about 6 weeks ago". */
export function agoText(d: ISODate, asOf: ISODate): string {
  const n = diffDays(d, asOf);
  if (n <= 0) return "today";
  if (n === 1) return "yesterday";
  if (n < 7) return `${n} days ago`;
  const w = Math.round(n / 7);
  return w === 1 ? "1 week ago" : `about ${w} weeks ago`;
}

/** "is"/"are" for a quantity already written out ("1 case", "300 lb", "1,350 cases"). */
export function isAreText(qty: string): string {
  return /^1 case$/.test(qty) || qty.endsWith(" lb") ? "is" : "are";
}

/** "today", "tomorrow", "in 3 days", "in about 4 weeks". */
export function fromNow(d: ISODate, asOf: ISODate): string {
  const n = diffDays(asOf, d);
  if (n <= 0) return "today";
  if (n === 1) return "tomorrow";
  if (n < 14) return `in ${n} days`;
  return `in ${weeksText(n)}`;
}

/** Short supplier names as Dana says them. */
export const SUPPLIER_NAMES: Record<string, string> = {
  BXE: "Bien Xanh (Vietnam)",
  AFS: "Austral Frío (Chile)",
  MNP: "Maritime Northern (Canada)",
  DLC: "Downeast Lobster (Maine)",
  ASP: "Aleutian Shore (Alaska)",
  OCN: "Oceanic Trading (old supplier)",
};

export const LOCATION_NAMES: Record<string, string> = {
  NB: "New Bedford",
  PVD: "Providence",
  HCS: "Harbor",
  "QA-HOLD": "Quality hold",
  DAMAGED: "Damaged",
};

export type Tone = "red" | "amber" | "green" | "blue" | "purple" | "grey";
