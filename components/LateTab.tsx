"use client";

// Late shipments: what's late from each supplier, what Dana knows about it, and one email to chase it all.

import { useEffect, useState, type FormEvent } from "react";
import { fmtShort } from "@/lib/dates";
import type { FollowupStatus, LateGroup, LateRow } from "@/lib/views/extras";
import { ItemLink } from "./ItemLink";
import { api, enc, useScreen } from "./screen";
import { Button, copyText, Dialog, inputClass, Label, TONES } from "./ui";

const OPTIONS: { key: FollowupStatus; label: string }[] = [
  { key: "still_coming", label: "Still coming" },
  { key: "cancelled", label: "Cancelled" },
  { key: "arrived", label: "Arrived" },
];

export function LateTab({ groups }: { groups: LateGroup[] }) {
  const [emailFor, setEmailFor] = useState<LateGroup | null>(null);
  if (!groups.length) return <div className="px-4 py-8 text-center text-muted">Nothing is late. Every supplier order is on time.</div>;
  return (
    <div>
      {groups.map((g) => (
        <div key={g.supplier.code}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-line-soft bg-panel-soft px-4 py-3.5">
            <div className="flex-[1_1_320px]">
              <div className="text-[15px] font-semibold">
                {g.rows.length === 1 ? "1 late shipment" : `${g.rows.length} late shipments`} from {g.supplier.name} ({g.supplier.place})
              </div>
              <div className="text-[13px] text-muted">{[g.supplier.email, g.supplier.phone, g.chased].filter(Boolean).join(" · ")}</div>
            </div>
            {g.open > 0 && (
              <Button variant="primary" className="text-[14px]" onClick={() => setEmailFor(g)}>
                {g.open === 1 ? "Write an email about it" : `Write one email about all ${g.open}`}
              </Button>
            )}
          </div>
          <div className="hidden gap-4 bg-panel px-4 py-2 text-[13px] font-semibold text-muted lg:flex">
            <div className="min-w-0 flex-[1_1_260px]">Item</div>
            <div className="basis-[150px] shrink-0">Not received yet</div>
            <div className="basis-[110px] shrink-0">Supplier’s date</div>
            <div className="basis-[120px] shrink-0">How late</div>
            <div className="basis-[300px] shrink-0">What happened?</div>
          </div>
          {g.rows.map((r) => (
            <Row key={`${r.poNo}-${r.lineNo}`} row={r} />
          ))}
        </div>
      ))}
      {emailFor && <EmailDialog group={emailFor} onClose={() => setEmailFor(null)} />}
    </div>
  );
}

function Row({ row: r }: { row: LateRow }) {
  const { act, asOf, busy } = useScreen();
  const [date, setDate] = useState(r.etaOverride ?? "");
  // Follow the saved date when it changes elsewhere (another line of the same order, or Undo).
  useEffect(() => setDate(r.etaOverride ?? ""), [r.etaOverride]);
  const url = `/api/pos/${enc(r.poNo)}/followup`;
  const tone = TONES[r.impactTone];
  const settled = r.status === "cancelled" || r.status === "arrived";
  const whole = r.sameOrder > 0 ? ` (and the other ${r.sameOrder === 1 ? "item" : `${r.sameOrder} items`} on order ${r.poNo})` : "";

  async function saveDate(e: FormEvent) {
    e.preventDefault();
    if (!date || date === r.etaOverride || busy) return;
    await act(() => api("PUT", url, { status: "still_coming", etaOverride: date }), `Counted as arriving ${fmtShort(date)}${whole}.`);
  }

  return (
    <div className={`flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-line-soft p-4 lg:items-center ${settled ? "opacity-70" : ""}`}>
      <div className="min-w-0 basis-full lg:flex-[1_1_260px]">
        <ItemLink code={r.code} name={r.name} large />
        <p className="mt-0.5 text-[14px]" style={{ color: r.impactTone === "grey" ? undefined : tone.fg }}>
          {r.impact}
        </p>
        <p className="mt-0.5 text-[12px] text-muted-2">
          Order {r.poNo}
          {r.container ? ` · container ${r.container}` : ""} · ordered {r.ordered}
        </p>
      </div>
      <div className="num basis-[calc(50%-8px)] shrink-0 font-semibold lg:basis-[150px]">{r.qty}</div>
      <div className="basis-[calc(50%-8px)] shrink-0 lg:basis-[110px]">
        <span className="text-[13px] text-muted lg:hidden">Supplier’s date: </span>
        {r.said}
      </div>
      <div className="basis-full shrink-0 lg:basis-[120px]">
        <span className="inline-block rounded-full px-2.5 py-1 text-[13px] font-semibold" style={{ background: TONES.red.bg, color: TONES.red.fg }}>
          {r.weeksLate}
        </span>
      </div>
      <div className="basis-full shrink-0 lg:basis-[300px]">
        <div className="flex flex-wrap gap-1">
          {OPTIONS.map((o) => {
            const on = r.status === o.key;
            return (
              <button
                key={o.key}
                type="button"
                aria-pressed={on}
                disabled={busy}
                onClick={() =>
                  act(
                    () => api("PUT", url, { status: on ? null : o.key }),
                    on
                      ? `Cleared${whole}.`
                      : o.key === "still_coming"
                        ? `Noted${whole}. Add the new date when the supplier gives you one.`
                        : `Marked ${o.label.toLowerCase()}${whole}.`,
                  )
                }
                className={`min-h-9 cursor-pointer rounded-md border px-2.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${on ? "border-teal bg-teal text-white" : "border-field bg-white text-ink-2 hover:bg-panel"}`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        {r.sameOrder > 0 && (
          <div className="mt-1 text-[12px] text-muted-2">
            Applies to the whole order {r.poNo}: {r.sameOrder === 1 ? "1 other item" : `${r.sameOrder} other items`} on it change too.
          </div>
        )}
        {r.status === "still_coming" && (
          <form onSubmit={saveDate} className="mt-2 flex flex-wrap items-end gap-2">
            <Label text="New date (optional)" className="w-[170px] text-[13px]">
              <input type="date" value={date} min={asOf} onChange={(e) => setDate(e.target.value)} className={`${inputClass()} min-h-9!`} />
            </Label>
            <Button type="submit" className="min-h-9! text-[13px]" disabled={!date || date === r.etaOverride || busy}>
              Save date
            </Button>
            {r.etaOverride && (
              <Button variant="link" className="text-[13px]" disabled={busy} onClick={() => act(() => api("PUT", url, { etaOverride: null }), `Date cleared${whole}.`)}>
                Clear date
              </Button>
            )}
          </form>
        )}
        <div className="mt-1.5 text-[13px] text-muted">{r.countedText}</div>
      </div>
    </div>
  );
}

function EmailDialog({ group: g, onClose }: { group: LateGroup; onClose: () => void }) {
  const { act, busy } = useScreen();
  const [subject, setSubject] = useState(g.email.subject);
  const [body, setBody] = useState(g.email.body);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  // Follow-ups are kept per order, so mark each open order once, not once per line.
  const openOrders = [...new Set(g.rows.filter((r) => r.status !== "cancelled" && r.status !== "arrived").map((r) => r.poNo))];
  const mailto = g.supplier.email ? `mailto:${g.supplier.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;

  async function sent() {
    const ok = await act(
      () => Promise.all(openOrders.map((poNo) => api("PUT", `/api/pos/${enc(poNo)}/followup`, { chased: true }))),
      `Noted: you emailed ${g.supplier.shortName}.`,
    );
    if (ok) onClose();
  }

  return (
    <Dialog label={`Email to ${g.supplier.shortName}`} onClose={onClose} width={620}>
      <h2 className="text-[20px] font-bold">Email to {g.supplier.shortName}</h2>
      <div className="text-[14px] text-muted">To: {g.supplier.email ?? "no email address on file"}</div>
      <Label text="Subject">
        <input value={subject} onChange={(e) => setSubject(e.target.value)} className={inputClass()} />
      </Label>
      <Label text="Message">
        <textarea
          rows={13}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            setCopied(null);
          }}
          className="block w-full resize-y rounded-lg border border-field p-2.5 text-[14px] leading-normal outline-none focus:border-teal focus:ring-2 focus:ring-teal/20"
        />
      </Label>
      {copied === "failed" && (
        <p role="alert" className="text-[13px] text-red">
          Couldn’t copy: this browser didn’t allow it. Select the message and copy it yourself{mailto ? ", or use Open in my email" : ""}.
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={async () => setCopied((await copyText(`${subject}\n\n${body}`)) ? "yes" : "failed")}>{copied === "yes" ? "Copied" : "Copy"}</Button>
        {mailto && (
          <a href={mailto} className="inline-flex min-h-11 items-center rounded-lg border border-field bg-white px-4 font-semibold text-ink no-underline hover:bg-panel">
            Open in my email
          </a>
        )}
        <Button variant="primary" disabled={busy} onClick={sent}>
          I sent it
        </Button>
      </div>
    </Dialog>
  );
}
