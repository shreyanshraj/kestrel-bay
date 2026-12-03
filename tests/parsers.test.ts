import { describe, expect, it } from "vitest";
import { parsePackSize } from "@/lib/clean/packSize";
import { normalizeCategory, normalizeCode, parseDate, parseOptionalDate } from "@/lib/clean/parse";
import { readCsv } from "@/lib/clean/readFiles";
import { DATA_DIR } from "@/lib/clean/readFiles";
import { existsSync } from "node:fs";
import path from "node:path";

// Every pack_size in the spec's table (section 4.2).
const PACK_SIZES: [string, number | null][] = [
  ["6x2.2lb", 13.2],
  ["5kg", 11.02],
  ["10 lb cs", 10],
  ["10lb cs", 10],
  ["10 LB CS", 10],
  ["10lb", 10],
  ["10 lb", 10],
  ["10#", 10],
  ["6x1lb", 6],
  ["6x2lb", 12],
  ["30 lb cs", 30],
  ["30lb", 30],
  ["15lb", 15],
  ["15 lb case", 15],
  ["15 lb cs", 15],
  ["4x2.5lb", 10],
  ["4x3lb", 12],
  ["5 lb cs", 5],
  ["5x2lb", 10],
  ["5 x 2 lb", 10],
  ["5x2#", 10],
  ["10x2lb", 20],
  ["10/2#", 20],
  ["20 lb cs", 20],
  ["16.5 lb block", 16.5],
  ["catch wt", null],
  ["per lb", null],
  ["", null],
];

describe("parsePackSize", () => {
  it.each(PACK_SIZES)("%j → %s", (raw, expected) => {
    expect(parsePackSize(raw)).toBe(expected);
  });

  it("handles null and undefined", () => {
    expect(parsePackSize(null)).toBeNull();
    expect(parsePackSize(undefined)).toBeNull();
  });

  const itemsFile = path.join(DATA_DIR, "items.csv");
  it.skipIf(!existsSync(itemsFile))("covers every pack_size actually in items.csv", () => {
    const inFile = new Set(readCsv(itemsFile).map((r) => r.pack_size));
    const tested = new Set(PACK_SIZES.map(([raw]) => raw));
    expect([...inFile].filter((p) => !tested.has(p))).toEqual([]);
  });
});

describe("parseDate", () => {
  it("reads ISO dates", () => {
    expect(parseDate("2026-11-16")).toEqual({ date: "2026-11-16", wasIso: true });
  });

  it("reads MM/DD/YYYY dates", () => {
    expect(parseDate("01/04/2026")).toEqual({ date: "2026-01-04", wasIso: false });
    expect(parseDate("1/4/2026")).toEqual({ date: "2026-01-04", wasIso: false });
  });

  it("rejects garbage and impossible dates", () => {
    for (const bad of ["", "2026/11/16", "16-11-2026", "Nov 16, 2026", "2026-13-01", "02/30/2026", "yesterday"]) {
      expect(() => parseDate(bad), bad).toThrow();
    }
  });

  it("treats blank optional dates as missing", () => {
    expect(parseOptionalDate("")).toBeNull();
    expect(parseOptionalDate("  ")).toBeNull();
    expect(parseOptionalDate(undefined)).toBeNull();
    expect(parseOptionalDate("11/15/2026")).toBe("2026-11-15");
  });
});

describe("codes and categories", () => {
  it("trims and uppercases item codes", () => {
    expect(normalizeCode("shr-1620 ")).toBe("SHR-1620");
    expect(normalizeCode("Sal-Por6")).toBe("SAL-POR6");
    expect(normalizeCode("COD-LOIN ")).toBe("COD-LOIN");
  });

  it("normalizes category case", () => {
    expect(normalizeCategory("SALMON")).toBe("Salmon");
    expect(normalizeCategory("groundfish")).toBe("Groundfish");
  });
});
