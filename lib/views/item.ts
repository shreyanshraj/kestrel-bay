// The item detail panel: why the row says what it says, in Dana's words, plus the numbers behind it.

import { addDays, diffDays, sixMonthLine, type ISODate } from "../dates";
import type { ItemAnalysis } from "../engine/analyze";
import type { Projection } from "../engine/projection";
import { LENT, SEASON_NAMES, seasonOn, type SeasonKey } from "../engine/seasons";
import { effectiveBucket } from "../engine/stock";
import { safetyStock } from "../engine/status";
import type { ESale } from "../engine/types";
import type { World } from "../world";
import { accuracyLine } from "./extras";
import { dateText, hasHave, isAre, leadText, LOCATION_NAMES, qtyText, unitWord, weeksText, type Tone } from "./format";
import {
  alreadyOrderedStat,
  flags,
  freeToSellStat,
  orderStat,
  runsOutStat,
  shortAction,
  snoozeOptions,
  snoozeText,
  STATUS_LABELS,
  stuckRow,
  summary,
  supplierOf,
  type Flag,
  type Stat,
  type StuckRow,
  type Supplier,
} from "./rows";

export type ItemDetail = {
  asOf: ISODate;
  code: string;
  name: string;
  description: string;
  category: string;
  unit: "cases" | "lb";
  supplier: Supplier;
  status: ItemAnalysis["primary"];
  statusLabel: string;
  tone: Tone;
  summary: string;
  /** "What's going on": a short paragraph. */
  why: string;
  flags: Flag[];
  stats: Stat[];
  usualSales: string;
  /** "Forecast check, last 4 weeks: we expected 55 cases a week, you sold 57 (forecast was 4% low)." */
  accuracyLine: string | null;
  seasons: string[];
  returns: { line: string; high: boolean; note: string } | null;
  chart: Chart;
  projection: { date: ISODate; stock: number; arrived: number; demand: number }[];
  lots: LotRow[];
  openOrders: { poNo: string; qty: string; placed: string; text: string; late: boolean; counted: boolean }[];
  manualOrders: { id: number; text: string }[];
  history: { weekStart: ISODate; counted: number; excluded: Partial<Record<ExcludedKind, number>> }[];
  notCounted: string;
  notes: { id: number; text: string; createdAt: string }[];
  expectedOrders: { id: number; qty: number; neededBy: ISODate; customer: string | null; text: string }[];
  snoozedUntil: ISODate | null;
  snoozeText: string | null;
  /** For "Remind me next Monday / in 2 weeks / Pick a date". */
  snoozeOptions: { nextMonday: ISODate; inTwoWeeks: ISODate; earliest: ISODate; latest: ISODate };
  stuck: StuckRow | null;
};

export type Chart = {
  /** One point per week, starting today: stock at the start of that week. */
  points: { date: ISODate; stock: number; safety: number; ifHoldPasses: number | null }[];
  /** When an order placed now (or by the order-by date) would land. */
  orderArrives: ISODate;
  existingOrders: { date: ISODate; qty: number }[];
  seasons: { name: string; start: ISODate; end: ISODate }[];
};

export type LotRow = {
  lotNo: string;
  location: string;
  qty: string;
  expires: string | null;
  note: string;
  counted: boolean;
  /** A quality-hold lot: show "Mark released" (or Undo when already released). */
  hold: "held" | "released" | null;
};

type ExcludedKind = "transfer" | "one_off" | "sample" | "credit" | "cancelled";
const EXCLUDED: ExcludedKind[] = ["transfer", "one_off", "sample", "credit", "cancelled"];

/** Counted and excluded sales by week (Monday weeks ending yesterday), by ship date. */
export function weeklyHistory(sales: ESale[], asOf: ISODate, weeks = 52): ItemDetail["history"] {
  const start = addDays(asOf, -7 * weeks);
  const out: ItemDetail["history"] = Array.from({ length: weeks }, (_, i) => ({
    weekStart: addDays(start, i * 7),
    counted: 0,
    excluded: {},
  }));
  for (const s of sales) {
    if (s.shipDate < start || s.shipDate >= asOf) continue;
    const w = out[Math.floor(diffDays(start, s.shipDate) / 7)];
    if (s.demandFlag === "counted") w.counted += s.qty;
    else if ((EXCLUDED as string[]).includes(s.demandFlag)) {
      const k = s.demandFlag as ExcludedKind;
      w.excluded[k] = (w.excluded[k] ?? 0) + Math.abs(s.qty);
    }
  }
  for (const w of out) {
    w.counted = Math.round(w.counted * 10) / 10;
    for (const k of EXCLUDED) if (w.excluded[k] !== undefined) w.excluded[k] = Math.round(w.excluded[k]! * 10) / 10;
  }
  return out;
}

/** "Not counted as normal sales: ..." over the whole history in the export. */
export function notCountedText(a: ItemAnalysis, sales: ESale[]): string {
  const u = a.item.sellUom;
  const sum = (flag: string) => sales.filter((s) => s.demandFlag === flag && s.shipDate < a.projection.days[0].date);
  const parts: string[] = [];
  const oneOff = sum("one_off");
  if (oneOff.length) parts.push(`the one-time cruise order (${qtyText(oneOff.reduce((t, s) => t + s.qty, 0), u)})`);
  const transfer = sum("transfer");
  if (transfer.length) parts.push(`stock moved between your own buildings (${qtyText(transfer.reduce((t, s) => t + s.qty, 0), u)})`);
  const samples = sum("sample");
  if (samples.length) parts.push(`${samples.length} free sample${samples.length === 1 ? "" : "s"}`);
  const credits = sum("credit");
  if (credits.length) parts.push(`${credits.length} customer return${credits.length === 1 ? "" : "s"}`);
  const cancelled = sum("cancelled");
  if (cancelled.length) parts.push(`${cancelled.length} cancelled order line${cancelled.length === 1 ? "" : "s"}`);
  if (!parts.length) return "Everything in the history counts as normal sales.";
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  return `Not counted as normal sales: ${list}.`;
}

function seasonLines(a: ItemAnalysis): string[] {
  const out: string[] = [];
  for (const key of ["holidays", "lent"] as SeasonKey[]) {
    const f = a.factors[key];
    if (f.source === "none" || Math.abs(f.factor - 1) < 0.1) continue;
    const times = `${f.factor.toFixed(1)}×`;
    const what = f.source === "item" ? a.item.displayName : `similar ${a.item.category.toLowerCase()} items`;
    const skipped = f.source === "item" && f.weeksSkipped > 0 ? " (not counting weeks it was out of stock)" : "";
    out.push(`Last year during ${SEASON_NAMES[key]}, ${what} sold ${times} normal${skipped}.`);
  }
  if (out.length) out.push("That's from one year of history, so treat it as rough.");
  return out;
}

/** "What's going on": the reasoning behind the row, step by step. */
export function whyText(a: ItemAnalysis, w: World): string {
  const { asOf } = w;
  const u = a.item.sellUom;
  const unit = unitWord(u);
  const s = a.status;
  const p = a.projection;
  const out: string[] = [];
  const weekly = Math.round(a.baselineWeekly);

  if (a.primary === "stopped" || a.primary === "no_demand") {
    out.push(`Nothing has sold in the last 8 weeks, so it isn't on the order list.`);
    if (a.stock.onHand > 0 || a.stock.pastLine > 0) out.push(`What's left is under Too much, or getting old.`);
    return out.join(" ");
  }

  const free = a.stock.available;
  out.push(
    free < 0
      ? `Customers have ordered ${qtyText(a.stock.committed, u)}, more than the ${qtyText(a.stock.onHand, u)} you can sell.`
      : `You have ${qtyText(a.stock.onHand, u)} you can sell, and customers have already ordered ${qtyText(a.stock.committed, u)} of it.`,
  );
  if (a.stock.hold > 0) {
    out.push(`Another ${qtyText(a.stock.hold, u)} ${isAre(a.stock.hold, u)} waiting on a quality check, not counted until you mark it released.`);
  }
  if (a.stock.pastLine > 0) {
    out.push(`${qtyText(a.stock.pastLine, u)} ${hasHave(a.stock.pastLine, u)} less than 6 months left, so customers won't take it; that isn't counted either.`);
  }
  out.push(`You usually sell about ${weekly.toLocaleString("en-US")} ${unit} a week.`);

  if (a.primary === "older_stock") {
    out.push(
      `Customers won't take stock with less than 6 months left, but regular accounts do take shorter dates, so I won't suggest reordering while you're still holding it. It's listed under Too much, or getting old.`,
    );
    return out.join(" ");
  }

  if (p.runOut) out.push(`At that rate you run out ${p.runOut <= asOf ? "now" : `about ${dateText(p.runOut, asOf)}`}.`);
  else out.push(`At that rate you're covered for the next 6 months.`);

  const next = p.nextArrival;
  if (next) out.push(`The next shipment, ${qtyText(next.qty, u)}, should land about ${dateText(next.date, asOf)}.`);
  for (const l of a.latePos.filter((x) => x.unresolvedLate)) {
    out.push(`A late order of ${qtyText(l.openQty, u)} has no date from the supplier, so it isn't counted.`);
  }

  out.push(`A new order ${leadText(a.leadDays)}, so the earliest it could land is ${dateText(s.earliestArrival, asOf)}.`);
  if (a.primary === "short") out.push(shortAction(a)!);
  if (a.primary === "late_covered") out.push(`If the late shipment shows up you're fine; call the supplier for a date.`);
  if (a.order && s.suggestedQty) {
    const cover = weeksText(a.cycleDays + a.safetyDays);
    out.push(
      s.callSupplier
        ? `You'd also need to order soon, but check on the late shipment first.`
        : `Order ${qtyText(s.suggestedQty, u)} ${a.order === "now" ? "today" : `by ${dateText(s.orderByDate!, asOf)}`}: that covers ${cover} after it lands, the usual gap between your orders from this supplier plus the least you want to keep.`,
    );
  } else if (a.primary === "ok" && s.orderByDate) {
    out.push(`You don't need to order until about ${dateText(s.orderByDate, asOf)}.`);
  }
  return out.join(" ");
}

function lotNote(bucket: string, location: string, expiry: ISODate | null, asOf: ISODate, released: boolean): string {
  switch (bucket) {
    case "hold":
      return "Waiting on a quality check, not counted";
    case "damaged":
      return "Damaged, not counted";
    case "dead":
      return "Old item, left over from the old system";
    case "expired":
      return `Expired ${expiry ? dateText(expiry, asOf) : ""}, not counted`.replace("  ", " ");
    case "past_line":
      return "Less than 6 months left; customers won't take it";
    case "adjustment":
      return "Stock-count correction";
  }
  const notes: string[] = [];
  if (released) notes.push("Released from quality hold");
  if (expiry && sixMonthLine(expiry) <= addDays(asOf, 180)) notes.push(`Reaches 6 months left on ${dateText(sixMonthLine(expiry), asOf)}`);
  if (location === "HCS") notes.push("Costs rent at Harbor");
  return notes.join("; ");
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function chartOf(a: ItemAnalysis, w: World, alt: Projection | null): Chart {
  const { asOf } = w;
  const forecast = (d: ISODate) => {
    const season = seasonOn(d);
    return (a.baselineWeekly / 7) * (season ? a.factors[season].factor : 1);
  };
  const stockAt = (p: Projection, i: number) => (i === 0 ? p.start : p.days[i - 1].stock);
  const points: Chart["points"] = [];
  for (let i = 0; i < a.projection.days.length; i += 7) {
    const date = addDays(asOf, i);
    points.push({
      date,
      stock: round1(stockAt(a.projection, i)),
      safety: round1(safetyStock(forecast, a.safetyDays, date)),
      ifHoldPasses: alt ? round1(stockAt(alt, i)) : null,
    });
  }
  const end = addDays(asOf, a.projection.days.length);
  const seasons: Chart["seasons"] = [];
  for (let y = Number(asOf.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
    const windows: [string, ISODate, ISODate][] = [["Holidays", `${y}-12-01`, `${y}-12-24`]];
    if (LENT[y]) windows.push(["Lent", LENT[y][0], LENT[y][1]]);
    for (const [name, s, e] of windows) if (e >= asOf && s < end) seasons.push({ name, start: s, end: e });
  }
  return {
    points,
    orderArrives: a.status.arrivalIfOrdered ?? a.status.earliestArrival,
    existingOrders: a.projection.days.filter((d) => d.arrived > 0).map((d) => ({ date: d.date, qty: d.arrived })),
    seasons: seasons.sort((x, y) => (x.start < y.start ? -1 : 1)),
  };
}

export function itemDetail(a: ItemAnalysis, w: World, alt: Projection | null): ItemDetail {
  const { asOf } = w;
  const u = a.item.sellUom;
  const st = STATUS_LABELS[a.primary];
  const sales = w.input.sales.filter((s) => s.itemCode === a.code);
  const lots = w.input.lots.filter((l) => l.itemCode === a.code);
  const released = new Set(w.input.releasedLots);
  const r = a.returns;
  const stuck = stuckRow(a, w);

  return {
    asOf,
    code: a.code,
    name: a.item.displayName,
    description: w.descriptions.get(a.code) ?? a.item.displayName,
    category: a.item.category,
    unit: u === "LB" ? "lb" : "cases",
    supplier: supplierOf(a, w),
    status: a.primary,
    statusLabel: st.label,
    tone: st.tone,
    summary: summary(a, w),
    why: whyText(a, w),
    flags: flags(a, w),
    stats: [freeToSellStat(a), runsOutStat(a, asOf), alreadyOrderedStat(a, asOf), orderStat(a, asOf)],
    usualSales: `You usually sell about ${Math.round(a.baselineWeekly).toLocaleString("en-US")} ${unitWord(u)} a week (the last 8 weeks).`,
    accuracyLine: accuracyLine(a, w),
    seasons: seasonLines(a),
    returns:
      r.returned > 0 && r.pct !== null
        ? {
            line: `${qtyText(r.returned, u)} returned in the last 12 months, ${r.pct < 1 ? r.pct.toFixed(1) : Math.round(r.pct)}% of what sold.`,
            high: r.high,
            note: "We can't tell which shipment these came from.",
          }
        : null,
    chart: chartOf(a, w, alt),
    projection: a.projection.days.map((d) => ({ date: d.date, stock: round1(d.stock), arrived: round1(d.arrived), demand: round1(d.demand) })),
    lots: lots
      .filter((l) => l.qty !== 0)
      .sort((x, y) => (x.expiryDate ?? "9999") < (y.expiryDate ?? "9999") ? -1 : 1)
      .map((l) => {
        const bucket = effectiveBucket(l, released, asOf);
        const isReleased = l.bucket === "hold" && released.has(l.lotNo);
        return {
          lotNo: l.lotNo,
          location: LOCATION_NAMES[l.location] ?? l.location,
          qty: qtyText(l.qty, u),
          expires: l.expiryDate ? dateText(l.expiryDate, asOf) : null,
          note: lotNote(bucket, l.location, l.expiryDate, asOf, isReleased),
          counted: bucket === "sellable" || bucket === "adjustment",
          hold: l.bucket === "hold" ? (isReleased ? "released" : "held") : null,
        };
      }),
    openOrders: a.pos.map((p) => {
      const said = p.vendorExpectedDate ? `Supplier said ${dateText(p.vendorExpectedDate, asOf)}.` : "";
      let text: string;
      if (p.followup?.status === "cancelled") text = "You marked it cancelled, so it isn't counted.";
      else if (p.followup?.status === "arrived") text = "You marked it arrived.";
      else if (p.late && !p.countedOn) text = `${said} It's late and has no new date, so it isn't counted.`;
      else if (p.followup?.etaOverride) text = `${said} You said it's now coming about ${dateText(p.countedOn!, asOf)}.`;
      else text = `${said} Expect it around ${dateText(p.countedOn!, asOf)}.`;
      return {
        poNo: p.poNo,
        qty: qtyText(p.openQty, u),
        placed: `placed ${dateText(p.orderDate, asOf)}`,
        text: text.trim(),
        late: p.late,
        counted: p.countedOn !== null,
      };
    }),
    manualOrders: w.manualOrders
      .filter((m) => m.itemCode === a.code)
      .map((m) => ({ id: m.id, text: `You ordered ${m.qty ? qtyText(m.qty, u) : "it"}, arriving about ${dateText(m.eta, asOf)}${m.note ? `: ${m.note}` : ""}` })),
    history: weeklyHistory(sales, asOf),
    notCounted: notCountedText(a, sales),
    notes: w.notes.filter((n) => n.itemCode === a.code).map((n) => ({ id: n.id, text: n.text, createdAt: n.createdAt.toISOString() })),
    expectedOrders: w.expectedOrders
      .filter((e) => e.itemCode === a.code)
      .map((e) => ({
        id: e.id,
        qty: e.qty,
        neededBy: e.neededBy,
        customer: e.customer,
        text: `${qtyText(e.qty, u)}${e.customer ? ` for ${e.customer}` : ""} by ${dateText(e.neededBy, asOf)}`,
      })),
    snoozedUntil: a.snoozedUntil,
    snoozeText: snoozeText(a, w),
    snoozeOptions: snoozeOptions(asOf),
    stuck: a.stuck.atRiskQty > 0 ? stuck : null,
  };
}
