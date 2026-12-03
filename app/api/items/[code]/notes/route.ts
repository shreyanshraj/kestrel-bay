import { z } from "zod";
import { db, readBody, refreshScreen, requireItem, route } from "@/lib/api";
import * as t from "@/lib/db/schema";

type Ctx = { params: Promise<{ code: string }> };

const body = z.object({ text: z.string().trim().min(1, "Write something first").max(2000) }).strict();

export const POST = route(async (req, { params }: Ctx) => {
  const database = db();
  const item = await requireItem(database, (await params).code);
  const { text } = await readBody(req, body);
  const [row] = await database.insert(t.notes).values({ itemCode: item.code, text }).returning();
  refreshScreen();
  return row;
});
