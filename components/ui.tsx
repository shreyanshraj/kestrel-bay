"use client";

// Small shared pieces: status badges, buttons, the slide-in panel and the dialog.

import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { Tone } from "@/lib/views/format";

export const TONES: Record<Tone, { bg: string; fg: string; dot: string; border: string }> = {
  red: { bg: "#FDE7E4", fg: "#9A1C0E", dot: "#C4320A", border: "#F1C4BC" },
  amber: { bg: "#FFF1D6", fg: "#7A4A00", dot: "#C77700", border: "#EBD3A6" },
  green: { bg: "#E4F0EC", fg: "#1E5A4E", dot: "#2E7D6B", border: "#BFDAD2" },
  blue: { bg: "#E8ECF5", fg: "#2D3E73", dot: "#4058A8", border: "#C9D1E6" },
  purple: { bg: "#ECE9F7", fg: "#4A3F8C", dot: "#4A3F8C", border: "#DCD7EE" },
  grey: { bg: "#EEF0EC", fg: "#3E4845", dot: "#8A938F", border: "#E1E4DF" },
};

export function Badge({ tone, label, dot = true, small = false }: { tone: Tone; label: string; dot?: boolean; small?: boolean }) {
  const t = TONES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${small ? "px-2.5 py-1 text-[12px]" : "px-[11px] py-[5px] text-[13px]"}`}
      style={{ background: t.bg, color: t.fg }}
    >
      {dot && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: t.dot }} />}
      {label}
    </span>
  );
}

type Variant = "primary" | "secondary" | "outline" | "link" | "danger-link";

const VARIANTS: Record<Variant, string> = {
  primary: "min-h-11 px-4 rounded-lg bg-teal text-white font-semibold hover:bg-teal-dark disabled:bg-[#9AAAA7] disabled:cursor-not-allowed",
  secondary: "min-h-11 px-4 rounded-lg border border-field bg-white text-ink font-medium hover:bg-panel disabled:text-muted disabled:cursor-not-allowed",
  outline: "min-h-11 px-3.5 rounded-lg border border-teal bg-white text-teal font-semibold text-[14px] hover:bg-teal-soft",
  link: "p-0 text-teal underline underline-offset-2 hover:text-teal-dark",
  "danger-link": "min-h-8 px-1 text-red text-[13px] underline hover:text-[#6E1409]",
};

export function Button({ variant = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" {...props} className={`cursor-pointer ${VARIANTS[variant]} ${className}`} />;
}

const inputBase = "block w-full min-h-11 rounded-lg border bg-white px-2.5 text-[15px] text-ink outline-none focus:ring-2 focus:ring-teal/20";

export function inputClass(state: "normal" | "edited" | "invalid" = "normal"): string {
  return `${inputBase} ${state === "invalid" ? "border-red" : state === "edited" ? "border-amber-edit" : "border-field focus:border-teal"}`;
}

export function Label({ text, children, className = "" }: { text: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block text-[14px] font-medium ${className}`}>
      {text}
      <div className="mt-1">{children}</div>
    </label>
  );
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function CloseButton({ onClick, label = "Close" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-field bg-white text-ink hover:bg-panel"
    >
      <CloseIcon />
    </button>
  );
}

/** Close on Escape, and keep the page behind from scrolling. */
function useOverlay(onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);
}

/** Slides in from the right; full width on a phone. */
export function Drawer({ label, onClose, children, footer }: { label: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useOverlay(onClose);
  return (
    <div className="fixed inset-0 z-20 flex justify-end">
      <button type="button" aria-label={`Close ${label}`} onClick={onClose} className="absolute inset-0 cursor-pointer bg-[rgba(23,32,29,0.35)]" />
      <aside role="dialog" aria-modal="true" aria-label={label} className="relative flex h-full w-full max-w-[640px] flex-col bg-white shadow-[-8px_0_24px_rgba(0,0,0,0.12)]">
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5 sm:p-6">{children}</div>
        {footer}
      </aside>
    </div>
  );
}

export function Dialog({ label, onClose, children, width = 440 }: { label: string; onClose: () => void; children: ReactNode; width?: number }) {
  useOverlay(onClose);
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4">
      <button type="button" aria-label="Cancel" onClick={onClose} className="absolute inset-0 cursor-pointer bg-[rgba(23,32,29,0.45)]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative flex max-h-[92vh] w-full flex-col gap-3.5 overflow-y-auto rounded-xl bg-white p-6 shadow-[0_12px_32px_rgba(0,0,0,0.2)]"
        style={{ maxWidth: width }}
      >
        {children}
      </div>
    </div>
  );
}

export function NoteIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mt-[3px] shrink-0">
      <path d="M4 4h16v12H8l-4 4z" />
    </svg>
  );
}

/** One of the four numbers on a row or in the panel. */
export function StatCell({ label, value, sub, valueColor, showLabel }: { label: string; value: string; sub: string; valueColor?: string; showLabel?: "mobile" | "always" }) {
  return (
    <div>
      {showLabel && <div className={`text-[13px] text-muted ${showLabel === "mobile" ? "lg:hidden" : ""}`}>{label}</div>}
      <div className="num font-semibold" style={valueColor ? { color: valueColor } : undefined}>
        {value}
      </div>
      {sub && <div className="text-[13px] text-muted">{sub}</div>}
    </div>
  );
}
