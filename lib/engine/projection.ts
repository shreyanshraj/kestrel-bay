// 6.3 Projection: stock day by day for the next 180 days.

import { addDays, diffDays, type ISODate } from "../dates";
import type { Forecast } from "./demand";
import type { Arrival, Booked } from "./orders";
import { takeFifo, tidy, type PoolLot } from "./stock";

/** The shortest look-ahead: about six months. Covers Bien Xanh's lead 84 + order cycle 56 + safety 14 = 154 days. */
export const HORIZON_DAYS = 180;

/**
 * How far to look ahead for an item: at least six months, and always far enough to see an order
 * placed up to two weeks from now land and cover its whole order cycle plus safety stock, so
 * longer delivery times in Settings never switch the ordering advice off.
 */
export function horizonFor(leadDays: number, cycleDays: number, safetyDays: number, soonDays: number): number {
  return Math.max(HORIZON_DAYS, soonDays + leadDays + cycleDays + safetyDays);
}

const EPS = 1e-6;

export type ProjectionDay = {
  date: ISODate;
  /** Stock at the end of the day. Never below 0. */
  stock: number;
  arrived: number;
  /** Promised orders leaving that day (customer orders and expected big orders). */
  booked: number;
  /** The part of `booked` that is expected big orders, on top of normal sales. */
  expected: number;
  /** Total demand that day: promised orders plus the forecast not already covered by them. */
  demand: number;
  /** What actually went out (demand, capped by stock). */
  sold: number;
  /** Stock that crossed the six-month line that day and stopped counting. */
  crossedLine: number;
  /** Promised units that couldn't be filled that day. */
  shortfall: number;
};

export type Projection = {
  start: number;
  days: ProjectionDay[];
  /** First day stock hits 0 while there is demand; null if it never does. */
  runOut: ISODate | null;
  /** Promised units (customer orders, expected orders) that couldn't be filled. */
  bookedShortfall: number;
  /** Forecast sales that couldn't be filled. Lost, not carried forward. */
  lostSales: number;
  nextArrival: { date: ISODate; qty: number } | null;
};

export type ProjectionInput = {
  asOf: ISODate;
  pool: PoolLot[];
  arrivals: Arrival[];
  booked: Booked[];
  forecast: Forecast;
  horizon?: number;
};

/**
 * Each week's demand is the larger of the forecast and the customer orders shipping that week
 * (customer orders are part of normal demand, not extra on top of it), plus any big orders Dana
 * expects, which are one-offs on top of normal sales. Promised orders leave on their date;
 * whatever forecast is left over is spread over the week like the forecast.
 * Each day: lots crossing the six-month line leave, arrivals land, promised orders go out,
 * then the rest of the forecast. Stock is sold oldest expiry first and never goes below 0.
 */
export function project(input: ProjectionInput): Projection {
  const { asOf, forecast } = input;
  const horizon = input.horizon ?? HORIZON_DAYS;
  const pool: PoolLot[] = input.pool.map((l) => ({ ...l }));

  const fc: number[] = [];
  const bk: number[] = new Array(horizon).fill(0);
  const ex: number[] = new Array(horizon).fill(0);
  const arr: number[] = new Array(horizon).fill(0);
  for (let i = 0; i < horizon; i++) fc.push(forecast(addDays(asOf, i)));
  for (const b of input.booked) {
    const i = Math.max(0, diffDays(asOf, b.date));
    if (i >= horizon) continue;
    bk[i] += b.qty;
    if (b.extra) ex[i] += b.qty;
  }
  for (const a of input.arrivals) {
    const i = Math.max(0, diffDays(asOf, a.date));
    if (i < horizon) arr[i] += a.qty;
  }

  // Forecast not already covered by customer orders, per week, spread like the forecast.
  // Expected big orders don't cover any of it: they come on top.
  const extra: number[] = new Array(horizon).fill(0);
  for (let w = 0; w < horizon; w += 7) {
    const end = Math.min(horizon, w + 7);
    let f = 0;
    let b = 0;
    for (let i = w; i < end; i++) {
      f += fc[i];
      b += bk[i] - ex[i];
    }
    const left = Math.max(0, f - b);
    if (f > 0) for (let i = w; i < end; i++) extra[i] = (fc[i] * left) / f;
  }

  const days: ProjectionDay[] = [];
  let runOut: ISODate | null = null;
  let bookedShortfall = 0;
  let lostSales = 0;
  const start = tidy(pool.reduce((s, l) => s + l.qty, 0));

  for (let i = 0; i < horizon; i++) {
    const date = addDays(asOf, i);
    let crossedLine = 0;
    for (const lot of pool) {
      if (lot.qty > 0 && lot.lineDate !== null && lot.lineDate <= date) {
        crossedLine += lot.qty;
        lot.qty = 0;
      }
    }
    if (arr[i] > 0) pool.push({ ref: `arrival-${date}`, src: null, qty: arr[i], expiryDate: null, lineDate: null });

    const bookedSold = takeFifo(pool, bk[i]);
    bookedShortfall += bk[i] - bookedSold;
    const extraSold = takeFifo(pool, extra[i]);
    lostSales += extra[i] - extraSold;

    const stock = tidy(pool.reduce((s, l) => s + l.qty, 0));
    const demand = bk[i] + extra[i];
    if (runOut === null && demand > EPS && stock <= EPS) runOut = date;
    days.push({
      date,
      stock,
      arrived: arr[i],
      booked: bk[i],
      expected: ex[i],
      demand,
      sold: bookedSold + extraSold,
      crossedLine: tidy(crossedLine),
      shortfall: tidy(bk[i] - bookedSold),
    });
  }

  const first = input.arrivals.find((a) => diffDays(asOf, a.date) < horizon);
  const nextArrival = first
    ? {
        date: first.date < asOf ? asOf : first.date,
        qty: input.arrivals.filter((a) => a.date === first.date).reduce((s, a) => s + a.qty, 0),
      }
    : null;

  return { start, days, runOut, bookedShortfall: tidy(bookedShortfall), lostSales: tidy(lostSales), nextArrival };
}

/** Stock at the start of `date` (end of the day before). */
export function stockBefore(p: Projection, asOf: ISODate, date: ISODate): number {
  const i = diffDays(asOf, date);
  if (i <= 0) return p.start;
  return p.days[Math.min(i, p.days.length) - 1].stock;
}
