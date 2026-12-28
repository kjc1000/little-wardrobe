import { useState } from "react";
import { Camera, Images, Trash2 } from "lucide-react";
import { OCCASIONS, activeCategories, categoryOf, houseName, isShoeSize, type Item, type Kid, type Occasion } from "../lib/domain";
import { shrink } from "../lib/images";
import { save, useData } from "../lib/store";
import { Check, Chip, Confirm, Dialog, Field, PhotoButton, SizeSelect, TagPicker, attempt, newId, toast, usePhoto } from "./ui";

export function ItemEdit({ item, kid, onClose }: { item: Item; kid: Kid; onClose: () => void }) {
  const { prefs } = useData();
  const [f, setF] = useState(item);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const saved = usePhoto(f.photoId);
  const set = (p: Partial<Item>) => setF((x) => ({ ...x, ...p }));
  const cats = activeCategories(prefs);
  const cat = categoryOf(f.type, prefs);
  // An item left in a deleted footwear category still has a shoe size.
  const shoes = cats.some((c) => c.value === f.type) ? cat.footwear : isShoeSize(f.size);
  const url = photo?.url ?? saved;

  function setType(type: string) {
    const footwear = categoryOf(type, prefs).footwear;
    set(footwear === isShoeSize(f.size) ? { type } : { type, size: footwear ? kid.shoeSize : kid.clothingSize, sizeSource: "manual", fitsLike: null });
  }
  async function pick(files: File[]) {
    try {
      const blob = await shrink(files[0]!, 1024);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch {
      toast("That photo couldn't be opened.", { bad: true });
    }
  }
  async function submit() {
    const photoId = photo ? newId() : f.photoId;
    const next = { ...f, photoId, description: f.description.trim(), brand: f.brand.trim(), fitsLike: f.fitsLike === f.size ? null : f.fitsLike };
    if (await attempt(() => save({ items: [next], photos: photo ? [{ id: photoId!, blob: photo.blob }] : [] }))) onClose();
  }

  if (deleting)
    return (
      <Confirm title="Delete this item?" action="Delete" danger onClose={() => setDeleting(false)}
        onYes={async () => {
          await save({ removeItems: [item.id] });
          toast("Item deleted", { undo: () => save({ items: [item] }) });
          onClose();
        }}>
        <p>It will be removed from {kid.name}'s wardrobe. If you're passing it on, use Have a clearout instead, which keeps a record.</p>
      </Confirm>
    );
  return (
    <Dialog title="Edit item" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {url && <img src={url} alt={f.description || cat.singular} className="max-h-64 w-full rounded-2xl bg-soft object-contain" />}
        <div className="flex flex-wrap gap-2">
          <PhotoButton camera className="btn btn-soft" onFiles={pick}><Camera className="size-4" /> Take photo</PhotoButton>
          <PhotoButton className="btn btn-soft" onFiles={pick}><Images className="size-4" /> Choose</PhotoButton>
          {url && <button type="button" className="btn btn-line" onClick={() => { setPhoto(null); set({ photoId: null }); }}>Remove photo</button>}
        </div>
        <Field label="Description"><input className="field" maxLength={120} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
        <Field label="Category">
          <select className="field" value={f.type} onChange={(e) => setType(e.target.value)}>
            {!cats.some((c) => c.value === f.type) && <option value={f.type}>{cat.label}</option>}
            {cats.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Size on label"><SizeSelect shoes={shoes} value={f.size} onChange={(v) => v && set({ size: v, sizeSource: "manual" })} /></Field>
          <Field label="Actually fits like"><SizeSelect shoes={shoes} value={f.fitsLike} empty="Same as label" onChange={(v) => set({ fitsLike: v })} /></Field>
        </div>
        <Check label="Fits now, whatever the size says" on={f.fitsNow} onChange={(v) => set({ fitsNow: v })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Brand"><input className="field" maxLength={60} value={f.brand} onChange={(e) => set({ brand: e.target.value })} /></Field>
          <Field label="For"><select className="field" value={f.occasion} onChange={(e) => set({ occasion: e.target.value as Occasion })}>
            {OCCASIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select></Field>
        </div>
        {(kid.hasOtherHouse || f.location === "other") && (
          <fieldset>
            <legend className="mb-1 text-sm font-bold">Which house?</legend>
            <div className="flex flex-wrap gap-2">
              <Chip on={f.location === "home"} onClick={() => set({ location: "home" })}>With us</Chip>
              <Chip on={f.location === "other"} onClick={() => set({ location: "other" })}>{houseName(kid)}</Chip>
            </div>
          </fieldset>
        )}
        <TagPicker tags={f.tags} onChange={(tags) => set({ tags })} />
        <div className="flex justify-between gap-2 pt-2">
          <button type="button" className="btn text-danger" onClick={() => setDeleting(true)}><Trash2 className="size-4" /> Delete</button>
          <button className="btn btn-main px-8">Save</button>
        </div>
      </form>
    </Dialog>
  );
}
