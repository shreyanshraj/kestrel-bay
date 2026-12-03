import { eq } from "drizzle-orm";
import { db, HttpError, idParam, refreshScreen, route } from "@/lib/api";
import * as t from "@/lib/db/schema";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = route(async (_req, { params }: Ctx) => {
  const id = idParam.parse((await params).id);
  const deleted = await db().delete(t.expectedOrders).where(eq(t.expectedOrders.id, id)).returning();
  if (!deleted.length) throw new HttpError(404, "That expected order isn't there any more");
  refreshScreen();
  return { ok: true };
});
