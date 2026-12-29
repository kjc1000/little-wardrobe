// Sends photos to Claude in the background and writes the answers onto the waiting items.
import { AiError, readLabel, readPhoto, type Choices, type Guess } from "./ai";
import { getPhoto, type Photo } from "./db";
import { BUILT_IN, TAGS, categoriesFor, type Category, type Draft, type Item, type Kid, type Prefs } from "./domain";
import { rotate, shrink } from "./images";
import { data, patchDraft, save } from "./store";

/** What Claude may choose from: this child's categories, and always "Other". */
export function choicesFor(kid: Kid, prefs: Prefs): Category[] {
  const cats = categoriesFor(kid, prefs);
  return cats.some((c) => c.value === "other") ? cats : [...cats, BUILT_IN.find((c) => c.value === "other")!];
}

export function choicesForAi(kid: Kid, prefs: Prefs, items: Item[]): Choices {
  const tags = [...new Set([...TAGS, ...items.flatMap((i) => i.tags)])].slice(0, 40);
  return { cats: choicesFor(kid, prefs), prefs, tags };
}

/** Fills in the fields the user hasn't edited. */
export function applyGuess(d: Draft, g: Guess): Draft {
  const keep = (f: string) => d.touched.includes(f);
  const type = keep("type") ? d.type : g.type;
  return {
    ...d, ai: "done", note: "",
    type,
    sub: keep("sub") || type !== g.type ? d.sub : g.sub,
    tags: keep("tags") ? d.tags : [...new Set([...d.tags, ...g.tags])],
    description: keep("description") ? d.description : g.description,
    brand: keep("brand") ? d.brand : d.brand || g.brand,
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
  const { queue, kids, prefs, items, apiKey } = data();
  const draft = queue?.drafts.find((d) => d.id === id);
  const kid = kids.find((k) => k.id === queue?.kidId);
  if (!draft?.photoId || !kid) return; // removed while waiting
  try {
    const blob = await getPhoto(draft.photoId);
    if (!blob) throw new AiError("The photo is missing.");
    const { guess, turn } = await readPhoto(apiKey, await shrink(blob, 768), choicesForAi(kid, prefs, items), kid.shoeSize);
    // If turning fails, the photo just stays as it was.
    const turned: Photo | null = turn ? await rotate(blob, turn).then((b) => ({ id: crypto.randomUUID(), blob: b }), () => null) : null;
    await swapPhoto(id, draft.photoId, turned, (d) => applyGuess(d, guess));
  } catch (e) {
    const note = e instanceof AiError ? e.message : "The photo couldn't be read.";
    await patchDraft(id, (d) => ({ ...d, ai: "failed", note }));
  }
}

/** Updates a waiting item, and its photo too unless that has been turned by hand or replaced meanwhile. */
function swapPhoto(id: string, from: string, photo: Photo | null, fn: (d: Draft) => Draft) {
  return save((s) => {
    const d = s.queue?.drafts.find((x) => x.id === id);
    if (!s.queue || !d) return {};
    const use = photo && d.photoId === from && !d.touched.includes("photo");
    const next = { ...fn(d), ...(use ? { photoId: photo.id } : {}) };
    return { photos: use ? [photo] : [], queue: { ...s.queue, drafts: s.queue.drafts.map((x) => (x.id === id ? next : x)) } };
  });
}

/** The Rotate button. Once used, Claude no longer turns this photo. */
export async function turnDraft(d: Draft) {
  const blob = d.photoId && (await getPhoto(d.photoId));
  if (!d.photoId || !blob) throw new Error("The photo is missing.");
  const photo = { id: crypto.randomUUID(), blob: await rotate(blob, 90) };
  await save((s) => {
    if (!s.queue?.drafts.some((x) => x.id === d.id)) return {};
    return {
      photos: [photo],
      queue: { ...s.queue, drafts: s.queue.drafts.map((x) => (x.id === d.id ? { ...x, photoId: photo.id, touched: [...new Set([...x.touched, "photo"])] } : x)) },
    };
  });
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
    ...d, label: r.label, manualSize: null, manualTo: null, brand: d.touched.includes("brand") ? d.brand : r.brand || d.brand,
  }));
}
