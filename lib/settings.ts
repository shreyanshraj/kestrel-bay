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
