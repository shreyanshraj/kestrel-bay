// The Monday screen in one object: KPI cards, the two lists, and the background panels.

import { fmtLong, type ISODate } from "../dates";
import { byUrgency, type ItemAnalysis } from "../engine/analyze";
import type { Settings } from "../settings";
import type { World } from "../world";
import { dateText, money, SUPPLIER_NAMES } from "./format";
import { needRow, stuckRow, type NeedRow, type StuckRow } from "./rows";

export type Dashboard = {
  asOf: ISODate;
  /** "Monday, November 16, 2026" */
  asOfLabel: string;
  /** "Stock as of the Nov 15 count" */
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
  /** "What we left out, and why", straight from load_report. */
  dataChecks: { key: string; label: string; value: number; detail: string | null }[];
  settings: Settings;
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
    snapshotLabel: w.snapshotDate ? `Stock as of the ${dateText(w.snapshotDate, w.asOf)} count` : null,
    kpis: {
      orderToday: onList.filter((a) => a.order === "now" && visible(a)).length,
      orderSoon: onList.filter((a) => a.order === "soon" && visible(a)).length,
      stuckValue: { value: Math.round(stuckValue * 100) / 100, label: money(stuckValue), items: stuck.length },
      harbor: {
        cases: Math.round(cases),
        pallets,
        rent,
        label: `${Math.round(cases).toLocaleString("en-US")} cases`,
        sub: rent !== null ? `${money(rent)} a month in rent` : `≈ ${pallets} pallets (assuming ${s.cases_per_pallet} cases each)`,
      },
    },
    needToOrder,
    stuck,
    suppliers: [...supplierCodes].sort().map((code) => ({ code, name: SUPPLIER_NAMES[code] ?? code })),
    dataChecks: w.report,
    settings: s,
  };
}
