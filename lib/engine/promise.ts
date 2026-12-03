// 6.7 Promise check, for sales: "Can I promise this order?"

import { addDays, diffDays, fmtShort, type ISODate } from "../dates";
import { projectItem, type ItemContext } from "./analyze";

/** How far ahead a promise can be checked. */
export const PROMISE_MAX_DAYS = 105;
/** How far ahead to look for the date the full quantity would be free. */
export const FULL_QTY_SEARCH_DAYS = 120;

export type PromiseAnswer = {
  answer: "yes" | "partly" | "no";
  /** Free to promise on that date: the lowest projected stock from then until a new order could land. */
  free: number;
  /** First date the full quantity would be free (within 120 days), if any. */
  fullQtyDate: ISODate | null;
  /** When an order placed today would arrive. */
  newOrderArrives: ISODate;
  latePos: { poNo: string; qty: number }[];
  message: string;
};

export function promiseCheck(ctx: ItemContext, qty: number, date: ISODate): PromiseAnswer {
  const { asOf, leadDays } = ctx;
  if (!(qty > 0)) throw new RangeError("Quantity must be more than 0");
  const offset = diffDays(asOf, date);
  if (offset < 0 || offset > PROMISE_MAX_DAYS) {
    throw new RangeError(`Date must be between ${asOf} and ${addDays(asOf, PROMISE_MAX_DAYS)}`);
  }

  // Long enough to look a full lead time past the furthest date searched.
  const horizon = Math.max(offset, FULL_QTY_SEARCH_DAYS) + leadDays + 1;
  const p = projectItem(ctx, { horizon });
  // Promising must not cause a stock-out before a new order could fix it.
  const freeFrom = (i: number) => {
    let min = Infinity;
    for (let j = i; j <= i + leadDays && j < p.days.length; j++) min = Math.min(min, p.days[j].stock);
    return Math.max(0, min);
  };

  const free = freeFrom(offset);
  let fullQtyDate: ISODate | null = null;
  for (let i = offset; i <= FULL_QTY_SEARCH_DAYS; i++) {
    if (freeFrom(i) >= qty - 1e-9) {
      fullQtyDate = addDays(asOf, i);
      break;
    }
  }

  const answer: PromiseAnswer["answer"] = qty <= free + 1e-9 ? "yes" : free > 1e-9 ? "partly" : "no";
  const newOrderArrives = addDays(asOf, leadDays);
  const latePos = ctx.pos.filter((x) => x.unresolvedLate).map((x) => ({ poNo: x.poNo, qty: x.openQty }));

  const year = Number(asOf.slice(0, 4));
  const unit = (n: number) => {
    const r = Math.floor(n);
    return ctx.item.sellUom === "LB" ? `${r.toLocaleString("en-US")} lb` : `${r.toLocaleString("en-US")} ${r === 1 ? "case" : "cases"}`;
  };
  const day = fmtShort(date, year);
  const parts: string[] = [];
  if (answer === "yes") {
    parts.push(`Yes. You can promise ${unit(qty)} for ${day}; about ${unit(free)} are free then.`);
  } else if (answer === "partly") {
    parts.push(`Partly. About ${unit(free)} are free for ${day}.`);
    parts.push(
      fullQtyDate
        ? `The full ${unit(qty)} would be free from ${fmtShort(fullQtyDate, year)}.`
        : `The full ${unit(qty)} won't be free in the next ${FULL_QTY_SEARCH_DAYS} days.`,
    );
  } else {
    parts.push(`No. Nothing is free for ${day}.`);
    if (fullQtyDate) parts.push(`The full ${unit(qty)} would be free from ${fmtShort(fullQtyDate, year)}.`);
    parts.push(`A new order placed today would arrive about ${fmtShort(newOrderArrives, year)}.`);
  }
  for (const l of latePos) parts.push(`A shipment of ${unit(l.qty)} is late, with no date from the supplier.`);
  parts.push("Pricing isn't included.");

  return { answer, free: Math.round(free * 10) / 10, fullQtyDate, newOrderArrives, latePos, message: parts.join(" ") };
}
