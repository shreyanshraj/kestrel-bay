"use client";

// How accurate is this? The backtest: what the app would have said four weeks ago, against what sold.

import type { AccuracyView } from "@/lib/views/extras";
import { ItemLink } from "./ItemLink";
import { Badge } from "./ui";

export function AccuracyTab({ view }: { view: AccuracyView }) {
  return (
    <div>
      <div className="flex flex-col gap-1.5 border-b border-line-soft px-4 py-3.5 text-[14px] text-ink-2">
        <div className="text-[16px] font-bold text-ink">{view.headline}</div>
        <div>{view.method}</div>
        <div className="text-muted">{view.skew} Biggest misses first.</div>
      </div>
      <div className="hidden gap-4 bg-panel px-4 py-2 text-[13px] font-semibold text-muted md:flex">
        <div className="min-w-0 flex-[1_1_240px]">Item</div>
        <div className="basis-[150px] shrink-0">We expected</div>
        <div className="basis-[150px] shrink-0">You sold</div>
        <div className="basis-[180px] shrink-0">Difference</div>
        <div className="basis-[190px] shrink-0">Verdict</div>
      </div>
      {view.rows.map((r) => (
        <div key={r.code} className="border-t border-line-soft px-4 py-3 text-[14px]">
          {/* Phone: name and verdict, then the numbers in one sentence. */}
          <div className="md:hidden">
            <div className="flex items-start justify-between gap-3">
              <ItemLink code={r.code} name={r.name} />
              <span className="shrink-0">
                <Badge small tone={r.tone} label={r.verdict} dot={false} />
              </span>
            </div>
            <p className="num mt-0.5 text-[13px] text-muted">
              {r.diff[0].toUpperCase() + r.diff.slice(1)}: expected {r.expected}, sold {r.sold}.
            </p>
          </div>
          <div className="hidden items-center gap-4 md:flex">
            <div className="min-w-0 flex-[1_1_240px]">
              <ItemLink code={r.code} name={r.name} />
            </div>
            <div className="num basis-[150px] shrink-0">{r.expected}</div>
            <div className="num basis-[150px] shrink-0">{r.sold}</div>
            <div className="basis-[180px] shrink-0">{r.diff}</div>
            <div className="basis-[190px] shrink-0">
              <Badge small tone={r.tone} label={r.verdict} dot={false} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
