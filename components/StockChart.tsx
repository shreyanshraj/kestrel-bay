"use client";

// "How much you'll have, week by week": stock line, the least you want to keep, when a new
// order would land, orders already coming, Holidays/Lent bands, and "if the hold passes".

import { diffDays, fmtShort } from "@/lib/dates";
import type { Chart } from "@/lib/views/item";

const W = 600;
const TOP = 18;
const BOT = 170;

/** 1, 2 or 5 times a power of ten, at or above n. */
function niceCeil(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  return ([1, 2, 5, 10].find((m) => m * p >= n) ?? 10) * p;
}

export function StockChart({
  chart,
  asOf,
  label,
  orderLabel,
  altLabel,
}: {
  chart: Chart;
  asOf: string;
  label: string;
  orderLabel: string;
  altLabel: string;
}) {
  const pts = chart.points;
  const days = Math.max(1, diffDays(asOf, pts[pts.length - 1].date));
  const xDate = (d: string) => Math.round((diffDays(asOf, d) / days) * W);
  const values = pts.flatMap((p) => [p.stock, p.safety, p.ifHoldPasses ?? 0]);
  const max = niceCeil(Math.max(...values) * 1.05);
  const y = (v: number) => Math.round(BOT - (Math.max(0, v) / max) * (BOT - TOP));
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${xDate(pts[i].date)} ${y(v)}`).join(" ");
  const line = path(pts.map((p) => p.stock));
  const hasAlt = pts.some((p) => p.ifHoldPasses !== null);
  const year = Number(asOf.slice(0, 4));
  const ticks = pts.filter((_, i) => i % 4 === 0);
  const orderX = xDate(chart.orderArrives);
  const existing = chart.existingOrders.filter((o) => o.date > asOf);

  return (
    <div>
      <svg viewBox={`0 0 ${W} 196`} className="block h-auto w-full overflow-visible" role="img" aria-label={label}>
        {chart.seasons.map((s) => {
          const x1 = Math.max(0, xDate(s.start));
          const x2 = Math.min(W, xDate(s.end));
          if (x2 <= x1) return null;
          const holidays = s.name === "Holidays";
          return (
            <g key={s.start}>
              <rect x={x1} y={0} width={x2 - x1} height={BOT} fill={holidays ? "var(--color-band-holidays)" : "var(--color-band-lent)"} />
              <text x={x1 + 4} y={12} fontSize={11} fill={holidays ? "var(--color-amber)" : "var(--color-blue)"}>
                {s.name}
              </text>
            </g>
          );
        })}
        {[max / 2, max].map((v) => (
          <g key={v}>
            <line x1={0} x2={W} y1={y(v)} y2={y(v)} stroke="var(--color-line-soft)" />
            <text x={W - 2} y={y(v) - 3} fontSize={10} fill="var(--color-grey-dot)" textAnchor="end">
              {v.toLocaleString("en-US")}
            </text>
          </g>
        ))}
        <path d={path(pts.map((p) => p.safety))} fill="none" stroke="var(--color-amber-dot)" strokeWidth={1.5} strokeDasharray="5 4" />
        <path d={`${line} L${xDate(pts[pts.length - 1].date)} ${BOT} L0 ${BOT} Z`} fill="var(--color-teal)" fillOpacity={0.08} />
        {hasAlt && <path d={path(pts.map((p) => p.ifHoldPasses ?? 0))} fill="none" stroke="var(--color-blue-dot)" strokeWidth={2} strokeDasharray="6 4" />}
        <path d={line} fill="none" stroke="var(--color-teal)" strokeWidth={3} strokeLinejoin="round" />
        {existing.map((o, i) => {
          const x = xDate(o.date);
          return (
            <g key={o.date}>
              <line x1={x} x2={x} y1={0} y2={BOT} stroke="var(--color-ink)" strokeWidth={1.5} strokeDasharray="2 3" />
              {i === 0 && (
                <text x={x > 480 ? x - 4 : x + 4} y={44} fontSize={11} fill="var(--color-ink)" textAnchor={x > 480 ? "end" : "start"}>
                  already ordered
                </text>
              )}
            </g>
          );
        })}
        {orderX >= 0 && orderX <= W && (
          <g>
            <line x1={orderX} x2={orderX} y1={0} y2={BOT} stroke="var(--color-red)" strokeWidth={2} />
            <text x={orderX > 420 ? orderX - 4 : orderX + 4} y={28} fontSize={11} fill="var(--color-red)" textAnchor={orderX > 420 ? "end" : "start"}>
              {orderLabel}
            </text>
          </g>
        )}
        <line x1={0} x2={W} y1={BOT} y2={BOT} stroke="var(--color-field)" />
        {ticks.map((p, i) => (
          <text key={p.date} x={xDate(p.date)} y={188} fontSize={11} fill="var(--color-muted)" textAnchor={i === 0 ? "start" : "middle"}>
            {fmtShort(p.date, year)}
          </text>
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-[18px] gap-y-1.5 text-[13px] text-ink-2">
        <span className="flex items-center gap-1.5">
          <span className="h-[3px] w-[18px] bg-teal" />
          Your stock
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-[18px] border-t-2 border-dashed border-amber-edit" />
          The least you want to keep
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3.5 w-0.5 bg-red" />
          When a new order would arrive
        </span>
        {existing.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="h-3.5 border-l-[1.5px] border-dotted border-ink" />
            Already ordered
          </span>
        )}
        {hasAlt && (
          <span className="flex items-center gap-1.5">
            <span className="w-[18px] border-t-2 border-dashed border-blue-dot" />
            {altLabel}
          </span>
        )}
      </div>
    </div>
  );
}
