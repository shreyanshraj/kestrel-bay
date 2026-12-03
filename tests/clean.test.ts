// Cleaning rules on small hand-made fixtures, so each rule is checked on its own.

import { describe, expect, it } from "vitest";
import {
  cleanAll,
  demandFlag,
  itemStatus,
  lotBucket,
  toItemUnit,
  type ItemStatus,
  type RawFiles,
  type Row,
  type SalesStatus,
} from "@/lib/clean/clean";

const ASOF = "2026-11-16";

function item(code: string, extra: Partial<Row> = {}): Row {
  return {
    item_code: code,
    description: `${code} DESC`,
    category: "Shrimp",
    storage: "FROZEN",
    pack_size: "10 lb cs",
    sell_uom: "CS",
    vendor_code: "BXE",
    shelf_life_months: "24",
    status: "Active",
    upc: "1",
    default_bin: "A-1",
    created_date: "2020-01-01",
    ...extra,
  };
}

function lot(code: string, extra: Partial<Row> = {}): Row {
  return {
    snapshot_date: "2026-11-15",
    item_code: code,
    description: "",
    location: "NB",
    lot_no: "L1",
    qty: "10",
    uom: "CS",
    pack_date: "2026-06-01",
    expiry_date: "2028-06-01",
    received_date: "2026-07-01",
    unit_cost: "50",
    vendor_lot_ref: "",
    ...extra,
  };
}

function sale(code: string, extra: Partial<Row> = {}): Row {
  return {
    order_no: "SO-1",
    line_no: "1",
    order_date: "2026-11-01",
    ship_date: "2026-11-03",
    customer_code: "R101",
    customer_name: "",
    item_code: code,
    item_description: "",
    qty: "5",
    uom: "CS",
    unit_price: "100",
    ext_price: "500",
    status: "INVOICED",
    salesperson: "",
    ...extra,
  };
}

function po(code: string, extra: Partial<Row> = {}): Row {
  return {
    po_no: "PO-1",
    line_no: "1",
    vendor_code: "BXE",
    item_code: code,
    order_date: "2026-10-01",
    expected_date: "2026-12-01",
    qty_ordered: "100",
    qty_received: "0",
    uom: "CS",
    unit_cost: "50",
    status: "Open",
    incoterms: "",
    container_no: "",
    buyer: "",
    ...extra,
  };
}

function files(over: Partial<RawFiles>): RawFiles {
  return {
    items: [item("SHR-1620")],
    vendors: [{ vendor_code: "BXE", vendor_name: "Bien Xanh", country: "Vietnam", lead_time_days: "56" }],
    inventory: [lot("SHR-1620")],
    sales: [],
    purchaseOrders: [],
    customers: [],
    ...over,
  };
}

const opts = { asOf: ASOF, oneOffCustomers: ["CRU01"] };

describe("items", () => {
  it("merges codes typed different ways, keeping the most complete row", () => {
    const data = cleanAll(
      files({
        items: [
          item("shr-1620 ", { upc: "", default_bin: "", description: "SHORT ROW" }),
          item("SHR-1620", { description: "FULL ROW" }),
        ],
      }),
      opts,
    );
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({ code: "SHR-1620", description: "FULL ROW", mergedFrom: ["shr-1620 "] });
    expect(data.report.find((r) => r.key === "items_merged")?.value).toBe(1);
  });

  it("normalizes status; ZZ items are dead; stopped items are discontinued whatever BlueTide says", () => {
    expect(itemStatus("SHR-1620", "A")).toBe("active");
    expect(itemStatus("SHR-1620", "")).toBe("active");
    expect(itemStatus("SHR-1620", "active")).toBe("active");
    expect(itemStatus("SHR-1620", "DISC")).toBe("discontinued");
    expect(itemStatus("SHR-1620", "Discontinued")).toBe("discontinued");
    expect(itemStatus("ZZ-SCL-0002", "Active")).toBe("dead");
    expect(itemStatus("TIL-FIL", "Active")).toBe("discontinued");
    expect(itemStatus("SHR-6170", "")).toBe("discontinued");
    expect(itemStatus("PAN-1012", "A")).toBe("discontinued");
    expect(() => itemStatus("SHR-1620", "maybe")).toThrow();
  });

  it("marks fresh items and parses the case weight", () => {
    const data = cleanAll(
      files({ items: [item("SHR-1620"), item("FR-COD", { storage: "FRESH", pack_size: "per lb", sell_uom: "LB" })] }),
      opts,
    );
    const fr = data.items.find((i) => i.code === "FR-COD")!;
    expect(fr).toMatchObject({ isFresh: true, lbPerCase: null, sellUom: "LB" });
    expect(data.items.find((i) => i.code === "SHR-1620")!.lbPerCase).toBe(10);
  });
});

describe("inventory", () => {
  const frozen: { status: ItemStatus; isFresh: boolean } = { status: "active", isFresh: false };

  it("buckets lots in the spec's order", () => {
    const b = (loc: string, lotNo: string, expiry: string | null, it = frozen) =>
      lotBucket({ location: loc, lotNo, expiryDate: expiry }, it, ASOF);
    expect(b("QA-HOLD", "L1", "2020-01-01")).toBe("hold"); // hold wins over expired
    expect(b("DAMAGED", "L1", "2028-01-01")).toBe("damaged");
    expect(b("HCS", "L1", "2028-01-01", { status: "dead", isFresh: false })).toBe("dead");
    expect(b("NB", "L1", "2026-11-15")).toBe("expired");
    expect(b("NB", "L1", "2026-11-16")).toBe("past_line"); // expires today: not expired yet, but under six months
    expect(b("NB", "L1", "2027-05-16")).toBe("past_line"); // line = Nov 16, 2026 = today
    expect(b("NB", "L1", "2027-05-17")).toBe("sellable"); // line = tomorrow
    expect(b("NB", "ADJ-1", null)).toBe("adjustment");
    expect(b("PVD", "L1", "2028-01-01")).toBe("sellable");
  });

  it("uses only the latest snapshot and drops empty lots", () => {
    const data = cleanAll(
      files({
        inventory: [
          lot("SHR-1620", { snapshot_date: "2026-11-14", lot_no: "OLD", qty: "99" }),
          lot("SHR-1620", { lot_no: "L1", qty: "10" }),
          lot("SHR-1620", { lot_no: "L1B", qty: "0" }),
        ],
      }),
      opts,
    );
    expect(data.snapshotDate).toBe("2026-11-15");
    expect(data.lots.map((l) => l.lotNo)).toEqual(["L1"]);
  });

  it("converts a pound lot of a case item by case weight, including its cost", () => {
    const data = cleanAll(
      files({ inventory: [lot("shr-1620 ", { qty: "220", uom: "LB", unit_cost: "2.5" })] }),
      opts,
    );
    expect(data.lots[0]).toMatchObject({ itemCode: "SHR-1620", qty: 22, rawQty: 220, rawUom: "LB", unitCost: 25 });
  });

  it("leaves out a pound lot when the item has no case weight", () => {
    const data = cleanAll(
      files({
        items: [item("SHR-1620", { pack_size: "catch wt" })],
        inventory: [lot("SHR-1620", { qty: "50", uom: "LB" })],
      }),
      opts,
    );
    expect(data.lots).toHaveLength(0);
    expect(data.report.find((r) => r.key === "lots_no_case_weight")?.value).toBe(1);
  });

  it("fails loudly on an unknown item or location", () => {
    expect(() => cleanAll(files({ inventory: [lot("NOPE-1")] }), opts)).toThrow(/unknown item/);
    expect(() => cleanAll(files({ inventory: [lot("SHR-1620", { location: "MARS" })] }), opts)).toThrow(/location/);
  });
});

describe("sales", () => {
  const frozen = { isFresh: false };
  const base: { status: SalesStatus; qty: number; unitPrice: number; customerCode: string } = {
    status: "INVOICED",
    qty: 5,
    unitPrice: 100,
    customerCode: "R101",
  };

  it("takes the first matching tag", () => {
    const f = (over: Partial<typeof base>, it = frozen) => demandFlag({ ...base, ...over }, it, ["CRU01"]);
    expect(f({ status: "OPEN", customerCode: "INT01" })).toBe("open"); // an open transfer is open, not transfer
    expect(f({ status: "CANCELLED", qty: -2 })).toBe("cancelled");
    expect(f({ qty: -2, unitPrice: 0 })).toBe("credit");
    expect(f({ unitPrice: 0, customerCode: "INT01" })).toBe("sample");
    expect(f({ customerCode: "INT01" })).toBe("transfer");
    expect(f({ customerCode: "CRU01" })).toBe("one_off");
    expect(f({}, { isFresh: true })).toBe("fresh");
    expect(f({})).toBe("counted");
  });

  it("reads both date formats, keeps ship date, and counts US-format rows", () => {
    const data = cleanAll(
      files({
        sales: [
          sale("SHR-1620", { order_no: "A", order_date: "11/01/2026", ship_date: "11/04/2026" }),
          sale("shr-1620 ", { order_no: "B" }),
        ],
      }),
      opts,
    );
    expect(data.salesLines.map((l) => [l.itemCode, l.orderDate, l.shipDate])).toEqual([
      ["SHR-1620", "2026-11-01", "2026-11-04"],
      ["SHR-1620", "2026-11-01", "2026-11-03"],
    ]);
    expect(data.report.find((r) => r.key === "sales_dates_us_format")?.value).toBe(1);
  });

  it("uses the one-off customer list it is given", () => {
    const data = cleanAll(files({ sales: [sale("SHR-1620", { customer_code: "R999" })] }), {
      asOf: ASOF,
      oneOffCustomers: ["CRU01", "r999"],
    });
    expect(data.salesLines[0].demandFlag).toBe("one_off");
  });

  it("rejects an unknown status", () => {
    expect(() => cleanAll(files({ sales: [sale("SHR-1620", { status: "SHIPPED" })] }), opts)).toThrow(/status/);
  });

  it("leaves out a line it can't convert instead of stopping, and says when it was promised", () => {
    const data = cleanAll(
      files({
        items: [item("SHR-1620", { pack_size: "catch wt" })],
        sales: [
          sale("SHR-1620", { order_no: "OK" }),
          sale("SHR-1620", { order_no: "OPEN", uom: "LB", qty: "40", status: "OPEN" }),
          sale("SHR-1620", { order_no: "OLD", uom: "LB", qty: "25" }),
        ],
      }),
      opts,
    );
    expect(data.salesLines.map((l) => l.orderNo)).toEqual(["OK"]);
    const r = data.report.find((e) => e.key === "sales_no_case_weight")!;
    expect(r.value).toBe(2);
    expect(r.detail).toBe("OPEN line 1 SHR-1620: 40 lb (promised, not shipped yet); OLD line 1 SHR-1620: 25 lb");
  });
});

describe("purchase orders", () => {
  it("removes exact duplicate lines and computes open quantity", () => {
    const data = cleanAll(
      files({
        purchaseOrders: [
          po("SHR-1620"),
          po("SHR-1620"),
          po("SHR-1620", { po_no: "PO-2", qty_ordered: "1000", qty_received: "600" }),
          po("SHR-1620", { po_no: "PO-3", status: "Received", qty_received: "100" }),
        ],
      }),
      opts,
    );
    expect(data.poLines.map((l) => [l.poNo, l.status, l.openQty])).toEqual([
      ["PO-1", "open", 100],
      ["PO-2", "open", 400],
      ["PO-3", "received", 0],
    ]);
    expect(data.report.find((r) => r.key === "po_duplicates")?.value).toBe(1);
  });

  it("fails when the same PO line has two different versions", () => {
    expect(() =>
      cleanAll(files({ purchaseOrders: [po("SHR-1620"), po("SHR-1620", { qty_ordered: "5" })] }), opts),
    ).toThrow(/appears twice/);
  });

  it("flags open lines whose supplier date has passed as late", () => {
    const data = cleanAll(
      files({
        purchaseOrders: [
          po("SHR-1620", { po_no: "LATE", expected_date: "2026-10-05" }),
          po("SHR-1620", { po_no: "OK", expected_date: "2026-11-16" }),
          po("SHR-1620", { po_no: "DONE", expected_date: "2026-10-05", status: "Closed" }),
        ],
      }),
      opts,
    );
    expect(data.report.find((r) => r.key === "po_late")?.value).toBe(1);
  });

  it("converts a pound line of a case item", () => {
    const data = cleanAll(
      files({ purchaseOrders: [po("SHR-1620", { uom: "LB", qty_ordered: "200", qty_received: "50" })] }),
      opts,
    );
    expect(data.poLines[0]).toMatchObject({
      uom: "CS",
      qtyOrdered: 20,
      qtyReceived: 5,
      openQty: 15,
      rawQtyOrdered: 200,
      rawQtyReceived: 50,
      rawUom: "LB",
    });
    expect(data.report.find((r) => r.key === "po_converted")?.detail).toBe("PO-1 line 1 SHR-1620: 200 lb = 20 cs");
  });

  it("keeps the original quantity and unit on lines that needed no conversion", () => {
    const data = cleanAll(files({ purchaseOrders: [po("SHR-1620")] }), opts);
    expect(data.poLines[0]).toMatchObject({ qtyOrdered: 100, rawQtyOrdered: 100, rawQtyReceived: 0, rawUom: "CS" });
  });

  it("leaves out a line it can't convert instead of stopping, and says when it is still on order", () => {
    const data = cleanAll(
      files({
        items: [item("SHR-1620", { pack_size: "catch wt" })],
        purchaseOrders: [
          po("SHR-1620", { po_no: "OPEN", uom: "LB", qty_ordered: "500" }),
          po("SHR-1620", { po_no: "DONE", uom: "LB", qty_ordered: "300", qty_received: "300", status: "Received" }),
        ],
      }),
      opts,
    );
    expect(data.poLines.map((l) => [l.poNo, l.qtyOrdered, l.openQty, l.rawQtyOrdered, l.rawUom])).toEqual([
      ["OPEN", null, null, 500, "LB"],
      ["DONE", null, 0, 300, "LB"],
    ]);
    const r = data.report.find((e) => e.key === "po_no_case_weight")!;
    expect(r.value).toBe(2);
    expect(r.detail).toBe("OPEN line 1 SHR-1620: 500 lb (still on order); DONE line 1 SHR-1620: 300 lb");
    expect(data.report.find((e) => e.key === "po_converted")?.value).toBe(0);
  });
});

describe("toItemUnit", () => {
  it("converts both ways and returns null with no case weight", () => {
    expect(toItemUnit(220, "LB", { sellUom: "CS", lbPerCase: 10 })).toBe(22);
    expect(toItemUnit(2, "CS", { sellUom: "LB", lbPerCase: 16.5 })).toBe(33);
    expect(toItemUnit(5, "CS", { sellUom: "CS", lbPerCase: null })).toBe(5);
    expect(toItemUnit(5, "LB", { sellUom: "CS", lbPerCase: null })).toBeNull();
  });
});
