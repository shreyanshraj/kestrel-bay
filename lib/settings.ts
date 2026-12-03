import { z } from "zod";

// Default values for the `settings` table. The loader inserts any key that is missing and
// never overwrites one Dana has already changed.

/** Real lead times in days, from Dana (BlueTide's own numbers are wrong or unusable). */
export const DEFAULT_LEAD_TIMES: Record<string, number> = {
  BXE: 84, // Vietnam: "10–12 weeks, use 12"
  AFS: 42, // Chile: "about 6 weeks"
  MNP: 14, // Canada
  DLC: 21, // Maine: BlueTide says "2-3 wks", read as 3 weeks
  ASP: 28, // Alaska
  OCN: 45, // old supplier
};

/** How often Dana orders from each supplier (median days between POs for the same item). */
export const DEFAULT_ORDER_CYCLE_DAYS: Record<string, number> = {
  BXE: 56,
  AFS: 56,
  ASP: 35,
  MNP: 21,
  DLC: 21,
  OCN: 56,
};

/** Imports get two weeks of safety stock; everyone else one week. */
export const IMPORT_VENDORS = ["BXE", "AFS"] as const;

export const DEFAULT_SETTINGS = {
  lead_times: DEFAULT_LEAD_TIMES,
  order_cycle_days: DEFAULT_ORDER_CYCLE_DAYS,
  safety_days: { import: 14, domestic: 7 },
  harbor_rate_per_pallet: null as number | null,
  cases_per_pallet: 60, // assumption, to confirm with Dana
  one_off_customers: ["CRU01"], // Atlantic Star cruise order
  high_returns_pct: 3,
};

export type Settings = typeof DEFAULT_SETTINGS;

const days = z.number().int().min(1).max(365);
const perVendor = z.record(z.string(), days);

/** What Settings can change (PUT /api/settings). Every field optional; unknown keys rejected. */
export const settingsUpdateSchema = z
  .object({
    lead_times: perVendor,
    order_cycle_days: perVendor,
    safety_days: z.object({ import: z.number().int().min(0).max(120), domestic: z.number().int().min(0).max(120) }),
    harbor_rate_per_pallet: z.number().min(0).max(100_000).nullable(),
    cases_per_pallet: z.number().int().min(1).max(1000),
    high_returns_pct: z.number().min(0).max(100),
  })
  .partial()
  .strict();

export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;

/** Stored rows over the defaults. A stored value that no longer fits is ignored, with the default kept. */
export function mergeSettings(rows: { key: string; value: unknown }[]): Settings {
  const out: Settings = structuredClone(DEFAULT_SETTINGS);
  const full = settingsUpdateSchema.required().extend({ one_off_customers: z.array(z.string()) }).shape;
  for (const { key, value } of rows) {
    if (!(key in full)) continue;
    const parsed = full[key as keyof typeof full].safeParse(value);
    if (!parsed.success) continue;
    if (key === "lead_times" || key === "order_cycle_days") {
      // Keep defaults for any supplier the stored value doesn't mention.
      Object.assign(out[key], parsed.data);
    } else {
      (out as Record<string, unknown>)[key] = parsed.data;
    }
  }
  return out;
}
