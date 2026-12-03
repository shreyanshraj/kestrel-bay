import { z } from "zod";
import { dateFromToday, db, readBody, refreshScreen, requireItem, route } from "@/lib/api";
import * as t from "@/lib/db/schema";

type Ctx = { params: Promise<{ code: string }> };

const body = z
  .object({
    qty: z.number().positive().max(1_000_000),
    neededBy: dateFromToday(365),
    customer: z.string().trim().max(120).optional(),
  })
  .strict();

/** "Expecting a big order?": counted as promised demand on its needed-by date. */
export const POST = route(async (req, { params }: Ctx) => {
  const database = db();
  const item = await requireItem(database, (await params).code);
  const input = await readBody(req, body);
  const [row] = await database
    .insert(t.expectedOrders)
    .values({ itemCode: item.code, qty: input.qty, neededBy: input.neededBy, customer: input.customer || null })
    .returning();
  refreshScreen();
  return row;
});
