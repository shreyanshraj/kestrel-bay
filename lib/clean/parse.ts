import type { ISODate } from "../dates";

/** Trim and uppercase: "shr-1620 " → "SHR-1620". */
export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const US = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

export type ParsedDate = { date: ISODate; wasIso: boolean };

/** ISO "2026-11-16" or US "11/16/2026". Anything else throws: fail loudly. */
export function parseDate(raw: string): ParsedDate {
  const s = raw.trim();
  let m = s.match(ISO);
  if (m) return { date: checked(+m[1], +m[2], +m[3], raw), wasIso: true };
  m = s.match(US);
  if (m) return { date: checked(+m[3], +m[1], +m[2], raw), wasIso: false };
  throw new Error(`Unrecognised date: "${raw}"`);
}

/** Optional date: blank → null. */
export function parseOptionalDate(raw: string | undefined | null): ISODate | null {
  if (!raw || !raw.trim()) return null;
  return parseDate(raw).date;
}

function checked(y: number, m: number, d: number, raw: string): ISODate {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error(`Impossible date: "${raw}"`);
  }
  return dt.toISOString().slice(0, 10);
}

/** "groundfish", "SALMON" → "Groundfish", "Salmon". */
export function normalizeCategory(raw: string): string {
  const s = raw.trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function toNumber(raw: string | undefined | null, fallback = 0): number {
  if (raw === undefined || raw === null || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (Number.isNaN(n)) throw new Error(`Not a number: "${raw}"`);
  return n;
}
