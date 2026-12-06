"use client";

// The closed-by-default promise check for sales, under the lists.

import { useState, type ReactNode } from "react";
import { addDays } from "@/lib/dates";
import type { PromiseAnswer } from "@/lib/engine/promise";
import type { Dashboard } from "@/lib/views/dashboard";
import { api } from "./screen";
import { Button, inputClass, Label, TONES } from "./ui";

function Collapsible({ icon, title, hint, children }: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-[10px] border border-line bg-white">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-left text-[14px]"
      >
        {icon}
        <span className="font-semibold">{title}</span>
        <span className="flex-[1_1_300px] text-muted">{hint}</span>
        <span className="font-medium text-teal">{open ? "Hide" : "Show"}</span>
      </button>
      {open && children}
    </div>
  );
}

const ANSWER_TONE = { yes: TONES.green, partly: TONES.amber, no: TONES.red } as const;
const ANSWER_TITLE = { yes: "Yes", partly: "Partly", no: "Not by then" } as const;

export function PromiseCheck({ d }: { d: Dashboard }) {
  const items = [...d.needToOrder].sort((a, b) => a.name.localeCompare(b.name));
  const [code, setCode] = useState(items[0]?.code ?? "");
  const [qty, setQty] = useState("");
  const [date, setDate] = useState(addDays(d.asOf, 3));
  const [result, setResult] = useState<PromiseAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const item = items.find((i) => i.code === code);
  const n = Number(qty.replace(/,/g, ""));

  async function check() {
    setBusy(true);
    setError(null);
    try {
      setResult(await api<PromiseAnswer>("POST", "/api/promise-check", { item: code, qty: n, date }));
    } catch (e) {
      setResult(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const reset = () => {
    setResult(null);
    setError(null);
  };

  return (
    <Collapsible
      title="For sales: can I promise this order?"
      hint="Check whether you can deliver a quantity by a date, before you tell the customer."
      icon={
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--color-teal)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M21 11.1V12a9 9 0 1 1-5.3-8.2" />
          <path d="M21 4 12 13l-3-3" />
        </svg>
      }
    >
      <div className="flex flex-wrap items-end gap-3 px-4 pt-1 pb-4">
        <Label text="Item" className="flex-[1_1_260px]">
          <select
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              reset();
            }}
            className={inputClass()}
          >
            {items.map((i) => (
              <option key={i.code} value={i.code}>
                {i.name}
              </option>
            ))}
          </select>
        </Label>
        <Label text={`How many ${item?.unit ?? "cases"}`} className="w-[130px]">
          <input
            value={qty}
            onChange={(e) => {
              setQty(e.target.value);
              reset();
            }}
            inputMode="numeric"
            className={inputClass()}
          />
        </Label>
        <Label text="Deliver by" className="w-[170px]">
          <input
            type="date"
            value={date}
            min={d.asOf}
            max={d.promiseLatest}
            onChange={(e) => {
              setDate(e.target.value);
              reset();
            }}
            className={inputClass()}
          />
        </Label>
        <Button variant="primary" disabled={!(n > 0) || !date || busy} onClick={check}>
          {busy ? "Checking…" : "Check"}
        </Button>
      </div>
      {error && (
        <div role="status" className="mx-4 mb-4 text-[14px] text-red">
          {error}
        </div>
      )}
      {result && (
        <div
          role="status"
          className="mx-4 mb-4 rounded-lg border px-4 py-3.5"
          style={{ background: ANSWER_TONE[result.answer].bg, borderColor: ANSWER_TONE[result.answer].border }}
        >
          <div className="text-[16px] font-bold" style={{ color: ANSWER_TONE[result.answer].fg }}>
            {ANSWER_TITLE[result.answer]}
          </div>
          <div className="mt-1 text-[14px]">{result.message.replace(/^(Yes|Partly|No)\.\s*/, "")}</div>
          <div className="mt-1.5 text-[13px] text-muted">This already allows for what other customers usually buy.</div>
        </div>
      )}
    </Collapsible>
  );
}
