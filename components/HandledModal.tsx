"use client";

// "I've handled this": an order Dana placed by phone that isn't in BlueTide yet.

import { useState } from "react";
import { addDays } from "@/lib/dates";
import type { NeedRow } from "@/lib/views/rows";
import { api, enc, useScreen } from "./screen";
import { Button, Dialog, inputClass, Label } from "./ui";

export function HandledModal({ row, onClose }: { row: NeedRow; onClose: () => void }) {
  const { act, asOf } = useScreen();
  const [qty, setQty] = useState("");
  const [eta, setEta] = useState(row.newOrderArrives);
  const [note, setNote] = useState("");
  const n = qty.trim() === "" ? null : Number(qty.replace(/,/g, ""));
  const qtyBad = n !== null && !(n > 0);
  const etaBad = !eta || eta < asOf || eta > addDays(asOf, 365);

  async function save() {
    if (qtyBad || etaBad) return;
    const ok = await act(
      () => api("POST", `/api/items/${enc(row.code)}/manual-orders`, { qty: n, eta, note: note.trim() || undefined }),
      `Saved. ${row.name} is counted as on the way.`,
    );
    if (ok) onClose();
  }

  return (
    <Dialog label="I’ve handled this" onClose={onClose}>
      <div>
        <h2 className="text-[20px] font-bold">I’ve handled this</h2>
        <div className="mt-0.5 text-[14px] text-muted">{row.name}</div>
      </div>
      <p className="text-[14px] text-ink-2">
        Ordered by phone and it’s not in BlueTide yet? Tell us here. We’ll count it as on the way until the real order shows up.
      </p>
      <Label text={`How many ${row.unit} did you order?`}>
        <input
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          inputMode="numeric"
          autoFocus
          placeholder={row.order?.qty ? `${row.order.qty.toLocaleString("en-US")} suggested` : ""}
          className={inputClass(qtyBad ? "invalid" : "normal")}
        />
        {qtyBad && <span className="mt-1 block text-[13px] text-red">Enter a number, or leave it empty.</span>}
      </Label>
      <Label text="When should it arrive?">
        <input type="date" value={eta} min={asOf} max={addDays(asOf, 365)} onChange={(e) => setEta(e.target.value)} className={inputClass(etaBad ? "invalid" : "normal")} />
      </Label>
      <Label text="Note (optional)">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Called Bien Xanh Tuesday, waiting to hear back" className={inputClass()} />
      </Label>
      <div className="mt-1 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={qtyBad || etaBad} onClick={save}>
          Save
        </Button>
      </div>
    </Dialog>
  );
}
