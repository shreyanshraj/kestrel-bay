import { z } from "zod";
import { dateFromToday, db, HttpError, readBody, requireItem, route } from "@/lib/api";
import { checkPromise } from "@/lib/dashboard";
import { PROMISE_MAX_DAYS } from "@/lib/engine/promise";

const body = z
  .object({
    item: z.string().min(1),
    qty: z.number().positive().max(1_000_000),
    date: dateFromToday(PROMISE_MAX_DAYS),
  })
  .strict();

/** For sales: "Can I promise this order?" Reads only; changes nothing. */
export const POST = route(async (req) => {
  const input = await readBody(req, body);
  const database = db();
  const item = await requireItem(database, input.item);
  const answer = await checkPromise(item.code, input.qty, input.date, database);
  if (!answer) throw new HttpError(404, `No item ${item.code}`);
  return answer;
});
