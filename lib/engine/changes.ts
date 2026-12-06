// 6.11 What changed since last Monday, from the data alone: what arrived, what Dana ordered,
// and what was due but hasn't come. "Today" is fixed, so there's no earlier run to compare with.

import { addDays, type ISODate } from "../dates";
import type { PoView } from "./orders";

export type ChangesInput = {
  asOf: ISODate;
  receivedLots: { itemCode: string; qty: number; receivedDate: ISODate; bucket: string; released: boolean }[];
  poOrdered: { poNo: string; vendorCode: string; itemCode: string; orderDate: ISODate; qtyOrdered: number | null; status: string }[];
  openPos: (PoView & { itemCode: string })[];
};

export type Changes = {
  /** The last 7 days: last Monday to yesterday. */
  window: [ISODate, ISODate];
  arrived: { itemCode: string; date: ISODate; qty: number; onHold: boolean }[];
  ordered: { vendorCode: string; lines: { poNo: string; itemCode: string; date: ISODate; qty: number | null }[] }[];
  /** Still open, and the supplier's date or the usual-delivery-time estimate fell in the window. */
  dueNotHere: { po: PoView; itemCode: string; dueOn: ISODate }[];
};

export function whatChanged(c: ChangesInput): Changes {
  const start = addDays(c.asOf, -7);
  const end = addDays(c.asOf, -1);
  const inWindow = (d: ISODate | null) => d !== null && d >= start && d <= end;

  const arrivedMap = new Map<string, Changes["arrived"][number]>();
  for (const l of c.receivedLots) {
    if (!inWindow(l.receivedDate) || l.qty <= 0) continue;
    const key = `${l.itemCode}|${l.receivedDate}`;
    const row = arrivedMap.get(key) ?? { itemCode: l.itemCode, date: l.receivedDate, qty: 0, onHold: false };
    row.qty += l.qty;
    row.onHold ||= l.bucket === "hold" && !l.released;
    arrivedMap.set(key, row);
  }

  const orderedMap = new Map<string, Changes["ordered"][number]["lines"]>();
  for (const p of c.poOrdered) {
    if (!inWindow(p.orderDate) || p.status === "cancelled") continue;
    const lines = orderedMap.get(p.vendorCode) ?? [];
    lines.push({ poNo: p.poNo, itemCode: p.itemCode, date: p.orderDate, qty: p.qtyOrdered });
    orderedMap.set(p.vendorCode, lines);
  }

  const dueNotHere: Changes["dueNotHere"] = [];
  for (const p of c.openPos) {
    if (p.followup?.status === "cancelled" || p.followup?.status === "arrived") continue;
    const dueOn = [p.vendorExpectedDate, p.etaEstimate].find(inWindow);
    if (dueOn) dueNotHere.push({ po: p, itemCode: p.itemCode, dueOn });
  }

  return {
    window: [start, end],
    arrived: [...arrivedMap.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.qty - a.qty)),
    ordered: [...orderedMap.entries()]
      .map(([vendorCode, lines]) => ({ vendorCode, lines: lines.sort((a, b) => a.date.localeCompare(b.date)) }))
      .sort((a, b) => b.lines.length - a.lines.length),
    dueNotHere: dueNotHere.sort((a, b) => a.dueOn.localeCompare(b.dueOn)),
  };
}
