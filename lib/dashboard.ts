// Database rows → engine → what the screen needs. Everything is computed on request.

import { getAsOf } from "./asOf";
import type { ISODate } from "./dates";
import { getDb, type AnyDb } from "./db/client";
import { analyze, analyzeItem, buildContexts, projectItem } from "./engine/analyze";
import { promiseCheck, type PromiseAnswer } from "./engine/promise";
import { buildDashboard, type Dashboard } from "./views/dashboard";
import { itemDetail, type ItemDetail } from "./views/item";
import { loadWorld } from "./world";

export async function getDashboard(db: AnyDb = getDb(), asOf: ISODate = getAsOf()): Promise<Dashboard> {
  const w = await loadWorld(db, asOf);
  return buildDashboard(w, analyze(w.input));
}

/** Null for an unknown item, or one the app leaves out (fresh fish). */
export async function getItemDetail(code: string, db: AnyDb = getDb(), asOf: ISODate = getAsOf()): Promise<ItemDetail | null> {
  const w = await loadWorld(db, asOf);
  const ctx = buildContexts(w.input, { only: code }).get(code);
  if (!ctx) return null;
  const a = analyzeItem(ctx);

  // "If the hold passes": the same projection with this item's quality-hold lots released.
  const held = w.input.lots.filter((l) => l.itemCode === code && l.bucket === "hold" && !w.input.releasedLots.includes(l.lotNo));
  let alt = null;
  if (held.length) {
    const released = { ...w.input, releasedLots: [...w.input.releasedLots, ...held.map((l) => l.lotNo)] };
    alt = projectItem(buildContexts(released, { only: code }).get(code)!, { oldStockFirst: a.countsOldStock });
  }
  return itemDetail(a, w, alt);
}

export async function checkPromise(
  code: string,
  qty: number,
  date: ISODate,
  db: AnyDb = getDb(),
  asOf: ISODate = getAsOf(),
): Promise<PromiseAnswer | null> {
  const w = await loadWorld(db, asOf);
  const ctx = buildContexts(w.input).get(code);
  return ctx ? promiseCheck(ctx, qty, date) : null;
}
