import { useState } from "react";
import { Camera, Images, List, LoaderCircle, MousePointerClick, RotateCw, ScanText, Trash2 } from "lucide-react";
import { Avatar, Chip, Confirm, Dialog, Field, PhotoButton, SizeRange, TagPicker, attempt, messageOf, newId, plural, toast, usePhoto } from "../components/ui";
import { MAX_LIST, readList } from "../lib/ai";
import {
  categoriesFor, categoryOf, draftSize, houseName, isShoes, nextSize, sizeLabel, subOf, subsOf,
  type Draft, type Item, type Kid, type Location,
} from "../lib/domain";
import type { Photo } from "../lib/db";
import { shrink } from "../lib/images";
import { choicesFor, choicesForAi, readDraftLabel, readDrafts, turnDraft } from "../lib/reader";
import { data, patchDraft, save, useData } from "../lib/store";

export function Add({ kidParam, start }: { kidParam: string | null; start: string | null }) {
  const { kids, queue } = useData();
  const [choice, setChoice] = useState(kidParam);
  // Unsaved items always belong to one child, so that child wins until they're saved or discarded.
  const busyKid = queue?.drafts.length ? kids.find((k) => k.id === queue.kidId) : undefined;
  const kid = busyKid ?? kids.find((k) => k.id === choice) ?? kids[0];
  const [switchTo, setSwitchTo] = useState<Kid | null>(() => (busyKid && kidParam && kidParam !== busyKid.id ? kids.find((k) => k.id === kidParam) ?? null : null));
  if (!kid) return <p className="py-10 text-center text-dim"><a className="font-bold underline" href="#/">Add a child</a> first, then you can add clothes.</p>;
  return (
    <>
      <h1 className="mb-3 text-3xl">Add clothes</h1>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Who are they for?">
        {kids.map((k) => (
          <button key={k.id} className="chip pl-1.5" aria-pressed={k.id === kid.id} onClick={() => (k.id === kid.id ? null : busyKid ? setSwitchTo(k) : setChoice(k.id))}>
            <span className="text-ink"><Avatar kid={k} /></span> {k.name}
          </button>
        ))}
      </div>
      <Batch key={kid.id} kid={kid} start={start} drafts={busyKid ? queue!.drafts : []} />
      {switchTo && busyKid && (
        <Confirm title="Switch child?" action="Discard and switch" danger onClose={() => setSwitchTo(null)}
          onYes={async () => { await save({ queue: null }); setChoice(switchTo.id); }}>
          <p>You have {plural(queue!.drafts.length, "unsaved item")} for {busyKid.name}. Switching to {switchTo.name} will discard {queue!.drafts.length === 1 ? "it" : "them"}.</p>
        </Confirm>
      )}
    </>
  );
}

function Batch({ kid, start, drafts }: { kid: Kid; start: string | null; drafts: Draft[] }) {
  const { prefs, items, apiKey } = useData();
  const last = drafts[drafts.length - 1];
  const up = { clothing: nextSize(kid.clothingSize) ?? kid.clothingSize, shoe: nextSize(kid.shoeSize) ?? kid.shoeSize, clothingTo: null, shoeTo: null };
  const now = { clothing: kid.clothingSize, shoe: kid.shoeSize, clothingTo: null, shoeTo: null };
  const [size, setSize] = useState<{ clothing: string; clothingTo: string | null; shoe: string; shoeTo: string | null }>(() => (last && start !== "now" && start !== "next" ? { clothing: last.batchClothing, clothingTo: last.batchClothingTo, shoe: last.batchShoe, shoeTo: last.batchShoeTo } : start === "next" ? up : now));
  const [house, setHouse] = useState<Location>(kid.hasOtherHouse && last ? last.location : "home");
  const [tags, setTags] = useState<string[]>(last?.batchTags ?? []);
  const [mode, setMode] = useState<"photos" | "tap" | "list">("photos");
  const [list, setList] = useState("");
  const [busy, setBusy] = useState("");
  const [discard, setDiscard] = useState(false);
  const same = (a: typeof size) => a.clothing === size.clothing && a.clothingTo === size.clothingTo && a.shoe === size.shoe && a.shoeTo === size.shoeTo;
  const batch = { batchClothing: size.clothing, batchClothingTo: size.clothingTo, batchShoe: size.shoe, batchShoeTo: size.shoeTo, batchTags: tags, location: house };
  const stale = drafts.filter((d) => (Object.keys(batch) as (keyof typeof batch)[]).some((k) => String(d[k]) !== String(batch[k])));

  const blank = (p: Partial<Draft>): Draft => ({
    id: newId(), type: "other", sub: null, description: "", brand: "", photoId: null, ...batch,
    label: null, manualSize: null, manualTo: null, touched: [], ai: "none", note: "", ...p, tags: [...new Set([...tags, ...(p.tags ?? [])])],
  });
  const push = (more: Draft[], photos: Photo[] = []) =>
    save((d) => ({ photos, queue: { kidId: kid.id, drafts: [...(d.queue?.kidId === kid.id ? d.queue.drafts : []), ...more] } }));

  async function addPhotos(files: File[]) {
    setBusy("Preparing photos…");
    const ids: string[] = [];
    let failed = 0;
    // One at a time: decoding many large photos together can run a phone out of memory.
    for (const f of files) {
      let blob: Blob;
      try {
        blob = await shrink(f, 1024);
      } catch {
        failed++;
        continue;
      }
      const photo = { id: newId(), blob };
      const d = blank({ photoId: photo.id, note: apiKey ? "" : "Add your Claude API key in Settings to have photos read for you." });
      if (!(await attempt(() => push([d], [photo])))) break;
      ids.push(d.id);
    }
    setBusy("");
    if (failed) toast(`${plural(failed, "photo")} couldn't be opened.`, { bad: true });
    if (apiKey && ids.length) await attempt(() => readDrafts(ids));
  }
  async function convert() {
    setBusy("Reading your list…");
    try {
      const guesses = await readList(apiKey, list, choicesForAi(kid, prefs, items), kid.shoeSize);
      const more = guesses.flatMap((g) => Array.from({ length: g.quantity }, () =>
        blank({ type: g.type, sub: g.sub, description: g.description, brand: g.brand, tags: g.tags, label: g.label, ai: "done" })));
      if (!more.length) toast("No clothes found in that list.", { bad: true });
      else {
        await push(more);
        setList("");
        toast(`${plural(more.length, "item")} ready to check`);
      }
    } catch (e) {
      toast(messageOf(e), { bad: true });
    }
    setBusy("");
  }
  async function saveAll() {
    let n = 0;
    let allShoes = false;
    const ok = await attempt(() => save((d) => {
      // Uses the latest saved version, so nothing typed a moment ago is missed.
      const ready = d.queue?.drafts ?? [];
      n = ready.length;
      allShoes = ready.every((x) => isShoes(categoryOf(x.type, d.prefs)));
      const t = Date.now();
      const items = ready.map((x, i): Item => {
        const s = draftSize(x, categoryOf(x.type, d.prefs).footwear);
        return {
          id: x.id, kidId: kid.id, type: x.type, sub: x.sub, description: x.description.trim(), size: s.size, sizeTo: s.to, sizeSource: s.source, fitsLike: null,
          fitsNow: false, brand: x.brand.trim(), tags: x.tags, location: x.location, gone: false, photoId: x.photoId, createdAt: t + i,
        };
      });
      return { items, queue: null };
    }));
    if (!ok) return;
    toast(`Added ${plural(n, "item")} to ${kid.name}'s wardrobe`);
    location.hash = `#/kid/${kid.id}${allShoes ? "?tab=shoes" : ""}`;
  }

  const reading = drafts.filter((d) => d.ai === "reading").length;
  const unread = drafts.filter((d) => d.photoId && (d.ai === "failed" || d.ai === "none"));
  return (
    <>
      <section className="panel mt-4 space-y-3">
        <h2 className="text-lg">This batch</h2>
        <div className="flex flex-wrap gap-2">
          <Chip on={same(now)} onClick={() => setSize(now)}>Wearing now</Chip>
          <Chip on={same(up)} onClick={() => setSize(up)}>Next size up</Chip>
        </div>
        <SizeRange label="Clothes" shoes={false} from={size.clothing} to={size.clothingTo} onChange={(clothing, clothingTo) => setSize({ ...size, clothing, clothingTo })} />
        <SizeRange label="Shoes and socks" shoes from={size.shoe} to={size.shoeTo} onChange={(shoe, shoeTo) => setSize({ ...size, shoe, shoeTo })} />
        {kid.hasOtherHouse && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Which house?">
            <Chip on={house === "home"} onClick={() => setHouse("home")}>With us</Chip>
            <Chip on={house === "other"} onClick={() => setHouse("other")}>{houseName(kid)}</Chip>
          </div>
        )}
        <details>
          <summary className="min-h-11 content-center text-sm font-bold">Tags for this batch{tags.map((t) => ` · ${t}`)}</summary>
          <TagPicker tags={tags} onChange={setTags} />
        </details>
        <p className="text-xs text-dim">Used for everything you add next. A size read from a label is used instead.</p>
        {stale.length > 0 && (
          <button className="btn btn-soft w-full" onClick={() => attempt(() => save((d) => d.queue ? { queue: { ...d.queue, drafts: d.queue.drafts.map((x) => ({ ...x, ...batch, tags: [...new Set([...x.tags.filter((t) => !x.batchTags.includes(t)), ...tags])] })) } } : {}))}>
            Also use for the {plural(drafts.length, "item")} below
          </button>
        )}
      </section>

      <div className="mt-4 grid grid-cols-3 gap-1 rounded-2xl bg-soft p-1" role="group" aria-label="How do you want to add them?">
        {([["photos", "Photos", Camera], ["tap", "Tap", MousePointerClick], ["list", "Type a list", List]] as const).map(([m, label, Icon]) => (
          <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)} className={`flex min-h-12 items-center justify-center gap-1.5 rounded-xl text-sm font-bold ${mode === m ? "bg-card shadow-sm" : "text-dim"}`}>
            <Icon aria-hidden className="size-4" /> {label}
          </button>
        ))}
      </div>
      <div className="mt-3">
        {mode === "photos" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <PhotoButton camera className="btn btn-main" disabled={!!busy} onFiles={addPhotos}><Camera className="size-5" /> Take a photo</PhotoButton>
              <PhotoButton multiple className="btn btn-line" disabled={!!busy} onFiles={addPhotos}><Images className="size-5" /> Choose photos</PhotoButton>
            </div>
            <p className="mt-2 text-sm text-dim">
              One item per photo. {apiKey ? "Each photo is sent to Claude to be read." : <><a className="font-bold underline" href="#/settings">Add your Claude API key</a> to have photos read for you, or fill in the details yourself.</>}
            </p>
          </>
        )}
        {mode === "tap" && (
          <div className="flex flex-wrap gap-2">
            {categoriesFor(kid, prefs).map((c) => <button key={c.value} className="chip" onClick={() => attempt(() => push([blank({ type: c.value })]))}>+ {c.singular}</button>)}
          </div>
        )}
        {mode === "list" && (
          <div className="space-y-2">
            <Field label="Your list" hint={apiKey ? "The list is sent to Claude to be sorted into items." : "Add your Claude API key in Settings to use this."}>
              <textarea className="field py-2" rows={5} maxLength={MAX_LIST} placeholder={"3 white vests\nNavy school jumper x2\nRed wellies size 8"} value={list} onChange={(e) => setList(e.target.value)} />
            </Field>
            <button className="btn btn-main w-full" disabled={!list.trim() || !!busy || !apiKey} onClick={convert}>Turn into items</button>
          </div>
        )}
        {busy && <p role="status" className="mt-3 flex items-center justify-center gap-2 font-semibold"><LoaderCircle className="size-5 animate-spin" /> {busy}</p>}
      </div>

      {drafts.length > 0 && (
        <section className="mt-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xl">Check {plural(drafts.length, "item")}</h2>
            <button className="btn text-danger" onClick={() => setDiscard(true)}>Discard all</button>
          </div>
          {apiKey && unread.length > 1 && <button className="btn btn-soft mb-3 w-full" onClick={() => attempt(() => readDrafts(unread.map((d) => d.id)))}>Read {unread.length} photos with Claude</button>}
          <div className="grid gap-3">{drafts.map((d, i) => <DraftCard key={d.id} d={d} n={i + 1} kid={kid} />)}</div>
          <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 mt-4 bg-bg/95 p-4">
            <button className="btn btn-main w-full" disabled={reading > 0 || !!busy} onClick={saveAll}>
              {reading ? <><LoaderCircle className="size-5 animate-spin" /> Reading {plural(reading, "photo")}…</> : `Save ${drafts.length} to ${kid.name}'s wardrobe`}
            </button>
          </div>
        </section>
      )}
      {discard && (
        <Confirm title="Discard these items?" action="Discard all" danger onClose={() => setDiscard(false)} onYes={() => save({ queue: null })}>
          <p>{plural(drafts.length, "item")} waiting to be checked will be removed. Saved clothes aren't affected.</p>
        </Confirm>
      )}
    </>
  );
}

function DraftCard({ d, n, kid }: { d: Draft; n: number; kid: Kid }) {
  const { prefs, apiKey } = useData();
  const url = usePhoto(d.photoId);
  const [labelBusy, setLabelBusy] = useState(false);
  const [turning, setTurning] = useState(false);
  const [zoom, setZoom] = useState(false);
  // Local text so typing never waits for storage.
  const [typed, setTyped] = useState<{ description?: string; brand?: string }>({});
  const cat = categoryOf(d.type, prefs);
  const s = draftSize(d, cat.footwear);
  const cats = choicesFor(kid, prefs);
  const edit = (p: Partial<Draft>, field?: string) =>
    void attempt(() => patchDraft(d.id, (x) => ({ ...x, ...p, touched: field && !x.touched.includes(field) ? [...x.touched, field] : x.touched })));
  const text = (field: "description" | "brand", v: string) => { setTyped((t) => ({ ...t, [field]: v })); edit({ [field]: v }, field); };
  const from = { manual: "You chose this", label: `From the label${d.label?.text ? `: "${d.label.text}"` : ""}`, batch: d.label?.text ? `Batch size. The label says "${d.label.text}"` : "Batch size" }[s.source];

  async function remove() {
    const at = data().queue?.drafts.findIndex((x) => x.id === d.id) ?? 0;
    if (await attempt(() => save((x) => (x.queue ? { queue: { ...x.queue, drafts: x.queue.drafts.filter((y) => y.id !== d.id) } } : {}))))
      toast("Removed", {
        undo: () => save((x) => {
          if (x.queue?.drafts.length && x.queue.kidId !== kid.id) throw new Error("Can't undo: you've moved on to another child.");
          return { queue: { kidId: kid.id, drafts: (x.queue?.drafts ?? []).toSpliced(at, 0, d.ai === "reading" ? { ...d, ai: "failed", note: "Reading was interrupted." } : d) } };
        }),
      });
  }
  async function label(files: File[]) {
    setLabelBusy(true);
    try {
      await readDraftLabel(d.id, files[0]!);
    } catch (e) {
      toast(messageOf(e), { bad: true });
    }
    setLabelBusy(false);
  }
  const name = d.description || cat.singular;
  return (
    <article className="panel space-y-3" aria-label={`Item ${n}: ${name}`}>
      <div className="flex gap-3">
        {d.photoId && (
          <div className="shrink-0">
          <button className="block size-24 shrink-0 overflow-hidden rounded-2xl bg-soft" aria-label={`See photo ${n} larger`} onClick={() => setZoom(true)}>
            {url && <img src={url} alt="" className="size-full object-cover" />}
          </button>
          <button className="btn w-24 px-1 text-sm" aria-label={`Rotate photo ${n}`} disabled={turning}
            onClick={async () => { setTurning(true); await attempt(() => turnDraft(d)); setTurning(false); }}>
            <RotateCw className="size-4" /> Rotate
          </button>
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <input className="field" aria-label={`Description, item ${n}`} placeholder="Description" maxLength={120} value={typed.description ?? d.description} onChange={(e) => text("description", e.target.value)} />
          <select className="field" aria-label={`Category, item ${n}`} value={d.type} onChange={(e) => edit({ type: e.target.value, sub: null }, "type")}>
            {!cats.some((c) => c.value === d.type) && <option value={d.type}>{cat.label}</option>}
            {cats.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          {subsOf(d.type, prefs).length > 0 && (
            <select className="field" aria-label={`Sub-category, item ${n}`} value={subOf(d, prefs)?.value ?? ""} onChange={(e) => edit({ sub: e.target.value || null }, "sub")}>
              <option value="">Sub-category not set</option>
              {subsOf(d.type, prefs).map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
          )}
        </div>
        <button className="btn-icon -mr-2 -mt-1" aria-label={`Remove item ${n}`} onClick={remove}><Trash2 className="size-5" /></button>
      </div>
      {d.ai === "reading" && <p role="status" className="flex items-center gap-2 text-sm font-semibold text-primary"><LoaderCircle className="size-4 animate-spin" /> Claude is reading this photo…</p>}
      {d.photoId && (d.ai === "failed" || d.ai === "none") && (
        <div className="flex items-center gap-2 rounded-xl bg-warn py-1 pl-3 pr-1 text-sm font-semibold text-on-warn">
          <span className="flex-1 py-1.5">{d.note || "This photo hasn't been read."}</span>
          {apiKey && <button className="btn underline" onClick={() => attempt(() => readDrafts([d.id]))}>Read it</button>}
        </div>
      )}
      <SizeRange label={cat.footwear ? "Shoe size" : "Size"} shoes={cat.footwear} from={s.size} to={s.to} onChange={(manualSize, manualTo) => edit({ manualSize, manualTo })} />
      <p className={`text-xs font-semibold ${s.source === "label" ? "text-primary" : "text-dim"}`}>{sizeLabel(s.size, s.to)} · {from}</p>
      <div className="grid grid-cols-2 gap-3">
        <PhotoButton camera className="btn btn-soft px-2 text-sm" disabled={labelBusy || !apiKey} onFiles={label}>
          {labelBusy ? <LoaderCircle className="size-4 animate-spin" /> : <ScanText className="size-4" />} {labelBusy ? "Reading…" : "Photograph label"}
        </PhotoButton>
        <PhotoButton className="btn btn-line px-2 text-sm" disabled={labelBusy || !apiKey} onFiles={label}>
          <Images className="size-4" /> Upload label
        </PhotoButton>
      </div>
      <details>
        <summary className="min-h-11 content-center text-sm font-bold">
          More details{[d.brand, ...d.tags, d.location === "other" && houseName(kid)].filter(Boolean).map((x) => ` · ${x}`)}
        </summary>
        <div className="space-y-3 pt-2">
          <Field label="Brand"><input className="field" maxLength={60} value={typed.brand ?? d.brand} onChange={(e) => text("brand", e.target.value)} /></Field>
          <TagPicker tags={d.tags} onChange={(tags) => edit({ tags }, "tags")} />
          {kid.hasOtherHouse && (
            <div className="flex flex-wrap gap-2">
              <Chip on={d.location === "home"} onClick={() => edit({ location: "home" })}>With us</Chip>
              <Chip on={d.location === "other"} onClick={() => edit({ location: "other" })}>{houseName(kid)}</Chip>
            </div>
          )}
        </div>
      </details>
      {zoom && url && <Dialog title={name} onClose={() => setZoom(false)}><img src={url} alt={name} className="w-full rounded-2xl" /></Dialog>}
    </article>
  );
}
