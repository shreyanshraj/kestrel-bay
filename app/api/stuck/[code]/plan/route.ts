import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, readBody, refreshScreen, requireItem, route } from "@/lib/api";
import * as t from "@/lib/db/schema";
import { STUCK_PLANS } from "@/lib/enums";

type Ctx = { params: Promise<{ code: string }> };

const body = z.object({ plan: z.enum(STUCK_PLANS).nullable() }).strict();

/** What Dana plans to do with stuck stock (discount, write off, leave). null clears it. Stuck stock is sold, not moved. */
export const PUT = route(async (req, { params }: Ctx) => {
  const database = db();
  const item = await requireItem(database, (await params).code);
  const { plan } = await readBody(req, body);
  if (plan === null) await database.delete(t.stuckPlans).where(eq(t.stuckPlans.itemCode, item.code));
  else {
    await database
      .insert(t.stuckPlans)
      .values({ itemCode: item.code, plan })
      .onConflictDoUpdate({ target: t.stuckPlans.itemCode, set: { plan } });
  }
  refreshScreen();
  return { itemCode: item.code, plan };
});
