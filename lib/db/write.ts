// Writing the cleaned exports (used by scripts/load.ts, and by tests on an in-memory database).

import { sql } from "drizzle-orm";
import type { CleanData } from "../clean/clean";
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

/** Replace the source tables in one transaction. User tables are never touched. */
export async function writeSourceTables(db: AnyDb, data: CleanData): Promise<void> {
  await db.transaction(async (tx) => {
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
  });
}
