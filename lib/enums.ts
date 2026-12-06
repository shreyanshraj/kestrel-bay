// The fixed sets of values the loader writes and the engine reads. One list each, shared by the
// cleaning code, the database CHECK constraints (lib/db/schema.ts) and lib/world.ts.

export const UOMS = ["CS", "LB"] as const;
export type Uom = (typeof UOMS)[number];

export const ITEM_STATUSES = ["active", "discontinued", "dead"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const BUCKETS = ["hold", "damaged", "dead", "expired", "past_line", "adjustment", "sellable"] as const;
export type Bucket = (typeof BUCKETS)[number];

export const DEMAND_FLAGS = ["open", "cancelled", "credit", "sample", "transfer", "one_off", "fresh", "counted"] as const;
export type DemandFlag = (typeof DEMAND_FLAGS)[number];

export const PO_STATUSES = ["open", "received", "closed", "cancelled"] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

export const FOLLOWUP_STATUSES = ["still_coming", "cancelled", "arrived"] as const;
export type FollowupStatus = (typeof FOLLOWUP_STATUSES)[number];

export const MANUAL_ORDER_SOURCES = ["manual", "order_sheet"] as const;
export type ManualOrderSource = (typeof MANUAL_ORDER_SOURCES)[number];

/** What Dana plans to do with old or slow-moving stock. (Moving it from Harbor isn't one: stuck stock is sold, not moved.) */
export const STUCK_PLANS = ["discount", "write_off", "leave"] as const;
export type StuckPlan = (typeof STUCK_PLANS)[number];
