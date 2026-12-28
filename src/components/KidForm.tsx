import { useState } from "react";
import { COLORS, type Kid } from "../lib/domain";
import { save } from "../lib/store";
import { Check, Field, KID_BG, SizeSelect, attempt, newId } from "./ui";

export function KidForm({ kid, onDone }: { kid?: Kid; onDone: () => void }) {
  const [k, setK] = useState<Kid>(() => kid ?? {
    id: newId(), name: "", color: "coral", clothingSize: "", shoeSize: "", hasOtherHouse: false, otherHouseLabel: "",
    offCategories: [], targets: {}, createdAt: Date.now(),
  });
  const set = (p: Partial<Kid>) => setK((x) => ({ ...x, ...p }));
  const ready = k.name.trim() && k.clothingSize && k.shoeSize;
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      if (!ready) return;
      // Asks Chrome not to clear this app's data when the phone is low on space.
      void navigator.storage?.persist?.().catch(() => {});
      if (await attempt(() => save({ kids: [{ ...k, name: k.name.trim() }] }))) onDone();
    }}>
      <Field label="Name"><input className="field" required maxLength={40} autoComplete="off" value={k.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <fieldset>
        <legend className="mb-1 text-sm font-bold">Colour</legend>
        <div className="flex gap-3">
          {COLORS.map((c) => (
            <button key={c} type="button" aria-label={c} aria-pressed={k.color === c} onClick={() => set({ color: c })}
              className={`size-11 rounded-full ${KID_BG[c]} ${k.color === c ? "ring-3 ring-ink ring-offset-2" : ""}`} />
          ))}
        </div>
      </fieldset>
      <Field label="Clothing size now"><SizeSelect shoes={false} value={k.clothingSize} onChange={(v) => set({ clothingSize: v ?? "" })} /></Field>
      <Field label="Shoe size now"><SizeSelect shoes value={k.shoeSize} onChange={(v) => set({ shoeSize: v ?? "" })} /></Field>
      <Check label="Also lives at another house" on={k.hasOtherHouse} onChange={(v) => set({ hasOtherHouse: v })} />
      {k.hasOtherHouse && (
        <Field label="Name of the other house"><input className="field" maxLength={40} placeholder="Other house" value={k.otherHouseLabel} onChange={(e) => set({ otherHouseLabel: e.target.value })} /></Field>
      )}
      <button className="btn btn-main w-full" disabled={!ready}>Save</button>
    </form>
  );
}
