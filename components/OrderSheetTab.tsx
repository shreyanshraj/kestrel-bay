"use client";

// Order sheet: everything to order today or soon, grouped by supplier, ready to copy or email.

import { useState } from "react";
import { COMPANY, signature } from "@/lib/company";
import { fmtShort } from "@/lib/dates";
import type { SheetGroup } from "@/lib/views/extras";
import { ItemLink } from "./ItemLink";
import { api, enc, useScreen } from "./screen";
import { Badge, Button, copyText } from "./ui";

export function OrderSheetTab({ groups }: { groups: SheetGroup[] }) {
  return (
    <div className="flex flex-col gap-3.5 p-4">
      <p className="text-[14px] text-ink-2">
        Everything marked <b>Order today</b> or <b>Order soon</b>, grouped by supplier. Change any amount, then copy or email the order. When you’ve sent it, press{" "}
        <b>Mark as ordered</b> and they’ll show as already ordered.
      </p>
      {groups.map((g) => (
        <Group key={g.supplier.code} g={g} />
      ))}
      {groups.length === 0 && <div className="p-6 text-center text-muted">Nothing to order right now.</div>}
    </div>
  );
}

function Group({ g }: { g: SheetGroup }) {
  const { act, asOf, busy } = useScreen();
  const [qty, setQty] = useState<Record<string, string>>(() =>
    Object.fromEntries(g.lines.map((l) => [l.code, l.suggested ? String(l.suggested) : ""])),
  );
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const open = g.lines.filter((l) => !l.callSupplier && !l.ordered);
  const toSend = open
    .map((l) => ({ line: l, n: Number((qty[l.code] ?? "").replace(/,/g, "")) }))
    .filter((x) => x.n > 0);
  const bad = open.some((l) => (qty[l.code] ?? "").trim() !== "" && !(Number((qty[l.code] ?? "").replace(/,/g, "")) > 0));

  const text = [
    `Hello ${g.supplier.shortName},`,
    "",
    "Please send the following:",
    ...toSend.map(({ line, n }) => `- ${n.toLocaleString("en-US")} ${line.unit} ${line.name} (${line.code})`),
    "",
    "Please confirm the quantities and ship date.",
    "",
    signature(),
  ].join("\n");
  const subject = `${COMPANY.name}: new order, ${fmtShort(asOf)}`;
  const mailto = g.supplier.email ? `mailto:${g.supplier.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : null;

  return (
    <div className="overflow-hidden rounded-[10px] border border-line">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-4 py-3">
        <div className="flex-[1_1_260px]">
          <div className="text-[16px] font-bold">{g.supplier.name}</div>
          <div className="text-[13px] text-muted">
            {[g.supplier.place, g.supplier.email, g.supplier.phone].filter(Boolean).join(" · ")} · arrives about {g.arrives} if sent today
          </div>
        </div>
        {g.done ? (
          <div className="text-[14px] font-semibold text-green">
            Marked as ordered.{" "}
            <Button
              variant="link"
              className="text-[14px]"
              disabled={busy}
              onClick={() => act(() => api("DELETE", `/api/order-sheet/${enc(g.supplier.code)}/mark-ordered`), "Undone. The items are back on the list.")}
            >
              Undo
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            <Button
              className="text-[14px]"
              disabled={!toSend.length}
              onClick={async () => setCopied((await copyText(text)) ? "yes" : "failed")}
            >
              {copied === "yes" ? "Copied" : "Copy order"}
            </Button>
            {mailto && toSend.length > 0 && (
              <a href={mailto} className="inline-flex min-h-11 items-center rounded-lg border border-field bg-white px-4 text-[14px] font-semibold text-ink no-underline hover:bg-panel">
                Email it
              </a>
            )}
            <Button
              variant="primary"
              className="text-[14px]"
              disabled={!toSend.length || bad || busy}
              onClick={() =>
                act(
                  () =>
                    api<{ batch: string }>("POST", `/api/order-sheet/${enc(g.supplier.code)}/mark-ordered`, {
                      lines: toSend.map(({ line, n }) => ({ item: line.code, qty: n })),
                    }),
                  `Marked as ordered: ${toSend.length} ${toSend.length === 1 ? "item" : "items"} from ${g.supplier.shortName}, arriving about ${g.arrives}.`,
                  // Undo removes only what this press added, not orders marked earlier.
                  ({ batch }) => api("DELETE", `/api/order-sheet/${enc(g.supplier.code)}/mark-ordered?batch=${enc(batch)}`),
                )
              }
            >
              Mark as ordered
            </Button>
          </div>
        )}
      </div>
      {copied === "failed" && (
        <div role="alert" className="border-b border-line bg-red-soft px-4 py-2.5 text-[13px] text-red">
          Couldn’t copy: this browser didn’t allow it.{" "}
          {mailto ? (
            <>
              Use <b>Email it</b> instead.
            </>
          ) : (
            "Type the amounts into your email instead."
          )}
        </div>
      )}
      {g.lines.map((l) => (
        <div key={l.code} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft px-4 py-3 first:border-t-0">
          <div className="basis-[120px] shrink-0">
            <Badge small tone={l.tone} label={l.statusLabel} />
          </div>
          <div className="min-w-0 flex-[1_1_220px]">
            <ItemLink code={l.code} name={l.name} />
          </div>
          {l.ordered ? (
            <div className="num text-[14px] text-blue">
              Ordered{l.ordered.qty ? ` ${l.ordered.qty.toLocaleString("en-US")} ${l.unit}` : ""}, arriving about {l.ordered.arrives}
            </div>
          ) : l.callSupplier ? (
            <div className="text-[14px] font-medium text-red">Don’t reorder yet: check on the late shipment first</div>
          ) : (
            <label className="flex items-center gap-2 text-[14px]">
              <span className="sr-only">Amount of {l.name}</span>
              <input
                value={qty[l.code] ?? ""}
                onChange={(e) => {
                  setQty({ ...qty, [l.code]: e.target.value });
                  setCopied(null);
                }}
                inputMode="numeric"
                className="min-h-10 w-[90px] rounded-md border border-field px-2 text-right text-[15px] outline-none focus:border-teal"
              />
              {l.unit}
              {l.suggested && Number(qty[l.code]) !== l.suggested && (
                <span className="text-[13px] text-muted">(suggested {l.suggested.toLocaleString("en-US")})</span>
              )}
            </label>
          )}
        </div>
      ))}
      {g.note && <div className="border-t border-line-soft bg-amber-tint px-4 py-2.5 text-[13px] text-amber">{g.note}</div>}
    </div>
  );
}
