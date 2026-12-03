// Cleaning rules for the BlueTide exports (build spec, section 4).
// Pure: takes parsed CSV rows and the as-of date, returns clean rows and the load report.
// No file or database access, so every rule can be tested against the real files or fixtures.

import { sixMonthLine, type ISODate } from "../dates";
import { parsePackSize } from "./packSize";
import { normalizeCategory, normalizeCode, parseDate, parseOptionalDate, toNumber } from "./parse";

export type Row = Record<string, string>;

export type RawFiles = {
  items: Row[];
  vendors: Row[];
  inventory: Row[];
  sales: Row[];
  purchaseOrders: Row[];
  customers: Row[];
};

export type ItemStatus = "active" | "discontinued" | "dead";
export type Uom = "CS" | "LB";

export type CleanItem = {
  code: string;
  description: string;
  displayName: string;
  category: string;
  storage: string;
  sellUom: Uom;
  lbPerCase: number | null;
  vendorCode: string;
  status: ItemStatus;
  isFresh: boolean;
  mergedFrom: string[];
};

export type CleanVendor = {
  code: string;
  name: string;
  country: string | null;
  email: string | null;
  phone: string | null;
  bluetideLeadTime: string | null;
  isStorage: boolean;
};

export type Bucket = "hold" | "damaged" | "dead" | "expired" | "past_line" | "adjustment" | "sellable";

export type CleanLot = {
  snapshotDate: ISODate;
  itemCode: string;
  location: string;
  lotNo: string;
  /** In the item's sell unit. */
  qty: number;
  rawQty: number;
  rawUom: Uom;
  packDate: ISODate | null;
  expiryDate: ISODate | null;
  receivedDate: ISODate | null;
  /** Per sell unit ("what you paid"). */
  unitCost: number;
  bucket: Bucket;
};

export type DemandFlag =
  | "open"
  | "cancelled"
  | "credit"
  | "sample"
  | "transfer"
  | "one_off"
  | "fresh"
  | "counted";

export type SalesStatus = "INVOICED" | "CANCELLED" | "OPEN";

export type CleanSalesLine = {
  orderNo: string;
  lineNo: number;
  orderDate: ISODate;
  shipDate: ISODate;
  customerCode: string;
  itemCode: string;
  /** In the item's sell unit. Negative for customer credits. */
  qty: number;
  uom: Uom;
  unitPrice: number;
  status: SalesStatus;
  demandFlag: DemandFlag;
};

export type PoStatus = "open" | "received" | "closed" | "cancelled";

export type CleanPoLine = {
  poNo: string;
  lineNo: number;
  vendorCode: string;
  itemCode: string;
  orderDate: ISODate;
  vendorExpectedDate: ISODate | null;
  /**
   * Quantities in the item's sell unit. Null when the line was recorded in another unit and the
   * item has no case weight: the line isn't counted, and an open one is flagged on the item.
   */
  qtyOrdered: number | null;
  qtyReceived: number | null;
  openQty: number | null;
  /** The item's unit. */
  uom: Uom;
  /** As BlueTide recorded it. */
  rawQtyOrdered: number;
  rawQtyReceived: number;
  rawUom: Uom;
  status: PoStatus;
  containerNo: string | null;
};

export type ReportEntry = { key: string; label: string; value: number; detail: string | null };

export type CleanData = {
  snapshotDate: ISODate;
  items: CleanItem[];
  vendors: CleanVendor[];
  lots: CleanLot[];
  salesLines: CleanSalesLine[];
  poLines: CleanPoLine[];
  report: ReportEntry[];
};

export type CleanOptions = { asOf: ISODate; oneOffCustomers: string[] };

// ---------- Facts from the files and from Dana ----------

/** Dana confirmed these have stopped, whatever BlueTide's status column says. */
export const STOPPED_ITEMS = ["TIL-FIL", "SHR-6170", "PAN-1012"];

/** Stock moved between our own buildings, recorded in BlueTide as a sale. */
export const TRANSFER_CUSTOMERS = ["INT01"];

export const LOCATIONS: Record<string, string> = {
  NB: "New Bedford",
  PVD: "Providence",
  HCS: "Harbor Cold Storage",
  "QA-HOLD": "Quality hold",
  DAMAGED: "Damaged",
};

const STORAGE_VENDORS = ["HCS"];

/** Short, plain names for the frozen items Dana works with. */
export const DISPLAY_NAMES: Record<string, string> = {
  "CAL-RING": "Calamari rings & tentacles",
  "COD-FIL": "Cod fillet 16–32 oz",
  "COD-LOIN": "Cod loin 8–10 oz",
  "CRAB-MEAT": "Snow crab meat",
  "CRAB-SNW5": "Snow crab clusters 5–8 oz",
  "CRAB-SNW8": "Snow crab clusters 8 oz and up",
  "HAD-FIL": "Haddock fillet 8–16 oz",
  "HAD-LOIN": "Haddock loin 6–8 oz",
  "LOB-MEAT": "Cooked lobster meat",
  "LOB-T56": "Lobster tails 5–6 oz",
  "LOB-T810": "Lobster tails 8–10 oz",
  "PAN-0507": "Pangasius fillet 5–7 oz",
  "PAN-0709": "Pangasius fillet 7–9 oz",
  "PAN-1012": "Pangasius fillet 10–12 oz",
  "PAN-PORT4": "Pangasius portions 4 oz",
  "POL-BLK": "Pollock block",
  "POL-BRD": "Breaded pollock 3 oz",
  "POL-FIL": "Pollock fillet 4–6 oz",
  "SAL-CHO6": "Coho salmon 6 oz",
  "SAL-POR4": "Atlantic salmon 4 oz, skinless",
  "SAL-POR6": "Atlantic salmon 6 oz",
  "SAL-POR8": "Atlantic salmon 8 oz",
  "SAL-SIDE": "Salmon sides",
  "SAL-SIDE-SK": "Salmon sides, skinless",
  "SCL-U10": "Sea scallops U10",
  "SHR-1215": "White shrimp U12/15",
  "SHR-1620": "White shrimp 16/20",
  "SHR-2125": "White shrimp 21/25",
  "SHR-2630": "White shrimp 26/30",
  "SHR-3140C": "Cooked shrimp 31/40",
  "SHR-4150": "White shrimp 41/50",
  "SHR-6170": "White shrimp 61/70",
  "TIL-FIL": "Tilapia fillet",
};

// ---------- Small helpers ----------

class Report {
  readonly entries: ReportEntry[] = [];
  add(key: string, label: string, value: number, detail: string | null = null) {
    if (this.entries.some((e) => e.key === key)) throw new Error(`Duplicate load_report key: ${key}`);
    this.entries.push({ key, label, value: round(value, 4), detail });
  }
}

function round(n: number, places: number): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

function fmt(n: number): string {
  return round(n, 1).toLocaleString("en-US");
}

function blankToNull(s: string | undefined): string | null {
  const t = (s ?? "").trim();
  return t === "" ? null : t;
}

function parseUom(raw: string, where: string): Uom {
  const u = raw.trim().toUpperCase();
  if (u === "CS" || u === "LB") return u;
  throw new Error(`Unknown unit "${raw}" in ${where}`);
}

function sentenceCase(s: string): string {
  const t = s.trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Convert a quantity recorded in `uom` into the item's own unit, using the case weight.
 * Returns null when a conversion is needed but the item has no case weight.
 */
export function toItemUnit(qty: number, uom: Uom, item: Pick<CleanItem, "sellUom" | "lbPerCase">): number | null {
  if (uom === item.sellUom) return qty;
  if (item.lbPerCase === null) return null;
  return uom === "LB" ? round(qty / item.lbPerCase, 4) : round(qty * item.lbPerCase, 4);
}

/** Cost per recorded unit → cost per sell unit. */
function costPerItemUnit(cost: number, uom: Uom, item: Pick<CleanItem, "sellUom" | "lbPerCase">): number {
  if (uom === item.sellUom || item.lbPerCase === null) return cost;
  return uom === "LB" ? round(cost * item.lbPerCase, 4) : round(cost / item.lbPerCase, 4);
}

// ---------- 4.2 Items ----------

export function itemStatus(code: string, rawStatus: string): ItemStatus {
  if (code.startsWith("ZZ-")) return "dead";
  if (STOPPED_ITEMS.includes(code)) return "discontinued";
  const s = rawStatus.trim().toLowerCase();
  if (s === "" || s === "a" || s === "active") return "active";
  if (s === "disc" || s === "discontinued") return "discontinued";
  throw new Error(`Unknown item status "${rawStatus}" for ${code}`);
}

function filledCount(row: Row): number {
  return Object.values(row).filter((v) => (v ?? "").trim() !== "").length;
}

export function cleanItems(rows: Row[], report: Report): CleanItem[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const code = normalizeCode(row.item_code);
    groups.set(code, [...(groups.get(code) ?? []), row]);
  }

  const items: CleanItem[] = [];
  const merges: string[] = [];
  const stopped: string[] = [];
  for (const [code, group] of groups) {
    // Keep the most complete row (UPC, bin, shelf life...). Ties keep the first one in the file.
    const keep = group.reduce((best, r) => (filledCount(r) > filledCount(best) ? r : best));
    const mergedFrom = group.filter((r) => r !== keep).map((r) => r.item_code);
    if (mergedFrom.length) merges.push(`${code} (also typed ${mergedFrom.map((c) => `"${c}"`).join(", ")})`);

    const status = itemStatus(code, keep.status ?? "");
    if (STOPPED_ITEMS.includes(code)) stopped.push(code);

    const storage = keep.storage.trim().toUpperCase();
    items.push({
      code,
      description: keep.description.trim(),
      displayName: DISPLAY_NAMES[code] ?? sentenceCase(keep.description),
      category: normalizeCategory(keep.category),
      storage,
      sellUom: parseUom(keep.sell_uom, `items.csv ${code}`),
      lbPerCase: parsePackSize(keep.pack_size),
      vendorCode: normalizeCode(keep.vendor_code),
      status,
      isFresh: storage === "FRESH",
      mergedFrom,
    });
  }

  report.add(
    "items_merged",
    "Items typed more than one way, merged into one",
    merges.length,
    merges.join("; ") || null,
  );
  for (const code of stopped) {
    const item = items.find((i) => i.code === code)!;
    report.add(
      `item_stopped_${code}`,
      `${item.displayName} has stopped (Dana confirmed)`,
      1,
      "Marked as discontinued whatever BlueTide's status says.",
    );
  }
  const dead = items.filter((i) => i.status === "dead");
  report.add(
    "items_dead",
    'Old "ZZ" items, not sold any more',
    dead.length,
    dead.map((i) => i.code).join(", "),
  );
  const fresh = items.filter((i) => i.isFresh);
  report.add(
    "items_fresh",
    "Fresh fish items, left out (bought daily off the day boats)",
    fresh.length,
    fresh.map((i) => i.code).join(", "),
  );
  const noWeight = items.filter((i) => i.sellUom === "CS" && i.lbPerCase === null && i.status !== "dead");
  if (noWeight.length) {
    report.add(
      "items_no_case_weight",
      "Items sold by the case with no case weight in the pack size",
      noWeight.length,
      noWeight.map((i) => i.code).join(", "),
    );
  }
  return items;
}

// ---------- 4.3 Vendors ----------

export function cleanVendors(rows: Row[]): CleanVendor[] {
  return rows.map((r) => {
    const code = normalizeCode(r.vendor_code);
    return {
      code,
      name: r.vendor_name.trim(),
      country: blankToNull(r.country),
      email: blankToNull(r.contact_email),
      phone: blankToNull(r.phone),
      bluetideLeadTime: blankToNull(r.lead_time_days),
      isStorage: STORAGE_VENDORS.includes(code),
    };
  });
}

// ---------- 4.4 Inventory ----------

/** Which bucket a lot belongs in, checking the rules in the spec's order. */
export function lotBucket(
  lot: { location: string; lotNo: string; expiryDate: ISODate | null },
  item: Pick<CleanItem, "status" | "isFresh">,
  asOf: ISODate,
): Bucket {
  if (lot.location === "QA-HOLD") return "hold";
  if (lot.location === "DAMAGED") return "damaged";
  if (item.status === "dead") return "dead";
  if (lot.expiryDate !== null && lot.expiryDate < asOf) return "expired";
  if (!item.isFresh && lot.expiryDate !== null && sixMonthLine(lot.expiryDate) <= asOf) return "past_line";
  if (lot.lotNo.startsWith("ADJ-")) return "adjustment";
  return "sellable";
}

export function cleanLots(
  rows: Row[],
  itemsByCode: Map<string, CleanItem>,
  asOf: ISODate,
  report: Report,
): { lots: CleanLot[]; snapshotDate: ISODate } {
  if (rows.length === 0) throw new Error("inventory_on_hand.csv has no rows");
  const parsed = rows.map((r) => ({ row: r, snapshot: parseDate(r.snapshot_date).date }));
  const snapshotDate = parsed.reduce((max, p) => (p.snapshot > max ? p.snapshot : max), parsed[0].snapshot);
  const latest = parsed.filter((p) => p.snapshot === snapshotDate).map((p) => p.row);
  const olderDates = [...new Set(parsed.filter((p) => p.snapshot !== snapshotDate).map((p) => p.snapshot))].sort();

  report.add(
    "inventory_snapshot",
    "Stock count used: the latest one in the file",
    latest.length,
    `${snapshotDate}. Earlier count${olderDates.length === 1 ? "" : "s"} (${olderDates.join(", ")}) ignored: ` +
      `${rows.length - latest.length} rows. Adding them together would count the same stock twice.`,
  );

  const lots: CleanLot[] = [];
  let zeroRows = 0;
  const converted: string[] = [];
  const noWeight: string[] = [];
  for (const r of latest) {
    const itemCode = normalizeCode(r.item_code);
    const item = itemsByCode.get(itemCode);
    if (!item) throw new Error(`inventory_on_hand.csv: unknown item "${r.item_code}"`);
    const rawQty = toNumber(r.qty);
    if (rawQty === 0) {
      zeroRows++;
      continue;
    }
    const location = r.location.trim().toUpperCase();
    if (!(location in LOCATIONS)) throw new Error(`inventory_on_hand.csv: unknown location "${r.location}"`);
    const lotNo = r.lot_no.trim();
    const rawUom = parseUom(r.uom, `inventory lot ${lotNo}`);
    const qty = toItemUnit(rawQty, rawUom, item);
    if (qty === null) {
      noWeight.push(`${itemCode} lot ${lotNo} (${fmt(rawQty)} ${rawUom})`);
      continue;
    }
    if (rawUom !== item.sellUom) {
      converted.push(`${itemCode} lot ${lotNo}: ${fmt(rawQty)} ${rawUom.toLowerCase()} = ${fmt(qty)} ${item.sellUom.toLowerCase()}`);
    }
    const expiryDate = parseOptionalDate(r.expiry_date);
    lots.push({
      snapshotDate,
      itemCode,
      location,
      lotNo,
      qty,
      rawQty,
      rawUom,
      packDate: parseOptionalDate(r.pack_date),
      expiryDate,
      receivedDate: parseOptionalDate(r.received_date),
      unitCost: costPerItemUnit(toNumber(r.unit_cost), rawUom, item),
      bucket: lotBucket({ location, lotNo, expiryDate }, item, asOf),
    });
  }

  report.add("lots_zero_qty", "Empty lot rows (quantity 0), dropped", zeroRows);
  report.add(
    "lots_converted",
    "Lots recorded in a different unit from their item, converted by case weight",
    converted.length,
    converted.join("; ") || null,
  );
  if (noWeight.length) {
    report.add(
      "lots_no_case_weight",
      "Lots left out: recorded in pounds but the item has no case weight",
      noWeight.length,
      noWeight.join("; "),
    );
  }

  const bucketLabels: Record<Exclude<Bucket, "sellable">, string> = {
    hold: "On quality hold: not counted until marked released",
    damaged: "Damaged: not sellable",
    dead: 'Old "ZZ" items: not sellable',
    expired: "Already expired: not sellable",
    past_line: "Under six months to expiry: customers won't take it, so not counted as available",
    adjustment: "Stock-count corrections (ADJ- lines): subtracted",
  };
  for (const [bucket, label] of Object.entries(bucketLabels) as [Exclude<Bucket, "sellable">, string][]) {
    const inBucket = lots.filter((l) => l.bucket === bucket && !itemsByCode.get(l.itemCode)!.isFresh);
    report.add(
      `lots_${bucket}`,
      label,
      inBucket.length,
      inBucket.length ? `${qtySummary(inBucket, itemsByCode)} (${inBucket.map((l) => l.itemCode).filter(unique).join(", ")})` : null,
    );
  }
  return { lots, snapshotDate };
}

function unique<T>(v: T, i: number, a: T[]): boolean {
  return a.indexOf(v) === i;
}

/** "1,234 cases and 56.7 lb" for a set of rows with item codes and quantities. */
function qtySummary(rows: { itemCode: string; qty: number }[], itemsByCode: Map<string, CleanItem>): string {
  let cs = 0;
  let lb = 0;
  for (const r of rows) {
    if (itemsByCode.get(r.itemCode)!.sellUom === "CS") cs += r.qty;
    else lb += r.qty;
  }
  const parts: string[] = [];
  if (cs !== 0 || lb === 0) parts.push(`${fmt(cs)} cases`);
  if (lb !== 0) parts.push(`${fmt(lb)} lb`);
  return parts.join(" and ");
}

// ---------- 4.5 Sales lines ----------

/** One tag per line; the first rule that matches wins. Only "counted" lines are demand. */
export function demandFlag(
  line: { status: SalesStatus; qty: number; unitPrice: number; customerCode: string },
  item: Pick<CleanItem, "isFresh">,
  oneOffCustomers: readonly string[],
): DemandFlag {
  if (line.status === "OPEN") return "open";
  if (line.status === "CANCELLED") return "cancelled";
  if (line.qty < 0) return "credit";
  if (line.unitPrice === 0) return "sample";
  if (TRANSFER_CUSTOMERS.includes(line.customerCode)) return "transfer";
  if (oneOffCustomers.includes(line.customerCode)) return "one_off";
  if (item.isFresh) return "fresh";
  return "counted";
}

function salesStatus(raw: string, where: string): SalesStatus {
  const s = raw.trim().toUpperCase();
  if (s === "INVOICED" || s === "CANCELLED" || s === "OPEN") return s;
  throw new Error(`Unknown sales status "${raw}" in ${where}`);
}

export function cleanSales(
  rows: Row[],
  itemsByCode: Map<string, CleanItem>,
  oneOffCustomers: readonly string[],
  customerNames: Map<string, string>,
  report: Report,
): CleanSalesLine[] {
  let nonIso = 0;
  const noWeight: string[] = [];
  const lines: CleanSalesLine[] = [];
  for (const r of rows) {
    const where = `sales line ${r.order_no}/${r.line_no}`;
    const itemCode = normalizeCode(r.item_code);
    const item = itemsByCode.get(itemCode);
    if (!item) throw new Error(`sales_lines.csv: unknown item "${r.item_code}" in ${where}`);
    const order = parseDate(r.order_date);
    const ship = parseDate(r.ship_date);
    if (!order.wasIso || !ship.wasIso) nonIso++;
    const uom = parseUom(r.uom, where);
    const status = salesStatus(r.status, where);
    const qty = toItemUnit(toNumber(r.qty), uom, item);
    if (qty === null) {
      // Leave it out rather than guess. An open one is a promise we can't count, so say so.
      noWeight.push(
        `${r.order_no.trim()} line ${r.line_no} ${itemCode}: ${fmt(toNumber(r.qty))} ${uom.toLowerCase()}` +
          (status === "OPEN" ? " (promised, not shipped yet)" : ""),
      );
      continue;
    }
    const line = {
      orderNo: r.order_no.trim(),
      lineNo: Number(r.line_no),
      orderDate: order.date,
      shipDate: ship.date,
      customerCode: normalizeCode(r.customer_code),
      itemCode,
      qty,
      uom: item.sellUom,
      unitPrice: toNumber(r.unit_price),
      status,
    };
    lines.push({ ...line, demandFlag: demandFlag(line, item, oneOffCustomers) });
  }

  report.add(
    "sales_dates_us_format",
    "Sales dates written MM/DD/YYYY instead of YYYY-MM-DD, read correctly",
    nonIso,
  );
  if (noWeight.length) {
    report.add(
      "sales_no_case_weight",
      "Sales lines left out: in a different unit from their item, and the item has no case weight",
      noWeight.length,
      noWeight.join("; "),
    );
  }

  const name = (codes: readonly string[]) =>
    codes.map((c) => (customerNames.has(c) ? `${customerNames.get(c)} (${c})` : c)).join(", ");
  const flagLabels: Record<DemandFlag, [string, string | null]> = {
    open: ["Promised to customers, not shipped yet: taken out of stock, not counted as past sales", null],
    cancelled: ["Cancelled orders: ignored", null],
    credit: ["Customer returns and credits: not demand, and returned stock doesn't go back on the shelf", null],
    sample: ["Free samples (price $0): not demand", null],
    transfer: ["Stock moved between our own buildings, recorded as a sale: not demand", name(TRANSFER_CUSTOMERS)],
    one_off: ["One-off orders that won't repeat: not demand", name(oneOffCustomers)],
    fresh: ["Fresh fish sales lines: left out", null],
    counted: ["Counted as normal sales", null],
  };
  for (const [flag, [label, who]] of Object.entries(flagLabels) as [DemandFlag, [string, string | null]][]) {
    const inFlag = lines.filter((l) => l.demandFlag === flag);
    // Credits are negative quantities; report them as positive amounts.
    const amounts = inFlag.map((l) => ({ itemCode: l.itemCode, qty: Math.abs(l.qty) }));
    const cases = amounts.filter((a) => itemsByCode.get(a.itemCode)!.sellUom === "CS").reduce((s, a) => s + a.qty, 0);
    const detail = [`${inFlag.length.toLocaleString("en-US")} lines`, inFlag.length ? qtySummary(amounts, itemsByCode) : null, who]
      .filter(Boolean)
      .join("; ");
    // Value is in cases, except fresh fish, which is sold only by the pound: count its lines.
    report.add(`sales_${flag}`, label, flag === "fresh" ? inFlag.length : cases, detail);
  }
  return lines;
}

// ---------- 4.6 Purchase orders ----------

function poStatus(raw: string, where: string): PoStatus {
  const s = raw.trim().toLowerCase();
  if (s === "open" || s === "received" || s === "closed" || s === "cancelled") return s;
  throw new Error(`Unknown PO status "${raw}" in ${where}`);
}

export function cleanPurchaseOrders(
  rows: Row[],
  itemsByCode: Map<string, CleanItem>,
  asOf: ISODate,
  report: Report,
): CleanPoLine[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const deduped: Row[] = [];
  for (const r of rows) {
    const key = JSON.stringify(Object.values(r));
    if (seen.has(key)) {
      duplicates.push(`${r.po_no} line ${r.line_no}`);
      continue;
    }
    seen.add(key);
    deduped.push(r);
  }
  report.add(
    "po_duplicates",
    "Purchase-order lines that appeared twice, counted once",
    duplicates.length,
    duplicates.join(", ") || null,
  );

  const keys = new Set<string>();
  const converted: string[] = [];
  const noWeight: string[] = [];
  const lines = deduped.map((r): CleanPoLine => {
    const where = `${r.po_no} line ${r.line_no}`;
    const key = `${r.po_no.trim()}#${r.line_no}`;
    if (keys.has(key)) throw new Error(`purchase_orders.csv: ${where} appears twice with different values`);
    keys.add(key);

    const itemCode = normalizeCode(r.item_code);
    const item = itemsByCode.get(itemCode);
    if (!item) throw new Error(`purchase_orders.csv: unknown item "${r.item_code}" in ${where}`);
    const rawUom = parseUom(r.uom, where);
    const rawQtyOrdered = toNumber(r.qty_ordered);
    const rawQtyReceived = toNumber(r.qty_received);
    const status = poStatus(r.status, where);
    const qtyOrdered = toItemUnit(rawQtyOrdered, rawUom, item);
    const qtyReceived = toItemUnit(rawQtyReceived, rawUom, item);

    const unit = (u: Uom) => u.toLowerCase();
    if (qtyOrdered === null || qtyReceived === null) {
      // Leave it out rather than guess, and keep the line so the item can say so.
      noWeight.push(`${where} ${itemCode}: ${fmt(rawQtyOrdered)} ${unit(rawUom)}${status === "open" ? " (still on order)" : ""}`);
    } else if (rawUom !== item.sellUom) {
      converted.push(`${where} ${itemCode}: ${fmt(rawQtyOrdered)} ${unit(rawUom)} = ${fmt(qtyOrdered)} ${unit(item.sellUom)}`);
    }

    let openQty: number | null = 0;
    if (status === "open") {
      openQty = qtyOrdered === null || qtyReceived === null ? null : Math.max(0, round(qtyOrdered - qtyReceived, 4));
    }
    return {
      poNo: r.po_no.trim(),
      lineNo: Number(r.line_no),
      vendorCode: normalizeCode(r.vendor_code),
      itemCode,
      orderDate: parseDate(r.order_date).date,
      vendorExpectedDate: parseOptionalDate(r.expected_date),
      qtyOrdered,
      qtyReceived,
      openQty,
      uom: item.sellUom,
      rawQtyOrdered,
      rawQtyReceived,
      rawUom,
      status,
      containerNo: blankToNull(r.container_no),
    };
  });

  report.add(
    "po_converted",
    "Purchase-order lines in a different unit from their item, converted by case weight",
    converted.length,
    converted.join("; ") || null,
  );
  if (noWeight.length) {
    report.add(
      "po_no_case_weight",
      "Purchase-order lines left out: in a different unit from their item, and the item has no case weight",
      noWeight.length,
      noWeight.join("; "),
    );
  }
  const open = lines.filter((l) => l.status === "open");
  report.add(
    "po_open",
    "Purchase-order lines still open (on order)",
    open.length,
    `Received, closed and cancelled lines are history only (${lines.length - open.length} lines).`,
  );
  const late = open.filter((l) => l.vendorExpectedDate !== null && l.vendorExpectedDate < asOf);
  report.add(
    "po_late",
    "Late orders: the supplier's date has passed. Not counted as coming until you enter a new date",
    late.length,
    late
      .map((l) => {
        const qty = l.openQty === null ? `${fmt(l.rawQtyOrdered - l.rawQtyReceived)} ${l.rawUom}` : `${fmt(l.openQty)} ${l.uom}`;
        return `${l.poNo} ${l.itemCode} ${qty.toLowerCase()} (said ${l.vendorExpectedDate})`;
      })
      .join("; ") || null,
  );
  return lines;
}

// ---------- Everything ----------

export function cleanAll(raw: RawFiles, opts: CleanOptions): CleanData {
  const report = new Report();

  // 4.1 Item codes: count every row, in every file, whose code had to be trimmed or uppercased.
  const fixedCodes = [raw.items, raw.inventory, raw.sales, raw.purchaseOrders]
    .flat()
    .filter((r) => r.item_code !== normalizeCode(r.item_code));
  report.add(
    "codes_normalized",
    'Rows whose item code had extra spaces or lower case (e.g. "shr-1620 "), fixed',
    fixedCodes.length,
    [...new Set(fixedCodes.map((r) => `"${r.item_code}"`))].join(", ") || null,
  );

  const items = cleanItems(raw.items, report);
  const itemsByCode = new Map(items.map((i) => [i.code, i]));
  const vendors = cleanVendors(raw.vendors);
  const vendorCodes = new Set(vendors.map((v) => v.code));
  for (const i of items) {
    if (!vendorCodes.has(i.vendorCode)) throw new Error(`Item ${i.code} has unknown vendor ${i.vendorCode}`);
  }

  const customerNames = new Map(raw.customers.map((c) => [normalizeCode(c.customer_code), c.customer_name.trim()]));
  const { lots, snapshotDate } = cleanLots(raw.inventory, itemsByCode, opts.asOf, report);
  const oneOff = opts.oneOffCustomers.map(normalizeCode);
  const salesLines = cleanSales(raw.sales, itemsByCode, oneOff, customerNames, report);
  const poLines = cleanPurchaseOrders(raw.purchaseOrders, itemsByCode, opts.asOf, report);

  return { snapshotDate, items, vendors, lots, salesLines, poLines, report: report.entries };
}

export { Report };
