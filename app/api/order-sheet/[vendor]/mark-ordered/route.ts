import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { asOf, db, HttpError, readBody, refreshScreen, route } from "@/lib/api";
import { addDays } from "@/lib/dates";
import * as t from "@/lib/db/schema";
import { loadWorld } from "@/lib/world";

type Ctx = { params: Promise<{ vendor: string }> };

const body = z
  .object({
    lines: z
      .array(z.object({ item: z.string().min(1), qty: z.number().positive().max(1_000_000) }).strict())
      .min(1, "Nothing to mark as ordered"),
  })
  .strict();

async function vendorItems(vendor: string) {
  const database = db();
  const rows = await database
    .select({ code: t.items.code })
    .from(t.items)
    .where(and(eq(t.items.vendorCode, vendor), eq(t.items.isFresh, false)));
  if (!rows.length) throw new HttpError(404, `No supplier ${vendor}`);
  return { database, codes: rows.map((r) => r.code) };
}

/** "Mark as ordered": each line becomes an order arriving after the supplier's usual delivery time. */
export const POST = route(async (req, { params }: Ctx) => {
  const vendor = decodeURIComponent((await params).vendor).trim().toUpperCase();
  const { lines } = await readBody(req, body);
  const { database, codes } = await vendorItems(vendor);
  const items = lines.map((l) => ({ ...l, item: l.item.trim().toUpperCase() }));
  const foreign = items.filter((l) => !codes.includes(l.item)).map((l) => l.item);
  if (foreign.length) throw new HttpError(400, `Not from ${vendor}: ${foreign.join(", ")}`);
  if (new Set(items.map((l) => l.item)).size !== items.length) throw new HttpError(400, "An item is listed twice");

  const lead = (await loadWorld(database, asOf())).input.settings.lead_times[vendor] ?? 0;
  const eta = addDays(asOf(), lead);
  const rows = await database
    .insert(t.manualOrders)
    .values(items.map((l) => ({ itemCode: l.item, qty: l.qty, eta, note: "Sent from the order sheet", source: "order_sheet" })))
    .returning();
  refreshScreen();
  return { vendor, eta, orders: rows };
});

/** Undo "Mark as ordered": removes this supplier's order-sheet orders. */
export const DELETE = route(async (_req, { params }: Ctx) => {
  const vendor = decodeURIComponent((await params).vendor).trim().toUpperCase();
  const { database, codes } = await vendorItems(vendor);
  const deleted = await database
    .delete(t.manualOrders)
    .where(and(eq(t.manualOrders.source, "order_sheet"), isNull(t.manualOrders.clearedAt), inArray(t.manualOrders.itemCode, codes)))
    .returning();
  refreshScreen();
  return { vendor, removed: deleted.length };
});
