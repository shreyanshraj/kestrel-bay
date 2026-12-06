"use client";

// Settings: edit a draft, then Save changes or Cancel. Nothing changes until Save.

import { useEffect, useState, type FormEvent } from "react";
import type { Settings } from "@/lib/settings";
import { api, isAbort, useScreen } from "./screen";
import { Button, CloseButton, Drawer, inputClass, Label } from "./ui";

type SettingsResponse = {
  settings: Settings;
  suppliers: { code: string; name: string; place: string | null; overseas: boolean; bluetideLeadTime: string | null }[];
};

/** Every field as the text in its box. */
type Draft = {
  lead: Record<string, string>;
  cycle: Record<string, string>;
  safetyImport: string;
  safetyDomestic: string;
  rate: string;
  perPallet: string;
  returnsPct: string;
};

function toDraft(s: Settings): Draft {
  const strs = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
  return {
    lead: strs(s.lead_times),
    cycle: strs(s.order_cycle_days),
    safetyImport: String(s.safety_days.import),
    safetyDomestic: String(s.safety_days.domestic),
    rate: s.harbor_rate_per_pallet === null ? "" : String(s.harbor_rate_per_pallet),
    perPallet: String(s.cases_per_pallet),
    returnsPct: String(s.high_returns_pct),
  };
}

const whole = (v: string, min: number, max: number) => /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;
const rateOk = (v: string) => v.trim() === "" || (/^\d+(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= 100_000);
const pctOk = (v: string) => /^\d+(\.\d)?$/.test(v.trim()) && Number(v) <= 100;

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const { act, busy } = useScreen();
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    api<SettingsResponse>("GET", "/api/settings", undefined, ctl.signal)
      .then((r) => {
        setData(r);
        setDraft(toDraft(r.settings));
      })
      .catch((e: Error) => !isAbort(e) && setError(e.message));
    return () => ctl.abort();
  }, []);

  const saved = data ? toDraft(data.settings) : null;
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const invalid =
    !!draft &&
    (Object.values(draft.lead).some((v) => !whole(v, 1, 365)) ||
      Object.values(draft.cycle).some((v) => !whole(v, 1, 365)) ||
      !whole(draft.safetyImport, 0, 120) ||
      !whole(draft.safetyDomestic, 0, 120) ||
      !rateOk(draft.rate) ||
      !whole(draft.perPallet, 1, 1000) ||
      !pctOk(draft.returnsPct));

  function close() {
    if (dirty && !window.confirm("Throw away your unsaved changes?")) return;
    onClose();
  }

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!draft || !saved || !dirty || invalid || busy) return;
    const changed = (a: Record<string, string>, b: Record<string, string>) =>
      Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== b[k]).map(([k, v]) => [k, Number(v)]));
    const update: Record<string, unknown> = {};
    const lead = changed(draft.lead, saved.lead);
    const cycle = changed(draft.cycle, saved.cycle);
    if (Object.keys(lead).length) update.lead_times = lead;
    if (Object.keys(cycle).length) update.order_cycle_days = cycle;
    if (draft.safetyImport !== saved.safetyImport || draft.safetyDomestic !== saved.safetyDomestic) {
      update.safety_days = { import: Number(draft.safetyImport), domestic: Number(draft.safetyDomestic) };
    }
    if (draft.rate !== saved.rate) update.harbor_rate_per_pallet = draft.rate.trim() === "" ? null : Number(draft.rate);
    if (draft.perPallet !== saved.perPallet) update.cases_per_pallet = Number(draft.perPallet);
    if (draft.returnsPct !== saved.returnsPct) update.high_returns_pct = Number(draft.returnsPct);
    if (await act(() => api("PUT", "/api/settings", update), "Saved. The dates and amounts on this page are updated.")) onClose();
  }

  const set = (patch: Partial<Draft>) => draft && setDraft({ ...draft, ...patch });
  const state = (v: string, was: string | undefined, ok: boolean) => (!ok ? "invalid" : v !== was ? "edited" : "normal");

  const footer = (
    <footer className="flex flex-wrap items-center gap-2 border-t border-line bg-white px-6 py-3.5">
      <span className={`flex-[1_1_160px] text-[14px] font-medium ${invalid ? "text-red" : dirty ? "text-amber" : "text-muted"}`}>
        {invalid ? "Fix the boxes marked in red" : dirty ? "You have unsaved changes" : "No changes yet"}
      </span>
      <Button onClick={close}>Cancel</Button>
      <Button type="submit" form="settings-form" variant="primary" disabled={!dirty || invalid || busy}>
        {busy ? "Saving…" : "Save changes"}
      </Button>
    </footer>
  );

  return (
    <Drawer label="Settings" onClose={close} footer={footer}>
      <div className="flex items-center gap-3">
        <h2 className="flex-1 text-[20px] font-bold">Settings</h2>
        <CloseButton onClick={close} />
      </div>
      {!data || !draft || !saved ? (
        <p className="text-muted">{error ? `Couldn’t load settings: ${error}` : "Loading…"}</p>
      ) : (
        <form id="settings-form" onSubmit={save} className="flex flex-col gap-5">
          <section>
            <h3 className="mb-1 text-[16px] font-semibold">How long each supplier takes, and how often you order</h3>
            <p className="mb-2 text-[14px] text-muted">
              Delivery time is from the day you order to the day it’s in your building. These replace the numbers in BlueTide. “Order every” is the usual gap between
              orders; suggested amounts cover it.
            </p>
            <div className="rounded-lg border border-line">
              {data.suppliers.map((s, i) => (
                <div key={s.code} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 ${i ? "border-t border-line-soft" : ""}`}>
                  <div className="flex-[1_1_200px]">
                    <div className="text-[15px] font-semibold">{s.name}</div>
                    <div className="text-[13px] text-muted">BlueTide says {s.bluetideLeadTime ? `“${s.bluetideLeadTime}”` : "nothing"}</div>
                  </div>
                  <label className="flex items-center gap-1.5 text-[14px]">
                    <span className="sr-only">{s.name} delivery time in days</span>
                    <span className="text-muted">Takes</span>
                    <input
                      value={draft.lead[s.code] ?? ""}
                      onChange={(e) => set({ lead: { ...draft.lead, [s.code]: e.target.value } })}
                      inputMode="numeric"
                      className={`${inputClass(state(draft.lead[s.code], saved.lead[s.code], whole(draft.lead[s.code] ?? "", 1, 365)))} min-h-10! w-16! text-right`}
                    />
                    days
                  </label>
                  <label className="flex items-center gap-1.5 text-[14px]">
                    <span className="sr-only">{s.name}: order every how many days</span>
                    <span className="text-muted">Order every</span>
                    <input
                      value={draft.cycle[s.code] ?? ""}
                      onChange={(e) => set({ cycle: { ...draft.cycle, [s.code]: e.target.value } })}
                      inputMode="numeric"
                      className={`${inputClass(state(draft.cycle[s.code], saved.cycle[s.code], whole(draft.cycle[s.code] ?? "", 1, 365)))} min-h-10! w-16! text-right`}
                    />
                    days
                  </label>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-[16px] font-semibold">Harbor Cold Storage rent</h3>
            <div className="flex flex-wrap gap-3">
              <label className="text-[14px] font-medium">
                $ per pallet, per month
                <input
                  value={draft.rate}
                  onChange={(e) => set({ rate: e.target.value })}
                  inputMode="decimal"
                  placeholder="not set yet"
                  className={`${inputClass(state(draft.rate, saved.rate, rateOk(draft.rate)))} mt-1 w-40!`}
                />
              </label>
              <label className="text-[14px] font-medium">
                Cases on one pallet
                <input
                  value={draft.perPallet}
                  onChange={(e) => set({ perPallet: e.target.value })}
                  inputMode="numeric"
                  className={`${inputClass(state(draft.perPallet, saved.perPallet, whole(draft.perPallet, 1, 1000)))} mt-1 w-[140px]!`}
                />
              </label>
            </div>
          </section>

          <section>
            <h3 className="mb-1 text-[16px] font-semibold">Extra stock to keep, in case a shipment is late</h3>
            <p className="mb-2 text-[14px] text-muted">How many days of extra sales to keep on hand.</p>
            <div className="flex flex-wrap gap-3">
              <label className="text-[14px] font-medium">
                {overseasLabel(data.suppliers)}
                <input
                  value={draft.safetyImport}
                  onChange={(e) => set({ safetyImport: e.target.value })}
                  inputMode="numeric"
                  className={`${inputClass(state(draft.safetyImport, saved.safetyImport, whole(draft.safetyImport, 0, 120)))} mt-1 w-[140px]!`}
                />
              </label>
              <label className="text-[14px] font-medium">
                Everyone else
                <input
                  value={draft.safetyDomestic}
                  onChange={(e) => set({ safetyDomestic: e.target.value })}
                  inputMode="numeric"
                  className={`${inputClass(state(draft.safetyDomestic, saved.safetyDomestic, whole(draft.safetyDomestic, 0, 120)))} mt-1 w-[140px]!`}
                />
              </label>
            </div>
          </section>

          <section>
            <h3 className="mb-1 text-[16px] font-semibold">High returns</h3>
            <p className="mb-2 text-[14px] text-muted">An item is flagged “High returns” when more than this share of what was sold came back.</p>
            <Label text="Percent of sales returned" className="w-[200px]">
              <input
                value={draft.returnsPct}
                onChange={(e) => set({ returnsPct: e.target.value })}
                inputMode="decimal"
                className={`${inputClass(state(draft.returnsPct, saved.returnsPct, pctOk(draft.returnsPct)))} w-[140px]!`}
              />
            </Label>
          </section>
        </form>
      )}
    </Drawer>
  );
}

/** "Overseas (Vietnam, Chile)", from the suppliers marked as overseas. */
function overseasLabel(suppliers: SettingsResponse["suppliers"]): string {
  const places = [...new Set(suppliers.filter((s) => s.overseas && s.place).map((s) => s.place!))];
  return places.length ? `Overseas (${places.join(", ")})` : "Overseas";
}
