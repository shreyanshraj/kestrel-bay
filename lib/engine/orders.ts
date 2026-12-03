// What is coming in (purchase orders, orders Dana placed by phone) and what is promised out
// (open customer orders, big orders Dana expects).

import { addDays, maxDate, type ISODate } from "../dates";
import type { EExpectedOrder, EFollowup, EManualOrder, EPo, ESale } from "./types";

export type Arrival = {
  date: ISODate;
  qty: number;
  source: "po" | "manual";
  ref: string;
};

export type PoView = {
  poNo: string;
  lineNo: number;
  vendorCode: string;
  orderDate: ISODate;
  vendorExpectedDate: ISODate | null;
  /** Order date + the real lead time. BlueTide's expected date isn't trusted. */
  etaEstimate: ISODate;
  openQty: number;
  containerNo: string | null;
  /** The supplier's date has passed and it's still open. */
  late: boolean;
  followup: EFollowup | null;
  /** When the projection counts it arriving, or null if it doesn't count it. */
  countedOn: ISODate | null;
  /** Late, with no new date from Dana yet, and not cancelled or arrived: "Call supplier". */
  unresolvedLate: boolean;
};

/**
 * One open PO line as the engine sees it.
 * - Cancelled (Dana said so): not counted.
 * - Arrived (Dana said so): counted today; the stock count just hasn't caught up.
 * - New date from Dana: counted on that date.
 * - Late without a new date: not counted, even if "still coming" (no date, no assumption).
 * - Otherwise: counted on order date + lead time (today at the earliest).
 */
export function poView(line: EPo, followup: EFollowup | null, leadDays: number, asOf: ISODate): PoView | null {
  if (line.status !== "open" || line.openQty === null || line.openQty <= 0) return null;
  const etaEstimate = addDays(line.orderDate, leadDays);
  const late = line.vendorExpectedDate !== null && line.vendorExpectedDate < asOf;
  let countedOn: ISODate | null;
  if (followup?.status === "cancelled") countedOn = null;
  else if (followup?.status === "arrived") countedOn = asOf;
  else if (followup?.etaOverride) countedOn = maxDate(followup.etaOverride, asOf);
  else if (late) countedOn = null;
  else countedOn = maxDate(etaEstimate, asOf);
  return {
    poNo: line.poNo,
    lineNo: line.lineNo,
    vendorCode: line.vendorCode,
    orderDate: line.orderDate,
    vendorExpectedDate: line.vendorExpectedDate,
    etaEstimate,
    openQty: line.openQty,
    containerNo: line.containerNo,
    late,
    followup,
    countedOn,
    unresolvedLate: late && countedOn === null && followup?.status !== "cancelled",
  };
}

export function arrivalsFrom(pos: PoView[], manual: EManualOrder[], asOf: ISODate): Arrival[] {
  const out: Arrival[] = [];
  for (const p of pos) {
    if (p.countedOn) out.push({ date: p.countedOn, qty: p.openQty, source: "po", ref: p.poNo });
  }
  for (const m of manual) {
    if (m.clearedAt == null && m.qty !== null && m.qty > 0) {
      out.push({ date: maxDate(m.eta, asOf), qty: m.qty, source: "manual", ref: `manual-${m.id}` });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export type Booked = { date: ISODate; qty: number; ref: string };

/** Promised demand: open customer orders on their ship date, expected orders on their needed-by date. Past-due leaves today. */
export function bookedFrom(sales: ESale[], expected: EExpectedOrder[], asOf: ISODate): Booked[] {
  const out: Booked[] = [];
  for (const s of sales) {
    if (s.demandFlag === "open" && s.qty > 0) out.push({ date: maxDate(s.shipDate, asOf), qty: s.qty, ref: s.orderNo });
  }
  for (const e of expected) {
    if (e.qty > 0) out.push({ date: maxDate(e.neededBy, asOf), qty: e.qty, ref: `expected-${e.id}` });
  }
  return out;
}
