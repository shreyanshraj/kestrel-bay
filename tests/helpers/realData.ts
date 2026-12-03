// Engine input built from the real exports (no database), with no user inputs yet.
import { existsSync } from "node:fs";
import path from "node:path";
import { cleanAll, type CleanData } from "@/lib/clean/clean";
import { DATA_DIR, readRawFiles } from "@/lib/clean/readFiles";
import type { EngineInput } from "@/lib/engine/types";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { World } from "@/lib/world";

export const ASOF = "2026-11-16";
export const hasData = existsSync(path.join(DATA_DIR, "sales_lines.csv"));

let cached: CleanData | null = null;
export function cleanData(): CleanData {
  cached ??= cleanAll(readRawFiles(DATA_DIR), { asOf: ASOF, oneOffCustomers: DEFAULT_SETTINGS.one_off_customers });
  return cached;
}

/** What lib/world.ts would load from a freshly loaded database (no notes, orders or plans yet). */
export function realWorld(over: Partial<EngineInput> = {}): World {
  const d = cleanData();
  return {
    asOf: ASOF,
    input: realInput(over),
    descriptions: new Map(d.items.map((i) => [i.code, i.description])),
    vendors: d.vendors,
    snapshotDate: d.snapshotDate,
    report: d.report,
    notes: [],
    manualOrders: [],
    expectedOrders: [],
    stuckPlans: new Map(),
  };
}

export function realInput(over: Partial<EngineInput> = {}): EngineInput {
  const d = cleanData();
  return {
    asOf: ASOF,
    settings: structuredClone(DEFAULT_SETTINGS),
    items: d.items,
    lots: d.lots,
    sales: d.salesLines,
    poLines: d.poLines,
    releasedLots: [],
    manualOrders: [],
    expectedOrders: [],
    followups: [],
    snoozes: [],
    ...over,
  };
}
