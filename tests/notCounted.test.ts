// "Left out of the numbers above" on the real exports: the same totals the loader reports.
import { describe, expect, it } from "vitest";
import { analyze } from "@/lib/engine/analyze";
import { notCounted } from "@/lib/views/notCounted";
import { hasData, realWorld } from "./helpers/realData";

describe.skipIf(!hasData)("left out of the numbers above", () => {
  const w = realWorld();
  const view = notCounted(w, analyze(w.input));

  it("lists the three late Bien Xanh orders, oldest promise first", () => {
    expect(view.late.map((l) => [l.code, l.qty, l.howLate])).toEqual([
      ["PAN-0709", "400 cases", "9 weeks late"],
      ["SHR-2125", "800 cases", "6 weeks late"],
      ["CAL-RING", "300 cases", "4 weeks late"],
    ]);
    expect(view.late[1].detail).toBe("Bien Xanh said Oct 5; no new date yet");
  });

  it("groups uncounted stock by reason, with the load report's totals", () => {
    expect(view.stock.map((g) => [g.kind, g.total])).toEqual([
      ["hold", "420 cases"],
      ["expired", "78 cases"],
      ["damaged", "20 cases"],
      ["past_line", "1,870 cases"],
      ["dead", "59 cases"],
    ]);
    expect(view.stock[0].items.map((i) => [i.code, i.qty])).toEqual([
      ["HAD-FIL", "300 cases"],
      ["SHR-1620", "80 cases"],
      ["CRAB-SNW8", "40 cases"],
    ]);
    expect(view.headline).toBe("3 late shipments · 2,447 cases of stock not counted");
  });

  it("drops a lot from quality hold once Dana marks it released", () => {
    const lot = w.input.lots.find((l) => l.itemCode === "HAD-FIL" && l.bucket === "hold")!;
    const after = realWorld({ releasedLots: [lot.lotNo] });
    const hold = notCounted(after, analyze(after.input)).stock.find((g) => g.kind === "hold")!;
    expect(hold.total).toBe("120 cases");
    expect(hold.items.map((i) => i.code)).toEqual(["SHR-1620", "CRAB-SNW8"]);
  });
});
