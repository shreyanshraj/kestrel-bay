"use client";

// What changed since last Monday: what arrived, what Dana ordered, what was due but isn't here.

import type { ChangesView } from "@/lib/views/extras";
import { ItemLink } from "./ItemLink";
import { Button } from "./ui";

export function ChangesCard({ view, onSeeLate }: { view: ChangesView; onSeeLate: () => void }) {
  return (
    <section className="rounded-[10px] border border-line bg-white px-4 py-3.5">
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-[16px] font-bold">What changed since last Monday</h2>
        <span className="text-[13px] text-muted">{view.window}</span>
      </div>
      <div className="grid gap-x-6 gap-y-3 text-[14px] md:grid-cols-3">
        <div>
          <h3 className="mb-1 font-semibold text-green">Arrived</h3>
          {view.arrived.length === 0 && <p className="text-muted">Nothing new came in.</p>}
          {view.arrived.map((a) => (
            <p key={`${a.code}-${a.text}`}>
              <ItemLink code={a.code} name={a.name} />: {a.text}
              {a.note && <span className="text-amber"> ({a.note})</span>}
            </p>
          ))}
        </div>
        <div>
          <h3 className="mb-1 font-semibold text-blue">You ordered</h3>
          {view.ordered.length === 0 && <p className="text-muted">No new orders in BlueTide.</p>}
          {view.ordered.map((g) => (
            <div key={g.title} className="mb-1">
              <p>{g.title}:</p>
              <ul className="text-ink-2">
                {g.lines.map((l, i) => (
                  <li key={`${l.code}-${i}`}>
                    <ItemLink code={l.code} name={l.name} />: {l.qty}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div>
          <h3 className="mb-1 font-semibold text-red">Due this week, not here</h3>
          {view.due.length === 0 && <p className="text-muted">Nothing that was due this week is missing.</p>}
          {view.due.map((d) => (
            <p key={`${d.code}-${d.text}`}>
              <ItemLink code={d.code} name={d.name} />: {d.text}
            </p>
          ))}
          {view.olderLate > 0 && (
            <p className="mt-1 text-ink-2">
              {view.olderLate === 1 ? "1 older order is" : `${view.olderLate} older orders are`} still late.{" "}
              <Button variant="link" className="text-[14px]" onClick={onSeeLate}>
                See late shipments
              </Button>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
