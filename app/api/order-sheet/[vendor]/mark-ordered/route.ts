import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { asOf, codeParam, db, HttpError, param, readBody, refreshScreen, route } from "@/lib/api";
import { addDays } from "@/lib/dates";
import * as t from "@/lib/db/schema";
import { leadDaysFor } from "@/lib/settings";
import { loadSettings } from "@/lib/world";

type Ctx = { params: Promise<{ vendor: string }> };

const body = z
  .object({
    lines: z
      .array(z.object({ item: z.string().trim().min(1).max(64), qty: z.number().positive().max(1_000_000) }).strict())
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

/** Order-sheet orders still counted as coming, for these items. */
const activeSheetOrders = (codes: string[]) =>
  and(eq(t.manualOrders.source, "order_sheet"), isNull(t.manualOrders.clearedAt), inArray(t.manualOrders.itemCode, codes));

/**
 * "Mark as ordered": each line becomes an order arriving after the supplier's usual delivery time.
 * One press is one batch, so its Undo removes exactly what it added. An item already marked as
 * ordered is refused (409), so pressing twice never counts the same order twice.
 */
export const POST = route(async (req, { params }: Ctx) => {
  const vendor = param(codeParam, "supplier", (await params).vendor);
  const { lines } = await readBody(req, body);
  const { database, codes } = await vendorItems(vendor);
  const items = lines.map((l) => ({ ...l, item: l.item.toUpperCase() }));
  const foreign = items.filter((l) => !codes.includes(l.item)).map((l) => l.item);
  if (foreign.length) throw new HttpError(400, `Not from ${vendor}: ${foreign.join(", ")}`);
  if (new Set(items.map((l) => l.item)).size !== items.length) throw new HttpError(400, "An item is listed twice");

  const already = await database
    .select({ itemCode: t.manualOrders.itemCode })
    .from(t.manualOrders)
    .where(activeSheetOrders(items.map((l) => l.item)));
  if (already.length) {
    throw new HttpError(409, `Already marked as ordered: ${[...new Set(already.map((a) => a.itemCode))].sort().join(", ")}`);
  }

  const today = asOf();
  const eta = addDays(today, leadDaysFor(await loadSettings(database), vendor));
  const batch = randomUUID();
  const rows = await database
    .insert(t.manualOrders)
    .values(
      items.map((l) => ({ itemCode: l.item, qty: l.qty, eta, note: "Sent from the order sheet", source: "order_sheet", placedOn: today, batch })),
    )
    .returning();
  refreshScreen();
  return { vendor, eta, batch, orders: rows };
});

/**
 * Undo "Mark as ordered". With ?batch=…, removes that one press; without it, every order-sheet
 * order still counted as coming from this supplier.
 */
export const DELETE = route(async (req, { params }: Ctx) => {
  const vendor = param(codeParam, "supplier", (await params).vendor);
  const batchRaw = new URL(req.url).searchParams.get("batch");
  const batch = batchRaw === null ? null : param(z.uuid("not a batch id"), "batch", batchRaw);
  const { database, codes } = await vendorItems(vendor);
  const where = batch === null ? activeSheetOrders(codes) : and(activeSheetOrders(codes), eq(t.manualOrders.batch, batch));
  const deleted = await database.delete(t.manualOrders).where(where).returning();
  refreshScreen();
  return { vendor, removed: deleted.length };
});
