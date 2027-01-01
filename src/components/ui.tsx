import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { X } from "lucide-react";
import { getPhoto, onPhoto } from "../lib/db";
import { CLOTHING_SIZES, SHOES, TAGS, isKnownSize, isShoeSize, sizeLabel, upTo, type Kid } from "../lib/domain";

export const newId = () => crypto.randomUUID();
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const messageOf = (e: unknown) =>
  e instanceof DOMException && e.name === "QuotaExceededError"
    ? "Your phone is out of storage, so that wasn't saved."
    : e instanceof Error ? e.message : "Something went wrong.";

export const KID_BG: Record<string, string> = { coral: "bg-coral", sage: "bg-sage", sky: "bg-sky", sun: "bg-sun" };
export function Avatar({ kid, big }: { kid: Pick<Kid, "name" | "color">; big?: boolean }) {
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center rounded-full font-display font-bold ${KID_BG[kid.color]} ${big ? "size-14 text-2xl" : "size-8 text-sm"}`}>
      {[...kid.name][0]?.toUpperCase()}
    </span>
  );
}

// ---------- Messages ----------
type Toast = { id: number; text: string; bad?: boolean; undo?: () => Promise<unknown> };
let toasts: Toast[] = [];
const subs = new Set<() => void>();
const publish = (t: Toast[]) => {
  toasts = t;
  subs.forEach((s) => s());
};
const drop = (id: number) => publish(toasts.filter((t) => t.id !== id));
let nextToast = 1;
export function toast(text: string, o: { bad?: boolean; undo?: () => Promise<unknown> } = {}) {
  const id = nextToast++;
  // Only the latest Undo is offered, so an old one can't overwrite newer changes.
  publish([...toasts.filter((t) => !t.bad && !(o.undo && t.undo)).slice(-1), { id, text, ...o }]);
  setTimeout(() => drop(id), o.undo ? 12_000 : o.bad ? 8_000 : 4_000);
}
/** Runs a save and says so if it fails. Returns whether it worked. */
export async function attempt(fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    toast(messageOf(e), { bad: true });
    return false;
  }
}
export function Toasts() {
  const list = useSyncExternalStore((l) => (subs.add(l), () => subs.delete(l)), () => toasts);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 mx-auto grid max-w-xl gap-2 px-4">
      {list.map((t) => (
        <div key={t.id} className={`pointer-events-auto flex items-center gap-2 rounded-2xl py-1 pl-4 pr-1 text-sm font-semibold text-on-primary shadow-lg ${t.bad ? "bg-danger" : "bg-ink"}`}>
          <span className="flex-1 py-2">{t.text}</span>
          {t.undo && (
            <button className="btn underline" onClick={async () => { drop(t.id); if (await attempt(t.undo!)) toast("Undone"); }}>Undo</button>
          )}
          <button className="btn-icon" aria-label="Dismiss" onClick={() => drop(t.id)}><X className="size-4" /></button>
        </div>
      ))}
    </div>
  );
}

// ---------- Dialogs (the phone's Back button closes them) ----------
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }}
      className="m-auto max-h-[92dvh] w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto rounded-3xl bg-card p-5 text-ink">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={id} className="text-xl">{title}</h2>
        <button className="btn-icon -mr-2" aria-label="Close" onClick={onClose}><X className="size-5" /></button>
      </div>
      {children}
    </dialog>
  );
}
export function Confirm({ title, children, action, danger, disabled, onYes, onClose }: {
  title: string; children?: ReactNode; action: string; danger?: boolean; disabled?: boolean; onYes: () => Promise<unknown>; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="space-y-3 text-dim">{children}</div>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button className="btn btn-line" onClick={onClose}>Cancel</button>
        <button className={`btn ${danger ? "btn-danger" : "btn-main"}`} disabled={busy || disabled}
          onClick={async () => { setBusy(true); const ok = await attempt(onYes); setBusy(false); if (ok) onClose(); }}>
          {action}
        </button>
      </div>
    </Dialog>
  );
}

// ---------- Form pieces ----------
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-sm font-bold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-dim">{hint}</span>}
    </label>
  );
}
export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="chip" aria-pressed={on} onClick={onClick}>{children}</button>;
}
export function Check({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-3 font-semibold">
      <input type="checkbox" className="size-5 accent-primary" checked={on} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}
export function SizeSelect({ value, shoes, empty, above, onChange }: { value: string | null; shoes: boolean; empty?: string; above?: string; onChange: (v: string | null) => void }) {
  const ok = (v: string) => !above || upTo(above, v) !== null;
  const valid = isKnownSize(value) && isShoeSize(value) === shoes;
  return (
    <select className="field" value={valid ? value! : ""} onChange={(e) => onChange(e.target.value || null)}>
      {(empty || !valid) && <option value="">{empty ?? "Choose a size"}</option>}
      {shoes ? (
        <>
          <optgroup label="Infant">{SHOES.filter((s) => s.n < 14 && ok(s.value)).map((s) => <option key={s.value} value={s.value}>{sizeLabel(s.value)}</option>)}</optgroup>
          <optgroup label="Junior and adult">{SHOES.filter((s) => s.n >= 14 && ok(s.value)).map((s) => <option key={s.value} value={s.value}>{sizeLabel(s.value)}</option>)}</optgroup>
        </>
      ) : CLOTHING_SIZES.filter(ok).map((s) => <option key={s} value={s}>{sizeLabel(s)}</option>)}
    </select>
  );
}
/** A size, and optionally the largest size it covers. */
export function SizeRange({ label, shoes, from, to, onChange }: { label: string; shoes: boolean; from: string; to: string | null; onChange: (from: string, to: string | null) => void }) {
  const usable = isKnownSize(from) && isShoeSize(from) === shoes;
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label={label}><SizeSelect shoes={shoes} value={from} onChange={(v) => v && onChange(v, null)} /></Field>
      <Field label="Up to"><SizeSelect shoes={shoes} above={usable ? from : undefined} value={to} empty="Just that size" onChange={(v) => usable && onChange(from, v)} /></Field>
    </div>
  );
}
export function TagPicker({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [own, setOwn] = useState("");
  const all = [...TAGS, ...tags.filter((t) => !TAGS.includes(t))];
  const add = () => {
    const t = own.trim().toLowerCase();
    if (t && !tags.includes(t)) onChange([...tags, t]);
    setOwn("");
  };
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-bold">Tags</legend>
      <div className="flex flex-wrap gap-1.5">
        {all.map((t) => <Chip key={t} on={tags.includes(t)} onClick={() => onChange(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</Chip>)}
      </div>
      <div className="mt-2 flex gap-2">
        <input className="field" aria-label="Your own tag" placeholder="Your own tag" maxLength={30} value={own}
          onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button type="button" className="btn btn-soft" disabled={!own.trim()} onClick={add}>Add</button>
      </div>
    </fieldset>
  );
}

// ---------- Photos ----------
export function usePhoto(id: string | null) {
  const [got, setGot] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let url = "";
    let live = true;
    const load = () => getPhoto(id).then((b) => {
      if (b && live && !url) setGot({ id, url: (url = URL.createObjectURL(b)) });
    }).catch(() => {});
    void load();
    const stop = onPhoto((x) => { if (x === id) void load(); });
    return () => {
      live = false;
      stop();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return got && got.id === id ? got.url : null;
}
/** Camera or gallery button. `camera` opens the camera directly, one photo at a time. */
export function PhotoButton({ camera, multiple, className, disabled, onFiles, children }: {
  camera?: boolean; multiple?: boolean; className: string; disabled?: boolean; onFiles: (f: File[]) => void; children: ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => ref.current?.click()}>{children}</button>
      <input ref={ref} hidden type="file" accept="image/*" multiple={multiple} {...(camera ? { capture: "environment" as const } : {})}
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) onFiles(f); }} />
    </>
  );
}
