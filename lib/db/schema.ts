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
} from "drizzle-orm/pg-core";

// numeric columns come back as strings from node-postgres; read them as numbers.
const num = (name: string) => numeric(name, { mode: "number" });

// ---------- Source tables (rewritten by scripts/load.ts) ----------

export const items = pgTable("items", {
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
});

export const vendors = pgTable("vendors", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  country: text("country"),
  email: text("email"),
  phone: text("phone"),
  bluetideLeadTime: text("bluetide_lead_time"),
  isStorage: boolean("is_storage").notNull(),
});

export const lots = pgTable("lots", {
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
});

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
  (t) => [primaryKey({ columns: [t.orderNo, t.lineNo] })],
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
  (t) => [primaryKey({ columns: [t.poNo, t.lineNo] })],
);

export const loadReport = pgTable("load_report", {
  key: text("key").primaryKey(),
  label: text("label").notNull(),
  value: num("value").notNull(),
  detail: text("detail"),
});

// ---------- User tables (never touched by the loader) ----------

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export const lotReleases = pgTable("lot_releases", {
  lotNo: text("lot_no").primaryKey(),
  itemCode: text("item_code").notNull(),
  releasedAt: timestamp("released_at", { withTimezone: true }).notNull().defaultNow(),
});

export const manualOrders = pgTable("manual_orders", {
  id: serial("id").primaryKey(),
  itemCode: text("item_code").notNull(),
  qty: num("qty"),
  eta: date("eta").notNull(),
  note: text("note"),
  source: text("source").notNull().default("manual"), // manual | order_sheet
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  clearedAt: timestamp("cleared_at", { withTimezone: true }),
});

export const expectedOrders = pgTable("expected_orders", {
  id: serial("id").primaryKey(),
  itemCode: text("item_code").notNull(),
  qty: num("qty").notNull(),
  neededBy: date("needed_by").notNull(),
  customer: text("customer"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notes = pgTable("notes", {
  id: serial("id").primaryKey(),
  itemCode: text("item_code").notNull(),
  text: text("text").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const snoozes = pgTable("snoozes", {
  itemCode: text("item_code").primaryKey(),
  until: date("until").notNull(),
});

export const stuckPlans = pgTable("stuck_plans", {
  itemCode: text("item_code").primaryKey(),
  plan: text("plan").notNull(), // discount | move | write_off | leave
});

export const poFollowups = pgTable("po_followups", {
  poNo: text("po_no").primaryKey(),
  status: text("status"), // still_coming | cancelled | arrived
  etaOverride: date("eta_override"),
  chasedAt: timestamp("chased_at", { withTimezone: true }),
});

export const harborMoves = pgTable("harbor_moves", {
  itemCode: text("item_code").primaryKey(),
  planned: boolean("planned").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
