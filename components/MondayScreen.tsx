"use client";

// The Monday screen. The server sends the whole dashboard; this keeps the on-screen state
// (tab, search, open panel) and refreshes the data after every change Dana makes.

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { COMPANY } from "@/lib/company";
import type { Dashboard } from "@/lib/views/dashboard";
import type { NeedRow } from "@/lib/views/rows";
import { AccuracyTab } from "./AccuracyTab";
import { ChangesCard } from "./ChangesCard";
import { HandledModal } from "./HandledModal";
import { HarborTab } from "./HarborTab";
import { ItemPanel } from "./ItemPanel";
import { LateTab } from "./LateTab";
import { NeedList } from "./NeedList";
import { NotCountedCard } from "./NotCountedCard";
import { OrderSheetTab } from "./OrderSheetTab";
import { PromiseCheck } from "./Panels";
import { ScreenContext, type PanelMode, type Screen } from "./screen";
import { SettingsPanel } from "./SettingsPanel";
import { StuckList } from "./StuckList";
import { TONES } from "./ui";

type Tab = "need" | "stuck" | "late" | "sheet" | "harbor" | "accuracy";
type Toast = { text: string; error?: boolean; undo?: () => Promise<unknown> };
type Outcome<T> = { ok: true; value: T } | { ok: false; error?: Error };

export function MondayScreen({ data: d }: { data: Dashboard }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [tab, setTab] = useState<Tab>("need");
  const [query, setQuery] = useState("");
  const [supplier, setSupplier] = useState("all");
  const [showCovered, setShowCovered] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [panel, setPanel] = useState<{ code: string; mode: PanelMode } | null>(null);
  const [handling, setHandling] = useState<NeedRow | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [version, setVersion] = useState(0);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const showToast = useCallback((t: Toast | null) => {
    clearTimeout(toastTimer.current);
    setToast(t);
    if (t) toastTimer.current = setTimeout(() => setToast(null), t.undo ? 8000 : 4500);
  }, []);

  const refresh = useCallback(() => {
    startTransition(() => router.refresh());
    setVersion((v) => v + 1);
  }, [router]);

  /** Runs one change at a time, so a double-click can't send it twice. Returns { ok: false } with no error when skipped. */
  const once = useCallback(async <T,>(run: () => Promise<T>): Promise<Outcome<T>> => {
    if (inFlight.current) return { ok: false };
    inFlight.current = true;
    setBusy(true);
    try {
      return { ok: true, value: await run() };
    } catch (e) {
      return { ok: false, error: e as Error };
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  const act = useCallback<Screen["act"]>(
    async (run, done, undo) => {
      const r = await once(run);
      if (!r.ok) {
        if (r.error) showToast({ text: `That didn’t save. ${r.error.message}`, error: true });
        return false;
      }
      refresh();
      if (done) {
        showToast({
          text: done,
          undo: undo
            ? async () => {
                const u = await once(() => undo(r.value));
                if (u.ok) showToast({ text: "Undone." });
                else if (u.error) showToast({ text: `Couldn’t undo: ${u.error.message}`, error: true });
                refresh();
              }
            : undefined,
        });
      }
      return true;
    },
    [once, refresh, showToast],
  );

  const rowsByCode = useMemo(() => new Map(d.needToOrder.map((r) => [r.code, r])), [d.needToOrder]);
  const screen = useMemo<Screen>(
    () => ({
      asOf: d.asOf,
      openItem: (code, mode = "order") => setPanel({ code, mode }),
      openHandled: (row) => setHandling(row),
      needRow: (code) => rowsByCode.get(code),
      act,
      busy,
      version,
    }),
    [d.asOf, rowsByCode, act, busy, version],
  );

  // ---------- Filters ----------
  const q = query.trim().toLowerCase();
  const match = (r: { code: string; name: string; supplier: { code: string } }) =>
    (supplier === "all" || r.supplier.code === supplier) && (!q || `${r.code} ${r.name}`.toLowerCase().includes(q));
  const filtered = q !== "" || supplier !== "all";
  const coveredCount = d.needToOrder.filter((r) => r.status === "ok" && !r.snoozedUntil).length;
  const hiddenCount = d.needToOrder.filter((r) => r.snoozedUntil).length;
  const defaultCount = d.needToOrder.filter((r) => r.shownByDefault).length;
  const needRows = d.needToOrder.filter(
    (r) => match(r) && (r.shownByDefault || (showCovered && r.status === "ok" && !r.snoozedUntil) || (showHidden && r.snoozedUntil)),
  );
  const stuckRows = d.stuck.filter(match);

  function seeStuck(code: string) {
    setTab("stuck");
    setQuery("");
    setSupplier("all");
    setHighlight(code);
    requestAnimationFrame(() => document.getElementById(`stuck-${code}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }
  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setHighlight(null), 2500);
    return () => clearTimeout(t);
  }, [highlight]);

  const k = d.kpis;
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "need", label: "Need to order", count: defaultCount },
    { key: "stuck", label: "Old or slow-moving stock", count: d.stuck.length },
    { key: "late", label: "Late shipments", count: d.late.reduce((n, g) => n + g.open, 0) },
    { key: "sheet", label: "Order sheet", count: d.orderSheet.reduce((n, g) => n + g.lines.filter((l) => !l.ordered).length, 0) },
    { key: "harbor", label: "Move from Harbor", count: d.harbor.rows.length },
    { key: "accuracy", label: "How accurate is this?" },
  ];
  const filterable = tab === "need" || tab === "stuck";
  const goTab = (t: Tab) => {
    setTab(t);
    document.getElementById("lists")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  // The usual tab-list keys: arrows move to the next or previous tab, Home and End to the ends.
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const to = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 } as Record<string, number>)[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length].key;
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  return (
    <ScreenContext.Provider value={screen}>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3.5 sm:px-6">
          <div className="flex-[1_1_320px]">
            <div className="mb-0.5 flex items-center gap-1.5 text-[13px] font-semibold text-teal">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M16 3v4M8 3v4M3 10h18" />
              </svg>
              <time dateTime={d.asOf}>{d.asOfLabel}</time>
            </div>
            <h1 className="text-[20px] font-bold tracking-[-0.01em]">Good morning, {COMPANY.buyer.firstName}</h1>
            <p className="text-[14px] text-muted">
              Here’s what needs your attention this week.{d.snapshotLabel ? ` ${d.snapshotLabel}.` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-field bg-white px-4 text-[14px] font-medium hover:bg-panel"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
            Settings
          </button>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1280px] flex-col gap-4 px-4 pt-5 pb-12 sm:px-6">
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          <Kpi onClick={() => goTab("need")} border={TONES.red.border} title="Order today" titleColor={TONES.red.fg} dot={TONES.red.dot}
            value={`${k.orderToday} ${k.orderToday === 1 ? "item" : "items"}`} sub="will run too low unless you order today" />
          <Kpi onClick={() => goTab("need")} border={TONES.amber.border} title="Order in the next 2 weeks" titleColor={TONES.amber.fg} dot={TONES.amber.dot}
            value={`${k.orderSoon} ${k.orderSoon === 1 ? "item" : "items"}`} sub="not urgent yet, but coming up" />
          <Kpi onClick={() => goTab("stuck")} border={TONES.purple.border} title="Old or slow-moving stock" titleColor={TONES.purple.fg}
            value={k.stuckValue.label} sub={`what you paid for it, across ${k.stuckValue.items} ${k.stuckValue.items === 1 ? "item" : "items"}`} />
          <Kpi onClick={() => goTab("harbor")} border="var(--color-line)" title="Stored at Harbor" titleColor="var(--color-slate)" value={k.harbor.label}
            sub={k.harbor.rent === null ? `${k.harbor.sub}; add the rent in Settings` : k.harbor.sub} />
        </div>

        <section id="lists" className="scroll-mt-4 overflow-hidden rounded-[10px] border border-line bg-white">
          {/* Phone: one dropdown instead of a row of tabs that scrolls sideways. */}
          <div className="border-b border-line px-4 py-3 sm:hidden">
            <label className="relative block">
              <span className="sr-only">Show section</span>
              <select
                value={tab}
                onChange={(e) => setTab(e.target.value as Tab)}
                className="min-h-11 w-full cursor-pointer appearance-none truncate rounded-lg border border-teal bg-white pr-10 pl-3.5 text-[15px] font-semibold text-teal"
              >
                {tabs.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                    {t.count !== undefined ? ` (${t.count})` : ""}
                  </option>
                ))}
              </select>
              <svg
                aria-hidden
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-teal"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </label>
          </div>
          <div role="tablist" aria-label="Sections" className="hidden gap-1 overflow-x-auto border-b border-line px-3 pt-2 [scrollbar-width:none] sm:flex lg:flex-wrap [&::-webkit-scrollbar]:hidden">
            {tabs.map((t, i) => (
              <button
                key={t.key}
                id={`tab-${t.key}`}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                aria-controls="tab-panel"
                tabIndex={tab === t.key ? 0 : -1}
                onClick={() => setTab(t.key)}
                onKeyDown={(e) => onTabKey(e, i)}
                className={`min-h-12 shrink-0 cursor-pointer border-b-[3px] px-3.5 text-[15px] font-semibold whitespace-nowrap ${tab === t.key ? "border-teal text-teal" : "border-transparent text-muted hover:text-ink"}`}
              >
                {t.label}
                {t.count !== undefined && <span className="num font-medium text-muted"> ({t.count})</span>}
              </button>
            ))}
          </div>

          {filterable && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-line-soft px-4 py-3">
              <label className="flex min-h-[42px] flex-[0_1_260px] items-center gap-2 rounded-lg border border-field px-3 text-muted focus-within:border-teal">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <span className="sr-only">Find an item</span>
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an item" className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none" />
              </label>
              {/* Phone: "All suppliers" plus a dropdown for one supplier, so nothing scrolls sideways. */}
              <div className="flex w-full gap-1.5 sm:hidden">
                <button
                  type="button"
                  aria-pressed={supplier === "all"}
                  onClick={() => setSupplier("all")}
                  className={`min-h-[38px] shrink-0 cursor-pointer rounded-full border px-3.5 text-[14px] font-medium whitespace-nowrap ${supplier === "all" ? "border-teal bg-teal text-white" : "border-field bg-white"}`}
                >
                  All suppliers
                </button>
                <label className="relative min-w-0 flex-1">
                  <span className="sr-only">Show one supplier</span>
                  <select
                    value={supplier === "all" ? "" : supplier}
                    onChange={(e) => setSupplier(e.target.value || "all")}
                    className={`min-h-[38px] w-full cursor-pointer appearance-none truncate rounded-full border pr-9 pl-3.5 text-[14px] font-medium ${supplier !== "all" ? "border-teal bg-teal text-white" : "border-field bg-white text-ink"}`}
                  >
                    <option value="">One supplier…</option>
                    {d.suppliers.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <svg
                    aria-hidden
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 ${supplier !== "all" ? "text-white" : "text-ink"}`}
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </label>
              </div>
              <div className="hidden flex-wrap gap-1.5 sm:flex">
                {[{ code: "all", name: "All suppliers" }, ...d.suppliers].map((s) => {
                  const on = supplier === s.code;
                  return (
                    <button
                      key={s.code}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSupplier(s.code)}
                      className={`min-h-[38px] shrink-0 cursor-pointer rounded-full border px-3.5 text-[14px] font-medium whitespace-nowrap ${on ? "border-teal bg-teal text-white" : "border-field bg-white hover:bg-panel"}`}
                    >
                      {s.name}
                    </button>
                  );
                })}
              </div>
              {tab === "need" && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-ink-2 lg:ml-auto">
                  <label className="flex min-h-9 cursor-pointer items-center gap-1.5">
                    <input type="checkbox" checked={showCovered} onChange={() => setShowCovered(!showCovered)} className="h-[18px] w-[18px] accent-teal" />
                    Also show items you’re covered on ({coveredCount})
                  </label>
                  <label className="flex min-h-9 cursor-pointer items-center gap-1.5">
                    <input type="checkbox" checked={showHidden} onChange={() => setShowHidden(!showHidden)} className="h-[18px] w-[18px] accent-teal" />
                    Show hidden items ({hiddenCount})
                  </label>
                </div>
              )}
            </div>
          )}

          <div role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`}>
            {tab === "need" && <NeedList rows={needRows} filtered={filtered} onSeeStuck={seeStuck} />}
            {tab === "stuck" && <StuckList rows={stuckRows} filtered={filtered} highlight={highlight} />}
            {tab === "late" && <LateTab groups={d.late} />}
            {tab === "sheet" && <OrderSheetTab groups={d.orderSheet} />}
            {tab === "harbor" && <HarborTab view={d.harbor} onSeeStuck={() => goTab("stuck")} />}
            {tab === "accuracy" && <AccuracyTab view={d.accuracy} />}
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[10px] border border-line bg-white px-4 py-2.5 text-[14px] text-ink-2">
          <span className="font-semibold text-ink">How to read this:</span>
          <Legend dot={TONES.red.dot} text="Red: order today, or it runs out before an order could arrive" />
          <Legend dot={TONES.amber.dot} text="Amber: order in the next 2 weeks" />
          <Legend dot={TONES.green.dot} text="Green: you’re covered" />
          <Legend dot={TONES.purple.dot} text="Purple: sell the old stock first" />
          <span>Click any item name to see why.</span>
        </div>

        <ChangesCard view={d.changes} onSeeLate={() => goTab("late")} />

        <NotCountedCard data={d.notCounted} />

        <PromiseCheck d={d} />

        <p className="text-[13px] text-muted">
          “Available for new orders” is what’s in New Bedford, Providence and Harbor, minus what customers have already ordered. It doesn’t count stock on quality hold, damaged,
          expired, with less than 6 months left, or old ZZ items.
        </p>
      </main>

      {panel && (
        <ItemPanel key={panel.code} code={panel.code} mode={panel.mode} onMode={(mode) => setPanel({ ...panel, mode })} onClose={() => setPanel(null)} />
      )}
      {handling && <HandledModal row={handling} onClose={() => setHandling(null)} />}
      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-40 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-[10px] py-2.5 pr-3 pl-4 text-[14px] text-white shadow-[0_8px_24px_rgba(0,0,0,0.25)]"
          style={{ background: toast.error ? "var(--color-red-dark)" : "var(--color-ink)" }}
        >
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={toast.undo} disabled={busy} className="min-h-8 cursor-pointer font-semibold text-teal-light disabled:opacity-60">
              Undo
            </button>
          )}
          <button type="button" onClick={() => showToast(null)} className="min-h-8 cursor-pointer font-semibold text-teal-light">
            OK
          </button>
        </div>
      )}
    </ScreenContext.Provider>
  );
}

function Kpi({ onClick, border, title, titleColor, dot, value, sub }: { onClick: () => void; border: string; title: string; titleColor: string; dot?: string; value: string; sub: string }) {
  return (
    <button type="button" onClick={onClick} className="cursor-pointer rounded-[10px] border bg-white p-3 text-left sm:p-4 hover:shadow-[0_2px_8px_rgba(0,0,0,0.06)]" style={{ borderColor: border }}>
      <div className="flex items-center gap-2 text-[13px] font-semibold sm:text-[14px]" style={{ color: titleColor }}>
        {dot && <span aria-hidden className="h-[9px] w-[9px] rounded-full" style={{ background: dot }} />}
        {title}
      </div>
      <div className="num mt-0.5 text-[22px] font-bold sm:text-[32px]">{value}</div>
      <div className="text-[13px] text-muted">{sub}</div>
    </button>
  );
}

function Legend({ dot, text }: { dot: string; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className="h-[9px] w-[9px] rounded-full" style={{ background: dot }} />
      {text}
    </span>
  );
}
