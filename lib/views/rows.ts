// One row per item for the two main lists, in Dana's words. Pure: engine results in, text out.

import { addDays, type ISODate } from "../dates";
import type { ItemAnalysis, PrimaryStatus } from "../engine/analyze";
import type { StuckReason } from "../engine/stuck";
import type { World } from "../world";
import { dateText, fromNow, hasHave, leadText, LOCATION_NAMES, money, qtyText, SUPPLIER_NAMES, type Tone } from "./format";

export const STATUS_LABELS: Record<PrimaryStatus, { label: string; tone: Tone }> = {
  short: { label: "Runs out before a new order could arrive", tone: "red" },
  late_covered: { label: "Covered only by a late shipment", tone: "amber" },
  now: { label: "Order today", tone: "red" },
  soon: { label: "Order soon", tone: "amber" },
  handled: { label: "Handled", tone: "blue" },
  older_stock: { label: "Selling older stock", tone: "purple" },
  ok: { label: "Covered", tone: "green" },
  no_demand: { label: "Not selling", tone: "grey" },
  stopped: { label: "No longer sold", tone: "grey" },
};

export type Stat = { label: string; value: string; sub: string };
export type Flag = { kind: "late" | "hold" | "high_returns" | "unconverted_po"; text: string };

export type Supplier = { code: string; name: string; lead: string };

export function supplierOf(a: ItemAnalysis, w: World): Supplier {
  const code = a.item.vendorCode;
  const name = SUPPLIER_NAMES[code] ?? w.vendors.find((v) => v.code === code)?.name ?? code;
  return { code, name, lead: leadText(a.leadDays) };
}

const approx = (d: ISODate, asOf: ISODate) => `~${dateText(d, asOf)}`;

// ---------- The four numbers on every row ----------

export function freeToSellStat(a: ItemAnalysis): Stat {
  const u = a.item.sellUom;
  const { onHand, committed, available } = a.stock;
  return {
    label: "Free to sell",
    value: qtyText(Math.max(0, available), u),
    sub: `${Math.round(onHand).toLocaleString("en-US")} in stock, ${Math.round(committed).toLocaleString("en-US")} promised${
      available < 0 ? " (more than you have)" : ""
    }`,
  };
}

export function runsOutStat(a: ItemAnalysis, asOf: ISODate): Stat {
  const r = a.projection.runOut;
  if (r === null) return { label: "Runs out", value: "Not in the next 6 months", sub: "" };
  if (r <= asOf) {
    return { label: "Runs out", value: "Out now", sub: a.stock.available < 0 ? "promised more than you have" : "nothing left to sell" };
  }
  return { label: "Runs out", value: approx(r, asOf), sub: fromNow(r, asOf) };
}

/** Next thing coming in, counted or not. */
export function alreadyOrderedStat(a: ItemAnalysis, asOf: ISODate): Stat {
  const u = a.item.sellUom;
  const next = a.projection.nextArrival;
  if (next) return { label: "Already ordered", value: qtyText(next.qty, u), sub: `arrives ${approx(next.date, asOf)}` };
  const late = a.pos.filter((p) => p.unresolvedLate);
  if (late.length) {
    return { label: "Already ordered", value: qtyText(late.reduce((s, p) => s + p.openQty, 0), u), sub: "late, no date" };
  }
  return { label: "Already ordered", value: "Nothing", sub: "no order placed" };
}

export function orderStat(a: ItemAnalysis, asOf: ISODate): Stat {
  const u = a.item.sellUom;
  const s = a.status;
  const label = "Order this much";
  if (a.primary === "handled") return { label, value: "Handled", sub: "you told the app you ordered it" };
  if (a.primary === "older_stock") return { label, value: "None", sub: "selling the older stock first" };
  if (a.primary === "late_covered" || (a.order && s.callSupplier)) {
    return { label, value: "Call supplier", sub: "check on the late order first" };
  }
  if (a.order && s.suggestedQty) {
    return {
      label,
      value: qtyText(s.suggestedQty, u),
      sub: a.order === "now" ? `would arrive ${approx(s.arrivalIfOrdered!, asOf)}` : `order by ${dateText(s.orderByDate!, asOf)}`,
    };
  }
  if (a.primary === "short") {
    return { label, value: "Too late to order", sub: `a new order would arrive ${approx(s.earliestArrival, asOf)}` };
  }
  if (s.orderByDate) return { label, value: "Not yet", sub: `order by about ${dateText(s.orderByDate, asOf)}` };
  return { label, value: "Not yet", sub: "nothing needed for 6 months" };
}

// ---------- One-sentence summary and flags ----------

export function summary(a: ItemAnalysis, w: World): string {
  const { asOf } = w;
  const u = a.item.sellUom;
  const s = a.status;
  const next = a.projection.nextArrival;
  switch (a.primary) {
    case "short": {
      const nextPart = next ? `; your next shipment lands ${approx(next.date, asOf)}` : "; nothing else is on order";
      return `Runs out ${approx(a.projection.runOut!, asOf)}, before a new order could arrive (${approx(s.earliestArrival, asOf)})${nextPart}.`;
    }
    case "late_covered": {
      const late = a.latePos.filter((p) => p.unresolvedLate);
      const which = late.map((p) => `${p.poNo}, ${qtyText(p.openQty, u)}`).join("; ");
      return `Covered only if the late shipment shows up: ${which}, no date from supplier.`;
    }
    case "now":
    case "soon": {
      const dip = addDays(s.orderByDate!, a.leadDays);
      const when = a.primary === "now" ? "Order today" : `Order by ${dateText(s.orderByDate!, asOf)}`;
      return `${when}: without a new order you drop below the least you want to keep ${approx(dip, asOf)}.`;
    }
    case "older_stock":
      return `Still holding ${qtyText(a.stock.pastLine, u)} with under six months left; no reorder while they sell.`;
    case "handled": {
      const m = w.manualOrders.find((x) => x.itemCode === a.code);
      return m?.qty ? `You've handled this: ${qtyText(m.qty, u)} arriving ${approx(m.eta, asOf)}.` : "You've handled this.";
    }
    case "ok": {
      if (a.projection.runOut) return `Covered until ${approx(a.projection.runOut, asOf)}${s.orderByDate ? `; order by about ${dateText(s.orderByDate, asOf)}` : ""}.`;
      return "Covered for the next 6 months.";
    }
    default:
      return "Hasn't sold in the last 8 weeks.";
  }
}

/** What to do about a Short item. */
export function shortAction(a: ItemAnalysis): string | null {
  if (a.primary !== "short") return null;
  const steps: string[] = [];
  if (a.projection.nextArrival || a.latePos.length) steps.push("chase the shipment that's coming");
  if (a.stock.hold > 0) steps.push("check the quality hold");
  steps.push("warn sales");
  const text = steps.length > 1 ? `${steps.slice(0, -1).join(", ")} and ${steps[steps.length - 1]}` : steps[0];
  const lead = a.order
    ? `An order today only helps from ${dateText(a.status.earliestArrival, a.projection.days[0].date)}`
    : "Ordering can't fix this in time";
  return `${lead}: ${text}.`;
}

export function flags(a: ItemAnalysis, w: World): Flag[] {
  const u = a.item.sellUom;
  const out: Flag[] = [];
  for (const p of a.latePos) {
    if (p.followup?.status === "cancelled") continue;
    if (p.countedOn) out.push({ kind: "late", text: `A late shipment (${qtyText(p.openQty, u)}) is now expected ${approx(p.countedOn, w.asOf)}` });
    else if (p.followup?.status === "still_coming") out.push({ kind: "late", text: `Still coming, no date from supplier (${qtyText(p.openQty, u)})` });
    else out.push({ kind: "late", text: `A shipment is late (${qtyText(p.openQty, u)}), no date from supplier` });
  }
  if (a.stock.hold > 0) out.push({ kind: "hold", text: `${qtyText(a.stock.hold, u)} on quality hold, not counted` });
  if (a.returns.high && a.returns.pct !== null) {
    out.push({ kind: "high_returns", text: `High returns: ${Math.round(a.returns.pct)}% of what sold came back` });
  }
  if (a.unconvertedOpenPos.length) {
    out.push({ kind: "unconverted_po", text: "An order in a different unit couldn't be counted: the item has no case weight" });
  }
  return out;
}

/**
 * "Snoozed until Nov 30". The screen shows the item's latest note beside it, so a note
 * Dana wrote on an earlier snooze still shows when she snoozes again without one.
 */
export function snoozeText(a: ItemAnalysis, w: World): string | null {
  return a.snoozedUntil ? `Snoozed until ${dateText(a.snoozedUntil, w.asOf)}` : null;
}

/**
 * Dates the snooze controls offer. Worked out here from AS_OF_DATE, because the browser's
 * own clock must never decide what "next Monday" is.
 */
export function snoozeOptions(asOf: ISODate) {
  const day = new Date(`${asOf}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const toMonday = ((8 - day) % 7) || 7;
  return {
    nextMonday: addDays(asOf, toMonday),
    inTwoWeeks: addDays(asOf, 14),
    earliest: addDays(asOf, 1),
    latest: addDays(asOf, 365),
  };
}

// ---------- Need to order ----------

export type NeedRow = {
  code: string;
  name: string;
  category: string;
  unit: "cases" | "lb";
  supplier: Supplier;
  status: PrimaryStatus;
  statusLabel: string;
  tone: Tone;
  /** Order today / soon line, also on Short rows that need an order. */
  order: { kind: "now" | "soon"; label: string; qty: number | null; callSupplier: boolean } | null;
  summary: string;
  action: string | null;
  flags: Flag[];
  stats: { freeToSell: Stat; runsOut: Stat; alreadyOrdered: Stat; orderThis: Stat };
  latestNote: { text: string; createdAt: string } | null;
  expectedOrders: { id: number; text: string }[];
  handled: { id: number; text: string }[];
  snoozedUntil: ISODate | null;
  /** "Snoozed until Nov 30" */
  snoozeText: string | null;
  /** Shown before "also show covered" / "show snoozed" are ticked. */
  shownByDefault: boolean;
  /** Selling older stock: the row links to its entry under Too much, or getting old. */
  linksToStuck: boolean;
  /** When an order placed today would land (the default date for "I've handled this"). */
  newOrderArrives: ISODate;
};

export function needRow(a: ItemAnalysis, w: World): NeedRow {
  const { asOf } = w;
  const u = a.item.sellUom;
  const st = STATUS_LABELS[a.primary];
  const note = w.notes.find((n) => n.itemCode === a.code);
  return {
    code: a.code,
    name: a.item.displayName,
    category: a.item.category,
    unit: u === "LB" ? "lb" : "cases",
    supplier: supplierOf(a, w),
    status: a.primary,
    statusLabel: st.label,
    tone: st.tone,
    order: a.order
      ? {
          kind: a.order,
          label: a.order === "now" ? "Order today" : `Order by ${dateText(a.status.orderByDate!, asOf)}`,
          qty: a.status.callSupplier ? null : a.status.suggestedQty,
          callSupplier: a.status.callSupplier,
        }
      : null,
    summary: summary(a, w),
    action: shortAction(a),
    flags: flags(a, w),
    stats: {
      freeToSell: freeToSellStat(a),
      runsOut: runsOutStat(a, asOf),
      alreadyOrdered: alreadyOrderedStat(a, asOf),
      orderThis: orderStat(a, asOf),
    },
    latestNote: note ? { text: note.text, createdAt: note.createdAt.toISOString() } : null,
    expectedOrders: a.expectedOrders.map((e) => ({
      id: e.id,
      text: `Expecting ${qtyText(e.qty, u)}${e.customer ? ` for ${e.customer}` : ""} by ${dateText(e.neededBy, asOf)}`,
    })),
    handled: w.manualOrders
      .filter((m) => m.itemCode === a.code)
      .map((m) => ({
        id: m.id,
        text: `You ordered ${m.qty ? qtyText(m.qty, u) : "it"}, arriving ${approx(m.eta, asOf)}${m.note ? `: ${m.note}` : ""}`,
      })),
    snoozedUntil: a.snoozedUntil,
    snoozeText: snoozeText(a, w),
    shownByDefault: a.primary !== "ok" && a.snoozedUntil === null,
    linksToStuck: a.primary === "older_stock",
    newOrderArrives: a.status.earliestArrival,
  };
}

// ---------- Too much, or getting old ----------

export const STUCK_KINDS = {
  write_off: { label: "Write off", tone: "red" as Tone },
  not_selling: { label: "Not selling", tone: "grey" as Tone },
  too_old: { label: "Getting too old", tone: "purple" as Tone },
  expired: { label: "Already expired", tone: "red" as Tone },
};
export type StuckKind = keyof typeof STUCK_KINDS;

export type StuckRow = {
  code: string;
  name: string;
  supplier: Supplier;
  kind: StuckKind;
  kindLabel: string;
  tone: Tone;
  /** The first sentence of `why`, for the row. */
  summary: string;
  why: string;
  qty: Stat;
  expiry: Stat;
  cover: Stat;
  atRisk: { value: number; label: string; qty: string };
  harbor: { qty: number; pallets: number; rent: number | null; text: string | null };
  plan: string | null;
  flags: Flag[];
  latestNote: { text: string; createdAt: string } | null;
};

function stuckKind(a: ItemAnalysis): StuckKind {
  const r = a.stuck.byReason;
  if (a.item.status === "dead" || r.write_off) return "write_off";
  if (a.stuck.notSelling) return "not_selling";
  if (r.too_old || r.getting_old) return "too_old";
  return "expired";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Feb – Apr 2027", or "Oct 2026 – May 2027" across years. */
function monthRange(first: ISODate, last: ISODate): string {
  const [y1, m1] = first.split("-").map(Number);
  const [y2, m2] = last.split("-").map(Number);
  if (y1 === y2 && m1 === m2) return `${MONTHS[m1 - 1]} ${y1}`;
  return y1 === y2 ? `${MONTHS[m1 - 1]} – ${MONTHS[m2 - 1]} ${y2}` : `${MONTHS[m1 - 1]} ${y1} – ${MONTHS[m2 - 1]} ${y2}`;
}

export function stuckWhy(a: ItemAnalysis, asOf: ISODate): string {
  const u = a.item.sellUom;
  const r = a.stuck.byReason;
  const lots = a.stuck.lots;
  const parts: string[] = [];
  if (a.item.status === "dead") return "Left over from the old system; nobody orders it any more.";
  if (r.too_old) {
    const all = lots.filter((l) => l.qty > 0 && l.reason !== "expired").every((l) => l.reason === "too_old");
    parts.push(
      all
        ? "Customers won't buy it with less than 6 months left, and all of it is already past that point."
        : `${qtyText(r.too_old.qty, u)} already ${hasHave(r.too_old.qty, u)} less than 6 months left, so customers won't take it.`,
    );
  }
  if (r.getting_old) {
    const first = lots.filter((l) => l.reason === "getting_old").map((l) => l.lineDate!).sort()[0];
    parts.push(`At the usual pace, ${qtyText(r.getting_old.qty, u)} will still be here when it reaches 6 months left (${approx(first, asOf)}).`);
  }
  if (r.expired) {
    const dates = lots.filter((l) => l.reason === "expired").map((l) => l.expiryDate!).sort();
    parts.push(`${qtyText(r.expired.qty, u)} expired on ${dateText(dates[0], asOf)}, but BlueTide still counts ${Math.round(r.expired.qty) === 1 ? "it" : "them"}.`);
  }
  if (a.stuck.notSelling) parts.unshift(`Nothing has sold in the last 8 weeks${a.item.status !== "active" ? ", and it's no longer sold" : ""}.`);
  return parts.join(" ");
}

export function stuckRow(a: ItemAnalysis, w: World): StuckRow {
  const { asOf } = w;
  const u = a.item.sellUom;
  const kind = stuckKind(a);
  // The lots with a problem (a lot only partly at risk is listed whole, as Dana would see it).
  const listed = a.stuck.lots.filter((l) => l.reason !== null);
  const total = listed.reduce((s, l) => s + l.qty, 0);
  const expiries = listed.map((l) => l.expiryDate).filter((d): d is ISODate => d !== null).sort();
  const first = expiries[0];
  const last = expiries[expiries.length - 1];
  const h = a.stuck.harbor;
  const weekly = a.baselineWeekly;
  const why = stuckWhy(a, asOf);
  const note = w.notes.find((n) => n.itemCode === a.code);
  return {
    code: a.code,
    name: a.item.displayName,
    supplier: supplierOf(a, w),
    kind,
    kindLabel: STUCK_KINDS[kind].label,
    tone: STUCK_KINDS[kind].tone,
    summary: why.match(/^.*?\.(?=\s|$)/)?.[0] ?? why,
    why,
    qty: {
      label: "How much",
      value: qtyText(total, u),
      sub: h.qty <= 0 ? "" : h.qty >= total ? `all at ${LOCATION_NAMES.HCS}` : `${qtyText(h.qty, u)} at ${LOCATION_NAMES.HCS}`,
    },
    expiry: {
      label: "Expires",
      value: !first ? "No date" : first === last ? dateText(first, asOf) : monthRange(first, last),
      sub: a.stuck.byReason.expired && Object.keys(a.stuck.byReason).length === 1 ? "all expired" : a.stuck.byReason.expired ? `${qtyText(a.stuck.byReason.expired.qty, u)} expired` : "",
    },
    // How long this pile would take to sell at the usual pace.
    cover: weekly > 0
      ? { label: "Lasts", value: `${Math.round(total / weekly)} weeks`, sub: `at ${Math.round(weekly)} a week` }
      : { label: "Lasts", value: "Not selling", sub: "" },
    atRisk: { value: a.stuck.atRiskValue, label: money(a.stuck.atRiskValue), qty: qtyText(a.stuck.atRiskQty, u) },
    harbor: {
      qty: h.qty,
      pallets: h.pallets,
      rent: h.rent,
      text: h.qty > 0 ? (h.rent !== null ? `${money(h.rent)} a month at Harbor` : `≈ ${h.pallets} ${h.pallets === 1 ? "pallet" : "pallets"} at Harbor`) : null,
    },
    plan: w.stuckPlans.get(a.code) ?? null,
    flags: flags(a, w).filter((f) => f.kind === "high_returns"),
    latestNote: note ? { text: note.text, createdAt: note.createdAt.toISOString() } : null,
  };
}

export function stuckReasonLabel(r: StuckReason): string {
  return { write_off: "Write off", expired: "Already expired", too_old: "Under six months left", not_selling: "Not selling", getting_old: "Will reach six months left before it sells" }[r];
}
