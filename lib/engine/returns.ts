// 6.13 Returns: how much came back, against how much sold.
// Credits never reduce demand and never add stock (returned stock doesn't go back on the shelf).

import type { ISODate } from "../dates";
import type { ESale } from "./types";

export type ReturnsResult = {
  /** Credited quantity, as a positive number. */
  returned: number;
  /** Counted demand over the same history. */
  sold: number;
  /** Percent of what sold that came back; null when nothing sold. */
  pct: number | null;
  high: boolean;
};

/** Over the whole sales history in the export (ship dates before `asOf`, about the last 12 months). */
export function returnsFor(sales: ESale[], asOf: ISODate, highPct: number): ReturnsResult {
  let returned = 0;
  let sold = 0;
  for (const s of sales) {
    if (s.shipDate >= asOf) continue;
    if (s.demandFlag === "credit") returned += -s.qty;
    else if (s.demandFlag === "counted") sold += s.qty;
  }
  const pct = sold > 0 ? (returned / sold) * 100 : null;
  return {
    returned: Math.round(returned * 100) / 100,
    sold: Math.round(sold * 100) / 100,
    pct,
    high: pct !== null && pct > highPct,
  };
}
