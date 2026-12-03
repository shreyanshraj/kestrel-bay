// 6.1 Available stock, and the pool of sellable lots the projection sells from.

import { sixMonthLine, type ISODate } from "../dates";
import type { Bucket, ELot, ESale } from "./types";

/**
 * A lot's bucket once Dana's releases are applied. A quality-hold lot she has marked released
 * counts like any other lot (unless it has since expired or crossed the six-month line).
 * Worked out here, not in the loader, so a release survives a reload.
 */
export function effectiveBucket(lot: ELot, released: ReadonlySet<string>, asOf: ISODate): Bucket {
  if (lot.bucket !== "hold" || !released.has(lot.lotNo)) return lot.bucket;
  if (lot.expiryDate !== null && lot.expiryDate < asOf) return "expired";
  if (lot.expiryDate !== null && sixMonthLine(lot.expiryDate) <= asOf) return "past_line";
  return "sellable";
}

export function isOnHand(bucket: Bucket): boolean {
  return bucket === "sellable" || bucket === "adjustment";
}

export type StockSummary = {
  /** Sellable stock, count corrections included (released hold lots too). */
  onHand: number;
  /** Promised to customers, not shipped yet. */
  committed: number;
  /** "Free to sell": a display figure only. Can be negative (promised more than we have). */
  available: number;
  /** Sellable stock by location code. */
  byLocation: Record<string, number>;
  /** Quality hold not yet released. */
  hold: number;
  pastLine: number;
  expired: number;
  damaged: number;
  dead: number;
};

export function stockSummary(lots: ELot[], openSales: ESale[], released: ReadonlySet<string>, asOf: ISODate): StockSummary {
  const s: StockSummary = {
    onHand: 0,
    committed: 0,
    available: 0,
    byLocation: {},
    hold: 0,
    pastLine: 0,
    expired: 0,
    damaged: 0,
    dead: 0,
  };
  for (const lot of lots) {
    const b = effectiveBucket(lot, released, asOf);
    if (isOnHand(b)) {
      s.onHand += lot.qty;
      s.byLocation[lot.location] = (s.byLocation[lot.location] ?? 0) + lot.qty;
    } else if (b === "hold") s.hold += lot.qty;
    else if (b === "past_line") s.pastLine += lot.qty;
    else if (b === "expired") s.expired += lot.qty;
    else if (b === "damaged") s.damaged += lot.qty;
    else if (b === "dead") s.dead += lot.qty;
  }
  for (const sale of openSales) if (sale.demandFlag === "open" && sale.qty > 0) s.committed += sale.qty;
  for (const k of ["onHand", "committed", "hold", "pastLine", "expired", "damaged", "dead"] as const) s[k] = tidy(s[k]);
  for (const k of Object.keys(s.byLocation)) s.byLocation[k] = tidy(s.byLocation[k]);
  s.available = tidy(s.onHand - s.committed);
  return s;
}

/** Remove floating-point dust (8478.499999 → 8478.5). */
export function tidy(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** A lot in the projection's pool. New arrivals have no line date inside the horizon. */
export type PoolLot = {
  ref: string;
  qty: number;
  expiryDate: ISODate | null;
  /** The day it stops being sellable (expiry − 6 months); null for new arrivals. */
  lineDate: ISODate | null;
};

/** Oldest expiry first; lots without an expiry last. */
export function byExpiry(a: { expiryDate: ISODate | null }, b: { expiryDate: ISODate | null }): number {
  if (a.expiryDate === b.expiryDate) return 0;
  if (a.expiryDate === null) return 1;
  if (b.expiryDate === null) return -1;
  return a.expiryDate < b.expiryDate ? -1 : 1;
}

/**
 * Sellable lots, oldest expiry first, with stock-count corrections already taken off the
 * oldest lots (a correction has no dates, so it is treated as stock already gone).
 */
export function sellablePool(lots: ELot[], released: ReadonlySet<string>, asOf: ISODate): PoolLot[] {
  const pool: PoolLot[] = lots
    .filter((l) => effectiveBucket(l, released, asOf) === "sellable" && l.qty > 0)
    .sort(byExpiry)
    .map((l) => ({
      ref: l.lotNo,
      qty: l.qty,
      expiryDate: l.expiryDate,
      lineDate: l.expiryDate ? sixMonthLine(l.expiryDate) : null,
    }));
  for (const adj of lots.filter((l) => effectiveBucket(l, released, asOf) === "adjustment")) {
    if (adj.qty >= 0) pool.push({ ref: adj.lotNo, qty: adj.qty, expiryDate: null, lineDate: null });
    else takeFifo(pool, -adj.qty);
  }
  return pool.filter((l) => l.qty > 0);
}

/** Take up to `qty` from the pool, oldest first. Returns how much was actually taken. */
export function takeFifo(pool: PoolLot[], qty: number): number {
  let left = qty;
  for (const lot of pool) {
    if (left <= 0) break;
    const take = Math.min(lot.qty, left);
    lot.qty -= take;
    left -= take;
  }
  return qty - left;
}
