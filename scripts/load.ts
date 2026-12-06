// One-time loader: reads data/*.csv, cleans them (lib/clean), and rewrites the source tables.
// Re-runnable. Never touches what Dana has told the app (notes, orders by phone, releases...);
// settings only get defaults for keys that don't exist yet.
//
//   npm run load            (uses DATABASE_URL and AS_OF_DATE from .env)

import "dotenv/config";
import { count, eq } from "drizzle-orm";
import { getAsOf } from "../lib/asOf";
import { cleanAll } from "../lib/clean/clean";
import { DATA_DIR, readRawFiles } from "../lib/clean/readFiles";
import { makeDb } from "../lib/db/client";
import * as t from "../lib/db/schema";
import { seedSettings, writeSourceTables } from "../lib/db/write";
import { DEFAULT_SETTINGS, missingSupplierSettings } from "../lib/settings";
import { loadSettings } from "../lib/world";

async function main() {
  const asOf = getAsOf();
  const db = makeDb();
  try {
    // Settings first: the one-off customer list decides which sales are demand.
    await seedSettings(db);
    const [oneOff] = await db.select().from(t.settings).where(eq(t.settings.key, "one_off_customers"));
    const oneOffCustomers = Array.isArray(oneOff?.value) ? (oneOff.value as string[]) : DEFAULT_SETTINGS.one_off_customers;

    console.log(`Reading ${DATA_DIR} (as of ${asOf})...`);
    const data = cleanAll(readRawFiles(DATA_DIR), { asOf, oneOffCustomers });

    // Every supplier the screen will need must have a delivery time (and an order cycle, for
    // suppliers of frozen items) before anything is written.
    const openPoVendors = data.poLines.filter((p) => p.status === "open").map((p) => p.vendorCode);
    const missing = missingSupplierSettings(await loadSettings(db), data.items, openPoVendors);
    if (missing.length) {
      throw new Error(
        `No delivery time or order cycle for supplier ${missing.join(", ")}. ` +
          "Add them to DEFAULT_LEAD_TIMES and DEFAULT_ORDER_CYCLE_DAYS in lib/settings.ts, then load again. Nothing was changed.",
      );
    }

    const retired = await writeSourceTables(db, data);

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
    if (retired) console.log(`Retired ${retired} order(s) Dana recorded by hand: the real order or the stock count now has them.`);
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
