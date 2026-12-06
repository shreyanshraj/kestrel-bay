"use client";

// Small shared pieces: status badges, buttons, the slide-in panel and the dialog.

import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type RefObject } from "react";
import type { Tone } from "@/lib/views/format";

/** Every tone is a set of theme colours (app/globals.css), so the screen has one palette. */
export const TONES: Record<Tone, { bg: string; fg: string; dot: string; border: string }> = {
  red: { bg: "var(--color-red-soft)", fg: "var(--color-red)", dot: "var(--color-red-dot)", border: "var(--color-red-border)" },
  amber: { bg: "var(--color-amber-soft)", fg: "var(--color-amber)", dot: "var(--color-amber-dot)", border: "var(--color-amber-border)" },
  green: { bg: "var(--color-green-soft)", fg: "var(--color-green)", dot: "var(--color-green-dot)", border: "var(--color-green-border)" },
  blue: { bg: "var(--color-blue-soft)", fg: "var(--color-blue)", dot: "var(--color-blue-dot)", border: "var(--color-blue-border)" },
  purple: { bg: "var(--color-purple-soft)", fg: "var(--color-purple)", dot: "var(--color-purple-dot)", border: "var(--color-purple-border)" },
  grey: { bg: "var(--color-grey-soft)", fg: "var(--color-ink-2)", dot: "var(--color-grey-dot)", border: "var(--color-line)" },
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
  primary: "min-h-11 px-4 rounded-lg bg-teal text-white font-semibold hover:bg-teal-dark disabled:bg-teal-disabled disabled:cursor-not-allowed",
  secondary: "min-h-11 px-4 rounded-lg border border-field bg-white text-ink font-medium hover:bg-panel disabled:text-muted disabled:cursor-not-allowed",
  outline: "min-h-11 px-3.5 rounded-lg border border-teal bg-white text-teal font-semibold text-[14px] hover:bg-teal-soft disabled:opacity-60 disabled:cursor-not-allowed",
  link: "p-0 text-teal underline underline-offset-2 hover:text-teal-dark disabled:opacity-60 disabled:cursor-not-allowed",
  "danger-link": "min-h-8 px-1 text-red text-[13px] underline hover:text-red-dark disabled:opacity-60 disabled:cursor-not-allowed",
};

export function Button({ variant = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" {...props} className={`cursor-pointer ${VARIANTS[variant]} ${className}`} />;
}

/** The underlined teal style for an item name that opens its panel. */
export const ITEM_LINK = "cursor-pointer text-left font-semibold text-teal underline decoration-link-underline underline-offset-[3px] hover:text-teal-dark";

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

// ---------- Overlays: a stack, so Escape and focus only ever belong to the top one ----------

const stack: symbol[] = [];
let savedOverflow = "";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * While open: Escape closes only the top overlay, Tab stays inside it, the page behind doesn't
 * scroll (restored when the last overlay closes), and focus goes back where it was on close.
 */
function useOverlay(onClose: () => void, box: RefObject<HTMLElement | null>) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const id = Symbol("overlay");
    const returnTo = document.activeElement as HTMLElement | null;
    if (stack.length === 0) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    stack.push(id);
    // Keep a field the overlay focused itself (autoFocus); otherwise focus the overlay.
    if (box.current && !box.current.contains(document.activeElement)) box.current.focus();

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = box.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const i = stack.indexOf(id);
      if (i !== -1) stack.splice(i, 1);
      if (stack.length === 0) document.body.style.overflow = savedOverflow;
      if (returnTo && document.contains(returnTo)) returnTo.focus();
    };
  }, [box]);
}

/** Slides in from the right; full width on a phone. */
export function Drawer({ label, onClose, children, footer }: { label: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useOverlay(onClose, box);
  return (
    <div className="fixed inset-0 z-20 flex justify-end">
      <button type="button" tabIndex={-1} aria-label={`Close ${label}`} onClick={onClose} className="absolute inset-0 cursor-pointer bg-[rgba(23,32,29,0.35)]" />
      <aside
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative flex h-full w-full max-w-[640px] flex-col bg-white shadow-[-8px_0_24px_rgba(0,0,0,0.12)] outline-none"
      >
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5 sm:p-6">{children}</div>
        {footer}
      </aside>
    </div>
  );
}

export function Dialog({ label, onClose, children, width = 440 }: { label: string; onClose: () => void; children: ReactNode; width?: number }) {
  const box = useRef<HTMLDivElement>(null);
  useOverlay(onClose, box);
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4">
      <button type="button" tabIndex={-1} aria-label="Cancel" onClick={onClose} className="absolute inset-0 cursor-pointer bg-[rgba(23,32,29,0.45)]" />
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative flex max-h-[92vh] w-full flex-col gap-3.5 overflow-y-auto rounded-xl bg-white p-6 shadow-[0_12px_32px_rgba(0,0,0,0.2)] outline-none"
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

/** Copy text; says whether it worked (no clipboard on an insecure page, or permission refused). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
