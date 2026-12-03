import { asOf, db, HttpError, readBody, refreshScreen, route } from "@/lib/api";
import * as t from "@/lib/db/schema";
import { settingValue } from "@/lib/db/write";
import { SUPPLIER_NAMES } from "@/lib/views/format";
import { loadWorld } from "@/lib/world";
import { settingsUpdateSchema } from "@/lib/settings";

/** Settings, plus each supplier's name and what BlueTide says its lead time is (for comparison). */
export const GET = route(async () => {
  const w = await loadWorld(db(), asOf());
  const s = w.input.settings;
  return {
    settings: s,
    suppliers: Object.keys(s.lead_times).map((code) => ({
      code,
      name: SUPPLIER_NAMES[code] ?? code,
      bluetideLeadTime: w.vendors.find((v) => v.code === code)?.bluetideLeadTime ?? null,
    })),
  };
});

/** Save changes from Settings. Only the fields sent change; per-supplier values merge into what's there. */
export const PUT = route(async (req) => {
  const update = await readBody(req, settingsUpdateSchema);
  const database = db();
  const current = (await loadWorld(database, asOf())).input.settings;
  for (const key of ["lead_times", "order_cycle_days"] as const) {
    const unknown = Object.keys(update[key] ?? {}).filter((code) => !(code in current.lead_times));
    if (unknown.length) throw new HttpError(400, `${key}: unknown supplier ${unknown.join(", ")}`);
  }
  const next = { ...current, ...update };
  if (update.lead_times) next.lead_times = { ...current.lead_times, ...update.lead_times };
  if (update.order_cycle_days) next.order_cycle_days = { ...current.order_cycle_days, ...update.order_cycle_days };

  await database.transaction(async (tx) => {
    for (const key of Object.keys(update) as (keyof typeof update)[]) {
      const value = settingValue(next[key]);
      await tx
        .insert(t.settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: t.settings.key, set: { value } });
    }
  });
  refreshScreen();
  return { settings: next };
});
