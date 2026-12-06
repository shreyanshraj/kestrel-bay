"use client";

// The "Need to order" tab: one row per item, most urgent first.

import type { NeedRow } from "@/lib/views/rows";
import { api, enc, useScreen } from "./screen";
import { Badge, Button, NoteIcon, StatCell, TONES } from "./ui";

const CAN_HANDLE = new Set(["short", "late_covered", "now", "soon"]);

export function shorten(text: string, max = 90): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

export function NeedList({ rows, filtered, onSeeStuck }: { rows: NeedRow[]; filtered: boolean; onSeeStuck: (code: string) => void }) {
  return (
    <div>
      <div className="hidden gap-4 bg-panel px-4 py-2 text-[13px] font-semibold text-muted lg:flex">
        <div className="min-w-0 flex-[1_1_260px]">Item</div>
        <div className="basis-[120px] shrink-0">Available for new orders</div>
        <div className="basis-[110px] shrink-0">Runs out</div>
        <div className="basis-[130px] shrink-0">Already ordered</div>
        <div className="basis-[170px] shrink-0">What to do</div>
        <div className="basis-[130px] shrink-0">Suggested order</div>
        <div className="basis-[150px] shrink-0" />
      </div>
      {rows.map((r) => (
        <Row key={r.code} row={r} onSeeStuck={onSeeStuck} />
      ))}
      {rows.length === 0 && (
        <div className="px-4 py-8 text-center text-muted">
          {filtered ? "Nothing matches. Clear the search box or choose “All suppliers”." : "Nothing to order right now."}
        </div>
      )}
    </div>
  );
}

function Row({ row: r, onSeeStuck }: { row: NeedRow; onSeeStuck: (code: string) => void }) {
  const { openItem, openHandled, act } = useScreen();
  const s = r.stats;
  const urgent = r.status === "short" || r.status === "now";
  const stat = "basis-[calc(50%-8px)] shrink-0 md:basis-[calc(25%-12px)]";

  return (
    <div className={`flex flex-wrap items-start gap-x-4 gap-y-3 border-t border-line-soft p-4 lg:items-center ${r.snoozedUntil ? "opacity-60" : ""}`}>
      <div className="min-w-0 basis-full lg:flex-[1_1_260px]">
        <button
          type="button"
          onClick={() => openItem(r.code)}
          className="cursor-pointer text-left text-[16px] font-semibold text-teal underline decoration-link-underline underline-offset-[3px] hover:text-teal-dark"
        >
          {r.name}
        </button>
        <p className="mt-0.5 text-[14px]">{r.summary}</p>
        {r.action && <p className="mt-1 text-[14px] font-medium text-red">{r.action}</p>}
        {r.status === "short" && r.order && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[14px]">
            <Badge small tone={r.order.kind === "now" ? "red" : "amber"} label={r.order.label} />
            <span className="num font-semibold">{r.order.callSupplier ? "Call supplier first" : s.orderThis.value}</span>
          </div>
        )}
        {r.flags.map((f) => (
          <div key={f.text} className="mr-1.5 mt-1.5 inline-block rounded px-2 py-0.5 text-[13px] font-semibold" style={{ background: TONES.amber.bg, color: TONES.amber.fg }}>
            {f.text}
          </div>
        ))}
        {r.latestNote && (
          <div className="mt-1 flex gap-1.5 text-[13px] text-blue">
            <NoteIcon />
            <span>Note: {shorten(r.latestNote.text)}</span>
          </div>
        )}
        {r.expectedOrders.map((e) => (
          <div key={e.id} className="mt-1 text-[13px] font-medium text-purple">
            {e.text}
          </div>
        ))}
        {r.handled.map((h) => (
          <div key={h.id} className="mt-1.5 text-[14px] text-blue">
            {h.text}{" "}
            <Button
              variant="link"
              className="ml-1 text-[14px]"
              onClick={() => act(() => api("DELETE", `/api/manual-orders/${h.id}`), "Undone. It's back on the list.")}
            >
              Undo
            </Button>
          </div>
        ))}
        {r.snoozeText && (
          <div className="mt-1.5 text-[14px] text-ink-2">
            {r.snoozeText}{" "}
            <Button variant="link" className="ml-1 text-[14px]" onClick={() => act(() => api("DELETE", `/api/items/${enc(r.code)}/snooze`), "Back on the list.")}>
              Show it now
            </Button>
          </div>
        )}
        <div className="mt-0.5 text-[12px] text-muted-2">
          {r.supplier.name} · {r.supplier.lead}
        </div>
        {r.linksToStuck && (
          <Button variant="link" className="mt-1 text-[14px]" onClick={() => onSeeStuck(r.code)}>
            See it under Old or slow-moving stock
          </Button>
        )}
      </div>

      <div className={`${stat} lg:basis-[120px]`}>
        <StatCell showLabel="mobile" {...s.freeToSell} />
      </div>
      <div className={`${stat} lg:basis-[110px]`}>
        <StatCell showLabel="mobile" {...s.runsOut} valueColor={urgent && !r.handled.length ? TONES.red.fg : undefined} />
      </div>
      <div className={`${stat} lg:basis-[130px]`}>
        <StatCell showLabel="mobile" {...s.alreadyOrdered} />
      </div>
      {/* Status sits before Order on wide screens; on narrow ones it stays at the top of the card. */}
      <div className="order-first basis-full shrink-0 lg:order-none lg:basis-[170px]">
        <Badge tone={r.tone} label={r.statusLabel} />
      </div>
      <div className={`${stat} lg:basis-[130px]`}>
        <StatCell showLabel="mobile" {...s.orderThis} />
      </div>
      <div className="flex basis-full shrink-0 lg:basis-[150px] lg:justify-end">
        {CAN_HANDLE.has(r.status) && (
          <Button variant="outline" onClick={() => openHandled(r)}>
            I’ve handled this
          </Button>
        )}
      </div>
    </div>
  );
}
