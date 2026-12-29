import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { KidForm } from "../components/KidForm";
import { Avatar, Dialog, plural } from "../components/ui";
import { bandOf, categoryOf, gapsFor, houseName, isShoes, separateTag, sizeLabel } from "../lib/domain";
import { useData } from "../lib/store";

const FORTNIGHT = 14 * 24 * 3600 * 1000;

export function Home() {
  const { kids, items, prefs, lastBackup } = useData();
  const [adding, setAdding] = useState(false);
  if (!kids.length)
    return (
      <>
        <h1 className="text-3xl">Let's add your kids</h1>
        <p className="mb-5 mt-1 text-dim">Start with a name and the sizes they wear now. Everything stays on this phone.</p>
        <div className="panel"><KidForm onDone={() => {}} /></div>
        <p className="mt-4 text-center text-sm">Moving from another phone? <a className="font-bold underline" href="#/settings">Restore a backup</a></p>
      </>
    );
  const unsafe = items.filter((i) => i.createdAt > (lastBackup ?? 0)).length;
  const remind = lastBackup === null ? unsafe >= 10 : unsafe > 0 && Date.now() - lastBackup > FORTNIGHT;
  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-3xl">Your kids</h1>
        <button className="btn btn-line" onClick={() => setAdding(true)}><Plus className="size-4" /> Add child</button>
      </div>
      {remind && (
        <a href="#/settings" className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-warn p-3 text-sm font-semibold text-on-warn">
          {plural(unsafe, "item")} not backed up yet. If this phone is lost, they are too. <span className="shrink-0 underline">Back up</span>
        </a>
      )}
      <div className="grid gap-4">
        {kids.map((k) => {
          const mine = items.filter((i) => i.kidId === k.id && !i.gone && !separateTag(i, prefs));
          const shoes = mine.filter((i) => isShoes(categoryOf(i.type, prefs)));
          const clothes = mine.filter((i) => !shoes.includes(i));
          const gaps = gapsFor(k, items, prefs, "now");
          const later = gapsFor(k, items, prefs, "next").length;
          const count = (b: string) => clothes.filter((i) => bandOf(k, i) === b).length;
          return (
            <section key={k.id} className="panel">
              <a href={`#/kid/${k.id}`} className="flex items-center gap-3">
                <Avatar kid={k} big />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-xl font-bold">{k.name}</span>
                  <span className="block text-sm text-dim">{sizeLabel(k.clothingSize)} · Shoes UK {sizeLabel(k.shoeSize)}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 text-dim" />
              </a>
              <p className="mt-3 text-sm">
                <b>{count("now")}</b> wearing now · <b>{count("next")}</b> in the next size · <b>{shoes.length}</b> {shoes.length === 1 ? "pair" : "pairs"} of shoes
                {k.hasOtherHouse && <> · <b>{mine.filter((i) => i.location === "other").length}</b> at {houseName(k)}</>}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className={`text-sm font-semibold ${gaps.length ? "" : "text-primary"}`}>{gaps.length ? "Short of now:" : "Nothing short right now"}</span>
                {gaps.slice(0, 4).map((g) => (
                  <span key={g.cat.value + (g.sub?.value ?? "")} className="rounded-full bg-accent px-3 py-1 text-xs font-bold text-on-accent">{(g.sub ?? g.cat).label} {g.have}/{g.target}</span>
                ))}
                {gaps.length > 4 && <a href={`#/kid/${k.id}?tab=gaps`} className="px-2 py-1 text-xs font-bold underline">+{gaps.length - 4} more</a>}
              </div>
              <a href={`#/kid/${k.id}?tab=next-gaps`} className="mt-1 inline-flex min-h-11 items-center text-sm text-dim underline">Next size: {later ? plural(later, "gap") : "no gaps"}</a>
              <a className="btn btn-soft mt-4 w-full" href={`#/add?kid=${k.id}`}><Plus className="size-4" /> Add clothes for {k.name}</a>
            </section>
          );
        })}
      </div>
      {adding && <Dialog title="Add a child" onClose={() => setAdding(false)}><KidForm onDone={() => setAdding(false)} /></Dialog>}
    </>
  );
}
