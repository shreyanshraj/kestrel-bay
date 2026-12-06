// The four extra tabs and the "What changed" card, in Dana's words:
// Late shipments (6.9), Order sheet (6.8), Move from Harbor (6.10), How accurate is this? (6.12),
// What changed since last Monday (6.11). Pure: engine results in, text out.

import { COMPANY, CONTAINER_SUPPLIERS, signature } from "../company";
import { addDays, diffDays, fmtShort, type ISODate } from "../dates";
import { backtest, isClose } from "../engine/accuracy";
import type { ItemAnalysis } from "../engine/analyze";
import { whatChanged } from "../engine/changes";
import { harborMove, MOVE_ORDER, type MoveWhen } from "../engine/harbor";
import { isSettled, lateLines } from "../engine/late";
import { SEASON_NAMES, seasonStarting } from "../engine/seasons";
import { leadDaysFor } from "../settings";
import type { World } from "../world";
import { agoText, dateText, money, qtyText, SUPPLIER_NAMES, type Tone } from "./format";
import { STATUS_LABELS } from "./rows";

const unitOf = (a: ItemAnalysis): "cases" | "lb" => (a.item.sellUom === "LB" ? "lb" : "cases");

function supplierInfo(w: World, code: string) {
  const v = w.vendors.find((x) => x.code === code);
  const short = SUPPLIER_NAMES[code] ?? code; // "Bien Xanh (Vietnam)"
  const place = short.match(/\((.*)\)$/)?.[1] ?? v?.country ?? "";
  return { code, name: v?.name ?? short, shortName: short.replace(/ \(.*\)$/, ""), place, email: v?.email ?? null, phone: v?.phone ?? null };
}

/** "Nov 9 – 15", "Oct 30 – Nov 5", or "Nov 9" for a single day. */
export function dateRange(a: ISODate, b: ISODate): string {
  if (a === b) return fmtShort(a);
  return a.slice(0, 7) === b.slice(0, 7) ? `${fmtShort(a)} – ${Number(b.slice(8))}` : `${fmtShort(a)} – ${fmtShort(b)}`;
}

// ---------- Late shipments ----------

export type FollowupStatus = "still_coming" | "cancelled" | "arrived";

export type LateRow = {
  poNo: string;
  lineNo: number;
  /** Other late lines on the same order: what Dana marks applies to all of them. */
  sameOrder: number;
  code: string;
  name: string;
  impact: string;
  impactTone: Tone;
  /** "800 cases", or "400 of 1,000 cases" when part has arrived. */
  qty: string;
  ordered: string;
  said: string;
  weeksLate: string;
  container: string | null;
  status: FollowupStatus | null;
  etaOverride: ISODate | null;
  /** What the app does with it now, in a few words. */
  countedText: string;
};

export type LateGroup = {
  supplier: ReturnType<typeof supplierInfo>;
  /** "You emailed them on Dec 3", or "Not chased yet". */
  chased: string;
  open: number;
  rows: LateRow[];
  email: { subject: string; body: string };
};

export function lateShipments(w: World, analyses: ItemAnalysis[]): LateGroup[] {
  const { asOf } = w;
  const groups = new Map<string, LateGroup>();
  for (const l of lateLines(analyses, asOf)) {
    const { analysis: a, po } = l;
    const u = a.item.sellUom;
    const ordered = w.poOrdered.find((p) => p.poNo === po.poNo && p.itemCode === a.code)?.qtyOrdered ?? null;
    const qty = ordered !== null && ordered > po.openQty ? `${Math.round(po.openQty).toLocaleString("en-US")} of ${qtyText(ordered, u)}` : qtyText(po.openQty, u);
    const weeks = l.weeksOfCover === null ? null : Math.round(l.weeksOfCover);

    let impact: string;
    let impactTone: Tone;
    if (a.stock.available <= 0) {
      impact = `Urgent: customers have already ordered all the ${a.item.displayName} you have.`;
      impactTone = "red";
    } else if (l.urgent) {
      impact = `Urgent: without it you run out ${a.projection.runOut ? `about ${dateText(a.projection.runOut, asOf)}` : "soon"}.`;
      impactTone = "red";
    } else if (a.order) {
      impact = `You have about ${weeks} weeks of stock and need to order again soon, so find out whether this is coming first.`;
      impactTone = "amber";
    } else if (weeks !== null && weeks >= 12) {
      impact = `You have about ${weeks} weeks of stock already, so you may not need these. Think about cancelling.`;
      impactTone = "grey";
    } else {
      impact = weeks === null ? "This item isn't selling right now." : `You have about ${weeks} weeks of stock, so this one isn't urgent.`;
      impactTone = "grey";
    }

    const f = po.followup;
    const countedText =
      f?.status === "cancelled"
        ? "Cancelled: not counted"
        : f?.status === "arrived"
          ? "Arrived: counted as in stock"
          : f?.etaOverride
            ? `Counted as arriving about ${dateText(po.countedOn!, asOf)}`
            : f?.status === "still_coming"
              ? "Still coming, no date from supplier: not counted yet"
              : "Not counted until you get a new date";

    const g =
      groups.get(po.vendorCode) ??
      (() => {
        const ng: LateGroup = {
          supplier: supplierInfo(w, po.vendorCode),
          chased: "Not chased yet",
          open: 0,
          rows: [],
          email: { subject: "", body: "" },
        };
        groups.set(po.vendorCode, ng);
        return ng;
      })();
    if (!isSettled(po)) g.open++;
    g.rows.push({
      poNo: po.poNo,
      lineNo: po.lineNo,
      sameOrder: 0,
      code: a.code,
      name: a.item.displayName,
      impact,
      impactTone,
      qty,
      ordered: dateText(po.orderDate, asOf),
      said: dateText(po.vendorExpectedDate!, asOf),
      weeksLate: `${l.weeksLate} ${l.weeksLate === 1 ? "week" : "weeks"} late`,
      container: po.containerNo,
      status: f?.status ?? null,
      etaOverride: f?.etaOverride ?? null,
      countedText,
    });
  }

  // A season starting in the next 8 weeks is worth mentioning to the supplier.
  const season = seasonStarting(asOf, 56);
  const planning = season ? `we are planning our stock for ${SEASON_NAMES[season.key]}` : "we are planning our stock";
  for (const g of groups.values()) {
    for (const r of g.rows) r.sameOrder = g.rows.filter((x) => x.poNo === r.poNo).length - 1;
    // When Dana last pressed "I sent it" (a real timestamp: when she did it, not the app's "today"),
    // in the business's own time zone, not the server's.
    const last = g.rows
      .map((r) => w.chasedAt.get(r.poNo))
      .filter((d): d is Date => d !== undefined)
      .sort((x, y) => y.getTime() - x.getTime())[0];
    if (last) g.chased = `You emailed them on ${last.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: COMPANY.timeZone })}`;
    const open = g.rows.filter((r) => r.status !== "cancelled" && r.status !== "arrived");
    const orders = new Set(open.map((r) => r.poNo)).size;
    g.email = {
      subject: `${COMPANY.name}: update on ${orders === 1 ? "a late order" : `${orders} late orders`}`,
      body: [
        `Hello ${g.supplier.shortName} team,`,
        "",
        `Nothing has arrived yet for the ${orders === 1 ? "order" : `${orders} orders`} below, and ${planning}. Could you send the current arrival date for each one, or let us know if any has been cancelled?`,
        "",
        ...open.map(
          (r) => `- ${r.poNo}: ${r.qty} of ${r.name}${r.container ? ` (container ${r.container})` : ""}, ordered ${r.ordered}, expected ${r.said}`,
        ),
        "",
        signature(),
      ].join("\n"),
    };
  }
  return [...groups.values()].sort((x, y) => y.open - x.open);
}

// ---------- Order sheet ----------

export type SheetLine = {
  code: string;
  name: string;
  statusLabel: string;
  tone: Tone;
  unit: "cases" | "lb";
  /** The suggested amount (the default in the box). */
  suggested: number | null;
  /** A late shipment should be chased before reordering. */
  callSupplier: boolean;
  /** Already marked as ordered from this sheet. */
  ordered: { id: number; qty: number | null; arrives: string } | null;
};

export type SheetGroup = {
  supplier: ReturnType<typeof supplierInfo>;
  arrives: string;
  arrivesOn: ISODate;
  note: string | null;
  lines: SheetLine[];
  /** Every line with an amount has been marked as ordered. */
  done: boolean;
};

export function orderSheet(w: World, analyses: ItemAnalysis[]): SheetGroup[] {
  const { asOf } = w;
  const fromSheet = new Map(w.manualOrders.filter((m) => m.source === "order_sheet").map((m) => [m.itemCode, m]));
  const groups = new Map<string, SheetGroup>();
  const rank = (a: ItemAnalysis) => (a.order === "now" ? 0 : a.order === "soon" ? 1 : 2);
  const rankOf = new Map(analyses.map((a) => [a.code, rank(a)]));
  const items = analyses
    .filter((a) => fromSheet.has(a.code) || ((a.order === "now" || a.order === "soon") && a.snoozedUntil === null))
    .sort((x, y) => rank(x) - rank(y) || x.item.displayName.localeCompare(y.item.displayName));

  for (const a of items) {
    const vendor = a.item.vendorCode;
    const lead = leadDaysFor(w.input.settings, vendor);
    const g =
      groups.get(vendor) ??
      (() => {
        const arrivesOn = addDays(asOf, lead);
        const ng: SheetGroup = {
          supplier: supplierInfo(w, vendor),
          arrives: dateText(arrivesOn, asOf),
          arrivesOn,
          note: CONTAINER_SUPPLIERS.includes(vendor)
            ? `Ocean freight: check whether this fills a container before you send it, or add other ${supplierInfo(w, vendor).shortName} items to it.`
            : null,
          lines: [],
          done: false,
        };
        groups.set(vendor, ng);
        return ng;
      })();
    const m = fromSheet.get(a.code);
    const st = m ? { label: "Ordered", tone: "blue" as Tone } : STATUS_LABELS[a.order === "now" ? "now" : "soon"];
    g.lines.push({
      code: a.code,
      name: a.item.displayName,
      statusLabel: st.label,
      tone: st.tone,
      unit: unitOf(a),
      suggested: a.status.callSupplier ? null : a.status.suggestedQty,
      callSupplier: !m && a.status.callSupplier,
      ordered: m ? { id: m.id, qty: m.qty, arrives: dateText(m.eta, asOf) } : null,
    });
  }
  for (const g of groups.values()) {
    const withQty = g.lines.filter((l) => !l.callSupplier);
    g.done = withQty.length > 0 && withQty.every((l) => l.ordered !== null);
  }
  // Most urgent supplier first (one with an Order today line before one with only Order soon), then by name.
  const urgency = (g: SheetGroup) => Math.min(...g.lines.map((l) => rankOf.get(l.code) ?? 2));
  return [...groups.values()].sort((x, y) => urgency(x) - urgency(y) || x.supplier.name.localeCompare(y.supplier.name));
}

// ---------- Move from Harbor ----------

export type HarborRow = {
  code: string;
  name: string;
  when: MoveWhen;
  whenLabel: string;
  tone: Tone;
  why: string;
  qty: string;
  /** In cases, for the running total. */
  cases: number;
  pallets: number;
  frees: string;
  rent: number | null;
  planned: boolean;
};

export type HarborView = {
  rows: HarborRow[];
  planned: string;
  /** Stuck stock at Harbor: sell it, don't move it. */
  dontMove: { code: string; name: string; qty: string }[];
};

export function harborMoves(w: World, analyses: ItemAnalysis[]): HarborView {
  const { asOf } = w;
  const s = w.input.settings;
  const rate = s.harbor_rate_per_pallet;
  const rows: HarborRow[] = [];
  for (const a of analyses) {
    const m = harborMove(a, asOf, s.cases_per_pallet);
    if (!m) continue;
    const u = a.item.sellUom;
    const q = (n: number) => qtyText(n, u);
    const weekly = Math.round(a.baselineWeekly);
    let why: string;
    let whenLabel: string;
    let tone: Tone;
    switch (m.when) {
      case "now":
        whenLabel = "Move now";
        tone = "red";
        why = `Customers have ordered ${q(m.committed)}, but New Bedford and Providence only have ${q(m.near)}. These are needed for deliveries.`;
        break;
      case "this_week":
        whenLabel = "This week";
        tone = "amber";
        why = `New Bedford and Providence have ${q(m.near)}${m.committed > 0 ? ` (${q(m.committed)} promised)` : ""}, and you sell about ${q(weekly)} a week.`;
        break;
      case "by_date": {
        whenLabel = `By ${dateText(m.byDate!, asOf)}`;
        tone = "amber";
        const weeks = Math.max(1, Math.round(diffDays(asOf, m.byDate!) / 7));
        why = `New Bedford and Providence hold about ${weeks} ${weeks === 1 ? "week" : "weeks"} of sales, and ${SEASON_NAMES[m.season!]} ${m.season === "lent" ? "starts" : "start"} soon. You’ll need these before then.`;
        break;
      }
      case "room":
        whenLabel = "When there’s room";
        tone = "grey";
        why = `Less than a full pallet, but it pays a whole pallet’s rent.`;
        break;
    }
    const cases = u === "CS" ? m.atHarbor : a.item.lbPerCase ? m.atHarbor / a.item.lbPerCase : 0;
    const rent = rate === null ? null : m.pallets * rate;
    rows.push({
      code: a.code,
      name: a.item.displayName,
      when: m.when,
      whenLabel,
      tone,
      why,
      qty: q(m.atHarbor),
      cases,
      pallets: m.pallets,
      frees: `${m.pallets} ${m.pallets === 1 ? "pallet" : "pallets"}${rent !== null ? `, ${money(rent)} a month` : ""}`,
      rent,
      planned: w.harborMoves.has(a.code),
    });
  }
  rows.sort((x, y) => MOVE_ORDER[x.when] - MOVE_ORDER[y.when] || y.cases - x.cases);

  const planned = rows.filter((r) => r.planned);
  const cases = Math.round(planned.reduce((t, r) => t + r.cases, 0));
  const pallets = planned.reduce((t, r) => t + r.pallets, 0);
  const plannedText = planned.length
    ? `${cases.toLocaleString("en-US")} cases, about ${pallets} ${pallets === 1 ? "pallet" : "pallets"} freed${
        rate !== null ? `, saving ${money(pallets * rate)} a month` : ". Add the rent per pallet in Settings to see the saving"
      }.`
    : "nothing yet. Press “Add to move list” on any row.";

  const dontMove = analyses
    .filter((a) => a.stuck.atRiskQty > 0 && a.stuck.harbor.qty > 0)
    .sort((x, y) => y.stuck.harbor.qty - x.stuck.harbor.qty)
    .map((a) => ({ code: a.code, name: a.item.displayName, qty: qtyText(a.stuck.harbor.qty, a.item.sellUom) }));
  return { rows, planned: plannedText, dontMove };
}

// ---------- How accurate is this? ----------

export type AccuracyView = {
  headline: string;
  method: string;
  skew: string;
  rows: { code: string; name: string; expected: string; sold: string; diff: string; verdict: string; tone: Tone }[];
};

/** "forecast was 4% high" / "forecast was 9% low" / "forecast was spot on". */
export function diffWords(diff: number): string {
  const pct = Math.round(Math.abs(diff) * 100);
  return pct === 0 ? "forecast was spot on" : `forecast was ${pct}% ${diff > 0 ? "high" : "low"}`;
}

export function accuracy(w: World, analyses: ItemAnalysis[]): AccuracyView {
  const bt = backtest(w.input.items, w.input.sales, w.asOf);
  const byCode = new Map(analyses.map((a) => [a.code, a]));
  const range = (r: [ISODate, ISODate]) => `${fmtShort(r[0])} – ${fmtShort(r[1])}`;
  const high = bt.rows.filter((r) => r.diff > 0).length;
  return {
    headline: bt.meanAbsDiff === null ? "Not enough sales to test the forecast." : `On average, the forecast was off by about ${Math.round(bt.meanAbsDiff * 100)}%.`,
    method: `To test it, we pretended it was ${fmtShort(bt.from)}, worked out each item’s weekly sales from the 8 weeks before (${range(bt.baseline)}), and compared that with what you actually sold in the next 4 weeks (${range(bt.test)}).`,
    skew: `It ran high on ${high} of the ${bt.rows.length} items and low on ${bt.rows.length - high}.`,
    rows: bt.rows.map((r) => {
      const a = byCode.get(r.code)!;
      const u = unitOf(a);
      const close = isClose(r.diff);
      return {
        code: r.code,
        name: a.item.displayName,
        expected: `${Math.round(r.expectedWeekly).toLocaleString("en-US")} ${u} a week`,
        sold: `${Math.round(r.soldWeekly).toLocaleString("en-US")} ${u} a week`,
        diff: diffWords(r.diff),
        verdict: close ? "Close" : r.diff > 0 ? "Sold less than expected" : "Sold more than expected",
        tone: close ? "green" : "amber",
      };
    }),
  };
}

/** The item page's "Forecast check" line, or null for an item that didn't sell in the test weeks. */
export function accuracyLine(a: ItemAnalysis, w: World): string | null {
  const bt = backtest([a.item], w.input.sales.filter((s) => s.itemCode === a.code), w.asOf);
  const r = bt.rows[0];
  if (!r) return null;
  const u = unitOf(a);
  return `Forecast check, last 4 weeks: we expected ${Math.round(r.expectedWeekly).toLocaleString("en-US")} ${u} a week, you sold ${Math.round(r.soldWeekly).toLocaleString("en-US")} (${diffWords(r.diff)}).`;
}

// ---------- What changed since last Monday ----------

export type ChangesView = {
  window: string;
  arrived: { code: string; name: string; text: string; note: string | null }[];
  ordered: { title: string; lines: { code: string; name: string; qty: string }[] }[];
  due: { code: string; name: string; text: string }[];
  /** Late orders from before this week, for the "See all late shipments" link. */
  olderLate: number;
};

export function changes(w: World, analyses: ItemAnalysis[]): ChangesView {
  const { asOf } = w;
  const byCode = new Map(analyses.map((a) => [a.code, a])); // frozen items only: fresh fish is out of scope
  const released = new Set(w.input.releasedLots);
  const c = whatChanged({
    asOf,
    receivedLots: w.receivedLots.filter((l) => byCode.has(l.itemCode)).map((l) => ({ ...l, released: released.has(l.lotNo) })),
    poOrdered: w.poOrdered.filter((p) => byCode.has(p.itemCode)),
    openPos: analyses.flatMap((a) => a.pos.map((p) => ({ ...p, itemCode: a.code }))),
  });
  const name = (code: string) => byCode.get(code)!.item.displayName;
  const q = (code: string, n: number) => qtyText(n, byCode.get(code)!.item.sellUom);
  const d = (x: ISODate) => dateText(x, asOf);
  const dueCodes = new Set(c.dueNotHere.map((x) => x.po.poNo));

  return {
    window: dateRange(c.window[0], c.window[1]),
    arrived: c.arrived.map((x) => ({ code: x.itemCode, name: name(x.itemCode), text: `${q(x.itemCode, x.qty)}, ${d(x.date)}`, note: x.onHold ? "waiting on a quality check" : null })),
    ordered: c.ordered.map((g) => {
      const sup = SUPPLIER_NAMES[g.vendorCode]?.replace(/ \(.*\)$/, "") ?? g.vendorCode;
      const pos = new Set(g.lines.map((l) => l.poNo)).size;
      const first = g.lines[0].date;
      const last = g.lines[g.lines.length - 1].date;
      return {
        title: `${pos} ${pos === 1 ? "order" : "orders"} from ${sup}, ${dateRange(first, last)}`,
        lines: g.lines.map((l) => ({ code: l.itemCode, name: name(l.itemCode), qty: l.qty === null ? "" : q(l.itemCode, l.qty) })),
      };
    }),
    due: c.dueNotHere.map((x) => {
      const a = byCode.get(x.itemCode)!;
      const sup = SUPPLIER_NAMES[x.po.vendorCode]?.replace(/ \(.*\)$/, "") ?? x.po.vendorCode;
      return {
        code: x.itemCode,
        name: a.item.displayName,
        text: `${q(x.itemCode, x.po.openQty)} from ${sup}, ordered ${agoText(x.po.orderDate, asOf)}${x.po.vendorExpectedDate ? ` (they said ${d(x.po.vendorExpectedDate)})` : ""}`,
      };
    }),
    olderLate: lateLines(analyses, asOf).filter((l) => !dueCodes.has(l.po.poNo) && !isSettled(l.po)).length,
  };
}
