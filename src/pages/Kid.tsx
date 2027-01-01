import { useState } from "react";
import { Check as Tick, Pencil, Plus, Shirt } from "lucide-react";
import { ItemEdit } from "../components/ItemEdit";
import { KidForm } from "../components/KidForm";
import { Avatar, Chip, Confirm, Dialog, attempt, plural, toast, usePhoto } from "../components/ui";
import {
  BUILT_IN, activeCategories, alsoNext, bandOf, categoryOf, gapsFor, houseName, isShoes, maybeSmall, moveUp, needsSizeCheck, nextSize, separateTag, sizeLabel, sizeOrder, sizeShort, subOf, subsOf,
  type Gap, type Item, type Kid, type Prefs, type When,
} from "../lib/domain";
import { save, useData } from "../lib/store";

type Tab = "now" | "next" | "older" | "shoes" | "gaps";

export function KidPage({ id }: { id: string }) {
  const { kids, items, prefs } = useData();
  const kid = kids.find((k) => k.id === id);
  const [tab, setTab] = useState<Tab>(/tab=(next-)?gaps$/.test(location.hash) ? "gaps" : location.hash.endsWith("tab=shoes") ? "shoes" : "now");
  const [when, setWhen] = useState<When>(location.hash.endsWith("tab=next-gaps") ? "next" : "now");
  const [house, setHouse] = useState<"all" | "home" | "other">("all");
  const [tags, setTags] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[] | null>(null); // null when not selecting
  const [editing, setEditing] = useState<Item | null>(null);
  const [editKid, setEditKid] = useState(false);
  const [moving, setMoving] = useState<"clothes" | "shoes" | null>(null);
  const [passing, setPassing] = useState<"gone" | "choose" | Kid | null>(null);

  if (!kid) return <p className="py-10 text-center text-dim">That child isn't here any more. <a className="underline" href="#/">See all kids</a></p>;

  const mine = items.filter((i) => i.kidId === kid.id && !i.gone);
  const gaps = { now: gapsFor(kid, items, prefs, "now"), next: gapsFor(kid, items, prefs, "next") };
  const allTags = [...new Set(mine.flatMap((i) => i.tags))].sort();
  const activeTags = tags.filter((t) => allTags.includes(t));
  const where = kid.hasOtherHouse ? house : "all";
  const tabOf = (i: Item): Tab => (isShoes(categoryOf(i.type, prefs)) ? "shoes" : bandOf(kid, i));
  const count = (t: Tab) => mine.filter((i) => tabOf(i) === t && !separateTag(i, prefs)).length;
  const shown = mine.filter((i) =>
    tabOf(i) === tab && (where === "all" || i.location === where) && (!activeTags.length || activeTags.some((t) => i.tags.includes(t))));
  const others = kids.filter((k) => k.id !== kid.id);
  const chosen = mine.filter((i) => picked?.includes(i.id));
  const stopSelecting = () => { setPicked(null); setPassing(null); };

  async function change(next: Item[], message: string) {
    const before = chosen;
    await save({ items: next });
    toast(message, { undo: () => save({ items: before }) });
    stopSelecting();
  }
  const away = (to: Item["location"]) => chosen.filter((i) => i.location !== to);
  const moveHouse = (to: Item["location"]) =>
    attempt(() => change(away(to).map((i) => ({ ...i, location: to })), `${plural(away(to).length, "item")} moved to ${to === "home" ? "us" : houseName(kid)}`));

  const tabs: [Tab, string, number][] = [
    ["now", "Now", count("now")],
    ["next", "Next size", count("next")],
    ["older", "Older", count("older")],
    ["shoes", "Shoes", count("shoes")],
    ["gaps", "Gaps", gaps.now.length],
  ];
  return (
    <>
      <div className="flex items-center gap-3">
        <Avatar kid={kid} big />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl">{kid.name}</h1>
          <p className="text-sm text-dim">{sizeLabel(kid.clothingSize)} · Shoes UK {sizeLabel(kid.shoeSize)}</p>
        </div>
        <button className="btn-icon" aria-label={`Edit ${kid.name}`} onClick={() => setEditKid(true)}><Pencil className="size-5" /></button>
      </div>

      <div className="mt-4 grid grid-cols-5 gap-1 rounded-2xl bg-soft p-1" role="group" aria-label="Show">
        {tabs.map(([t, label, n]) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)} className={`min-h-12 rounded-xl px-0.5 text-[0.8125rem] font-bold leading-tight ${tab === t ? "bg-card shadow-sm" : "text-dim"}`}>
            {label}<span className="block text-xs font-semibold">{n}</span>
          </button>
        ))}
      </div>

      {tab === "gaps" ? <Gaps kid={kid} gaps={gaps} when={when} onWhen={setWhen} onMove={setMoving} /> : (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            {kid.hasOtherHouse && ([["all", "All"], ["home", "With us"], ["other", houseName(kid)]] as const).map(([v, l]) => <Chip key={v} on={house === v} onClick={() => setHouse(v)}>{l}</Chip>)}
          </div>
          {allTags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Filter by tag">
              {allTags.map((t) => <Chip key={t} on={activeTags.includes(t)} onClick={() => setTags(activeTags.includes(t) ? activeTags.filter((x) => x !== t) : [...activeTags, t])}>{t}</Chip>)}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <a className="btn btn-main flex-1" href={`#/add?kid=${kid.id}${tab === "next" ? "&size=next" : ""}`}><Plus className="size-4" /> {tab === "shoes" ? "Add shoes" : "Add clothes"}</a>
            {mine.length > 0 && <button className="btn btn-line flex-1" onClick={() => setPicked(picked ? null : [])}>{picked ? "Stop selecting" : "Select items"}</button>}
          </div>
          {shown.length === 0 && <p className="py-10 text-center text-dim">{mine.some((i) => tabOf(i) === tab) ? "Nothing matches those filters." : "Nothing here yet."}</p>}
          <Groups items={shown} prefs={prefs} kid={kid} picked={picked}
            onTap={(i) => picked ? setPicked(picked.includes(i.id) ? picked.filter((x) => x !== i.id) : [...picked, i.id]) : setEditing(i)} />
        </>
      )}

      {picked && tab !== "gaps" && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 mt-4 rounded-2xl border bg-card p-3 shadow-lg">
          <div className="mb-1 flex items-center justify-between gap-2">
            <p role="status" className="text-sm font-bold">{chosen.length ? `${plural(chosen.length, "item")} selected` : "Tap the things to move"}</p>
            {shown.some((i) => !picked.includes(i.id))
              ? <button className="btn px-2 text-sm underline" onClick={() => setPicked([...new Set([...picked, ...shown.map((i) => i.id)])])}>Select all shown</button>
              : chosen.length > 0 && <button className="btn px-2 text-sm underline" onClick={() => setPicked([])}>Select none</button>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {kid.hasOtherHouse && <>
              <button className="btn btn-main px-2 text-sm" disabled={!away("other").length} onClick={() => moveHouse("other")}><span className="truncate">Move to {houseName(kid)}</span></button>
              <button className="btn btn-main px-2 text-sm" disabled={!away("home").length} onClick={() => moveHouse("home")}>Move to us</button>
            </>}
            {others.length > 0 && <button className="btn btn-soft px-2 text-sm" disabled={!chosen.length} onClick={() => setPassing("choose")}>To another child</button>}
            <button className={`btn btn-soft px-2 text-sm ${others.length ? "" : "col-span-2"}`} disabled={!chosen.length} onClick={() => setPassing("gone")}>Give away</button>
          </div>
        </div>
      )}

      {editing && <ItemEdit item={editing} kid={kid} onClose={() => setEditing(null)} />}
      {editKid && <Dialog title={`Edit ${kid.name}`} onClose={() => setEditKid(false)}><KidForm kid={kid} onDone={() => setEditKid(false)} /></Dialog>}
      {moving && <MoveUp kid={kid} items={items} kind={moving} onClose={() => setMoving(null)} />}
      {passing === "gone" && (
        <Confirm title={`Give away ${plural(chosen.length, "item")}?`} action="Give away" onClose={() => setPassing(null)}
          onYes={() => change(chosen.map((i) => ({ ...i, gone: true })), `${plural(chosen.length, "item")} given away`)}>
          <p>You can find them again in Settings, under Given away.</p>
        </Confirm>
      )}
      {passing === "choose" && (
        <Dialog title="Move to which child?" onClose={() => setPassing(null)}>
          <div className="grid gap-2">{others.map((k) => <button key={k.id} className="btn btn-line justify-start" onClick={() => setPassing(k)}><Avatar kid={k} /> {k.name}</button>)}</div>
        </Dialog>
      )}
      {passing !== null && typeof passing === "object" && (
        <Confirm title={`Move to ${passing.name}?`} action="Move" onClose={() => setPassing(null)}
          onYes={() => change(chosen.map((i) => ({ ...i, kidId: passing.id, location: "home", fitsNow: false })), `${plural(chosen.length, "item")} moved to ${passing.name}`)}>
          <p>{plural(chosen.length, "item")} will move from {kid.name}'s wardrobe to {passing.name}'s.</p>
        </Confirm>
      )}
    </>
  );
}

function Groups({ items, prefs, kid, picked, onTap }: { items: Item[]; prefs: Prefs; kid: Kid; picked: string[] | null; onTap: (i: Item) => void }) {
  const order = [...activeCategories(prefs), ...BUILT_IN].map((c) => c.value);
  const groups = new Map<string, Item[]>();
  const apart = prefs.separateTags.map((tag) => ({ tag, list: items.filter((i) => separateTag(i, prefs) === tag) })).filter((g) => g.list.length);
  const type = (i: Item) => order.indexOf(categoryOf(i.type, prefs).value);
  const card = (i: Item) => (
    <Card key={i.id} item={i} kid={kid} name={i.description || (subOf(i, prefs)?.label ?? categoryOf(i.type, prefs).singular)} sub={subOf(i, prefs)?.label}
      check={needsSizeCheck(i, prefs)} shoes={isShoes(categoryOf(i.type, prefs))} picked={picked ? picked.includes(i.id) : null} onTap={() => onTap(i)} />
  );
  for (const i of items) {
    if (separateTag(i, prefs)) continue;
    const v = categoryOf(i.type, prefs).value;
    groups.set(v, [...(groups.get(v) ?? []), i]);
  }
  return <>{[...groups].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([v, all]) => {
    // In sub-category order, with a count of each that follows the filters.
    const subs = subsOf(v, prefs);
    const at = (i: Item) => { const n = subs.findIndex((s) => s.value === i.sub); return n < 0 ? subs.length : n; };
    const bySize = isShoes(categoryOf(v, prefs));
    const list = [...all].sort((a, b) => (bySize ? sizeOrder(a) - sizeOrder(b) : at(a) - at(b)));
    const counts = [...subs.map((s) => s.label), "Not set"].map((label, n) => ({ label, n: list.filter((i) => at(i) === n).length })).filter((c) => c.n);
    return (
    <section key={v} className="mt-5">
      <h2 className="mb-2 text-lg">{categoryOf(v, prefs).label} <span className="text-sm text-dim">{list.length}</span></h2>
      {subs.length > 0 && <p className="-mt-1 mb-2 text-sm font-semibold text-dim">{counts.map((c) => `${c.label} ${c.n}`).join(" · ")}</p>}
      <div className="grid grid-cols-2 gap-3">
        {list.map(card)}
      </div>
    </section>
    );
  })}
  {apart.map(({ tag, list }) => (
    <section key={`tag ${tag}`} className="mt-8 border-t pt-4">
      <h2 className="text-lg">{tag[0]!.toUpperCase() + tag.slice(1)} <span className="text-sm text-dim">{list.length}</span></h2>
      <p className="mb-2 text-sm text-dim">Kept separate, so not in the counts or gaps.</p>
      <div className="grid grid-cols-2 gap-3">{list.sort((a, b) => type(a) - type(b) || sizeOrder(a) - sizeOrder(b)).map(card)}</div>
    </section>
  ))}</>;
}

function Card({ item, kid, name, sub, check, shoes, picked, onTap }: { item: Item; kid: Kid; name: string; sub?: string; check: boolean; shoes: boolean; picked: boolean | null; onTap: () => void }) {
  const url = usePhoto(item.photoId);
  return (
    <button onClick={onTap} aria-pressed={picked ?? undefined}
      className={`relative flex flex-col overflow-hidden rounded-2xl border bg-card text-left ${picked ? "ring-3 ring-primary" : ""}`}>
      {url ? <img src={url} alt="" className="aspect-square w-full bg-soft object-cover" />
        : <span className={`flex items-center justify-center bg-soft text-dim ${item.photoId ? "aspect-square w-full" : "h-20 w-full"}`}><Shirt aria-hidden className="size-8 opacity-40" /></span>}
      {picked && <span className="absolute right-2 top-2 rounded-full bg-primary p-1 text-on-primary"><Tick className="size-4" /></span>}
      <span className="block w-full p-2.5">
        <span className="block truncate text-sm font-bold">{name}</span>
        {item.brand && <span className="block truncate text-xs text-dim">{item.brand}</span>}
        <span className="mt-1.5 flex flex-wrap gap-1">
          <span className="tag bg-soft">{sizeShort(item.size, item.sizeTo)}{item.fitsLike && ` → fits ${sizeShort(item.fitsLike)}`}</span>
          {sub && sub !== name && <span className="tag bg-soft">{sub}</span>}
          {check && <span className="tag bg-warn text-on-warn">Check size</span>}
          {shoes && !item.fitsNow && !maybeSmall(kid, item) && (
            <span className={`tag ${bandOf(kid, item) === "now" ? "bg-primary text-on-primary" : "border"}`}>{{ now: "Fits now", next: "Next size", older: "For later" }[bandOf(kid, item)]}</span>
          )}
          {alsoNext(kid, item) && <span className="tag bg-accent text-on-accent">Also fits next size</span>}
          {maybeSmall(kid, item) && <span className="tag bg-danger text-on-primary">Too small?</span>}
          {item.fitsNow && <span className="tag bg-primary text-on-primary">Fits now</span>}
          {item.location === "other" && <span className="tag bg-warn text-on-warn">{houseName(kid)}</span>}
          {item.tags.map((t) => <span key={t} className="tag border font-semibold">{t}</span>)}
        </span>
      </span>
    </button>
  );
}

function Gaps({ kid, gaps, when, onWhen, onMove }: { kid: Kid; gaps: Record<When, Gap[]>; when: When; onWhen: (w: When) => void; onMove: (k: "clothes" | "shoes") => void }) {
  const clothes = nextSize(kid.clothingSize), shoes = nextSize(kid.shoeSize);
  return (
    <div className="mt-4 space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-soft p-1" role="group" aria-label="Gaps for">
        {(["now", "next"] as const).map((w) => (
          <button key={w} aria-pressed={when === w} onClick={() => onWhen(w)} className={`min-h-12 rounded-xl text-sm font-bold ${when === w ? "bg-card shadow-sm" : "text-dim"}`}>
            {w === "now" ? "Fits now" : "Next size"} · {gaps[w].length}
          </button>
        ))}
      </div>
      <p className="text-sm text-dim">
        {when === "now"
          ? `What ${kid.name} is short of today (${sizeLabel(kid.clothingSize)}). Clothes at both houses count. Anything marked "Too small?" doesn't.`
          : `What ${kid.name} still needs in the next size up${clothes ? ` (${sizeLabel(clothes)})` : ""}. Clothes at both houses count, and so do things worn now that also fit the next size.`}
      </p>
      {gaps[when].length === 0 && <p className="py-6 text-center font-semibold text-primary">{when === "now" ? `No gaps. ${kid.name} has enough for now.` : "No gaps. The next size is ready."}</p>}
      {gaps[when].map((g) => (
        <div key={g.cat.value + (g.sub?.value ?? "")} className="panel flex items-center gap-3 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex justify-between gap-2 text-sm font-bold"><span>{g.sub ? `${g.cat.label}: ${g.sub.label}` : g.cat.label}</span><span>{g.have} of {g.target}</span></div>
            <progress className="bar mt-1" max={g.target} value={g.have} aria-label={`${(g.sub ?? g.cat).label}: ${g.have} of ${g.target}`} />
            <div className="text-xs text-dim">{sizeLabel(g.size!)}</div>
          </div>
          <a className="btn-icon bg-soft" aria-label={`Add ${(g.sub ?? g.cat).label}`} href={`#/add?kid=${kid.id}&size=${when}`}><Plus className="size-5" /></a>
        </div>
      ))}
      <div className="grid gap-2 pt-3">
        <button className="btn btn-line" disabled={!clothes} onClick={() => onMove("clothes")}>Move clothes up a size</button>
        <button className="btn btn-line" disabled={!shoes} onClick={() => onMove("shoes")}>Move shoes up a size</button>
      </div>
    </div>
  );
}

function MoveUp({ kid, items, kind, onClose }: { kid: Kid; items: Item[]; kind: "clothes" | "shoes"; onClose: () => void }) {
  const r = moveUp(kid, items, kind);
  if (!r) return null;
  const to = sizeLabel(kind === "shoes" ? r.kid.shoeSize : r.kid.clothingSize);
  return (
    <Confirm title={`Move ${kid.name}'s ${kind} up to ${to}?`} action="Move up" onClose={onClose}
      onYes={async () => {
        const before = { kids: [kid], items: items.filter((i) => r.items.some((x) => x.id === i.id)) };
        await save({ kids: [r.kid], items: r.items });
        toast(`${kid.name} is now in ${to}`, { undo: () => save(before) });
      }}>
      <p>The next size becomes what {kid.name} wears now. Smaller {kind} stay in the wardrobe, marked "Too small?", until you give them away or move them.</p>
    </Confirm>
  );
}
