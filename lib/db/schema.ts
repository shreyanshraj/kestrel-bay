import { sql, type SQL } from "drizzle-orm";
import {
  pgTable,
  text,
  numeric,
  boolean,
  date,
  integer,
  serial,
  jsonb,
  timestamp,
  primaryKey,
  check,
  index,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { BUCKETS, DEMAND_FLAGS, FOLLOWUP_STATUSES, ITEM_STATUSES, MANUAL_ORDER_SOURCES, PO_STATUSES, UOMS } from "../enums";

// numeric columns come back as strings from node-postgres; read them as numbers.
const num = (name: string) => numeric(name, { mode: "number" });

/** `column in ('a', 'b', ...)`: the database refuses any value the engine doesn't know. */
function oneOf(column: AnyPgColumn, values: readonly string[]): SQL {
  return sql`${column} in (${sql.join(
    values.map((v) => sql.raw(`'${v.replace(/'/g, "''")}'`)),
    sql`, `,
  )})`;
}

// ---------- Source tables (rewritten by scripts/load.ts) ----------

export const items = pgTable(
  "items",
  {
    code: text("code").primaryKey(),
    description: text("description").notNull(),
    displayName: text("display_name").notNull(),
    category: text("category").notNull(),
    storage: text("storage").notNull(),
    sellUom: text("sell_uom").notNull(),
    lbPerCase: num("lb_per_case"),
    vendorCode: text("vendor_code").notNull(),
    status: text("status").notNull(), // active | discontinued | dead
    isFresh: boolean("is_fresh").notNull(),
    mergedFrom: text("merged_from").array().notNull().default([]),
  },
  (t) => [check("items_sell_uom_check", oneOf(t.sellUom, UOMS)), check("items_status_check", oneOf(t.status, ITEM_STATUSES))],
);

export const vendors = pgTable("vendors", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  country: text("country"),
  email: text("email"),
  phone: text("phone"),
  bluetideLeadTime: text("bluetide_lead_time"),
  isStorage: boolean("is_storage").notNull(),
});

export const lots = pgTable(
  "lots",
  {
    id: serial("id").primaryKey(),
    snapshotDate: date("snapshot_date").notNull(),
    itemCode: text("item_code").notNull(),
    location: text("location").notNull(),
    lotNo: text("lot_no").notNull(),
    qty: num("qty").notNull(),
    rawQty: num("raw_qty").notNull(),
    rawUom: text("raw_uom").notNull(),
    packDate: date("pack_date"),
    expiryDate: date("expiry_date"),
    receivedDate: date("received_date"),
    unitCost: num("unit_cost").notNull(),
    bucket: text("bucket").notNull(),
  },
  (t) => [
    check("lots_bucket_check", oneOf(t.bucket, BUCKETS)),
    index("lots_item_code_idx").on(t.itemCode),
    index("lots_lot_no_idx").on(t.lotNo),
  ],
);

export const salesLines = pgTable(
  "sales_lines",
  {
    orderNo: text("order_no").notNull(),
    lineNo: integer("line_no").notNull(),
    orderDate: date("order_date").notNull(),
    shipDate: date("ship_date").notNull(),
    customerCode: text("customer_code").notNull(),
    itemCode: text("item_code").notNull(),
    qty: num("qty").notNull(),
    uom: text("uom").notNull(),
    unitPrice: num("unit_price").notNull(),
    status: text("status").notNull(),
    demandFlag: text("demand_flag").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orderNo, t.lineNo] }),
    check("sales_lines_demand_flag_check", oneOf(t.demandFlag, DEMAND_FLAGS)),
    index("sales_lines_item_code_idx").on(t.itemCode),
  ],
);

export const poLines = pgTable(
  "po_lines",
  {
    poNo: text("po_no").notNull(),
    lineNo: integer("line_no").notNull(),
    vendorCode: text("vendor_code").notNull(),
    itemCode: text("item_code").notNull(),
    orderDate: date("order_date").notNull(),
    vendorExpectedDate: date("vendor_expected_date"),
    // In the item's own unit. Null when the line is in a different unit and the item has no
    // case weight: the line isn't counted, and an open one should be flagged on the item.
    qtyOrdered: num("qty_ordered"),
    qtyReceived: num("qty_received"),
    openQty: num("open_qty"),
    uom: text("uom").notNull(), // the item's unit
    // As BlueTide recorded it, e.g. 900 LB for a line stored as 90 cases.
    rawQtyOrdered: num("raw_qty_ordered").notNull(),
    rawQtyReceived: num("raw_qty_received").notNull(),
    rawUom: text("raw_uom").notNull(),
    status: text("status").notNull(),
    containerNo: text("container_no"),
  },
  (t) => [
    primaryKey({ columns: [t.poNo, t.lineNo] }),
    check("po_lines_status_check", oneOf(t.status, PO_STATUSES)),
    index("po_lines_item_code_idx").on(t.itemCode),
  ],
);

export const loadReport = pgTable("load_report", {
  key: text("key").primaryKey(),
  label: text("label").notNull(),
  value: num("value").notNull(),
  detail: text("detail"),
});

// ---------- User tables (never touched by the loader, except to retire manual orders) ----------

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export const lotReleases = pgTable("lot_releases", {
  lotNo: text("lot_no").primaryKey(),
  itemCode: text("item_code").notNull(),
  releasedAt: timestamp("released_at", { withTimezone: true }).notNull().defaultNow(),
});

export const manualOrders = pgTable(
  "manual_orders",
  {
    id: serial("id").primaryKey(),
    itemCode: text("item_code").notNull(),
    qty: num("qty"),
    eta: date("eta").notNull(),
    note: text("note"),
    source: text("source").notNull().default("manual"), // manual | order_sheet
    /** The app's "today" (AS_OF_DATE) when Dana recorded it. Null on rows saved before it existed. */
    placedOn: date("placed_on"),
    /** One "Mark as ordered" press: its Undo removes exactly these rows. */
    batch: text("batch"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set by the loader once the real order is in BlueTide, or the stock count includes it. */
    clearedAt: timestamp("cleared_at", { withTimezone: true }),
  },
  (t) => [
    check("manual_orders_source_check", oneOf(t.source, MANUAL_ORDER_SOURCES)),
    check("manual_orders_qty_check", sql`${t.qty} is null or ${t.qty} > 0`),
    index("manual_orders_item_code_idx").on(t.itemCode),
  ],
);

export const expectedOrders = pgTable(
  "expected_orders",
  {
    id: serial("id").primaryKey(),
    itemCode: text("item_code").notNull(),
    qty: num("qty").notNull(),
    neededBy: date("needed_by").notNull(),
    customer: text("customer"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("expected_orders_qty_check", sql`${t.qty} > 0`), index("expected_orders_item_code_idx").on(t.itemCode)],
);

export const notes = pgTable(
  "notes",
  {
    id: serial("id").primaryKey(),
    itemCode: text("item_code").notNull(),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notes_item_code_idx").on(t.itemCode)],
);

export const snoozes = pgTable("snoozes", {
  itemCode: text("item_code").primaryKey(),
  until: date("until").notNull(),
});

/** No CHECK on `plan`: older rows may say "move", which is no longer offered; lib/world.ts ignores them. */
export const stuckPlans = pgTable("stuck_plans", {
  itemCode: text("item_code").primaryKey(),
  plan: text("plan").notNull(), // discount | write_off | leave
});

/** What Dana knows about a late supplier order. Per order, not per line: a supplier answers for the whole order. */
export const poFollowups = pgTable(
  "po_followups",
  {
    poNo: text("po_no").primaryKey(),
    status: text("status"), // still_coming | cancelled | arrived
    etaOverride: date("eta_override"),
    chasedAt: timestamp("chased_at", { withTimezone: true }),
  },
  (t) => [check("po_followups_status_check", sql`${t.status} is null or ${oneOf(t.status, FOLLOWUP_STATUSES)}`)],
);

export const harborMoves = pgTable("harbor_moves", {
  itemCode: text("item_code").primaryKey(),
  planned: boolean("planned").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
