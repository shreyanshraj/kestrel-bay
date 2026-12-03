"use client";

// What every part of the screen can ask for: open an item, record something Dana did, show a message.

import { createContext, useContext } from "react";
import type { NeedRow } from "@/lib/views/rows";

export type PanelMode = "order" | "stuck";

export type Screen = {
  asOf: string;
  openItem: (code: string, mode?: PanelMode) => void;
  openHandled: (row: NeedRow) => void;
  /** Look up an item's row on the Need to order list. */
  needRow: (code: string) => NeedRow | undefined;
  /**
   * Send a change, then refresh the page. Shows `done` as a message (with Undo when given).
   * Returns false, after showing the error, if it didn't work.
   */
  act: (run: () => Promise<unknown>, done?: string | null, undo?: () => Promise<unknown>) => Promise<boolean>;
  /** Bumped after every change, so an open panel reloads. */
  version: number;
};

export const ScreenContext = createContext<Screen | null>(null);

export function useScreen(): Screen {
  const s = useContext(ScreenContext);
  if (!s) throw new Error("useScreen outside the Monday screen");
  return s;
}

/** Call one of the app's API routes. Throws the server's plain-English error. */
export async function api<T = unknown>(method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `The server said ${res.status}`);
  return data as T;
}

export const enc = encodeURIComponent;
