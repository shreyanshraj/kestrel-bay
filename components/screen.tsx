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
   * Send a change, then refresh the page. Shows `done` as a message (with Undo when given; Undo
   * gets what `run` returned, so it can remove exactly what was added).
   * Only one change is sent at a time: while one is saving, another returns false straight away.
   * Returns false, after showing the error, if it didn't work.
   */
  act: <T>(run: () => Promise<T>, done?: string | null, undo?: (result: T) => Promise<unknown>) => Promise<boolean>;
  /** True while a change is saving: buttons that send one are disabled. */
  busy: boolean;
  /** Bumped after every change, so an open panel reloads. */
  version: number;
};

export const ScreenContext = createContext<Screen | null>(null);

export function useScreen(): Screen {
  const s = useContext(ScreenContext);
  if (!s) throw new Error("useScreen outside the Monday screen");
  return s;
}

/**
 * Call one of the app's API routes. Throws a message written for Dana; the technical detail goes to the console.
 * Pass `signal` to cancel a load that's no longer wanted: it then throws an AbortError, which callers ignore.
 */
export async function api<T = unknown>(method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    console.error(`${method} ${url} failed:`, e);
    throw new Error("Couldn’t reach the server. Check your internet connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  signal?.throwIfAborted();
  if (!res.ok) {
    const detail = (data as { error?: string }).error;
    console.error(`${method} ${url} failed (${res.status}):`, detail);
    // 404/409 messages say what changed ("That note isn't there any more"); the rest are for developers.
    if ((res.status === 404 || res.status === 409) && detail) throw new Error(`${detail}.`.replace(/\.\.$/, "."));
    if (res.status < 500) throw new Error("Something in it didn’t look right. Check the boxes and try again.");
    throw new Error("Something went wrong on our side. Try again in a moment.");
  }
  return data as T;
}

/** True for the error a cancelled load throws. */
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

export const enc = encodeURIComponent;
