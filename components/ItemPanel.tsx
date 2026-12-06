"use client";

// The detail panel that slides in when Dana clicks an item: why the row says what it says,
// and everything she can tell the app about the item.

import { useEffect, useState, type FormEvent } from "react";
import { COMPANY } from "@/lib/company";
import { fmtShort } from "@/lib/dates";
import type { ItemDetail } from "@/lib/views/item";
import type { NeedRow, StuckRow } from "@/lib/views/rows";
import { StockChart } from "./StockChart";
import { PlanButtons } from "./StuckList";
import { api, enc, isAbort, useScreen, type PanelMode } from "./screen";
import { Badge, Button, CloseButton, Drawer, inputClass, Label, TONES } from "./ui";

export function ItemPanel({ code, mode, onMode, onClose }: { code: string; mode: PanelMode; onMode: (m: PanelMode) => void; onClose: () => void }) {
  const { version, needRow } = useScreen();
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    api<ItemDetail>("GET", `/api/items/${enc(code)}`, undefined, ctl.signal)
      .then((d) => {
        setDetail(d);
        setError(null);
      })
      .catch((e: Error) => !isAbort(e) && !ctl.signal.aborted && setError(e.message));
    return () => ctl.abort();
  }, [code, version]);

  const d = detail;
  const row = needRow(code);
  const showStuck = mode === "stuck" && d?.stuck;

  return (
    <Drawer label={d ? d.name : "Item details"} onClose={onClose}>
      {!d ? (
        <div className="flex items-start gap-3">
          <p className="flex-1 text-muted">{error ? `Couldn’t load this item: ${error}` : "Loading…"}</p>
          <CloseButton onClick={onClose} />
        </div>
      ) : (
        <>
          <header className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              {showStuck ? <Badge tone={d.stuck!.tone} label={d.stuck!.kindLabel} dot={false} /> : <Badge tone={d.tone} label={d.statusLabel} />}
              <h2 className="mt-2 mb-0.5 text-[22px] font-bold tracking-[-0.01em]">{d.name}</h2>
              <div className="text-[13px] text-muted">
                {d.supplier.name} · {d.supplier.lead} · item {d.code}
              </div>
            </div>
            <CloseButton onClick={onClose} />
          </header>
          {showStuck ? <StuckView d={d} stuck={d.stuck!} onOrderView={row ? () => onMode("order") : null} /> : <OrderView d={d} row={row} onStuckView={() => onMode("stuck")} onClose={onClose} />}
        </>
      )}
    </Drawer>
  );
}

// ---------- Order view ----------

function OrderView({ d, row, onStuckView, onClose }: { d: ItemDetail; row: NeedRow | undefined; onStuckView: () => void; onClose: () => void }) {
  const onList = d.status !== "stopped" && d.status !== "no_demand";
  const orderLabel =
    row?.order?.kind === "now"
      ? "order today, arrives here"
      : row?.order?.kind === "soon"
        ? `${row.order.label.replace(/^Order/, "order")}, arrives here`
        : "a new order would arrive here";
  const [showExcluded, setShowExcluded] = useState(false);

  return (
    <>
      {d.flags.length > 0 && (
        <div className="-mt-2 flex flex-wrap gap-1.5">
          {d.flags.map((f) => (
            <span key={f.text} className="rounded px-2 py-0.5 text-[13px] font-semibold" style={{ background: TONES.amber.bg, color: TONES.amber.fg }}>
              {f.text}
            </span>
          ))}
        </div>
      )}

      <WhatsGoingOn tone="teal" short={d.summary} action={d.action} full={d.why} />

      {d.stuckNote && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-purple-border bg-purple-tint px-3 py-2.5 text-[14px]">
          <span className="flex-1">{d.stuckNote}</span>
          <Button variant="link" className="text-[14px]" onClick={onStuckView}>
            See it
          </Button>
        </div>
      )}

      {onList && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {d.stats.map((s) => (
              <div key={s.label}>
                <div className="text-[13px] text-muted">{s.label}</div>
                <div className="num text-[18px] font-bold">{s.value}</div>
                {s.sub && <div className="text-[13px] text-muted">{s.sub}</div>}
              </div>
            ))}
          </div>

          <section>
            <h3 className="text-[16px] font-semibold">How much you’ll have, week by week</h3>
            <p className="mb-2 text-[13px] text-muted">In {d.unit}, if you don’t order anything new.</p>
            <StockChart
              chart={d.chart}
              asOf={d.asOf}
              label={`Expected stock for ${d.name}, week by week. Runs out ${d.stats[1].value}.`}
              orderLabel={orderLabel}
              altLabel="If the held stock passes its quality check"
            />
            <p className="mt-2 text-[13px] text-muted">{d.usualSales}</p>
            {d.accuracyLine && <p className="mt-0.5 text-[13px] text-muted">{d.accuracyLine}</p>}
            {d.seasons.map((s) => (
              <p key={s} className="mt-0.5 text-[13px] text-ink-2">
                {s}
              </p>
            ))}
            {d.returns && (
              <p className="mt-1 text-[13px] text-ink-2">
                {d.returns.high && <Badge small tone="red" dot={false} label="High returns" />} {d.returns.line} <span className="text-muted">{d.returns.note}</span>
              </p>
            )}
          </section>
        </>
      )}

      <Lots d={d} title="Where it is" />

      {onList && (
        <section>
          <h3 className="mb-1.5 text-[16px] font-semibold">Orders you’ve already placed</h3>
          <Orders d={d} />
        </section>
      )}

      <div>
        <Button variant="link" className="text-[14px] font-medium" aria-expanded={showExcluded} onClick={() => setShowExcluded(!showExcluded)}>
          {showExcluded ? "Hide" : "What isn’t counted as normal sales?"}
        </Button>
        {showExcluded && <p className="mt-1.5 text-[14px] text-muted">{d.notCounted}</p>}
      </div>

      {onList && <ExpectedOrders d={d} />}
      <Notes d={d} placeholder="e.g. Called the supplier, they’re checking on the ship" />
      {onList && <Actions d={d} row={row} onClose={onClose} />}
    </>
  );
}

function Lots({ d, title, footnote }: { d: ItemDetail; title: string; footnote?: string }) {
  const { act, busy } = useScreen();
  return (
    <section>
      <h3 className="mb-1.5 text-[16px] font-semibold">{title}</h3>
      {d.lots.length === 0 ? (
        <p className="text-[14px] text-muted">Nothing in stock.</p>
      ) : (
        <div className="rounded-lg border border-line">
          {d.lots.map((l, i) => (
            <div key={`${l.lotNo}-${i}`} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-[14px] ${i ? "border-t border-line-soft" : ""}`} style={{ color: l.counted ? undefined : "var(--color-uncounted)" }}>
              <div className="min-w-0 flex-[1_1_300px]">
                <div className="flex flex-wrap gap-x-3">
                  <span className="w-[110px] font-semibold">{l.location}</span>
                  <span className="num w-[90px]">{l.qty}</span>
                  <span>{l.expires ? `good until ${l.expires}` : "no date"}</span>
                </div>
                {l.note && <div className={`text-[13px] ${l.counted ? "text-muted" : ""}`}>{l.note}</div>}
              </div>
              {l.hold === "held" && (
                <Button
                  variant="outline"
                  className="min-h-9! shrink-0 px-2.5! text-[13px]!"
                  disabled={busy}
                  onClick={() =>
                    act(
                      () => api("PUT", `/api/lots/${enc(l.lotNo)}/release`),
                      `Passed quality check: ${l.qty} now count as stock you can sell.`,
                      () => api("DELETE", `/api/lots/${enc(l.lotNo)}/release`),
                    )
                  }
                >
                  Passed quality check
                </Button>
              )}
              {l.hold === "released" && (
                <Button variant="link" className="shrink-0 text-[13px]" disabled={busy} onClick={() => act(() => api("DELETE", `/api/lots/${enc(l.lotNo)}/release`), "Back on quality hold.")}>
                  Undo
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {footnote && <p className="mt-1.5 text-[13px] text-muted">{footnote}</p>}
    </section>
  );
}

function Orders({ d }: { d: ItemDetail }) {
  const { act, busy } = useScreen();
  if (!d.openOrders.length && !d.manualOrders.length) return <p className="text-[14px] text-muted">Nothing on order right now.</p>;
  return (
    <div className="flex flex-col gap-1.5">
      {d.openOrders.map((o) => (
        <div key={`${o.poNo}-${o.lineNo}`} className="rounded-lg border border-line px-3 py-2.5 text-[14px]">
          <div>
            <span className="num font-semibold">{o.qty}</span>{" "}
            <span className="text-muted">
              · {o.placed} · order {o.poNo}
            </span>
          </div>
          <div className="font-medium" style={{ color: o.late && !o.counted ? TONES.red.fg : TONES.green.fg }}>
            {o.text}
          </div>
        </div>
      ))}
      {d.manualOrders.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-border bg-blue-tint px-3 py-2.5 text-[14px] text-blue">
          <span className="flex-1">{m.text}</span>
          <Button variant="danger-link" disabled={busy} onClick={() => act(() => api("DELETE", `/api/manual-orders/${m.id}`), "Removed. The item is back on the list if it still needs ordering.")}>
            Remove
          </Button>
        </div>
      ))}
    </div>
  );
}

function ExpectedOrders({ d }: { d: ItemDetail }) {
  const { act, asOf, busy } = useScreen();
  const [qty, setQty] = useState("");
  const [date, setDate] = useState("");
  const [who, setWho] = useState("");
  const n = Number(qty.replace(/,/g, ""));
  const canAdd = n > 0 && date >= asOf && date <= d.snoozeOptions.latest;

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!canAdd || busy) return;
    const ok = await act(
      () => api("POST", `/api/items/${enc(d.code)}/expected-orders`, { qty: n, neededBy: date, customer: who.trim() || undefined }),
      "Added on top of normal sales. The dates and amounts now count it.",
    );
    if (ok) {
      setQty("");
      setDate("");
      setWho("");
    }
  }

  return (
    <section>
      <h3 className="mb-1 text-[16px] font-semibold">Expecting a big order?</h3>
      <p className="mb-2 text-[14px] text-muted">
        Add a one-off order you know is coming, like a large catering job or a new store opening. It’s counted on top of normal sales (not instead of them), and the
        chart and dates above update.
      </p>
      {d.expectedOrders.map((e) => (
        <div key={e.id} className="mb-1.5 flex items-center gap-2 rounded-lg border border-purple-border bg-purple-tint px-3 py-2 text-[14px]">
          <span className="flex-1">{e.text}</span>
          <Button variant="danger-link" disabled={busy} onClick={() => act(() => api("DELETE", `/api/expected-orders/${e.id}`), "Removed.")}>
            Remove
          </Button>
        </div>
      ))}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <Label text={`How many ${d.unit}`} className="w-[120px]">
          <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" className={inputClass()} />
        </Label>
        <Label text="Needed by" className="w-[170px]">
          <input type="date" value={date} min={asOf} max={d.snoozeOptions.latest} onChange={(e) => setDate(e.target.value)} className={inputClass()} />
        </Label>
        <Label text="Customer (optional)" className="min-w-[150px] flex-1">
          <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="e.g. a customer’s name" className={inputClass()} />
        </Label>
        <button
          type="submit"
          disabled={!canAdd || busy}
          className="min-h-11 cursor-pointer rounded-lg bg-purple px-4 font-semibold text-white disabled:cursor-not-allowed disabled:bg-purple-disabled"
        >
          Add
        </button>
      </form>
    </section>
  );
}

/** When a note was written, in the business's own time zone (not the browser's). */
const noteTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: COMPANY.timeZone });

function Notes({ d, placeholder }: { d: ItemDetail; placeholder: string }) {
  const { act, busy } = useScreen();
  const [draft, setDraft] = useState("");
  const [saved, setSaved] = useState(false);
  const canSave = draft.trim().length > 0;

  async function save(e: { preventDefault: () => void }) {
    e.preventDefault();
    if (!canSave || busy) return;
    if (await act(() => api("POST", `/api/items/${enc(d.code)}/notes`, { text: draft.trim() }), null)) {
      setDraft("");
      setSaved(true);
    }
  }

  return (
    <section>
      <h3 className="mb-2 text-[16px] font-semibold">Notes</h3>
      {d.notes.map((n) => (
        <div key={n.id} className="mb-1.5 flex items-start gap-2 rounded-lg border border-line bg-panel-soft px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[14px] whitespace-pre-wrap">{n.text}</div>
            <div className="mt-0.5 text-[12px] text-muted">
              {COMPANY.buyer.firstName} · {noteTime(n.createdAt)}
            </div>
          </div>
          <Button
            variant="danger-link"
            disabled={busy}
            onClick={() =>
              act(
                () => api("DELETE", `/api/notes/${n.id}`),
                "Note deleted.",
                () => api("POST", `/api/items/${enc(d.code)}/notes`, { text: n.text }),
              )
            }
          >
            Delete
          </Button>
        </div>
      ))}
      <form onSubmit={save}>
        <Label text="Add a note">
          <textarea
            rows={3}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setSaved(false);
            }}
            onKeyDown={(e) => {
              // A textarea needs Enter for new lines, so Ctrl/Cmd+Enter saves.
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(e);
            }}
            placeholder={placeholder}
            className="block w-full resize-y rounded-lg border border-field px-2.5 py-2 text-[15px] outline-none focus:border-teal focus:ring-2 focus:ring-teal/20"
          />
        </Label>
        <div className="mt-2 flex items-center justify-end gap-2.5">
          <span role="status" className="text-[13px] font-medium text-green">
            {saved ? "Note saved" : ""}
          </span>
          <Button type="submit" variant="primary" disabled={!canSave || busy}>
            Save note
          </Button>
        </div>
      </form>
    </section>
  );
}

/** I've handled this, and "Hide for now", with an optional note about what she did. */
function Actions({ d, row, onClose }: { d: ItemDetail; row: NeedRow | undefined; onClose: () => void }) {
  const { act, busy, openHandled } = useScreen();
  const [note, setNote] = useState("");
  const [picking, setPicking] = useState(false);
  const [date, setDate] = useState("");
  const o = d.snoozeOptions;
  const year = Number(d.asOf.slice(0, 4));
  const day = (iso: string) => fmtShort(iso, year);

  const dateOk = date >= o.earliest && date <= o.latest;

  async function hide(until: string) {
    if (busy) return;
    const ok = await act(
      () => api("PUT", `/api/items/${enc(d.code)}/snooze`, { until, note: note.trim() || undefined }),
      `Hidden until ${day(until)}. It’ll come back to the list then.`,
      () => api("DELETE", `/api/items/${enc(d.code)}/snooze`),
    );
    if (ok) onClose();
  }

  return (
    <section className="flex flex-col gap-3 border-t border-line pt-3.5">
      {row && (
        <div>
          <Button variant="primary" onClick={() => openHandled(row)}>
            I’ve handled this
          </Button>
        </div>
      )}
      <div>
        <h3 className="text-[16px] font-semibold">Hide for now</h3>
        {d.snoozedUntil ? (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[14px]">
            <span>{d.snoozeText}. It’ll come back to the list then.</span>
            <Button variant="link" className="text-[14px]" disabled={busy} onClick={() => act(() => api("DELETE", `/api/items/${enc(d.code)}/snooze`), "Back on the list.")}>
              Show it now
            </Button>
          </div>
        ) : (
          <p className="mt-0.5 text-[14px] text-muted">Hides it from the list until the day you pick, then it comes back on its own.</p>
        )}
      </div>
      <Label text="What did you do about it? (optional, saved as a note)">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={`e.g. Asked ${d.supplier.name} to hold 150 ${d.unit}`} className={inputClass()} />
      </Label>
      <div className="flex flex-wrap items-end gap-2">
        <Button disabled={busy} onClick={() => hide(o.nextMonday)}>
          Hide until next Monday ({day(o.nextMonday)})
        </Button>
        <Button disabled={busy} onClick={() => hide(o.inTwoWeeks)}>
          Hide for 2 weeks ({day(o.inTwoWeeks)})
        </Button>
        {!picking ? (
          <Button onClick={() => setPicking(true)}>Pick a date</Button>
        ) : (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (dateOk) hide(date);
            }}
          >
            <Label text="Hide until" className="w-[170px]">
              <input type="date" autoFocus value={date} min={o.earliest} max={o.latest} onChange={(e) => setDate(e.target.value)} className={inputClass()} />
            </Label>
            <Button type="submit" variant="primary" disabled={!dateOk || busy}>
              Hide
            </Button>
          </form>
        )}
      </div>
    </section>
  );
}

// ---------- What's going on: the short version, with the full reasoning one click away ----------

function WhatsGoingOn({ tone, short, action, full }: { tone: "teal" | "purple"; short: string; action: string | null; full: string }) {
  const [open, setOpen] = useState(false);
  const box = tone === "teal" ? "border-teal-border bg-teal-soft" : "border-purple-border bg-purple-tint";
  const heading = tone === "teal" ? "text-teal" : "text-purple";
  const hasMore = full.trim() !== short.trim();
  return (
    <section className={`rounded-lg border px-4 py-3.5 ${box}`}>
      <h3 className={`mb-1 text-[14px] font-bold ${heading}`}>What’s going on</h3>
      {open ? (
        <p className="text-[15px] leading-[1.55]">{full}</p>
      ) : (
        <>
          <p className="text-[15px] leading-[1.55]">{short}</p>
          {action && <p className="mt-1 text-[15px] font-medium leading-[1.55] text-red">{action}</p>}
        </>
      )}
      {hasMore && (
        <Button variant="link" className="mt-1.5 text-[14px]" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "View details"}
        </Button>
      )}
    </section>
  );
}

// ---------- Old or slow-moving stock ----------

function StuckView({ d, stuck, onOrderView }: { d: ItemDetail; stuck: StuckRow; onOrderView: (() => void) | null }) {
  const h = stuck.harbor;
  const rentSub =
    h.qty <= 0 ? "None of it is at Harbor." : h.rent === null ? `About ${h.pallets} ${h.pallets === 1 ? "pallet" : "pallets"} at Harbor. Add the rent per pallet in Settings to see the cost.` : "";
  return (
    <>
      <WhatsGoingOn tone="purple" short={stuck.summary} action={null} full={stuck.why} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "How much", value: stuck.qty.value, sub: stuck.qty.sub },
          { label: "Time to sell", value: stuck.cover.value, sub: stuck.cover.sub },
          { label: "What you paid", value: stuck.atRisk.label, sub: "", color: TONES.purple.fg },
          { label: "Harbor rent", value: h.qty > 0 ? (h.rent !== null ? h.text!.replace(" at Harbor", "") : `${h.pallets} ${h.pallets === 1 ? "pallet" : "pallets"}`) : "None", sub: "" },
        ].map((s) => (
          <div key={s.label}>
            <div className="text-[13px] text-muted">{s.label}</div>
            <div className="num text-[18px] font-bold" style={s.color ? { color: s.color } : undefined}>
              {s.value}
            </div>
            {s.sub && <div className="text-[13px] text-muted">{s.sub}</div>}
          </div>
        ))}
      </div>
      {rentSub && <p className="-mt-2 text-[14px] text-muted">{rentSub}</p>}
      <Lots d={d} title="Where it is, oldest first" footnote="Customers won’t buy frozen fish with less than 6 months left before it goes bad." />
      <section>
        <h3 className="mb-2 text-[16px] font-semibold">What do you want to do?</h3>
        <PlanButtons row={stuck} large />
      </section>
      <Notes d={d} placeholder="e.g. Offer a regular customer 15% off the February batch" />
      {onOrderView && (
        <div className="border-t border-line pt-3.5">
          <Button variant="link" className="text-[14px]" onClick={onOrderView}>
            See ordering details for this item
          </Button>
        </div>
      )}
    </>
  );
}
