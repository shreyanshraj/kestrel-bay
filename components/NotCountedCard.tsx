"use client";

// "Left out of the numbers above": late supplier orders and stock that isn't counted.
// Open by default, two short columns, every item clickable. Dana can fold it away; the
// browser remembers that, and the one-line summary stays visible either way.

import { useEffect, useState } from "react";
import type { NotCounted } from "@/lib/views/notCounted";
import { useScreen } from "./screen";
import { TONES } from "./ui";

function ItemLink({ code, name, mode }: { code: string; name: string; mode: "order" | "stuck" }) {
  const { openItem } = useScreen();
  return (
    <button
      type="button"
      onClick={() => openItem(code, mode)}
      className="cursor-pointer text-left font-semibold text-teal underline decoration-link-underline underline-offset-[3px] hover:text-teal-dark"
    >
      {name}
    </button>
  );
}

const STORAGE_KEY = "kestrel.notCounted.open";

export function NotCountedCard({ data }: { data: NotCounted }) {
  const [open, setOpen] = useState(true);
  // Read the saved choice after the first render, so the server and browser render the same page.
  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY) === "closed") setOpen(false);
  }, []);
  function toggle() {
    const next = !open;
    setOpen(next);
    localStorage.setItem(STORAGE_KEY, next ? "open" : "closed");
  }

  if (!data.late.length && !data.stock.length) return null;
  return (
    <section className="rounded-[10px] border border-line bg-white">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="not-counted-body"
          onClick={toggle}
          className={`flex w-full cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-left ${open ? "border-b border-line-soft" : ""}`}
        >
          <span className="text-[16px] font-bold">Left out of the numbers above</span>
          <span className="flex-[1_1_240px] text-[14px] text-muted">{data.headline}</span>
          <span className="text-[14px] font-medium text-teal">{open ? "Hide" : "Show"}</span>
        </button>
      </h2>
      <div id="not-counted-body" hidden={!open} className="grid gap-x-8 gap-y-5 px-4 py-3.5 lg:grid-cols-2">
        <div>
          <h3 className="text-[14px] font-semibold">Late from suppliers</h3>
          <p className="mb-2 text-[13px] text-muted">Not counted as coming until the supplier gives you a new date.</p>
          {data.late.length === 0 ? (
            <p className="text-[14px] text-muted">Nothing is late.</p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {data.late.map((l) => (
                <li key={`${l.poNo}-${l.lineNo}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[14px]">
                  <span className="min-w-0 flex-[1_1_180px]">
                    <ItemLink code={l.code} name={l.name} mode="order" />
                    <span className="block text-[13px] text-muted">{l.detail}</span>
                  </span>
                  <span className="num w-[90px] font-semibold">{l.qty}</span>
                  <span className="rounded-full px-2.5 py-1 text-[12px] font-semibold" style={{ background: TONES.red.bg, color: TONES.red.fg }}>
                    {l.howLate}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="text-[14px] font-semibold">Stock not counted</h3>
          <p className="mb-2 text-[13px] text-muted">In the building, but not counted as stock you can sell.</p>
          <ul className="divide-y divide-line-soft">
            {data.stock.map((g) => (
              <li key={g.kind} className="py-2 text-[14px]">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-semibold">{g.label}</span>
                  <span className="num font-semibold">{g.total}</span>
                  <span className="text-[13px] text-muted">{g.hint}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px]">
                  {g.items.map((i) => (
                    <span key={i.code}>
                      <ItemLink code={i.code} name={i.name} mode={g.opens} /> <span className="num text-ink-2">{i.qty}</span>
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
