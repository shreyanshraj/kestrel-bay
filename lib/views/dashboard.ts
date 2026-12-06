// The Monday screen in one object: KPI cards, the two lists, and the background panels.

import { addDays, fmtLong, weekdayName, type ISODate } from "../dates";
import { PROMISE_MAX_DAYS } from "../engine/promise";
import { byUrgency, type ItemAnalysis } from "../engine/analyze";
import type { Settings } from "../settings";
import type { World } from "../world";
import { dateText, money, SUPPLIER_NAMES } from "./format";
import {
  accuracy,
  changes,
  harborMoves,
  lateShipments,
  orderSheet,
  type AccuracyView,
  type ChangesView,
  type HarborView,
  type LateGroup,
  type SheetGroup,
} from "./extras";
import { notCounted, type NotCounted } from "./notCounted";
import { needRow, stuckRow, type NeedRow, type StuckRow } from "./rows";

export type Dashboard = {
  asOf: ISODate;
  /** "Monday, November 16, 2026" */
  asOfLabel: string;
  /** "Based on the stock count from Sunday, Nov 15" */
  snapshotLabel: string | null;
  kpis: {
    orderToday: number;
    orderSoon: number;
    stuckValue: { value: number; label: string; items: number };
    harbor: { cases: number; pallets: number; rent: number | null; label: string; sub: string };
  };
  needToOrder: NeedRow[];
  stuck: StuckRow[];
  /** Suppliers with something on either list, for the filter chips. */
  suppliers: { code: string; name: string }[];
  /** Late supplier orders and stock that isn't counted, for the panel under the lists. */
  notCounted: NotCounted;
  late: LateGroup[];
  orderSheet: SheetGroup[];
  harbor: HarborView;
  accuracy: AccuracyView;
  changes: ChangesView;
  /** What the loader cleaned or left out, straight from load_report (not shown on the screen). */
  dataChecks: { key: string; label: string; value: number; detail: string | null }[];
  settings: Settings;
  /** The furthest date the promise check answers for. */
  promiseLatest: ISODate;
};

export function buildDashboard(w: World, analyses: ItemAnalysis[]): Dashboard {
  const sorted = [...analyses].sort(byUrgency);
  const onList = sorted.filter((a) => a.primary !== "no_demand" && a.primary !== "stopped");
  const needToOrder = onList.map((a) => needRow(a, w));
  const stuckItems = analyses.filter((a) => a.stuck.atRiskQty > 0).sort((x, y) => y.stuck.atRiskValue - x.stuck.atRiskValue);
  const stuck = stuckItems.map((a) => stuckRow(a, w));

  const visible = (a: ItemAnalysis) => a.snoozedUntil === null;
  const s = w.input.settings;
  // Harbor: everything stored there, whatever its state (it all pays rent).
  let cases = 0;
  let pallets = 0;
  for (const a of analyses) {
    const h = a.stuck.harbor;
    if (h.qty <= 0) continue;
    cases += a.item.sellUom === "CS" ? h.qty : a.item.lbPerCase ? h.qty / a.item.lbPerCase : 0;
    pallets += h.pallets;
  }
  const rent = s.harbor_rate_per_pallet === null ? null : pallets * s.harbor_rate_per_pallet;
  const stuckValue = stuck.reduce((t, r) => t + r.atRisk.value, 0);

  const supplierCodes = new Set([...onList.map((a) => a.item.vendorCode), ...stuckItems.map((a) => a.item.vendorCode)]);
  return {
    asOf: w.asOf,
    asOfLabel: fmtLong(w.asOf),
    snapshotLabel: w.snapshotDate
      ? `Based on the stock count from ${weekdayName(w.snapshotDate)}, ${dateText(w.snapshotDate, w.asOf)}`
      : null,
    kpis: {
      orderToday: onList.filter((a) => a.order === "now" && visible(a)).length,
      orderSoon: onList.filter((a) => a.order === "soon" && visible(a)).length,
      stuckValue: { value: Math.round(stuckValue * 100) / 100, label: money(stuckValue), items: stuck.length },
      harbor: {
        cases: Math.round(cases),
        pallets,
        rent,
        label: `${Math.round(cases).toLocaleString("en-US")} cases`,
        sub: rent !== null ? `${money(rent)} a month in rent` : `about ${pallets} pallets (assuming ${s.cases_per_pallet} cases each)`,
      },
    },
    needToOrder,
    stuck,
    suppliers: [...supplierCodes].sort().map((code) => ({ code, name: SUPPLIER_NAMES[code] ?? code })),
    notCounted: notCounted(w, analyses),
    late: lateShipments(w, sorted),
    orderSheet: orderSheet(w, sorted),
    harbor: harborMoves(w, analyses),
    accuracy: accuracy(w, analyses),
    changes: changes(w, analyses),
    dataChecks: w.report,
    settings: s,
    promiseLatest: addDays(w.asOf, PROMISE_MAX_DAYS),
  };
}

