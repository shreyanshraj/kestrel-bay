"use client";

// Late shipments: what's late from each supplier, what Dana knows about it, and one email to chase it all.

import { useState } from "react";
import { fmtShort } from "@/lib/dates";
import type { FollowupStatus, LateGroup, LateRow } from "@/lib/views/extras";
import { ItemLink } from "./ItemLink";
import { api, enc, useScreen } from "./screen";
import { Button, Dialog, inputClass, Label, TONES } from "./ui";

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
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-line-soft bg-[#FBFBF9] px-4 py-3.5">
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
            <div className="basis-[150px] shrink-0">Still to come</div>
            <div className="basis-[110px] shrink-0">They said</div>
            <div className="basis-[120px] shrink-0">How late</div>
            <div className="basis-[300px] shrink-0">What happened?</div>
          </div>
          {g.rows.map((r) => (
            <Row key={r.poNo} row={r} />
          ))}
        </div>
      ))}
      {emailFor && <EmailDialog group={emailFor} onClose={() => setEmailFor(null)} />}
    </div>
  );
}

function Row({ row: r }: { row: LateRow }) {
  const { act, asOf } = useScreen();
  const [date, setDate] = useState(r.etaOverride ?? "");
  const url = `/api/pos/${enc(r.poNo)}/followup`;
  const tone = TONES[r.impactTone];
  const settled = r.status === "cancelled" || r.status === "arrived";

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
        <span className="text-[13px] text-muted lg:hidden">They said </span>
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
                onClick={() =>
                  act(
                    () => api("PUT", url, { status: on ? null : o.key }),
                    on ? "Cleared." : o.key === "still_coming" ? "Noted. Add the new date when the supplier gives you one." : `Marked ${o.label.toLowerCase()}.`,
                  )
                }
                className={`min-h-9 cursor-pointer rounded-md border px-2.5 text-[13px] font-semibold ${on ? "border-teal bg-teal text-white" : "border-field bg-white text-ink-2 hover:bg-panel"}`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        {r.status === "still_coming" && (
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <Label text="New date (optional)" className="w-[170px] text-[13px]">
              <input type="date" value={date} min={asOf} onChange={(e) => setDate(e.target.value)} className={`${inputClass()} min-h-9!`} />
            </Label>
            <Button
              className="min-h-9! text-[13px]"
              disabled={!date || date === r.etaOverride}
              onClick={() => act(() => api("PUT", url, { status: "still_coming", etaOverride: date }), `Counted as arriving ${fmtShort(date)}.`)}
            >
              Save date
            </Button>
            {r.etaOverride && (
              <Button
                variant="link"
                className="text-[13px]"
                onClick={async () => {
                  if (await act(() => api("PUT", url, { etaOverride: null }), "Date cleared.")) setDate("");
                }}
              >
                Clear date
              </Button>
            )}
          </div>
        )}
        <div className="mt-1.5 text-[13px] text-muted">{r.countedText}</div>
      </div>
    </div>
  );
}

function EmailDialog({ group: g, onClose }: { group: LateGroup; onClose: () => void }) {
  const { act } = useScreen();
  const [subject, setSubject] = useState(g.email.subject);
  const [body, setBody] = useState(g.email.body);
  const [copied, setCopied] = useState(false);
  const open = g.rows.filter((r) => r.status !== "cancelled" && r.status !== "arrived");
  const mailto = g.supplier.email ? `mailto:${g.supplier.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;

  async function sent() {
    const ok = await act(
      () => Promise.all(open.map((r) => api("PUT", `/api/pos/${enc(r.poNo)}/followup`, { chased: true }))),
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
            setCopied(false);
          }}
          className="block w-full resize-y rounded-lg border border-field p-2.5 text-[14px] leading-normal outline-none focus:border-teal focus:ring-2 focus:ring-teal/20"
        />
      </Label>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          onClick={async () => {
            await navigator.clipboard?.writeText(`${subject}\n\n${body}`).catch(() => {});
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
        {mailto && (
          <a href={mailto} className="inline-flex min-h-11 items-center rounded-lg border border-field bg-white px-4 font-semibold text-ink no-underline hover:bg-panel">
            Open in my email
          </a>
        )}
        <Button variant="primary" onClick={sent}>
          I sent it
        </Button>
      </div>
    </Dialog>
  );
}
