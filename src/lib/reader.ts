// Sends photos to Claude in the background and writes the answers onto the waiting items.
import { AiError, readLabel, readPhoto, type Guess } from "./ai";
import { getPhoto } from "./db";
import { BUILT_IN, categoriesFor, type Category, type Draft, type Kid, type Prefs } from "./domain";
import { shrink } from "./images";
import { data, patchDraft, save } from "./store";

/** What Claude may choose from: this child's categories, and always "Other". */
export function choicesFor(kid: Kid, prefs: Prefs): Category[] {
  const cats = categoriesFor(kid, prefs);
  return cats.some((c) => c.value === "other") ? cats : [...cats, BUILT_IN.find((c) => c.value === "other")!];
}

/** Fills in the fields the user hasn't edited. */
export function applyGuess(d: Draft, g: Guess): Draft {
  const keep = (f: string) => d.touched.includes(f);
  return {
    ...d, ai: "done", note: "",
    type: keep("type") ? d.type : g.type,
    description: keep("description") ? d.description : g.description,
    brand: keep("brand") ? d.brand : d.brand || g.brand,
    occasion: keep("occasion") ? d.occasion : g.occasion,
    label: d.label ?? g.label, // a separate label photo beats a glimpse in the main photo
  };
}

let running = 0;
const waiting: (() => Promise<void>)[] = [];
function pump() {
  while (running < 3 && waiting.length) {
    running++;
    void waiting.shift()!().catch(() => {}).finally(() => { running--; pump(); });
  }
}

export async function readDrafts(ids: string[]) {
  await save((d) =>
    d.queue ? { queue: { ...d.queue, drafts: d.queue.drafts.map((x) => (ids.includes(x.id) ? { ...x, ai: "reading" as const, note: "" } : x)) } } : {},
  );
  for (const id of ids) waiting.push(() => readOne(id));
  pump();
}

async function readOne(id: string) {
  const { queue, kids, prefs, apiKey } = data();
  const draft = queue?.drafts.find((d) => d.id === id);
  const kid = kids.find((k) => k.id === queue?.kidId);
  if (!draft?.photoId || !kid) return; // removed while waiting
  try {
    const blob = await getPhoto(draft.photoId);
    if (!blob) throw new AiError("The photo is missing.");
    const g = await readPhoto(apiKey, await shrink(blob, 768), choicesFor(kid, prefs), kid.shoeSize);
    await patchDraft(id, (d) => applyGuess(d, g));
  } catch (e) {
    const note = e instanceof AiError ? e.message : "The photo couldn't be read.";
    await patchDraft(id, (d) => ({ ...d, ai: "failed", note }));
  }
}

/** Reads a label photo. The label photo itself isn't kept. Returns what was printed on it. */
export async function readDraftLabel(id: string, file: File) {
  const { queue, kids, apiKey } = data();
  const kid = kids.find((k) => k.id === queue?.kidId);
  if (!kid) return;
  let small: Blob;
  try {
    small = await shrink(file, 1568, 0.9);
  } catch {
    throw new AiError("That photo couldn't be opened.");
  }
  const r = await readLabel(apiKey, small, kid.shoeSize);
  if (!r.label.clothing && !r.label.shoe)
    throw new AiError(r.label.text ? `The label says "${r.label.text}", which doesn't match a size here. Choose the size by hand.` : "Couldn't read a size on that label. Try again closer up, or choose the size by hand.");
  await patchDraft(id, (d) => ({
    ...d, label: r.label, manualSize: null, brand: d.touched.includes("brand") ? d.brand : r.brand || d.brand,
  }));
}
