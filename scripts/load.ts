// One-time loader: reads data/*.csv, cleans them (lib/clean), and rewrites the source tables.
// Re-runnable. Never touches what Dana has told the app (notes, orders by phone, releases...);
// settings only get defaults for keys that don't exist yet.
//
//   npm run load            (uses DATABASE_URL and AS_OF_DATE from .env)

import "dotenv/config";
import { count, eq, sql } from "drizzle-orm";
import { cleanAll } from "../lib/clean/clean";
import { DATA_DIR, readRawFiles } from "../lib/clean/readFiles";
import { makeDb } from "../lib/db/client";
import * as t from "../lib/db/schema";
import { DEFAULT_SETTINGS } from "../lib/settings";

const CHUNK = 1000;

async function main() {
  const asOf = process.env.AS_OF_DATE;
  if (!asOf || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error("AS_OF_DATE must be set, e.g. 2026-11-16");

  const db = makeDb();
  try {
    // Settings first: the one-off customer list decides which sales are demand.
    await db
      .insert(t.settings)
      // A null default (Harbor rent not set yet) is stored as JSON null, not SQL NULL.
      .values(Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value: value ?? sql`'null'::jsonb` })))
      .onConflictDoNothing();
    const [oneOff] = await db.select().from(t.settings).where(eq(t.settings.key, "one_off_customers"));
    const oneOffCustomers = Array.isArray(oneOff?.value) ? (oneOff.value as string[]) : DEFAULT_SETTINGS.one_off_customers;

    console.log(`Reading ${DATA_DIR} (as of ${asOf})...`);
    const data = cleanAll(readRawFiles(DATA_DIR), { asOf, oneOffCustomers });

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

    const counts = await Promise.all(
      ([
        ["items", t.items],
        ["vendors", t.vendors],
        ["lots", t.lots],
        ["sales_lines", t.salesLines],
        ["po_lines", t.poLines],
        ["load_report", t.loadReport],
      ] as const).map(async ([name, table]) => `${name} ${(await db.select({ n: count() }).from(table))[0].n}`),
    );
    console.log(`Loaded: ${counts.join(", ")}. Stock snapshot ${data.snapshotDate}.`);
    console.log("\nWhat we left out, and why:");
    for (const r of data.report) console.log(`  ${String(r.value).padStart(8)}  ${r.label}${r.detail ? `\n            ${r.detail}` : ""}`);
  } finally {
    await db.$client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
