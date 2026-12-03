"use client";

// The "Too much, or getting old" tab: stock to sell, move or write off, biggest money first.

import type { StuckRow } from "@/lib/views/rows";
import { shorten } from "./NeedList";
import { api, enc, useScreen } from "./screen";
import { Badge, NoteIcon, StatCell } from "./ui";

export const PLANS = [
  { key: "discount", label: "Sell at a discount" },
  { key: "move", label: "Bring back from Harbor" },
  { key: "write_off", label: "Write off" },
  { key: "leave", label: "Leave for now" },
] as const;

export function PlanButtons({ row, large = false }: { row: StuckRow; large?: boolean }) {
  const { act } = useScreen();
  // Bringing it back only makes sense for stock that's at Harbor.
  const plans = PLANS.filter((p) => p.key !== "move" || row.harbor.qty > 0 || row.plan === "move");
  return (
    <div className="flex flex-wrap gap-1.5">
      {plans.map((p) => {
        const on = row.plan === p.key;
        return (
          <button
            key={p.key}
            type="button"
            aria-pressed={on}
            onClick={() =>
              act(
                () => api("PUT", `/api/stuck/${enc(row.code)}/plan`, { plan: on ? null : p.key }),
                on ? "Plan cleared." : `Plan saved: ${p.label.toLowerCase()}.`,
              )
            }
            className={`cursor-pointer rounded-md border px-2.5 font-semibold ${large ? "min-h-11 px-3.5 text-[14px]" : "min-h-9 text-[13px]"} ${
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
        <div className="basis-[140px] shrink-0">Goes bad</div>
        <div className="basis-[100px] shrink-0">Time to sell</div>
        <div className="basis-[90px] shrink-0">Paid for it</div>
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
              className="cursor-pointer text-left text-[16px] font-semibold text-teal underline decoration-[#A9C6C4] underline-offset-[3px] hover:text-teal-dark"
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
            <StatCell showLabel="mobile" {...r.expiry} label="Goes bad" />
          </div>
          <div className={`${stat} lg:basis-[100px]`}>
            <StatCell showLabel="mobile" {...r.cover} label="Time to sell" />
          </div>
          <div className={`${stat} lg:basis-[90px]`}>
            <StatCell showLabel="mobile" label="Paid for it" value={r.atRisk.label} sub="" valueColor="#4A3F8C" />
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
