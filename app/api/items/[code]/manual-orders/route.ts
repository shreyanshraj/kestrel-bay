import { z } from "zod";
import { asOf, dateFromToday, db, readBody, refreshScreen, requireItem, route } from "@/lib/api";
import { addDays } from "@/lib/dates";
import * as t from "@/lib/db/schema";
import { leadDaysFor } from "@/lib/settings";
import { loadSettings } from "@/lib/world";

type Ctx = { params: Promise<{ code: string }> };

const body = z
  .object({
    qty: z.number().positive().max(1_000_000).nullable().optional(),
    eta: dateFromToday(365).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

/**
 * "I've handled this": an order Dana placed by phone. Without a date, it lands after the usual
 * lead time. Without an amount, the item shows as handled but nothing is counted as coming.
 * It is retired automatically once the real order is in BlueTide (see lib/db/write.ts).
 */
export const POST = route(async (req, { params }: Ctx) => {
  const database = db();
  const item = await requireItem(database, (await params).code);
  const input = await readBody(req, body);
  const today = asOf();
  const eta = input.eta ?? addDays(today, leadDaysFor(await loadSettings(database), item.vendorCode));
  const [row] = await database
    .insert(t.manualOrders)
    .values({ itemCode: item.code, qty: input.qty ?? null, eta, note: input.note || null, source: "manual", placedOn: today })
    .returning();
  refreshScreen();
  return row;
});
