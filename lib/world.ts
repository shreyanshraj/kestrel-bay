// Read everything the engine and the views need from the database, in one go.
// About 35 items and 16k sales lines: computing on request is fast enough.

import { desc, isNull, max } from "drizzle-orm";
import type { ISODate } from "./dates";
import type { AnyDb } from "./db/client";
import * as t from "./db/schema";
import type { EngineInput } from "./engine/types";
import { mergeSettings } from "./settings";

export type World = {
  asOf: ISODate;
  input: EngineInput;
  /** BlueTide's own item descriptions. */
  descriptions: Map<string, string>;
  vendors: { code: string; name: string; country: string | null; email: string | null; phone: string | null; bluetideLeadTime: string | null; isStorage: boolean }[];
  snapshotDate: ISODate | null;
  report: { key: string; label: string; value: number; detail: string | null }[];
  notes: { id: number; itemCode: string; text: string; createdAt: Date }[];
  /** Orders Dana placed by phone that she hasn't undone. */
  manualOrders: { id: number; itemCode: string; qty: number | null; eta: ISODate; note: string | null; source: string; createdAt: Date }[];
  expectedOrders: { id: number; itemCode: string; qty: number; neededBy: ISODate; customer: string | null; createdAt: Date }[];
  stuckPlans: Map<string, StuckPlan>;
  /** When Dana last emailed the supplier about a late PO ("I sent it"). */
  chasedAt: Map<string, Date>;
  /** Harbor moves Dana has planned. */
  harborMoves: Set<string>;
  /** Lots in the latest count with a received date, for "What changed since last Monday". */
  receivedLots: { itemCode: string; lotNo: string; qty: number; receivedDate: ISODate; bucket: string }[];
  /** Every PO line as ordered (any status), for "You ordered" in What changed. */
  poOrdered: { poNo: string; vendorCode: string; itemCode: string; orderDate: ISODate; qtyOrdered: number | null; status: string }[];
};

export const STUCK_PLANS = ["discount", "move", "write_off", "leave"] as const;
export type StuckPlan = (typeof STUCK_PLANS)[number];

/** Narrow a text column to the values the engine knows, failing loudly on anything else. */
function oneOf<T extends string>(value: string, allowed: readonly T[], what: string): T {
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new Error(`Unexpected ${what} "${value}" in the database`);
}

const UOMS = ["CS", "LB"] as const;
const ITEM_STATUSES = ["active", "discontinued", "dead"] as const;
const BUCKETS = ["hold", "damaged", "dead", "expired", "past_line", "adjustment", "sellable"] as const;
const FLAGS = ["open", "cancelled", "credit", "sample", "transfer", "one_off", "fresh", "counted"] as const;
const PO_STATUSES = ["open", "received", "closed", "cancelled"] as const;
const FOLLOWUPS = ["still_coming", "cancelled", "arrived"] as const;

export async function loadWorld(db: AnyDb, asOf: ISODate): Promise<World> {
  const [
    items,
    vendors,
    lots,
    sales,
    poLines,
    releases,
    manual,
    expected,
    followups,
    snoozes,
    settingRows,
    report,
    notes,
    plans,
    snapshot,
    moves,
  ] = await Promise.all([
    db.select().from(t.items),
    db.select().from(t.vendors),
    db.select().from(t.lots),
    db
      .select({
        orderNo: t.salesLines.orderNo,
        itemCode: t.salesLines.itemCode,
        shipDate: t.salesLines.shipDate,
        qty: t.salesLines.qty,
        demandFlag: t.salesLines.demandFlag,
      })
      .from(t.salesLines),
    db.select().from(t.poLines),
    db.select().from(t.lotReleases),
    db.select().from(t.manualOrders).where(isNull(t.manualOrders.clearedAt)).orderBy(t.manualOrders.id),
    db.select().from(t.expectedOrders).orderBy(t.expectedOrders.neededBy, t.expectedOrders.id),
    db.select().from(t.poFollowups),
    db.select().from(t.snoozes),
    db.select().from(t.settings),
    db.select().from(t.loadReport),
    db.select().from(t.notes).orderBy(desc(t.notes.createdAt), desc(t.notes.id)),
    db.select().from(t.stuckPlans),
    db.select({ d: max(t.lots.snapshotDate) }).from(t.lots),
    db.select().from(t.harborMoves),
  ]);

  const input: EngineInput = {
    asOf,
    settings: mergeSettings(settingRows),
    items: items.map((i) => ({
      code: i.code,
      displayName: i.displayName,
      category: i.category,
      sellUom: oneOf(i.sellUom, UOMS, "unit"),
      lbPerCase: i.lbPerCase,
      vendorCode: i.vendorCode,
      status: oneOf(i.status, ITEM_STATUSES, "item status"),
      isFresh: i.isFresh,
    })),
    lots: lots.map((l) => ({
      lotNo: l.lotNo,
      itemCode: l.itemCode,
      location: l.location,
      qty: l.qty,
      expiryDate: l.expiryDate,
      unitCost: l.unitCost,
      bucket: oneOf(l.bucket, BUCKETS, "lot bucket"),
    })),
    sales: sales.map((s) => ({ ...s, demandFlag: oneOf(s.demandFlag, FLAGS, "demand flag") })),
    poLines: poLines.map((p) => ({
      poNo: p.poNo,
      lineNo: p.lineNo,
      vendorCode: p.vendorCode,
      itemCode: p.itemCode,
      orderDate: p.orderDate,
      vendorExpectedDate: p.vendorExpectedDate,
      openQty: p.openQty,
      status: oneOf(p.status, PO_STATUSES, "PO status"),
      containerNo: p.containerNo,
    })),
    releasedLots: releases.map((r) => r.lotNo),
    manualOrders: manual.map((m) => ({ id: m.id, itemCode: m.itemCode, qty: m.qty, eta: m.eta, clearedAt: m.clearedAt })),
    expectedOrders: expected.map((e) => ({ id: e.id, itemCode: e.itemCode, qty: e.qty, neededBy: e.neededBy, customer: e.customer })),
    followups: followups.map((f) => ({
      poNo: f.poNo,
      status: f.status === null ? null : oneOf(f.status, FOLLOWUPS, "follow-up status"),
      etaOverride: f.etaOverride,
    })),
    snoozes: snoozes.map((s) => ({ itemCode: s.itemCode, until: s.until })),
  };

  return {
    asOf,
    input,
    descriptions: new Map(items.map((i) => [i.code, i.description])),
    vendors: vendors.map((v) => ({
      code: v.code,
      name: v.name,
      country: v.country,
      email: v.email,
      phone: v.phone,
      bluetideLeadTime: v.bluetideLeadTime,
      isStorage: v.isStorage,
    })),
    snapshotDate: snapshot[0]?.d ?? null,
    report,
    notes,
    manualOrders: manual,
    expectedOrders: expected,
    stuckPlans: new Map(plans.map((p) => [p.itemCode, oneOf(p.plan, STUCK_PLANS, "stuck plan")])),
    chasedAt: new Map(followups.filter((f) => f.chasedAt !== null).map((f) => [f.poNo, f.chasedAt!])),
    harborMoves: new Set(moves.filter((m) => m.planned).map((m) => m.itemCode)),
    receivedLots: lots
      .filter((l) => l.receivedDate !== null)
      .map((l) => ({ itemCode: l.itemCode, lotNo: l.lotNo, qty: l.qty, receivedDate: l.receivedDate!, bucket: l.bucket })),
    poOrdered: poLines.map((p) => ({
      poNo: p.poNo,
      vendorCode: p.vendorCode,
      itemCode: p.itemCode,
      orderDate: p.orderDate,
      qtyOrdered: p.qtyOrdered,
      status: p.status,
    })),
  };
}
