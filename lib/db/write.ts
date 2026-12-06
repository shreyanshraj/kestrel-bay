// Writing the cleaned exports (used by scripts/load.ts, and by tests on an in-memory database).

import { inArray, isNull, sql } from "drizzle-orm";
import type { CleanData } from "../clean/clean";
import { manualOrderRetired } from "../engine/orders";
import { DEFAULT_SETTINGS } from "../settings";
import type { AnyDb } from "./client";
import * as t from "./schema";

const CHUNK = 1000;

/** A settings value for the jsonb column: null (e.g. Harbor rent not set) is JSON null, not SQL NULL. */
export function settingValue(value: unknown) {
  return value === null || value === undefined ? sql`'null'::jsonb` : value;
}

/** Add any missing settings with their defaults. Never overwrites a value Dana has changed. */
export async function seedSettings(db: AnyDb): Promise<void> {
  await db
    .insert(t.settings)
    .values(Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value: settingValue(value) })))
    .onConflictDoNothing();
}

/**
 * Replace the source tables in one transaction. User tables are never touched, except that an
 * order Dana recorded by hand is retired (cleared, not deleted) once the new export has the real
 * order or a stock count that already includes it, so it's never counted twice.
 * Returns how many of her orders were retired.
 */
export async function writeSourceTables(db: AnyDb, data: CleanData): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`truncate table items, vendors, lots, sales_lines, po_lines, load_report restart identity`);
    const insert = async <T extends Parameters<typeof tx.insert>[0]>(table: T, rows: T["$inferInsert"][]) => {
      for (let i = 0; i < rows.length; i += CHUNK) await tx.insert(table).values(rows.slice(i, i + CHUNK));
    };
    await insert(t.vendors, data.vendors);
    await insert(t.items, data.items);
    await insert(t.lots, data.lots);
    await insert(t.salesLines, data.salesLines);
    await insert(t.poLines, data.poLines);
    await insert(t.loadReport, data.report);

    const open = await tx.select().from(t.manualOrders).where(isNull(t.manualOrders.clearedAt));
    const retired = open
      .filter((m) => {
        const placedOn = m.placedOn ?? m.createdAt.toISOString().slice(0, 10);
        return manualOrderRetired({ itemCode: m.itemCode, eta: m.eta, placedOn }, data.poLines, data.snapshotDate) !== null;
      })
      .map((m) => m.id);
    if (retired.length) await tx.update(t.manualOrders).set({ clearedAt: sql`now()` }).where(inArray(t.manualOrders.id, retired));
    return retired.length;
  });
}
