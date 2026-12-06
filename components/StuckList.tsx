"use client";

// The "Old or slow-moving stock" tab: stock to sell or write off, biggest money first.

import type { StuckPlan } from "@/lib/enums";
import type { StuckRow } from "@/lib/views/rows";
import { shorten } from "./NeedList";
import { api, enc, useScreen } from "./screen";
import { Badge, ITEM_LINK, NoteIcon, StatCell, TONES } from "./ui";

/**
 * What Dana can decide for stuck stock. Moving it out of Harbor isn't one of them: the
 * "Move from Harbor" tab decides that from what customers need this week, so the two can't disagree.
 */
export const PLANS: { key: StuckPlan; label: string }[] = [
  { key: "discount", label: "Sell at a discount" },
  { key: "write_off", label: "Write off" },
  { key: "leave", label: "Leave for now" },
];

export function PlanButtons({ row, large = false }: { row: StuckRow; large?: boolean }) {
  const { act, busy } = useScreen();
  return (
    <div className="flex flex-wrap gap-1.5">
      {PLANS.map((p) => {
        const on = row.plan === p.key;
        return (
          <button
            key={p.key}
            type="button"
            aria-pressed={on}
            disabled={busy}
            onClick={() =>
              act(
                () => api("PUT", `/api/stuck/${enc(row.code)}/plan`, { plan: on ? null : p.key }),
                on ? "Plan cleared." : `Plan saved: ${p.label.toLowerCase()}.`,
              )
            }
            className={`cursor-pointer rounded-md border px-2.5 font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${large ? "min-h-11 px-3.5 text-[14px]" : "min-h-9 text-[13px]"} ${
              on ? "border-purple bg-purple text-white" : "border-field bg-white text-ink-2 hover:bg-panel"
            }`}
          >
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

export function StuckList({ rows, filtered, highlight }: { rows: StuckRow[]; filtered: boolean; highlight: string | null }) {
  const { openItem } = useScreen();
  const stat = "basis-[calc(50%-8px)] shrink-0 md:basis-[calc(25%-12px)]";
  return (
    <div>
      <div className="hidden gap-4 bg-panel px-4 py-2 text-[13px] font-semibold text-muted lg:flex">
        <div className="basis-[150px] shrink-0">Why it’s here</div>
        <div className="min-w-0 flex-[1_1_220px]">Item</div>
        <div className="basis-[110px] shrink-0">How much</div>
        <div className="basis-[140px] shrink-0">Expires</div>
        <div className="basis-[100px] shrink-0">Time to sell</div>
        <div className="basis-[90px] shrink-0">What you paid</div>
        <div className="basis-[250px] shrink-0">What to do</div>
      </div>
      {rows.map((r) => (
        <div
          key={r.code}
          id={`stuck-${r.code}`}
          className={`flex scroll-mt-24 flex-wrap items-start gap-x-4 gap-y-3 border-t border-line-soft p-4 lg:items-center ${highlight === r.code ? "flash" : ""}`}
        >
          <div className="basis-full shrink-0 lg:basis-[150px]">
            <Badge tone={r.tone} label={r.kindLabel} dot={false} />
          </div>
          <div className="min-w-0 basis-full lg:flex-[1_1_220px]">
            <button
              type="button"
              onClick={() => openItem(r.code, "stuck")}
              className={`${ITEM_LINK} text-[16px]`}
            >
              {r.name}
            </button>
            <p className="mt-0.5 text-[14px]">{r.summary}</p>
            {r.flags.map((f) => (
              <div key={f.text} className="mt-1.5 inline-block rounded bg-amber-soft px-2 py-0.5 text-[13px] font-semibold text-amber">
                {f.text}
              </div>
            ))}
            {r.latestNote && (
              <div className="mt-1 flex gap-1.5 text-[13px] text-blue">
                <NoteIcon />
                <span>Note: {shorten(r.latestNote.text)}</span>
              </div>
            )}
            <div className="mt-0.5 text-[12px] text-muted-2">{r.supplier.name}</div>
          </div>
          <div className={`${stat} lg:basis-[110px]`}>
            <StatCell showLabel="mobile" {...r.qty} />
          </div>
          <div className={`${stat} lg:basis-[140px]`}>
            <StatCell showLabel="mobile" {...r.expiry} />
          </div>
          <div className={`${stat} lg:basis-[100px]`}>
            <StatCell showLabel="mobile" {...r.cover} />
          </div>
          <div className={`${stat} lg:basis-[90px]`}>
            <StatCell showLabel="mobile" label="What you paid" value={r.atRisk.label} sub="" valueColor={TONES.purple.fg} />
          </div>
          <div className="basis-full shrink-0 lg:basis-[250px]">
            <PlanButtons row={r} />
          </div>
        </div>
      ))}
      {rows.length === 0 && (
        <div className="px-4 py-8 text-center text-muted">
          {filtered ? "Nothing matches. Clear the search box or choose “All suppliers”." : "Nothing is stuck right now."}
        </div>
      )}
    </div>
  );
}
