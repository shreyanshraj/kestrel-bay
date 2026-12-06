"use client";

// Shown instead of a blank page when the Monday screen can't be built (database down, bad data).

import { useEffect } from "react";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="mx-auto flex max-w-[560px] flex-col gap-3 px-6 py-16">
      <h1 className="text-[22px] font-bold">This page couldn’t load</h1>
      <p className="text-[15px] text-ink-2">
        Something went wrong while working out this week’s numbers. Nothing you saved is lost. Try again in a moment; if it keeps happening, tell whoever looks after
        this app{error.digest ? ` and mention code ${error.digest}` : ""}.
      </p>
      <div>
        <button type="button" onClick={reset} className="min-h-11 cursor-pointer rounded-lg bg-teal px-4 font-semibold text-white hover:bg-teal-dark">
          Try again
        </button>
      </div>
    </main>
  );
}
