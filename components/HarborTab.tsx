"use client";

// Move from Harbor: sellable stock at Harbor Cold Storage that should come back, and how soon.

import type { HarborView } from "@/lib/views/extras";
import { ItemLink } from "./ItemLink";
import { api, enc, useScreen } from "./screen";
import { Badge, Button } from "./ui";

export function HarborTab({ view, onSeeStuck }: { view: HarborView; onSeeStuck: () => void }) {
  const { act } = useScreen();
  return (
    <div>
      <p className="border-b border-line-soft px-4 py-3.5 text-[14px] text-ink-2">
        Stock at Harbor costs rent every month. These items are needed in New Bedford soon, or are small leftovers worth bringing back. Only move them if there’s room in New
        Bedford.
      </p>
      <div className="hidden gap-4 bg-panel px-4 py-2 text-[13px] font-semibold text-muted lg:flex">
        <div className="basis-[150px] shrink-0">When</div>
        <div className="min-w-0 flex-[1_1_280px]">Item</div>
        <div className="basis-[110px] shrink-0">How much</div>
        <div className="basis-[200px] shrink-0">Frees up</div>
        <div className="basis-[170px] shrink-0" />
      </div>
      {view.rows.map((r) => (
        <div key={r.code} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft p-4">
          <div className="basis-full shrink-0 lg:basis-[150px]">
            <Badge tone={r.tone} label={r.whenLabel} dot={false} />
          </div>
          <div className="min-w-0 basis-full lg:flex-[1_1_280px]">
            <ItemLink code={r.code} name={r.name} large />
            <p className="mt-0.5 text-[14px]">{r.why}</p>
          </div>
          <div className="num basis-[calc(50%-8px)] shrink-0 font-semibold lg:basis-[110px]">{r.qty}</div>
          <div className="num basis-[calc(50%-8px)] shrink-0 lg:basis-[200px]">{r.frees}</div>
          <div className="flex basis-full shrink-0 lg:basis-[170px] lg:justify-end">
            <button
              type="button"
              aria-pressed={r.planned}
              onClick={() =>
                act(() => api("PUT", `/api/harbor-moves/${enc(r.code)}`, { planned: !r.planned }), r.planned ? "Taken off the move list." : `Added to the move list: bring ${r.qty} of ${r.name} back.`)
              }
              className={`min-h-11 cursor-pointer rounded-lg border border-teal px-4 text-[14px] font-semibold ${r.planned ? "bg-teal text-white" : "bg-white text-teal hover:bg-teal-soft"}`}
            >
              {r.planned ? "✓ On move list (remove)" : "Add to move list"}
            </button>
          </div>
        </div>
      ))}
      {view.rows.length === 0 && <div className="px-4 py-8 text-center text-muted">Nothing at Harbor needs to come back right now.</div>}
      <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line bg-panel px-4 py-3.5 text-[14px]">
        <div className="flex-[1_1_300px]">
          <b>Move list:</b> {view.planned}
        </div>
        {view.dontMove.length > 0 && (
          <div className="flex-[1_1_300px] text-ink-2">
            Don’t move {listSome(view.dontMove.map((d) => `${d.name} (${d.qty})`))}. {view.dontMove.length === 1 ? "It needs" : "These need"} to be sold or
            written off, not moved.{" "}
            <Button variant="link" className="text-[14px]" onClick={onSeeStuck}>
              See old stock
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** "A, B, C and 5 more" */
function listSome(names: string[], show = 3): string {
  if (names.length <= show + 1) return names.join(", ");
  return `${names.slice(0, show).join(", ")} and ${names.length - show} more old or slow items`;
}
