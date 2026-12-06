import { and, eq } from "drizzle-orm";
import { db, HttpError, lotParam, param, refreshScreen, route } from "@/lib/api";
import * as t from "@/lib/db/schema";

type Ctx = { params: Promise<{ lotNo: string }> };

/** Mark a quality-hold lot released: from now on it counts as sellable stock. */
export const PUT = route(async (_req, { params }: Ctx) => {
  const lotNo = param(lotParam, "lot", (await params).lotNo);
  const database = db();
  const held = await database
    .select({ itemCode: t.lots.itemCode })
    .from(t.lots)
    .where(and(eq(t.lots.lotNo, lotNo), eq(t.lots.bucket, "hold")));
  if (!held.length) throw new HttpError(404, `No lot ${lotNo} on quality hold`);
  if (new Set(held.map((h) => h.itemCode)).size > 1) throw new HttpError(409, `Lot ${lotNo} is on hold for more than one item`);
  await database.insert(t.lotReleases).values({ lotNo, itemCode: held[0].itemCode }).onConflictDoNothing();
  refreshScreen();
  return { lotNo, itemCode: held[0].itemCode, released: true };
});

/** Undo a release. */
export const DELETE = route(async (_req, { params }: Ctx) => {
  const lotNo = param(lotParam, "lot", (await params).lotNo);
  const deleted = await db().delete(t.lotReleases).where(eq(t.lotReleases.lotNo, lotNo)).returning();
  if (!deleted.length) throw new HttpError(404, `Lot ${lotNo} isn't marked released`);
  refreshScreen();
  return { lotNo, released: false };
});
