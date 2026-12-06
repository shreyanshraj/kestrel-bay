// "Left out of the numbers above": late supplier orders and stock that isn't counted,
// grouped so Dana can see at a glance what's missing and what to do about it.

import type { ISODate } from "../dates";
import { weeksLateCount } from "../engine/late";
import type { ItemAnalysis } from "../engine/analyze";
import { effectiveBucket } from "../engine/stock";
import type { World } from "../world";
import { dateText, qtyText, SUPPLIER_NAMES } from "./format";

export type NotCountedKind = "hold" | "expired" | "damaged" | "past_line" | "dead";

export type NotCounted = {
  /** "3 late shipments · 2,447 cases not counted" */
  headline: string;
  late: { code: string; name: string; poNo: string; lineNo: number; qty: string; howLate: string; detail: string }[];
  stock: {
    kind: NotCountedKind;
    label: string;
    total: string;
    /** What to do about it, in one line. */
    hint: string;
    /** Which view of the item panel explains it best. */
    opens: "order" | "stuck";
    items: { code: string; name: string; qty: string }[];
  }[];
};

const KINDS: { kind: NotCountedKind; label: string; hint: string; opens: "order" | "stuck" }[] = [
  { kind: "hold", label: "Quality hold", hint: "Counts once you open the item and mark it as passed.", opens: "order" },
  { kind: "expired", label: "Expired", hint: "Still in BlueTide’s count. Write it off.", opens: "stuck" },
  { kind: "damaged", label: "Damaged", hint: "Can’t be sold.", opens: "order" },
  { kind: "past_line", label: "Under 6 months left", hint: "Customers won’t take it. Listed under Old or slow-moving stock.", opens: "stuck" },
  { kind: "dead", label: "Old “ZZ” items", hint: "Left over from the old system. Listed under Old or slow-moving stock.", opens: "stuck" },
];

/** "1 week late", "3 weeks late" (the same rounding as Late shipments). */
function weeksLate(said: ISODate, asOf: ISODate): string {
  const w = weeksLateCount(said, asOf);
  return w === 1 ? "1 week late" : `${w} weeks late`;
}

export function notCounted(w: World, analyses: ItemAnalysis[]): NotCounted {
  const { asOf } = w;
  const byCode = new Map(analyses.map((a) => [a.code, a]));

  // Late and not counted: no new date from Dana, not marked cancelled or arrived.
  const late = analyses
    .flatMap((a) => a.pos.filter((p) => p.unresolvedLate).map((p) => ({ a, p })))
    .sort((x, y) => (x.p.vendorExpectedDate ?? "").localeCompare(y.p.vendorExpectedDate ?? ""))
    .map(({ a, p }) => {
      const supplier = (SUPPLIER_NAMES[p.vendorCode] ?? p.vendorCode).replace(/ \(.*\)$/, "");
      return {
        code: a.code,
        name: a.item.displayName,
        poNo: p.poNo,
        lineNo: p.lineNo,
        qty: qtyText(p.openQty, a.item.sellUom),
        howLate: p.vendorExpectedDate ? weeksLate(p.vendorExpectedDate, asOf) : "late",
        detail: `${supplier} said ${p.vendorExpectedDate ? dateText(p.vendorExpectedDate, asOf) : "no date"}; no new date yet`,
      };
    });

  // Stock not counted, by reason, with releases applied (a released lot drops out of "hold").
  const released = new Set(w.input.releasedLots);
  const sums = new Map<NotCountedKind, Map<string, number>>();
  for (const lot of w.input.lots) {
    const a = byCode.get(lot.itemCode);
    if (!a || lot.qty <= 0) continue;
    const bucket = effectiveBucket(lot, released, asOf);
    if (!KINDS.some((k) => k.kind === bucket)) continue;
    const perItem = sums.get(bucket as NotCountedKind) ?? new Map<string, number>();
    perItem.set(lot.itemCode, (perItem.get(lot.itemCode) ?? 0) + lot.qty);
    sums.set(bucket as NotCountedKind, perItem);
  }

  let allCases = 0;
  const stock: NotCounted["stock"] = [];
  for (const k of KINDS) {
    const perItem = sums.get(k.kind);
    if (!perItem) continue;
    let cases = 0;
    let looseLb = 0;
    const items = [...perItem.entries()]
      .map(([code, qty]) => {
        const a = byCode.get(code)!;
        if (a.item.sellUom === "CS") cases += qty;
        else if (a.item.lbPerCase) cases += qty / a.item.lbPerCase;
        else looseLb += qty;
        return { code, name: a.item.displayName, qty: qtyText(qty, a.item.sellUom), sortQty: a.item.sellUom === "CS" ? qty : qty / (a.item.lbPerCase ?? 1) };
      })
      .sort((x, y) => y.sortQty - x.sortQty)
      .map(({ sortQty: _, ...rest }) => rest);
    allCases += cases;
    const total = [cases > 0 ? qtyText(cases, "CS") : null, looseLb > 0 ? qtyText(looseLb, "LB") : null].filter(Boolean).join(" and ");
    stock.push({ ...k, total, items });
  }

  const parts: string[] = [];
  if (late.length) parts.push(`${late.length} late ${late.length === 1 ? "shipment" : "shipments"}`);
  if (allCases > 0) parts.push(`${qtyText(allCases, "CS")} of stock not counted`);
  return { headline: parts.join(" · ") || "Everything is counted.", late, stock };
}
