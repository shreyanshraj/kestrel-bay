import { db, HttpError, requireItem, route } from "@/lib/api";
import { getItemDetail } from "@/lib/dashboard";

type Ctx = { params: Promise<{ code: string }> };

/** The item panel: why the row says what it says, and everything behind it. */
export const GET = route(async (_req, { params }: Ctx) => {
  const database = db();
  const item = await requireItem(database, (await params).code);
  const detail = await getItemDetail(item.code, database);
  if (!detail) throw new HttpError(404, `No item ${item.code}`);
  return detail;
});
