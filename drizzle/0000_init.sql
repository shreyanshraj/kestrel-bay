CREATE TABLE "expected_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_code" text NOT NULL,
	"qty" numeric NOT NULL,
	"needed_by" date NOT NULL,
	"customer" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expected_orders_qty_check" CHECK ("expected_orders"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "harbor_moves" (
	"item_code" text PRIMARY KEY NOT NULL,
	"planned" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "items" (
	"code" text PRIMARY KEY NOT NULL,
	"description" text NOT NULL,
	"display_name" text NOT NULL,
	"category" text NOT NULL,
	"storage" text NOT NULL,
	"sell_uom" text NOT NULL,
	"lb_per_case" numeric,
	"vendor_code" text NOT NULL,
	"status" text NOT NULL,
	"is_fresh" boolean NOT NULL,
	"merged_from" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "items_sell_uom_check" CHECK ("items"."sell_uom" in ('CS', 'LB')),
	CONSTRAINT "items_status_check" CHECK ("items"."status" in ('active', 'discontinued', 'dead'))
);
--> statement-breakpoint
CREATE TABLE "load_report" (
	"key" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"value" numeric NOT NULL,
	"detail" text
);
--> statement-breakpoint
CREATE TABLE "lot_releases" (
	"lot_no" text PRIMARY KEY NOT NULL,
	"item_code" text NOT NULL,
	"released_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lots" (
	"id" serial PRIMARY KEY NOT NULL,
	"snapshot_date" date NOT NULL,
	"item_code" text NOT NULL,
	"location" text NOT NULL,
	"lot_no" text NOT NULL,
	"qty" numeric NOT NULL,
	"raw_qty" numeric NOT NULL,
	"raw_uom" text NOT NULL,
	"pack_date" date,
	"expiry_date" date,
	"received_date" date,
	"unit_cost" numeric NOT NULL,
	"bucket" text NOT NULL,
	CONSTRAINT "lots_bucket_check" CHECK ("lots"."bucket" in ('hold', 'damaged', 'dead', 'expired', 'past_line', 'adjustment', 'sellable'))
);
--> statement-breakpoint
CREATE TABLE "manual_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_code" text NOT NULL,
	"qty" numeric,
	"eta" date NOT NULL,
	"note" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"placed_on" date,
	"batch" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cleared_at" timestamp with time zone,
	CONSTRAINT "manual_orders_source_check" CHECK ("manual_orders"."source" in ('manual', 'order_sheet')),
	CONSTRAINT "manual_orders_qty_check" CHECK ("manual_orders"."qty" is null or "manual_orders"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_code" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "po_followups" (
	"po_no" text PRIMARY KEY NOT NULL,
	"status" text,
	"eta_override" date,
	"chased_at" timestamp with time zone,
	CONSTRAINT "po_followups_status_check" CHECK ("po_followups"."status" is null or "po_followups"."status" in ('still_coming', 'cancelled', 'arrived'))
);
--> statement-breakpoint
CREATE TABLE "po_lines" (
	"po_no" text NOT NULL,
	"line_no" integer NOT NULL,
	"vendor_code" text NOT NULL,
	"item_code" text NOT NULL,
	"order_date" date NOT NULL,
	"vendor_expected_date" date,
	"qty_ordered" numeric,
	"qty_received" numeric,
	"open_qty" numeric,
	"uom" text NOT NULL,
	"raw_qty_ordered" numeric NOT NULL,
	"raw_qty_received" numeric NOT NULL,
	"raw_uom" text NOT NULL,
	"status" text NOT NULL,
	"container_no" text,
	CONSTRAINT "po_lines_po_no_line_no_pk" PRIMARY KEY("po_no","line_no"),
	CONSTRAINT "po_lines_status_check" CHECK ("po_lines"."status" in ('open', 'received', 'closed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "sales_lines" (
	"order_no" text NOT NULL,
	"line_no" integer NOT NULL,
	"order_date" date NOT NULL,
	"ship_date" date NOT NULL,
	"customer_code" text NOT NULL,
	"item_code" text NOT NULL,
	"qty" numeric NOT NULL,
	"uom" text NOT NULL,
	"unit_price" numeric NOT NULL,
	"status" text NOT NULL,
	"demand_flag" text NOT NULL,
	CONSTRAINT "sales_lines_order_no_line_no_pk" PRIMARY KEY("order_no","line_no"),
	CONSTRAINT "sales_lines_demand_flag_check" CHECK ("sales_lines"."demand_flag" in ('open', 'cancelled', 'credit', 'sample', 'transfer', 'one_off', 'fresh', 'counted'))
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "snoozes" (
	"item_code" text PRIMARY KEY NOT NULL,
	"until" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stuck_plans" (
	"item_code" text PRIMARY KEY NOT NULL,
	"plan" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"country" text,
	"email" text,
	"phone" text,
	"bluetide_lead_time" text,
	"is_storage" boolean NOT NULL
);
--> statement-breakpoint
CREATE INDEX "expected_orders_item_code_idx" ON "expected_orders" USING btree ("item_code");--> statement-breakpoint
CREATE INDEX "lots_item_code_idx" ON "lots" USING btree ("item_code");--> statement-breakpoint
CREATE INDEX "lots_lot_no_idx" ON "lots" USING btree ("lot_no");--> statement-breakpoint
CREATE INDEX "manual_orders_item_code_idx" ON "manual_orders" USING btree ("item_code");--> statement-breakpoint
CREATE INDEX "notes_item_code_idx" ON "notes" USING btree ("item_code");--> statement-breakpoint
CREATE INDEX "po_lines_item_code_idx" ON "po_lines" USING btree ("item_code");--> statement-breakpoint
CREATE INDEX "sales_lines_item_code_idx" ON "sales_lines" USING btree ("item_code");