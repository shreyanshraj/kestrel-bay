"use client";

import { useScreen, type PanelMode } from "./screen";

/** An item name that opens the item's panel. */
export function ItemLink({ code, name, mode = "order", large = false }: { code: string; name: string; mode?: PanelMode; large?: boolean }) {
  const { openItem } = useScreen();
  return (
    <button
      type="button"
      onClick={() => openItem(code, mode)}
      className={`cursor-pointer text-left font-semibold text-teal underline decoration-link-underline underline-offset-[3px] hover:text-teal-dark ${large ? "text-[16px]" : ""}`}
    >
      {name}
    </button>
  );
}
