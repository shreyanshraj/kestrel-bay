import { z } from "zod";
import { asOf, dateFromToday, db, readBody, refreshScreen, requireItem, route } from "@/lib/api";
import { addDays } from "@/lib/dates";
import * as t from "@/lib/db/schema";
import { loadWorld } from "@/lib/world";

type Ctx = { params: Promise<{ code: string }> };

const body = z
  .object({
    qty: z.number().positive().max(1_000_000).nullable().optional(),
    eta: dateFromToday(365).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

/** "I've handled this": an order Dana placed by phone. Without a date, it lands after the usual lead time. */
export const POST = route(async (req, { params }: Ctx) => {
  const database = db();
  const item = await requireItem(database, (await params).code);
  const input = await readBody(req, body);
  let eta = input.eta;
  if (!eta) {
    const lead = (await loadWorld(database, asOf())).input.settings.lead_times[item.vendorCode] ?? 0;
    eta = addDays(asOf(), lead);
  }
  const [row] = await database
    .insert(t.manualOrders)
    .values({ itemCode: item.code, qty: input.qty ?? null, eta, note: input.note || null, source: "manual" })
    .returning();
  refreshScreen();
  return row;
});
