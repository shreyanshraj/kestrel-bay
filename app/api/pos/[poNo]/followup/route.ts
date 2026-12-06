import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { codeParam, dateFromToday, db, HttpError, param, readBody, refreshScreen, route } from "@/lib/api";
import * as t from "@/lib/db/schema";

type Ctx = { params: Promise<{ poNo: string }> };

const body = z
  .object({
    /** Still coming / Cancelled / Arrived; null clears it. */
    status: z.enum(["still_coming", "cancelled", "arrived"]).nullable().optional(),
    /** A new date from the supplier (Still coming only). Without one, the order stays uncounted. */
    etaOverride: dateFromToday(365).nullable().optional(),
    /** "I sent it": Dana emailed the supplier about it. */
    chased: z.boolean().optional(),
  })
  .strict()
  .refine((b) => b.status !== undefined || b.etaOverride !== undefined || b.chased !== undefined, "Nothing to change")
  .refine((b) => !b.etaOverride || b.status === "still_coming", "etaOverride: only for an order that's still coming");

/** What Dana knows about a late supplier order (the whole order, every line of it). Only the fields sent change. */
export const PUT = route(async (req, { params }: Ctx) => {
  const poNo = param(codeParam, "order", (await params).poNo);
  const input = await readBody(req, body);
  const database = db();
  const [open] = await database
    .select({ poNo: t.poLines.poNo })
    .from(t.poLines)
    .where(and(eq(t.poLines.poNo, poNo), eq(t.poLines.status, "open")))
    .limit(1);
  if (!open) throw new HttpError(404, `No open order ${poNo}`);

  const set: Partial<typeof t.poFollowups.$inferInsert> = {};
  if (input.status !== undefined) {
    set.status = input.status;
    // A new date only makes sense while it's still coming.
    if (input.status !== "still_coming") set.etaOverride = null;
  }
  if (input.etaOverride !== undefined) set.etaOverride = input.etaOverride;
  if (input.chased !== undefined) set.chasedAt = input.chased ? new Date() : null;

  const [row] = await database
    .insert(t.poFollowups)
    .values({ poNo, ...set })
    .onConflictDoUpdate({ target: t.poFollowups.poNo, set })
    .returning();
  refreshScreen();
  return row;
});
