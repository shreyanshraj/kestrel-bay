"use client";

// The detail panel that slides in when Dana clicks an item: why the row says what it says,
// and everything she can tell the app about the item.

import { useEffect, useState } from "react";
import { fmtShort } from "@/lib/dates";
import type { ItemDetail } from "@/lib/views/item";
import type { NeedRow, StuckRow } from "@/lib/views/rows";
import { StockChart } from "./StockChart";
import { PlanButtons } from "./StuckList";
import { api, enc, useScreen, type PanelMode } from "./screen";
import { Badge, Button, CloseButton, Drawer, inputClass, Label, TONES } from "./ui";

export function ItemPanel({ code, mode, onMode, onClose }: { code: string; mode: PanelMode; onMode: (m: PanelMode) => void; onClose: () => void }) {
  const { version, needRow } = useScreen();
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    api<ItemDetail>("GET", `/api/items/${enc(code)}`)
      .then((d) => {
        if (ctl.signal.aborted) return;
        setDetail(d);
        setError(null);
      })
      .catch((e: Error) => !ctl.signal.aborted && setError(e.message));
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

      <section className="rounded-lg border border-[#D5E3E1] bg-teal-soft px-4 py-3.5">
        <h3 className="mb-1 text-[14px] font-bold text-teal">What’s going on</h3>
        <p className="text-[15px] leading-[1.55]">{d.why}</p>
      </section>

      {d.stuck && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#DCD7EE] bg-[#F7F5FC] px-3 py-2.5 text-[14px]">
          <span className="flex-1">
            {d.stuck.qty.value} of this {d.stuck.qty.value.startsWith("1 ") ? "is" : "are"} under Too much, or getting old ({d.stuck.atRisk.label}).
          </span>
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
  const { act } = useScreen();
  return (
    <section>
      <h3 className="mb-1.5 text-[16px] font-semibold">{title}</h3>
      {d.lots.length === 0 ? (
        <p className="text-[14px] text-muted">Nothing in stock.</p>
      ) : (
        <div className="rounded-lg border border-line">
          {d.lots.map((l, i) => (
            <div key={`${l.lotNo}-${i}`} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-[14px] ${i ? "border-t border-line-soft" : ""}`} style={{ color: l.counted ? undefined : "#7A8480" }}>
              <div className="min-w-0 flex-[1_1_300px]">
                <div className="flex flex-wrap gap-x-3">
                  <span className="w-[110px] font-semibold">{l.location}</span>
                  <span className="num w-[90px]">{l.qty}</span>
                  <span>{l.expires ? `good until ${l.expires}` : "no date"}</span>
                </div>
                {l.note && <div className="text-[13px]" style={{ color: l.counted ? "#5B6662" : undefined }}>{l.note}</div>}
              </div>
              {l.hold === "held" && (
                <Button
                  variant="outline"
                  className="min-h-9! shrink-0 px-2.5! text-[13px]!"
                  onClick={() =>
                    act(
                      () => api("PUT", `/api/lots/${enc(l.lotNo)}/release`),
                      `Marked released: ${l.qty} now count as stock you can sell.`,
                      () => api("DELETE", `/api/lots/${enc(l.lotNo)}/release`),
                    )
                  }
                >
                  Mark released
                </Button>
              )}
              {l.hold === "released" && (
                <Button variant="link" className="shrink-0 text-[13px]" onClick={() => act(() => api("DELETE", `/api/lots/${enc(l.lotNo)}/release`), "Back on quality hold.")}>
                  Undo release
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
  const { act } = useScreen();
  if (!d.openOrders.length && !d.manualOrders.length) return <p className="text-[14px] text-muted">Nothing on order right now.</p>;
  return (
    <div className="flex flex-col gap-1.5">
      {d.openOrders.map((o) => (
        <div key={o.poNo} className="rounded-lg border border-line px-3 py-2.5 text-[14px]">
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
        <div key={m.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#C9D1E6] bg-[#F5F7FC] px-3 py-2.5 text-[14px] text-blue">
          <span className="flex-1">{m.text}</span>
          <Button variant="danger-link" onClick={() => act(() => api("DELETE", `/api/manual-orders/${m.id}`), "Removed. The item is back on the list if it still needs ordering.")}>
            Remove
          </Button>
        </div>
      ))}
    </div>
  );
}

function ExpectedOrders({ d }: { d: ItemDetail }) {
  const { act, asOf } = useScreen();
  const [qty, setQty] = useState("");
  const [date, setDate] = useState("");
  const [who, setWho] = useState("");
  const n = Number(qty.replace(/,/g, ""));
  const canAdd = n > 0 && date >= asOf;

  async function add() {
    if (!canAdd) return;
    const ok = await act(
      () => api("POST", `/api/items/${enc(d.code)}/expected-orders`, { qty: n, neededBy: date, customer: who.trim() || undefined }),
      "Added. The dates and amounts now count this order.",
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
        Add a one-off order you know is coming, like a cruise line or a new store opening. It’s counted on top of normal sales, and the chart and dates above update.
      </p>
      {d.expectedOrders.map((e) => (
        <div key={e.id} className="mb-1.5 flex items-center gap-2 rounded-lg border border-[#DCD7EE] bg-[#F7F5FC] px-3 py-2 text-[14px]">
          <span className="flex-1">{e.text}</span>
          <Button variant="danger-link" onClick={() => act(() => api("DELETE", `/api/expected-orders/${e.id}`), "Removed.")}>
            Remove
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <Label text={`How many ${d.unit}`} className="w-[120px]">
          <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" className={inputClass()} />
        </Label>
        <Label text="Needed by" className="w-[170px]">
          <input type="date" value={date} min={asOf} max={d.snoozeOptions.latest} onChange={(e) => setDate(e.target.value)} className={inputClass()} />
        </Label>
        <Label text="Customer (optional)" className="min-w-[150px] flex-1">
          <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="e.g. Atlantic Star" className={inputClass()} />
        </Label>
        <button
          type="button"
          disabled={!canAdd}
          onClick={add}
          className="min-h-11 cursor-pointer rounded-lg bg-purple px-4 font-semibold text-white disabled:cursor-not-allowed disabled:bg-[#A8A3BF]"
        >
          Add
        </button>
      </div>
    </section>
  );
}

const noteTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Notes({ d, placeholder }: { d: ItemDetail; placeholder: string }) {
  const { act } = useScreen();
  const [draft, setDraft] = useState("");
  const [saved, setSaved] = useState(false);
  const canSave = draft.trim().length > 0;

  async function save() {
    if (!canSave) return;
    if (await act(() => api("POST", `/api/items/${enc(d.code)}/notes`, { text: draft.trim() }), null)) {
      setDraft("");
      setSaved(true);
    }
  }

  return (
    <section>
      <h3 className="mb-2 text-[16px] font-semibold">Notes</h3>
      {d.notes.map((n) => (
        <div key={n.id} className="mb-1.5 flex items-start gap-2 rounded-lg border border-line bg-[#FAFBF9] px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[14px] whitespace-pre-wrap">{n.text}</div>
            <div className="mt-0.5 text-[12px] text-muted">Dana · {noteTime(n.createdAt)}</div>
          </div>
          <Button
            variant="danger-link"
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
      <Label text="Add a note">
        <textarea
          rows={3}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setSaved(false);
          }}
          placeholder={placeholder}
          className="block w-full resize-y rounded-lg border border-field px-2.5 py-2 text-[15px] outline-none focus:border-teal focus:ring-2 focus:ring-teal/20"
        />
      </Label>
      <div className="mt-2 flex items-center justify-end gap-2.5">
        <span role="status" className="text-[13px] font-medium text-green">
          {saved ? "Note saved" : ""}
        </span>
        <Button variant="primary" disabled={!canSave} onClick={save}>
          Save note
        </Button>
      </div>
    </section>
  );
}

/** I've handled this, and "Remind me…" (snooze), with an optional note about what she did. */
function Actions({ d, row, onClose }: { d: ItemDetail; row: NeedRow | undefined; onClose: () => void }) {
  const { act, openHandled } = useScreen();
  const [note, setNote] = useState("");
  const [picking, setPicking] = useState(false);
  const [date, setDate] = useState("");
  const o = d.snoozeOptions;
  const year = Number(d.asOf.slice(0, 4));
  const day = (iso: string) => fmtShort(iso, year);

  async function snooze(until: string) {
    const ok = await act(
      () => api("PUT", `/api/items/${enc(d.code)}/snooze`, { until, note: note.trim() || undefined }),
      `Snoozed until ${day(until)}. It’s hidden from the list until then.`,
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
        <h3 className="text-[16px] font-semibold">Remind me later</h3>
        {d.snoozedUntil ? (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[14px]">
            <span>{d.snoozeText}. It’s hidden from the list until then.</span>
            <Button variant="link" className="text-[14px]" onClick={() => act(() => api("DELETE", `/api/items/${enc(d.code)}/snooze`), "Back on the list.")}>
              Un-snooze
            </Button>
          </div>
        ) : (
          <p className="mt-0.5 text-[14px] text-muted">Hides it from the list until the day you pick.</p>
        )}
      </div>
      <Label text="What did you do about it? (optional, saved as a note)">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Asked Maritime Northern to hold 150 cases" className={inputClass()} />
      </Label>
      <div className="flex flex-wrap items-end gap-2">
        <Button onClick={() => snooze(o.nextMonday)}>Remind me next Monday ({day(o.nextMonday)})</Button>
        <Button onClick={() => snooze(o.inTwoWeeks)}>Remind me in 2 weeks ({day(o.inTwoWeeks)})</Button>
        {!picking ? (
          <Button onClick={() => setPicking(true)}>Pick a date</Button>
        ) : (
          <div className="flex items-end gap-2">
            <Label text="Remind me on" className="w-[170px]">
              <input type="date" autoFocus value={date} min={o.earliest} max={o.latest} onChange={(e) => setDate(e.target.value)} className={inputClass()} />
            </Label>
            <Button variant="primary" disabled={!(date >= o.earliest && date <= o.latest)} onClick={() => snooze(date)}>
              Snooze
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

// ---------- Too much, or getting old ----------

function StuckView({ d, stuck, onOrderView }: { d: ItemDetail; stuck: StuckRow; onOrderView: (() => void) | null }) {
  const h = stuck.harbor;
  const rentSub =
    h.qty <= 0 ? "None of it is at Harbor." : h.rent === null ? `About ${h.pallets} ${h.pallets === 1 ? "pallet" : "pallets"} at Harbor. Add the rent per pallet in Settings to see the cost.` : "";
  return (
    <>
      <section className="rounded-lg border border-[#DCD7EE] bg-[#F4F2FA] px-4 py-3.5">
        <h3 className="mb-1 text-[14px] font-bold text-purple">What’s going on</h3>
        <p className="text-[15px] leading-[1.55]">{stuck.why}</p>
      </section>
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
      <Notes d={d} placeholder="e.g. Offer Seabright 15% off the February batch" />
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
