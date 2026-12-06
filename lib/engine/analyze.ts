// Puts the engine together for each item: stock, demand, projection, status, suggestion,
// stuck stock and returns. Pure: plain objects in, plain objects out.

import type { ISODate } from "../dates";
import { cycleDaysFor, leadDaysFor, safetyDaysFor } from "../settings";
import { baselineWeekly, makeForecast, seasonalFactors, type Forecast, type ItemFactors } from "./demand";
import { arrivalsFrom, bookedFrom, poView, type Arrival, type Booked, type PoView } from "./orders";
import { horizonFor, project, type Projection } from "./projection";
import { returnsFor, type ReturnsResult } from "./returns";
import { holdsOldStock, judgeStatus, SOON_DAYS, type StatusResult } from "./status";
import { sellablePool, stockSummary, type PoolLot, type StockSummary } from "./stock";
import { stuckStock, type StuckResult } from "./stuck";
import type { EExpectedOrder, EItem, ELot, EManualOrder, EngineInput, EPo, ESale } from "./types";

export type ItemContext = {
  asOf: ISODate;
  item: EItem;
  leadDays: number;
  cycleDays: number;
  safetyDays: number;
  /** Days to look ahead: six months, or longer when the delivery time and order cycle need it. */
  horizon: number;
  lots: ELot[];
  sales: ESale[];
  released: ReadonlySet<string>;
  stock: StockSummary;
  baselineWeekly: number;
  factors: ItemFactors;
  forecast: Forecast;
  pos: PoView[];
  /** Open PO lines in another unit that couldn't be converted (no case weight): not counted. */
  unconvertedOpenPos: EPo[];
  manualOrders: EManualOrder[];
  expectedOrders: EExpectedOrder[];
  snoozedUntil: ISODate | null;
  pool: PoolLot[];
  /** The same pool, plus stock with under 6 months left sold first (for items holding old stock). */
  oldStockPool: PoolLot[];
  arrivals: Arrival[];
  booked: Booked[];
  highReturnsPct: number;
  casesPerPallet: number;
  harborRatePerPallet: number | null;
};

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/**
 * Everything each frozen item needs, worked out once. Fresh items are left out entirely.
 * `only`: build just that item's context (seasonal factors still look at its whole category).
 */
export function buildContexts(input: EngineInput, { only }: { only?: string } = {}): Map<string, ItemContext> {
  const { asOf, settings } = input;
  const items = input.items.filter((i) => !i.isFresh);
  const lotsBy = groupBy(input.lots, (l) => l.itemCode);
  const salesBy = groupBy(input.sales, (s) => s.itemCode);
  const posBy = groupBy(input.poLines, (p) => p.itemCode);
  const manualBy = groupBy(input.manualOrders.filter((m) => m.clearedAt == null), (m) => m.itemCode);
  const expectedBy = groupBy(input.expectedOrders, (e) => e.itemCode);
  const followups = new Map(input.followups.map((f) => [f.poNo, f]));
  const snoozes = new Map(input.snoozes.map((s) => [s.itemCode, s.until]));
  const released = new Set(input.releasedLots);
  const factors = seasonalFactors(items.filter((i) => i.status !== "dead"), salesBy, asOf);

  const out = new Map<string, ItemContext>();
  for (const item of items) {
    if (only !== undefined && item.code !== only) continue;
    const leadDays = leadDaysFor(settings, item.vendorCode);
    const cycleDays = cycleDaysFor(settings, item.vendorCode);
    const safetyDays = safetyDaysFor(settings, item.vendorCode);

    const lots = lotsBy.get(item.code) ?? [];
    const sales = salesBy.get(item.code) ?? [];
    const poLines = posBy.get(item.code) ?? [];
    const manualOrders = manualBy.get(item.code) ?? [];
    const expectedOrders = expectedBy.get(item.code) ?? [];
    const weekly = baselineWeekly(sales, asOf);
    const itemFactors = factors.get(item.code) ?? noFactors(asOf);
    const forecast = makeForecast(weekly, itemFactors);
    const pos = poLines
      .map((p) => poView(p, followups.get(p.poNo) ?? null, p.vendorCode === item.vendorCode ? leadDays : leadDaysFor(settings, p.vendorCode), asOf))
      .filter((p): p is PoView => p !== null);
    const until = snoozes.get(item.code) ?? null;

    out.set(item.code, {
      asOf,
      item,
      leadDays,
      cycleDays,
      safetyDays,
      horizon: horizonFor(leadDays, cycleDays, safetyDays, SOON_DAYS),
      lots,
      sales,
      released,
      stock: stockSummary(lots, sales, released, asOf),
      baselineWeekly: weekly,
      factors: itemFactors,
      forecast,
      pos,
      unconvertedOpenPos: poLines.filter((p) => p.status === "open" && p.openQty === null),
      manualOrders,
      expectedOrders,
      snoozedUntil: until !== null && until > asOf ? until : null,
      pool: sellablePool(lots, released, asOf),
      oldStockPool: sellablePool(lots, released, asOf, { oldStockFirst: true }),
      arrivals: arrivalsFrom(pos, manualOrders, asOf),
      booked: bookedFrom(sales, expectedOrders, asOf),
      highReturnsPct: settings.high_returns_pct,
      casesPerPallet: settings.cases_per_pallet,
      harborRatePerPallet: settings.harbor_rate_per_pallet,
    });
  }
  return out;
}

function noFactors(asOf: ISODate): ItemFactors {
  const none = { factor: 1, source: "none" as const, window: [asOf, asOf] as [ISODate, ISODate], base: [asOf, asOf] as [ISODate, ISODate], weeksSkipped: 0 };
  return { holidays: none, lent: none };
}

/**
 * The item's projection. `bestCase` also lands every unresolved late PO line today.
 * `oldStockFirst` counts stock with under 6 months left as selling first, until it expires.
 */
export function projectItem(ctx: ItemContext, opts: { horizon?: number; bestCase?: boolean; oldStockFirst?: boolean } = {}): Projection {
  let arrivals = ctx.arrivals;
  if (opts.bestCase) {
    const late = ctx.pos.filter((p) => p.unresolvedLate);
    arrivals = [...arrivals, ...late.map((p): Arrival => ({ date: ctx.asOf, qty: p.openQty, source: "po", ref: p.poNo }))];
  }
  return project({
    asOf: ctx.asOf,
    pool: opts.oldStockFirst ? ctx.oldStockPool : ctx.pool,
    arrivals,
    booked: ctx.booked,
    forecast: ctx.forecast,
    horizon: opts.horizon ?? ctx.horizon,
  });
}

/**
 * What Dana sees for the item, in one word.
 * stopped: Dana confirmed it has stopped (or an old "ZZ" item); never on the order list.
 * no_demand: no sales in the last 8 weeks; never on the order list.
 * handled: she has told the app she ordered it.
 */
export type PrimaryStatus =
  | "short"
  | "late_covered"
  | "now"
  | "soon"
  | "older_stock"
  | "ok"
  | "handled"
  | "no_demand"
  | "stopped";

export type ItemAnalysis = {
  code: string;
  item: EItem;
  leadDays: number;
  cycleDays: number;
  safetyDays: number;
  stock: StockSummary;
  baselineWeekly: number;
  factors: ItemFactors;
  /** Holds at least 2 weeks of stock with under 6 months left; the projection sells that first. */
  countsOldStock: boolean;
  projection: Projection;
  status: StatusResult;
  primary: PrimaryStatus;
  /** Order line shown on the row: for now/soon, and for short items that also need an order. */
  order: "now" | "soon" | null;
  pos: PoView[];
  latePos: PoView[];
  unconvertedOpenPos: EPo[];
  manualOrders: EManualOrder[];
  expectedOrders: EExpectedOrder[];
  snoozedUntil: ISODate | null;
  stuck: StuckResult;
  returns: ReturnsResult;
};

export function analyzeItem(ctx: ItemContext): ItemAnalysis {
  const weekly = ctx.item.status === "active" ? ctx.baselineWeekly : 0;
  const countsOldStock = holdsOldStock(ctx.stock.pastLine, weekly);
  const projection = projectItem(ctx, { oldStockFirst: countsOldStock });
  const hasUnresolvedLate = ctx.pos.some((p) => p.unresolvedLate);
  const status = judgeStatus({
    asOf: ctx.asOf,
    uom: ctx.item.sellUom,
    baselineWeekly: weekly,
    pastLineQty: ctx.stock.pastLine,
    forecast: ctx.forecast,
    leadDays: ctx.leadDays,
    cycleDays: ctx.cycleDays,
    safetyDays: ctx.safetyDays,
    projection,
    bestCase: hasUnresolvedLate ? projectItem(ctx, { bestCase: true, oldStockFirst: countsOldStock }) : null,
    hasUnresolvedLate,
  });

  let primary: PrimaryStatus;
  if (ctx.item.status !== "active") primary = "stopped";
  else if (status.kind === "no_demand") primary = "no_demand";
  else if (status.kind === "older_stock") primary = "older_stock";
  else if (status.short) primary = "short";
  else if (status.lateCovered) primary = "late_covered";
  else primary = status.order ?? "ok";
  // "I've handled this" settles an order that's due, but never hides a stock-out: an order
  // Dana placed that lands in time is already in the projection, so the item isn't Short.
  if (ctx.manualOrders.length && primary !== "stopped" && primary !== "no_demand" && primary !== "short") primary = "handled";

  // The row shows an order line only for Order today / soon, and for Short items that also need
  // one. Covered-by-a-late-shipment rows show "Call supplier" instead; handled rows nothing.
  const showsOrder = primary === "short" || primary === "now" || primary === "soon";
  const order: ItemAnalysis["order"] = showsOrder && (status.order === "now" || status.order === "soon") ? status.order : null;

  return {
    code: ctx.item.code,
    item: ctx.item,
    leadDays: ctx.leadDays,
    cycleDays: ctx.cycleDays,
    safetyDays: ctx.safetyDays,
    stock: ctx.stock,
    baselineWeekly: ctx.baselineWeekly,
    factors: ctx.factors,
    countsOldStock,
    projection,
    status,
    primary,
    order,
    pos: ctx.pos,
    latePos: ctx.pos.filter((p) => p.late),
    unconvertedOpenPos: ctx.unconvertedOpenPos,
    manualOrders: ctx.manualOrders,
    expectedOrders: ctx.expectedOrders,
    snoozedUntil: ctx.snoozedUntil,
    stuck: stuckStock({
      asOf: ctx.asOf,
      item: ctx.item,
      lots: ctx.lots,
      released: ctx.released,
      baselineWeekly: ctx.baselineWeekly,
      forecast: ctx.forecast,
      available: ctx.stock.available,
      casesPerPallet: ctx.casesPerPallet,
      harborRatePerPallet: ctx.harborRatePerPallet,
    }),
    returns: returnsFor(ctx.sales, ctx.asOf, ctx.highReturnsPct),
  };
}

export function analyze(input: EngineInput): ItemAnalysis[] {
  return [...buildContexts(input).values()].map(analyzeItem);
}

/** Need-to-order sort: Short first, then late-covered, Order today, Order soon, older stock, covered. */
const ORDER: PrimaryStatus[] = ["short", "late_covered", "now", "soon", "handled", "older_stock", "ok", "no_demand", "stopped"];
export function byUrgency(a: ItemAnalysis, b: ItemAnalysis): number {
  const d = ORDER.indexOf(a.primary) - ORDER.indexOf(b.primary);
  if (d !== 0) return d;
  const ra = a.projection.runOut ?? "9999";
  const rb = b.projection.runOut ?? "9999";
  return ra < rb ? -1 : ra > rb ? 1 : a.item.displayName.localeCompare(b.item.displayName);
}
