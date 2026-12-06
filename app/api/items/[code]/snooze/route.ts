import { eq } from "drizzle-orm";
import { z } from "zod";
import { dateFromToday, db, readBody, refreshScreen, requireItem, route } from "@/lib/api";
import * as t from "@/lib/db/schema";

type Ctx = { params: Promise<{ code: string }> };

const body = z
  .object({
    until: dateFromToday(365, { after: true }),
    /** Optional: what Dana did about it, saved as a note on the item. */
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

/**
 * "Hide until next Monday / for 2 weeks / until a date": hide the row until then.
 * A note, if given, is saved as an ordinary item note: it becomes the item's latest note
 * (shown beside "Hidden until …") and stays in its history after the row comes back.
 */
export const PUT = route(async (req, { params }: Ctx) => {
  const database = db();
  const item = await requireItem(database, (await params).code);
  const { until, note } = await readBody(req, body);
  const saved = await database.transaction(async (tx) => {
    let noteId: number | null = null;
    if (note) {
      const [n] = await tx.insert(t.notes).values({ itemCode: item.code, text: note }).returning();
      noteId = n.id;
    }
    await tx
      .insert(t.snoozes)
      .values({ itemCode: item.code, until })
      .onConflictDoUpdate({ target: t.snoozes.itemCode, set: { until } });
    return { itemCode: item.code, until, noteId };
  });
  refreshScreen();
  return saved;
});

/** Show it again now. Any note written when hiding it stays in the item's notes. */
export const DELETE = route(async (_req, { params }: Ctx) => {
  const database = db();
  const item = await requireItem(database, (await params).code);
  await database.delete(t.snoozes).where(eq(t.snoozes.itemCode, item.code));
  refreshScreen();
  return { ok: true };
});
