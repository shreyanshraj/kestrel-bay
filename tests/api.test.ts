// The API route handlers against a real Postgres (PGlite, in memory) loaded with the real exports.
// Nothing here touches the Neon database. Skips when data/ is absent (the CSVs aren't in git).

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AnyDb } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { seedSettings, writeSourceTables } from "@/lib/db/write";
import type { Dashboard } from "@/lib/views/dashboard";
import type { ItemDetail } from "@/lib/views/item";
import { ASOF, cleanData, hasData } from "./helpers/realData";

const h = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/client")>()),
  getDb: () => h.db,
}));

import { GET as getDashboardRoute } from "@/app/api/dashboard/route";
import { DELETE as deleteExpected } from "@/app/api/expected-orders/[id]/route";
import { PUT as planMove } from "@/app/api/harbor-moves/[code]/route";
import { POST as postExpected } from "@/app/api/items/[code]/expected-orders/route";
import { POST as postManual } from "@/app/api/items/[code]/manual-orders/route";
import { POST as postNote } from "@/app/api/items/[code]/notes/route";
import { GET as getItemRoute } from "@/app/api/items/[code]/route";
import { DELETE as unsnooze, PUT as snooze } from "@/app/api/items/[code]/snooze/route";
import { DELETE as unrelease, PUT as release } from "@/app/api/lots/[lotNo]/release/route";
import { DELETE as deleteManual } from "@/app/api/manual-orders/[id]/route";
import { DELETE as deleteNote } from "@/app/api/notes/[id]/route";
import { DELETE as unmarkOrdered, POST as markOrdered } from "@/app/api/order-sheet/[vendor]/mark-ordered/route";
import { PUT as followup } from "@/app/api/pos/[poNo]/followup/route";
import { POST as promise } from "@/app/api/promise-check/route";
import { GET as getSettings, PUT as putSettings } from "@/app/api/settings/route";
import { PUT as putPlan } from "@/app/api/stuck/[code]/plan/route";

const req = (method: string, body?: unknown) =>
  new Request("http://test/api", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
const ctx = <P extends Record<string, string>>(params: P) => ({ params: Promise.resolve(params) });

async function json<T = Record<string, unknown>>(res: Response | Promise<Response>, status = 200): Promise<T> {
  const r = await res;
  const body = await r.json();
  expect(r.status, JSON.stringify(body)).toBe(status);
  return body as T;
}

const dashboard = () => json<Dashboard>(getDashboardRoute(req("GET"), undefined));
const item = (code: string) => json<ItemDetail>(getItemRoute(req("GET"), ctx({ code })));
const row = async (code: string) => (await dashboard()).needToOrder.find((r) => r.code === code)!;

describe.skipIf(!hasData)("API on a freshly loaded database", () => {
  beforeAll(async () => {
    process.env.AS_OF_DATE = ASOF;
    const client = new PGlite();
    const db = drizzle(client, { schema }) as unknown as AnyDb;
    const { generateDrizzleJson, generateMigration } = await import("drizzle-kit/api");
    for (const statement of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) {
      await client.exec(statement);
    }
    await seedSettings(db);
    await writeSourceTables(db, cleanData());
    h.db = db;
  }, 120_000);

  describe("GET /api/dashboard", () => {
    it("has the date, KPIs and both lists", async () => {
      const d = await dashboard();
      expect(d.asOfLabel).toBe("Monday, November 16, 2026");
      expect(d.snapshotLabel).toBe("Based on the stock count from Sunday, Nov 15");
      expect(d.kpis).toMatchObject({ orderToday: 2, orderSoon: 7 });
      expect(d.kpis.harbor).toMatchObject({ cases: 2095, rent: null });
      expect(d.kpis.harbor.sub).toMatch(/pallets \(assuming 60 cases each\)/);
      expect(d.needToOrder.slice(0, 3).map((r) => [r.code, r.statusLabel])).toEqual([
        ["LOB-T56", "Runs out before a new order could arrive"],
        ["SHR-1620", "Runs out before a new order could arrive"],
        ["SHR-2125", "Covered only by a late shipment"],
      ]);
      expect(d.needToOrder.some((r) => r.code.startsWith("FR-") || r.code === "TIL-FIL")).toBe(false);
      expect(d.stuck[0]).toMatchObject({ code: "SAL-POR6", kindLabel: "Under 6 months left" });
      expect(d.dataChecks.find((c) => c.key === "sales_transfer")?.value).toBe(5444);
    });

    it("words every row in plain language", async () => {
      const d = await dashboard();
      const shr = d.needToOrder.find((r) => r.code === "SHR-1620")!;
      expect(shr.summary).toBe(
        "Runs out about Dec 26, before a new order could arrive (about Feb 8, 2027); your next shipment lands about Jan 25, 2027.",
      );
      expect(shr.stats.freeToSell).toEqual({ label: "Available for new orders", value: "279 cases", sub: "480 in stock, 201 promised" });
      expect(shr.supplier).toEqual({ code: "BXE", name: "Bien Xanh (Vietnam)", lead: "takes about 12 weeks to arrive" });
      expect(shr.flags).toEqual([{ kind: "hold", text: "80 cases on quality hold, not counted" }]);
      for (const r of d.needToOrder) {
        const text = [r.summary, ...Object.values(r.stats).flatMap((s) => [s.value, s.sub])].join(" ");
        expect(text, r.code).not.toMatch(/safety stock|lead time|committed|QA-HOLD|undefined|NaN/i);
      }
    });
  });

  describe("GET /api/items/[code]", () => {
    it("explains the item, accepting the code in any case", async () => {
      const d = await item("shr-1620");
      expect(d.code).toBe("SHR-1620");
      expect(d.why).toContain("you run out about Dec 26");
      expect(d.lots.map((l) => [l.location, l.qty, l.hold])).toEqual([
        ["Harbor", "140 cases", null],
        ["Providence", "80 cases", null],
        ["New Bedford", "260 cases", null],
        ["Quality hold", "80 cases", "held"],
      ]);
      expect(d.openOrders).toEqual([
        expect.objectContaining({ poNo: "PO-260443", qty: "600 cases", text: "Supplier said Dec 28. Expect it around Jan 25, 2027." }),
      ]);
      expect(d.chart.points[0]).toMatchObject({ date: ASOF, stock: 480 });
      expect(d.chart.points.some((p) => p.ifHoldPasses !== null)).toBe(true);
      expect(d.notCounted).toContain("one-off orders that won’t repeat (330 cases)");
    });

    it("404s an unknown item, and fresh fish", async () => {
      await json(getItemRoute(req("GET"), ctx({ code: "NOPE" })), 404);
      await json(getItemRoute(req("GET"), ctx({ code: "FR-COD" })), 404);
    });
  });

  describe("quality-hold release", () => {
    it("counts the lot once released, and stops counting it on undo", async () => {
      expect((await item("HAD-FIL")).stats[0].value).toBe("141 cases");
      await json(release(req("PUT"), ctx({ lotNo: "L261102-01" })));
      expect((await item("HAD-FIL")).stats[0].value).toBe("441 cases");
      expect((await item("HAD-FIL")).lots.find((l) => l.lotNo === "L261102-01")?.hold).toBe("released");
      await json(unrelease(req("DELETE"), ctx({ lotNo: "L261102-01" })));
      expect((await item("HAD-FIL")).stats[0].value).toBe("141 cases");
    });

    it("only releases a lot that is on hold", async () => {
      await json(release(req("PUT"), ctx({ lotNo: "L261019-03" })), 404);
      await json(unrelease(req("DELETE"), ctx({ lotNo: "L261102-01" })), 404);
    });
  });

  describe("I've handled this", () => {
    it("marks the row handled, lands on the date given, and undoes", async () => {
      const today = (await dashboard()).kpis.orderToday;
      const made = await json<{ id: number; eta: string }>(
        postManual(req("POST", { qty: 200, eta: "2026-12-07", note: "Called Downeast" }), ctx({ code: "LOB-MEAT" })),
      );
      const r = await row("LOB-MEAT");
      expect(r.status).toBe("handled");
      expect(r.handled).toEqual([{ id: made.id, text: "You ordered 200 cases, arriving about Dec 7: Called Downeast" }]);
      expect((await dashboard()).kpis.orderToday).toBe(today - 1);
      await json(deleteManual(req("DELETE"), ctx({ id: String(made.id) })));
      expect((await row("LOB-MEAT")).status).toBe("now");
      await json(deleteManual(req("DELETE"), ctx({ id: String(made.id) })), 404);
    });

    it("never hides Short: an order that lands after it runs out leaves the row Short", async () => {
      const made = await json<{ id: number }>(postManual(req("POST", { qty: 200, eta: "2026-12-07" }), ctx({ code: "LOB-T56" })));
      const r = await row("LOB-T56");
      expect(r.status).toBe("short");
      expect(r.handled.map((h) => h.id)).toEqual([made.id]);
      await json(deleteManual(req("DELETE"), ctx({ id: String(made.id) })));
    });

    it("without a date, lands after the supplier's lead time", async () => {
      const made = await json<{ id: number; eta: string; qty: number | null }>(postManual(req("POST", {}), ctx({ code: "LOB-T56" })));
      expect(made).toMatchObject({ eta: "2026-12-07", qty: null }); // Maine: 21 days
      await json(deleteManual(req("DELETE"), ctx({ id: String(made.id) })));
    });

    it("rejects bad input with a plain message", async () => {
      const past = await json<{ error: string }>(postManual(req("POST", { eta: "2026-11-01" }), ctx({ code: "LOB-T56" })), 400);
      expect(past.error).toBe("eta: must be on or after 2026-11-16");
      await json(postManual(req("POST", { qty: -5 }), ctx({ code: "LOB-T56" })), 400);
      await json(postManual(req("POST", { extra: 1 }), ctx({ code: "LOB-T56" })), 400);
      const bad = await json<{ error: string }>(postManual(req("POST", "{not json"), ctx({ code: "LOB-T56" })), 400);
      expect(bad.error).toBe("The request body must be JSON");
    });
  });

  describe("notes", () => {
    it("saves, shows the latest on the row, and deletes", async () => {
      const empty = await json<{ error: string }>(postNote(req("POST", { text: "   " }), ctx({ code: "CRAB-SNW5" })), 400);
      expect(empty.error).toBe("text: Write something first");
      const n = await json<{ id: number }>(postNote(req("POST", { text: "Ask MNP about a bigger load" }), ctx({ code: "CRAB-SNW5" })));
      expect((await row("CRAB-SNW5")).latestNote?.text).toBe("Ask MNP about a bigger load");
      expect((await item("CRAB-SNW5")).notes.map((x) => x.text)).toEqual(["Ask MNP about a bigger load"]);
      await json(deleteNote(req("DELETE"), ctx({ id: String(n.id) })));
      expect((await row("CRAB-SNW5")).latestNote).toBeNull();
      await json(deleteNote(req("DELETE"), ctx({ id: "abc" })), 400);
    });

    it("survive a reload of the exports", async () => {
      const n = await json<{ id: number }>(postNote(req("POST", { text: "Keep me" }), ctx({ code: "COD-FIL" })));
      await writeSourceTables(h.db as AnyDb, cleanData());
      expect((await item("COD-FIL")).notes.map((x) => x.text)).toEqual(["Keep me"]);
      await json(deleteNote(req("DELETE"), ctx({ id: String(n.id) })));
    });
  });

  describe("expected big orders", () => {
    it("count as promised demand and can be removed", async () => {
      const before = await item("COD-FIL");
      const e = await json<{ id: number }>(
        postExpected(req("POST", { qty: 150, neededBy: "2026-12-10", customer: "Harbor Hotel" }), ctx({ code: "COD-FIL" })),
      );
      const after = await item("COD-FIL");
      expect(after.expectedOrders.map((x) => x.text)).toEqual(["150 cases for Harbor Hotel by Dec 10"]);
      expect(after.stats[1].value).not.toBe(before.stats[1].value); // runs out sooner: counted on top of normal sales
      await json(deleteExpected(req("DELETE"), ctx({ id: String(e.id) })));
      expect((await item("COD-FIL")).expectedOrders).toEqual([]);
      await json(postExpected(req("POST", { qty: 10, neededBy: "2028-01-01" }), ctx({ code: "COD-FIL" })), 400);
    });
  });

  describe("snooze", () => {
    it("hides the row until the date, and un-snoozes", async () => {
      await json(snooze(req("PUT", { until: "2026-11-23" }), ctx({ code: "HAD-FIL" })));
      const r = await row("HAD-FIL");
      expect([r.snoozedUntil, r.shownByDefault]).toEqual(["2026-11-23", false]);
      expect((await dashboard()).kpis.orderSoon).toBe(6);
      await json(snooze(req("PUT", { until: "2026-11-30" }), ctx({ code: "HAD-FIL" }))); // changes the date
      expect((await row("HAD-FIL")).snoozedUntil).toBe("2026-11-30");
      await json(unsnooze(req("DELETE"), ctx({ code: "HAD-FIL" })));
      expect((await row("HAD-FIL")).shownByDefault).toBe(true);
      await json(snooze(req("PUT", { until: ASOF }), ctx({ code: "HAD-FIL" })), 400);
    });

    it("saves an optional note with the snooze, which stays the latest note", async () => {
      const s = await json<{ noteId: number }>(
        snooze(req("PUT", { until: "2026-11-30", note: "Hold should pass Friday" }), ctx({ code: "HAD-FIL" })),
      );
      const r = await row("HAD-FIL");
      expect([r.snoozeText, r.latestNote?.text]).toEqual(["Hidden until Nov 30", "Hold should pass Friday"]);
      expect((await item("HAD-FIL")).snoozeText).toBe("Hidden until Nov 30");

      // Un-snooze: the note stays. Snooze again without a note: the latest note still shows.
      await json(unsnooze(req("DELETE"), ctx({ code: "HAD-FIL" })));
      const after = await item("HAD-FIL");
      expect(after.snoozeText).toBeNull();
      expect(after.notes.map((n) => n.text)).toEqual(["Hold should pass Friday"]);

      const again = await json<{ noteId: number | null }>(
        snooze(req("PUT", { until: "2026-12-07", note: "  " }), ctx({ code: "HAD-FIL" })),
      );
      expect(again.noteId).toBeNull();
      const r2 = await row("HAD-FIL");
      expect([r2.snoozeText, r2.latestNote?.text]).toEqual(["Hidden until Dec 7", "Hold should pass Friday"]);

      await json(unsnooze(req("DELETE"), ctx({ code: "HAD-FIL" })));
      await json(deleteNote(req("DELETE"), ctx({ id: String(s.noteId) })));
    });

    it("offers snooze dates worked out from AS_OF_DATE, not the browser's clock", async () => {
      expect((await item("HAD-FIL")).snoozeOptions).toEqual({
        nextMonday: "2026-11-23",
        inTwoWeeks: "2026-11-30",
        earliest: "2026-11-17",
        latest: "2027-11-16",
      });
    });
  });

  describe("stuck-stock plans", () => {
    it("sets, changes and clears a plan", async () => {
      await json(putPlan(req("PUT", { plan: "discount" }), ctx({ code: "SAL-POR6" })));
      expect((await dashboard()).stuck.find((s) => s.code === "SAL-POR6")?.plan).toBe("discount");
      await json(putPlan(req("PUT", { plan: "write_off" }), ctx({ code: "SAL-POR6" })));
      expect((await dashboard()).stuck.find((s) => s.code === "SAL-POR6")?.plan).toBe("write_off");
      // Moving out of Harbor is the Harbor tab's call, not a plan.
      await json(putPlan(req("PUT", { plan: "move" }), ctx({ code: "SAL-POR6" })), 400);
      await json(putPlan(req("PUT", { plan: null }), ctx({ code: "SAL-POR6" })));
      expect((await dashboard()).stuck.find((s) => s.code === "SAL-POR6")?.plan).toBeNull();
      await json(putPlan(req("PUT", { plan: "sell it to my cousin" }), ctx({ code: "SAL-POR6" })), 400);
    });
  });

  describe("POST /api/promise-check", () => {
    it("answers in plain words, and checks the date range", async () => {
      const a = await json<{ answer: string; message: string }>(promise(req("POST", { item: "SHR-2125", qty: 20, date: "2026-11-20" }), undefined));
      expect(a.answer).toBe("no");
      expect(a.message).toContain("Pricing isn't included.");
      const yes = await json<{ answer: string }>(promise(req("POST", { item: "POL-BLK", qty: 500, date: "2026-12-01" }), undefined));
      expect(yes.answer).toBe("yes");
      await json(promise(req("POST", { item: "SHR-2125", qty: 20, date: "2027-04-01" }), undefined), 400);
      await json(promise(req("POST", { item: "NOPE", qty: 20, date: "2026-11-20" }), undefined), 404);
    });
  });

  describe("settings", () => {
    it("reads settings with BlueTide's own lead times for comparison", async () => {
      const s = await json<{ settings: { lead_times: Record<string, number> }; suppliers: { code: string; bluetideLeadTime: string | null }[] }>(
        getSettings(req("GET"), undefined),
      );
      expect(s.settings.lead_times).toMatchObject({ BXE: 84, DLC: 21 });
      expect(s.suppliers.find((x) => x.code === "BXE")?.bluetideLeadTime).toBe("56");
      expect(s.suppliers.find((x) => x.code === "DLC")?.bluetideLeadTime).toBe("2-3 wks");
    });

    it("saves only what changed, and the numbers follow", async () => {
      await json(putSettings(req("PUT", { lead_times: { MNP: 21 }, harbor_rate_per_pallet: 25 }), undefined));
      const s = await json<{ settings: { lead_times: Record<string, number> } }>(getSettings(req("GET"), undefined));
      expect(s.settings.lead_times).toMatchObject({ MNP: 21, BXE: 84 });
      const d = await dashboard();
      expect(d.kpis.harbor.rent).toBe(d.kpis.harbor.pallets * 25);
      expect(d.needToOrder.find((r) => r.code === "HAD-FIL")!.supplier.lead).toBe("takes about 3 weeks to arrive");
      await json(putSettings(req("PUT", { lead_times: { MNP: 14 }, harbor_rate_per_pallet: null }), undefined));
      expect((await dashboard()).kpis.harbor.rent).toBeNull();
    });

    it("rejects unknown suppliers, bad values and unknown fields", async () => {
      const e = await json<{ error: string }>(putSettings(req("PUT", { lead_times: { XYZ: 10 } }), undefined), 400);
      expect(e.error).toBe("lead_times: unknown supplier XYZ");
      await json(putSettings(req("PUT", { lead_times: { BXE: 0 } }), undefined), 400);
      await json(putSettings(req("PUT", { cases_per_pallet: 2.5 }), undefined), 400);
      await json(putSettings(req("PUT", { one_off_customers: ["X"] }), undefined), 400);
    });
  });
  describe("late shipment follow-ups", () => {
    const late = async (poNo: string) => (await dashboard()).late[0].rows.find((r) => r.poNo === poNo)!;

    it("still coming with a new date counts the order; clearing puts it back", async () => {
      await json(followup(req("PUT", { status: "still_coming" }), ctx({ poNo: "po-260394" })));
      expect(await late("PO-260394")).toMatchObject({ status: "still_coming", etaOverride: null, countedText: "Still coming, no date from supplier: not counted yet" });
      await json(followup(req("PUT", { status: "still_coming", etaOverride: "2026-11-30" }), ctx({ poNo: "PO-260394" })));
      const r = await late("PO-260394");
      expect(r.etaOverride).toBe("2026-11-30");
      expect(r.countedText).not.toBe("Not counted until you get a new date");
      expect((await row("SHR-2125")).statusLabel).not.toBe("Covered only by a late shipment");
      // Cancelling drops the new date.
      await json(followup(req("PUT", { status: "cancelled" }), ctx({ poNo: "PO-260394" })));
      expect(await late("PO-260394")).toMatchObject({ status: "cancelled", etaOverride: null });
      expect((await dashboard()).late[0].open).toBe(2);
      await json(followup(req("PUT", { status: null }), ctx({ poNo: "PO-260394" })));
      expect(await late("PO-260394")).toMatchObject({ status: null, etaOverride: null });
      expect((await row("SHR-2125")).statusLabel).toBe("Covered only by a late shipment");
    });

    it("records that Dana emailed the supplier, and can take it back", async () => {
      await json(followup(req("PUT", { chased: true }), ctx({ poNo: "PO-260407" })));
      expect((await dashboard()).late[0].chased).toMatch(/^You emailed them on /);
      await json(followup(req("PUT", { chased: false }), ctx({ poNo: "PO-260407" })));
      expect((await dashboard()).late[0].chased).toBe("Not chased yet");
    });

    it("rejects empty changes, a date on a cancelled order, and unknown orders", async () => {
      await json(followup(req("PUT", {}), ctx({ poNo: "PO-260394" })), 400);
      await json(followup(req("PUT", { status: "cancelled", etaOverride: "2026-11-30" }), ctx({ poNo: "PO-260394" })), 400);
      await json(followup(req("PUT", { status: "lost at sea" }), ctx({ poNo: "PO-260394" })), 400);
      await json(followup(req("PUT", { status: "arrived" }), ctx({ poNo: "PO-999999" })), 404);
    });
  });

  describe("PUT /api/harbor-moves/[code]", () => {
    it("plans a move and adds it to the running total, then un-plans it", async () => {
      expect(await json(planMove(req("PUT", { planned: true }), ctx({ code: "crab-snw5" })))).toEqual({ itemCode: "CRAB-SNW5", planned: true });
      let h = (await dashboard()).harbor;
      expect(h.rows.find((r) => r.code === "CRAB-SNW5")?.planned).toBe(true);
      expect(h.planned).toContain("70 cases");
      await json(planMove(req("PUT", { planned: false }), ctx({ code: "CRAB-SNW5" })));
      h = (await dashboard()).harbor;
      expect(h.rows.every((r) => !r.planned)).toBe(true);
      await json(planMove(req("PUT", { planned: "yes" }), ctx({ code: "CRAB-SNW5" })), 400);
      await json(planMove(req("PUT", { planned: true }), ctx({ code: "NOPE" })), 404);
    });
  });

  describe("order sheet: mark as ordered", () => {
    const mnp = async () => (await dashboard()).orderSheet.find((g) => g.supplier.code === "MNP")!;

    it("turns the lines into orders arriving after the supplier's lead time; undo removes them", async () => {
      const r = await json<{ eta: string; orders: unknown[] }>(
        markOrdered(req("POST", { lines: [{ item: "had-fil", qty: 118 }, { item: "CRAB-SNW5", qty: 200 }] }), ctx({ vendor: "mnp" })),
      );
      expect(r.eta).toBe("2026-11-30");
      expect(r.orders).toHaveLength(2);
      const g = await mnp();
      expect(g.done).toBe(true);
      expect(Object.fromEntries(g.lines.map((l) => [l.code, [l.statusLabel, l.ordered?.qty]]))).toEqual({
        "CRAB-SNW5": ["Ordered", 200],
        "HAD-FIL": ["Ordered", 118],
      });
      expect((await row("HAD-FIL")).status).not.toBe("soon");

      expect(await json(unmarkOrdered(req("DELETE"), ctx({ vendor: "MNP" })))).toEqual({ vendor: "MNP", removed: 2 });
      const after = await mnp();
      expect(after.done).toBe(false);
      expect(after.lines.every((l) => l.ordered === null)).toBe(true);
    });

    it("refuses to mark the same item twice, and Undo removes only its own press", async () => {
      const first = await json<{ batch: string }>(markOrdered(req("POST", { lines: [{ item: "HAD-FIL", qty: 118 }] }), ctx({ vendor: "MNP" })));
      const again = await json<{ error: string }>(markOrdered(req("POST", { lines: [{ item: "HAD-FIL", qty: 118 }] }), ctx({ vendor: "MNP" })), 409);
      expect(again.error).toBe("Already marked as ordered: HAD-FIL");
      const second = await json<{ batch: string }>(markOrdered(req("POST", { lines: [{ item: "CRAB-SNW5", qty: 200 }] }), ctx({ vendor: "MNP" })));
      const undo = (batch: string) => unmarkOrdered(new Request(`http://test/api/order-sheet/MNP/mark-ordered?batch=${batch}`, { method: "DELETE" }), ctx({ vendor: "MNP" }));
      expect(await json(undo(second.batch))).toEqual({ vendor: "MNP", removed: 1 });
      expect(Object.fromEntries((await mnp()).lines.map((l) => [l.code, l.ordered?.qty ?? null]))).toEqual({ "HAD-FIL": 118, "CRAB-SNW5": null });
      await json(undo("not-a-batch"), 400);
      expect(await json(undo(first.batch))).toEqual({ vendor: "MNP", removed: 1 });
    });

    it("rejects items from another supplier, doubled items, and empty orders", async () => {
      const e = await json<{ error: string }>(markOrdered(req("POST", { lines: [{ item: "LOB-T56", qty: 10 }] }), ctx({ vendor: "MNP" })), 400);
      expect(e.error).toBe("Not from MNP: LOB-T56");
      await json(markOrdered(req("POST", { lines: [{ item: "HAD-FIL", qty: 1 }, { item: "had-fil", qty: 2 }] }), ctx({ vendor: "MNP" })), 400);
      await json(markOrdered(req("POST", { lines: [] }), ctx({ vendor: "MNP" })), 400);
      await json(markOrdered(req("POST", { lines: [{ item: "HAD-FIL", qty: 0 }] }), ctx({ vendor: "MNP" })), 400);
      await json(markOrdered(req("POST", { lines: [{ item: "HAD-FIL", qty: 5 }] }), ctx({ vendor: "XYZ" })), 404);
    });
  });
});
