// 6.4 Status (need to order) and 6.5 suggested order quantity.

import { addDays, maxDate, type ISODate } from "../dates";
import { forecastOver, type Forecast } from "./demand";
import { stockBefore, type Projection } from "./projection";
import type { Uom } from "./types";

/** "Sell old stock first" applies while stock with under 6 months left is at least this many weeks of demand (our call). */
export const OLDER_STOCK_MIN_WEEKS = 2;
/** "Order soon" window. */
export const SOON_DAYS = 14;

export type OrderStatus = "now" | "soon" | "ok";

export type StatusInput = {
  asOf: ISODate;
  uom: Uom;
  baselineWeekly: number;
  /**
   * Stock with under 6 months left. At OLDER_STOCK_MIN_WEEKS of demand or more, the item is judged
   * with that stock sold first (the projection passed in must already count it), and shows
   * "Sell old stock first" unless it still runs out or needs an order.
   */
  pastLineQty: number;
  forecast: Forecast;
  leadDays: number;
  cycleDays: number;
  safetyDays: number;
  projection: Projection;
  /** The same projection with every unresolved late PO line landing today (the best case). */
  bestCase: Projection | null;
  hasUnresolvedLate: boolean;
};

export type StatusResult = {
  kind: "no_demand" | "older_stock" | "judged";
  earliestArrival: ISODate;
  /** Runs out before a new order could arrive. */
  short: boolean;
  /** Would be short, except for a late shipment with no date. Replaces `short`. */
  lateCovered: boolean;
  order: OrderStatus | null;
  orderByDate: ISODate | null;
  /** When an order placed by the order-by date would land. */
  arrivalIfOrdered: ISODate | null;
  /** Rounded; only for now/soon. */
  suggestedQty: number | null;
  /** A late PO isn't resolved: suggest calling the supplier instead of a number. */
  callSupplier: boolean;
};

/** "The least you want to keep" on a given day: safety days × that day's forecast. */
export function safetyStock(forecast: Forecast, safetyDays: number, d: ISODate): number {
  return safetyDays * forecast(d);
}

/** First day on or after the earliest arrival that stock drops below the safety level, minus the lead time. */
export function orderByDate(p: Projection, forecast: Forecast, leadDays: number, safetyDays: number): ISODate | null {
  for (let i = leadDays; i < p.days.length; i++) {
    const day = p.days[i];
    if (day.stock < safetyStock(forecast, safetyDays, day.date) - 1e-9) return addDays(day.date, -leadDays);
  }
  return null;
}

/** Round up to whole cases, or to the next 100 lb for items sold by the pound. Never negative. */
export function roundOrder(qty: number, uom: Uom): number {
  if (qty <= 1e-9) return 0;
  return uom === "LB" ? Math.ceil(qty / 100) * 100 : Math.ceil(qty - 1e-9);
}

/**
 * Forecast from when the order would arrive through one order cycle plus safety stock, plus any
 * expected big orders due in that time, minus what will still be on hand then, plus promised
 * orders that couldn't be filled before it arrives (those customers are waiting for it).
 *
 * Only shortfalls before the arrival count. A customer order due after the arrival is already
 * inside the forecast for those weeks (a week's demand is the larger of forecast and customer
 * orders), so adding it again would count it twice. Expected big orders come on top of the
 * forecast, so those are added.
 */
export function suggestedQty(
  s: Pick<StatusInput, "asOf" | "uom" | "forecast" | "leadDays" | "cycleDays" | "safetyDays" | "projection">,
  orderBy: ISODate,
): { qty: number; arrival: ISODate } {
  const arrival = addDays(maxDate(s.asOf, orderBy), s.leadDays);
  const coverEnd = addDays(arrival, s.cycleDays + s.safetyDays);
  const expected = s.projection.days.filter((d) => d.date >= arrival && d.date < coverEnd).reduce((sum, d) => sum + d.expected, 0);
  const need = forecastOver(s.forecast, arrival, s.cycleDays + s.safetyDays) + expected;
  const onHandThen = Math.max(0, stockBefore(s.projection, s.asOf, arrival));
  const waiting = s.projection.days.filter((d) => d.date < arrival).reduce((sum, d) => sum + d.shortfall, 0);
  return { qty: roundOrder(need - onHandThen + waiting, s.uom), arrival };
}

/** Enough stock with under 6 months left to sell it before reordering. */
export function holdsOldStock(pastLineQty: number, baselineWeekly: number): boolean {
  return baselineWeekly > 0 && pastLineQty > 0 && pastLineQty >= OLDER_STOCK_MIN_WEEKS * baselineWeekly;
}

export function judgeStatus(s: StatusInput): StatusResult {
  const earliestArrival = addDays(s.asOf, s.leadDays);
  const none: StatusResult = {
    kind: "no_demand",
    earliestArrival,
    short: false,
    lateCovered: false,
    order: null,
    orderByDate: null,
    arrivalIfOrdered: null,
    suggestedQty: null,
    callSupplier: false,
  };
  if (s.baselineWeekly <= 0) return none;

  const isShort = (p: Projection) => p.runOut !== null && p.runOut < earliestArrival;
  const shortNow = isShort(s.projection);
  const lateCovered = shortNow && s.bestCase !== null && !isShort(s.bestCase);

  let order: OrderStatus = "ok";
  const orderBy = orderByDate(s.projection, s.forecast, s.leadDays, s.safetyDays);
  let qty: number | null = null;
  let arrival: ISODate | null = null;
  if (orderBy !== null) {
    if (orderBy <= s.asOf) order = "now";
    else if (orderBy <= addDays(s.asOf, SOON_DAYS)) order = "soon";
    if (order !== "ok") {
      const sug = suggestedQty(s, orderBy);
      // A now/soon row never shows 0: if there's nothing to order, it isn't due yet.
      if (sug.qty <= 0) order = "ok";
      else {
        qty = sug.qty;
        arrival = sug.arrival;
      }
    }
  }

  // Holding old stock, and with it sold first nothing runs short and no order is due yet:
  // "Sell old stock first", with no suggestion. Otherwise the usual status applies.
  if (holdsOldStock(s.pastLineQty, s.baselineWeekly) && !shortNow && order === "ok") {
    return { ...none, kind: "older_stock", orderByDate: orderBy };
  }

  return {
    kind: "judged",
    earliestArrival,
    short: shortNow && !lateCovered,
    lateCovered,
    order,
    orderByDate: orderBy,
    arrivalIfOrdered: arrival ?? (orderBy ? addDays(maxDate(s.asOf, orderBy), s.leadDays) : null),
    suggestedQty: qty,
    callSupplier: s.hasUnresolvedLate,
  };
}
