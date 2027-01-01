import { useEffect, useState, type ReactNode } from "react";
import { Download, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { KidForm } from "../components/KidForm";
import { Avatar, Check, Chip, Confirm, Dialog, Field, attempt, messageOf, plural, toast } from "../components/ui";
import { testKey } from "../lib/ai";
import { makeBackup, readBackup, type Restore } from "../lib/backup";
import { BUILT_IN, TAGS, activeCategories, categoriesFor, categoryOf, defaultTarget, sizeLabel, sizeShort, slugify, subKey, subTargetFor, subsOf, targetFor, type Category, type Item, type Kid } from "../lib/domain";
import { data, save, useData } from "../lib/store";
import { Sharing } from "./Sharing";

const day = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
function Section({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return <section className="panel space-y-3"><h2 className="text-xl">{title}</h2>{intro && <p className="text-sm text-dim">{intro}</p>}{children}</section>;
}

export function Settings() {
  return (
    <div className="space-y-4">
      <h1 className="text-3xl">Settings</h1>
      <Backup /><Sharing /><ApiKey /><Kids /><PerChild /><Categories /><Separate /><GivenAway />
    </div>
  );
}

function Backup() {
  const { lastBackup, kids, sync } = useData();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Restore | null>(null);
  const [safe, setSafe] = useState<boolean | null>(null);
  useEffect(() => { void navigator.storage?.persisted?.().then(setSafe).catch(() => {}); }, []);
  async function backUp() {
    setBusy(true);
    await attempt(async () => {
      const now = Date.now();
      const url = URL.createObjectURL(await makeBackup(data(), now));
      const a = document.createElement("a");
      a.href = url;
      a.download = `little-wardrobe-${new Date(now).toISOString().slice(0, 10)}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      await save({ lastBackup: now });
      toast("Backup sent to your Downloads folder");
    });
    setBusy(false);
  }
  async function open(f?: File) {
    if (!f) return;
    setBusy(true);
    await attempt(async () => setFound(await readBackup(f)));
    setBusy(false);
  }
  return (
    <Section title="Backup" intro={sync ? "The shared wardrobe isn't a backup: a mistake on one phone reaches the other. Save a backup, then copy it somewhere else, such as Google Drive." : "Your wardrobe is only on this phone. Clearing Chrome's data, uninstalling the app or losing the phone would erase it. Save a backup, then copy it somewhere else, such as Google Drive."}>
      <p className="text-sm font-semibold">{lastBackup ? `Last backup: ${day(lastBackup)}` : "No backup yet"}</p>
      <button className="btn btn-main w-full" disabled={busy || !kids.length} onClick={backUp}><Download className="size-4" /> {busy ? "Working…" : "Back up now"}</button>
      <label className={`btn btn-line w-full ${busy ? "opacity-50" : "cursor-pointer"} focus-within:outline-3 focus-within:outline-primary`}>
        <Upload className="size-4" /> Restore a backup
        <input type="file" className="sr-only" accept=".zip,application/zip,application/octet-stream" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void open(f); }} />
      </label>
      {safe === false && (
        <button className="btn btn-soft w-full text-sm" onClick={async () => { const ok = await navigator.storage.persist(); setSafe(ok); toast(ok ? "Chrome will keep your data" : "Chrome said no for now. Install the app, then try again.", { bad: !ok }); }}>
          Ask Chrome to protect this data
        </button>
      )}
      {found && (
        <Confirm title="Restore this backup?" action={kids.length ? "Replace everything" : "Restore"} danger={!!kids.length} onClose={() => setFound(null)}
          onYes={async () => { await save(found.change); toast("Backup restored"); }}>
          <p>From {day(found.savedAt)}: {plural(found.kids, "child", "children")}, {plural(found.items, "item")} and {plural(found.photos, "photo")}.</p>
          {found.missingPhotos > 0 && <p className="font-semibold text-danger">{plural(found.missingPhotos, "photo")} missing from the file.</p>}
          {kids.length > 0 && <p>This replaces everything in the app now, including items you haven't saved yet. It can't be undone.{sync && !sync.ended && " It also replaces the shared wardrobe on every phone."}</p>}
        </Confirm>
      )}
    </Section>
  );
}

function ApiKey() {
  const { apiKey } = useData();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  async function store() {
    setBusy(true);
    const k = key.trim();
    try {
      await testKey(k);
      await save({ apiKey: k });
      setKey("");
      toast("Key works and is saved");
    } catch (e) {
      toast(messageOf(e), { bad: true });
    }
    setBusy(false);
  }
  return (
    <Section title="Photo reading" intro="Claude Haiku 5.5 reads your photos and lists using your own API key. The key stays on this phone and isn't in backups. Photos, labels and lists are sent to Anthropic only when you ask for them to be read.">
      {apiKey ? (
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">Key saved, ending {apiKey.slice(-4)}</span>
          <button className="btn btn-line" onClick={() => setRemoving(true)}>Remove</button>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void store(); }}>
          <Field label="Claude API key" hint="Make one at platform.claude.com. Set a low monthly spending limit there too.">
            <input className="field" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
          <button className="btn btn-main w-full" disabled={!key.trim() || busy}>{busy ? "Checking…" : "Check and save"}</button>
        </form>
      )}
      {removing && <Confirm title="Remove your API key?" action="Remove" onClose={() => setRemoving(false)} onYes={() => save({ apiKey: "" })}><p>Photos and lists won't be read until you add a key again.</p></Confirm>}
    </Section>
  );
}

function Kids() {
  const { kids, items, queue, sync } = useData();
  const [edit, setEdit] = useState<Kid | "new" | null>(null);
  const [remove, setRemove] = useState<Kid | null>(null);
  const [typed, setTyped] = useState("");
  return (
    <Section title="Kids">
      {kids.map((k) => (
        <div key={k.id} className="flex items-center gap-3">
          <Avatar kid={k} />
          <span className="min-w-0 flex-1"><b className="block truncate">{k.name}</b><span className="text-xs text-dim">{sizeLabel(k.clothingSize)} · UK {sizeLabel(k.shoeSize)}</span></span>
          <button className="btn-icon" aria-label={`Edit ${k.name}`} onClick={() => setEdit(k)}><Pencil className="size-5" /></button>
          <button className="btn-icon text-danger" aria-label={`Remove ${k.name}`} onClick={() => { setTyped(""); setRemove(k); }}><Trash2 className="size-5" /></button>
        </div>
      ))}
      <button className="btn btn-line w-full" onClick={() => setEdit("new")}><Plus className="size-4" /> Add child</button>
      {edit && <Dialog title={edit === "new" ? "Add a child" : `Edit ${edit.name}`} onClose={() => setEdit(null)}><KidForm kid={edit === "new" ? undefined : edit} onDone={() => setEdit(null)} /></Dialog>}
      {remove && (
        <Confirm title={`Remove ${remove.name}?`} action="Remove for good" danger disabled={typed.trim().toLowerCase() !== remove.name.toLowerCase()} onClose={() => setRemove(null)}
          onYes={async () => {
            await save({ removeKids: [remove.id], removeItems: items.filter((i) => i.kidId === remove.id).map((i) => i.id), ...(queue?.kidId === remove.id ? { queue: null } : {}) });
            toast(`${remove.name} removed`);
          }}>
          <p>This also deletes {plural(items.filter((i) => i.kidId === remove.id).length, "item")} and can't be undone.{sync && !sync.ended && " They'll go from the other phone too."}</p>
          <Field label={`Type ${remove.name} to confirm`}><input className="field text-ink" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
        </Confirm>
      )}
    </Section>
  );
}

/** `optional` shows 0 as blank, and clearing the box removes the target. */
function Target({ label, value, optional, onChange }: { label: string; value: number; optional?: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input className="field w-16! text-center" type="number" inputMode="numeric" min={0} max={99} aria-label={`${label} target`} placeholder={optional ? "–" : undefined} value={text ?? (optional && !value ? "" : value)}
      onChange={(e) => { setText(e.target.value); const n = parseInt(e.target.value || (optional ? "0" : ""), 10); if (n >= 0 && n <= 99) onChange(n); }} onBlur={() => setText(null)} />
  );
}

function PerChild() {
  const { kids, prefs } = useData();
  const [id, setId] = useState<string | null>(null);
  const kid = kids.find((k) => k.id === id) ?? kids[0];
  if (!kid) return null;
  const update = (fn: (k: Kid) => Kid) => void attempt(() => save((d) => ({ kids: d.kids.filter((k) => k.id === kid.id).map(fn) })));
  return (
    <Section title="Each child" intro="Switch off categories a child doesn't need, and set how many they should have in the next size up. Changes save as you go.">
      <div className="flex flex-wrap gap-2">{kids.map((k) => <Chip key={k.id} on={k.id === kid.id} onClick={() => setId(k.id)}>{k.name}</Chip>)}</div>
      <div key={kid.id}>
        {activeCategories(prefs).map((c) => {
          const on = !kid.offCategories.includes(c.value);
          return (
            <div key={c.value} className="border-t">
            <div className="flex min-h-13 items-center justify-between gap-2">
              <Check label={c.label} on={on} onChange={(v) => update((k) => ({ ...k, offCategories: v ? k.offCategories.filter((x) => x !== c.value) : [...k.offCategories, c.value] }))} />
              {on && c.value !== "other" && <Target label={`${kid.name}: ${c.label}`} value={targetFor(kid, c, prefs)} onChange={(n) => update((k) => ({ ...k, targets: { ...k.targets, [c.value]: n } }))} />}
            </div>
            {on && subsOf(c.value, prefs).map((s) => {
              const key = subKey(c.value, s.value);
              return (
                <div key={key} className="flex min-h-12 items-center justify-between gap-2 pl-8 text-sm">
                  <span className="min-w-0 truncate">{s.label}</span>
                  <Target optional label={`${kid.name}: ${s.label}`} value={subTargetFor(kid, key, prefs)} onChange={(n) => update((k) => ({ ...k, targets: { ...k.targets, [key]: n } }))} />
                </div>
              );
            })}
            </div>
          );
        })}
      </div>
      {Object.keys(kid.targets).length > 0 && <button className="btn btn-line w-full" onClick={() => update((k) => ({ ...k, targets: {} }))}>Use the default targets for {kid.name}</button>}
      {categoriesFor(kid, prefs).length === 0 && <p className="text-sm text-danger">Every category is off.</p>}
    </Section>
  );
}

function Categories() {
  const { prefs, items } = useData();
  const [name, setName] = useState("");
  const [footwear, setFootwear] = useState(false);
  const [remove, setRemove] = useState<Category | null>(null);
  const hidden = BUILT_IN.filter((c) => prefs.hidden.includes(c.value));
  const show = (v: string) => save((d) => ({ prefs: { ...d.prefs, hidden: d.prefs.hidden.filter((x) => x !== v) } }));
  async function add() {
    const label = name.trim();
    const value = slugify(label);
    if (!value) return toast("Use some letters or numbers in the name.", { bad: true });
    const clash = BUILT_IN.concat(activeCategories(prefs)).find((c) => c.value === value || slugify(c.label) === value);
    if (clash && !prefs.hidden.includes(clash.value)) return toast(`You already have "${clash.label}".`, { bad: true });
    if (await attempt(() => clash ? show(clash.value) : save((d) => ({ prefs: { ...d.prefs, custom: [...d.prefs.custom, { value, label, footwear }] } })))) {
      setName("");
      setFootwear(false);
      toast(clash ? `Brought back "${clash.label}"` : `Added "${label}"`);
    }
  }
  return (
    <Section title="Categories and default targets" intro="How many of each to aim for in each size, unless a child has their own number. 0 means it's never a gap. Sub-categories can have their own target, or be left blank.">
      {activeCategories(prefs).map((c) => (
        <div key={c.value} className="border-t pt-2">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 font-semibold">{c.label}{c.footwear && <span className="text-xs text-dim"> · shoe sizes</span>}</span>
          {c.value !== "other" && <>
            <Target label={c.label} value={defaultTarget(c, prefs)} onChange={(n) => void attempt(() => save((d) => ({ prefs: { ...d.prefs, targets: { ...d.prefs.targets, [c.value]: n } } })))} />
            <button className="btn-icon" aria-label={`Remove ${c.label}`} onClick={() => setRemove(c)}><X className="size-5" /></button>
          </>}
        </div>
        {c.value !== "other" && <Subs cat={c} />}
        </div>
      ))}
      <form className="space-y-2 border-t pt-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Field label="Add a category"><input className="field" maxLength={40} placeholder="e.g. Wellies" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Check label="Uses shoe sizes" on={footwear} onChange={setFootwear} />
        <button className="btn btn-soft w-full" disabled={!name.trim()}>Add category</button>
      </form>
      {hidden.length > 0 && (
        <div className="border-t pt-3">
          <h3 className="mb-2 text-sm">Hidden (tap to bring back)</h3>
          <div className="flex flex-wrap gap-2">{hidden.map((c) => <button key={c.value} className="chip" onClick={() => attempt(() => show(c.value))}>+ {c.label}</button>)}</div>
        </div>
      )}
      {remove && (
        <Confirm title={`Remove ${remove.label}?`} action="Remove" onClose={() => setRemove(null)}
          onYes={() => save((d) => ({
            prefs: BUILT_IN.some((b) => b.value === remove.value)
              ? { ...d.prefs, hidden: [...d.prefs.hidden, remove.value] }
              : { ...d.prefs, custom: d.prefs.custom.filter((c) => c.value !== remove.value) },
          }))}>
          <p>{plural(items.filter((i) => i.type === remove.value && !i.gone).length, "item")} in it will stay in the wardrobe{BUILT_IN.some((b) => b.value === remove.value) ? "" : ', shown under "Other"'}. It won't count as a gap.</p>
        </Confirm>
      )}
    </Section>
  );
}

function Subs({ cat }: { cat: Category }) {
  const { prefs, items } = useData();
  const [name, setName] = useState("");
  const [remove, setRemove] = useState<{ value: string; label: string } | null>(null);
  const subs = subsOf(cat.value, prefs);
  const set = (fn: (s: typeof subs) => typeof subs) =>
    save((d) => ({ prefs: { ...d.prefs, subs: { ...d.prefs.subs, [cat.value]: fn(subsOf(cat.value, d.prefs)) } } }));
  async function add() {
    const label = name.trim();
    const value = slugify(label);
    if (!value) return toast("Use some letters or numbers in the name.", { bad: true });
    if (subs.some((s) => s.value === value)) return toast(`You already have "${label}".`, { bad: true });
    if (await attempt(() => set((s) => [...s, { value, label }]))) setName("");
  }
  return (
    <details>
      <summary className="min-h-11 content-center text-sm text-dim">Sub-categories{subs.length > 0 && `: ${subs.map((s) => s.label).join(", ")}`}</summary>
      <div className="space-y-2 pb-3 pl-4">
        {subs.map((s) => {
          const key = subKey(cat.value, s.value);
          return (
            <div key={key} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{s.label}</span>
              <Target optional label={s.label} value={prefs.targets[key] ?? 0} onChange={(n) => void attempt(() => save((d) => ({ prefs: { ...d.prefs, targets: { ...d.prefs.targets, [key]: n } } })))} />
              <button className="btn-icon" aria-label={`Remove ${s.label}`} onClick={() => setRemove(s)}><X className="size-5" /></button>
            </div>
          );
        })}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input className="field" aria-label={`New sub-category for ${cat.label}`} placeholder="New sub-category" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-soft" disabled={!name.trim()}>Add</button>
        </form>
      </div>
      {remove && (
        <Confirm title={`Remove ${remove.label}?`} action="Remove" onClose={() => setRemove(null)}
          onYes={() => set((s) => s.filter((x) => x.value !== remove.value))}>
          <p>{plural(items.filter((i) => i.type === cat.value && i.sub === remove.value && !i.gone).length, "item")} will stay in {cat.label}, shown as "Not set".</p>
        </Confirm>
      )}
    </details>
  );
}

function Separate() {
  const { prefs, items } = useData();
  const tags = [...new Set([...TAGS, ...prefs.separateTags, ...items.flatMap((i) => i.tags)])];
  return (
    <Section title="Kept separate" intro="Clothes with these tags get their own section at the bottom of the page. They're left out of every count and gap.">
      <div className="flex flex-wrap gap-2">
        {tags.map((t) => (
          <Chip key={t} on={prefs.separateTags.includes(t)} onClick={() => void attempt(() => save((d) => ({
            prefs: { ...d.prefs, separateTags: d.prefs.separateTags.includes(t) ? d.prefs.separateTags.filter((x) => x !== t) : [...d.prefs.separateTags, t] },
          })))}>{t}</Chip>
        ))}
      </div>
    </Section>
  );
}

function GivenAway() {
  const { items, kids, prefs } = useData();
  const [remove, setRemove] = useState<Item | null>(null);
  const gone = items.filter((i) => i.gone);
  if (!gone.length) return null;
  return (
    <Section title="Given away">
      <details>
        <summary className="min-h-11 content-center font-semibold">{plural(gone.length, "item")}</summary>
        {gone.map((i) => {
          const name = i.description || categoryOf(i.type, prefs).singular;
          return (
            <div key={i.id} className="flex items-center gap-2 border-t py-1">
              <span className="min-w-0 flex-1"><b className="block truncate text-sm">{name}</b><span className="text-xs text-dim">{sizeShort(i.size, i.sizeTo)} · {kids.find((k) => k.id === i.kidId)?.name}</span></span>
              <button className="btn btn-soft" aria-label={`Put back ${name}`} onClick={() => attempt(() => save({ items: [{ ...i, gone: false }] }))}>Put back</button>
              <button className="btn-icon text-danger" aria-label={`Delete ${name}`} onClick={() => setRemove(i)}><Trash2 className="size-5" /></button>
            </div>
          );
        })}
      </details>
      {remove && <Confirm title="Delete the record?" action="Delete" danger onClose={() => setRemove(null)} onYes={async () => { const i = remove; await save({ removeItems: [i.id] }); toast("Deleted", { undo: () => save({ items: [i] }) }); }}><p>This item and its photo will be removed from the app.</p></Confirm>}
    </Section>
  );
}
