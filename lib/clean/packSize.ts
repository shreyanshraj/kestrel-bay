/**
 * Turn BlueTide's free-text pack size into pounds per case.
 * Patterns: "N x M lb", "NxM#", "N/M#" multiply; "#" means lb; "kg" × 2.20462.
 * Returns null for catch weight, per-lb items and blanks.
 */
export function parsePackSize(raw: string | null | undefined): number | null {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return null;

  const multi = s.match(/^(\d+(?:\.\d+)?)\s*[x/]\s*(\d+(?:\.\d+)?)\s*(lb|#)/);
  if (multi) return round2(Number(multi[1]) * Number(multi[2]));

  const kg = s.match(/^(\d+(?:\.\d+)?)\s*kg\b/);
  if (kg) return round2(Number(kg[1]) * 2.20462);

  const lb = s.match(/^(\d+(?:\.\d+)?)\s*(lb|#)/);
  if (lb) return round2(Number(lb[1]));

  return null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
