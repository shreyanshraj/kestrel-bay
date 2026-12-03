// Read the raw BlueTide exports from disk, exactly as received. Node-only (loader and tests).

import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import type { RawFiles, Row } from "./clean";

const FILES: Record<keyof RawFiles, string> = {
  items: "items.csv",
  vendors: "vendors.csv",
  inventory: "inventory_on_hand.csv",
  sales: "sales_lines.csv",
  purchaseOrders: "purchase_orders.csv",
  customers: "customers.csv",
};

export function readCsv(file: string): Row[] {
  // trim: false on purpose: "shr-1620 " must reach the cleaning rules as typed.
  return parse(readFileSync(file, "utf8"), { columns: true, skip_empty_lines: true, bom: true }) as Row[];
}

export function readRawFiles(dir: string): RawFiles {
  return Object.fromEntries(
    Object.entries(FILES).map(([key, name]) => [key, readCsv(path.join(dir, name))]),
  ) as RawFiles;
}

export const DATA_DIR = path.resolve(process.cwd(), "data");
