import { sql } from "drizzle-orm";
import { z } from "zod";
import { db, readBody, refreshScreen, requireItem, route } from "@/lib/api";
import * as t from "@/lib/db/schema";

type Ctx = { params: Promise<{ code: string }> };

const body = z.object({ planned: z.boolean() }).strict();

/** "Add to move list" (or remove it) on Move from Harbor. */
export const PUT = route(async (req, { params }: Ctx) => {
  const database = db();
  const item = await requireItem(database, (await params).code);
  const { planned } = await readBody(req, body);
  await database
    .insert(t.harborMoves)
    .values({ itemCode: item.code, planned })
    .onConflictDoUpdate({ target: t.harborMoves.itemCode, set: { planned, updatedAt: sql`now()` } });
  refreshScreen();
  return { itemCode: item.code, planned };
});
