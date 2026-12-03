import { eq } from "drizzle-orm";
import { db, HttpError, idParam, refreshScreen, route } from "@/lib/api";
import * as t from "@/lib/db/schema";

type Ctx = { params: Promise<{ id: string }> };

/** Undo "I've handled this". */
export const DELETE = route(async (_req, { params }: Ctx) => {
  const id = idParam.parse((await params).id);
  const deleted = await db().delete(t.manualOrders).where(eq(t.manualOrders.id, id)).returning();
  if (!deleted.length) throw new HttpError(404, "That order isn't there any more");
  refreshScreen();
  return { ok: true };
});
