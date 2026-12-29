import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { currentDraft, currentItem, currentPrefs, type Draft, type Item, type Kid, type Prefs } from "./domain";

export type Queue = { kidId: string; drafts: Draft[] };
export type Photo = { id: string; blob: Blob };

interface Schema extends DBSchema {
  kids: { key: string; value: Kid };
  items: { key: string; value: Item };
  photos: { key: string; value: Photo };
  kv: { key: string; value: unknown };
}
export type Data = {
  kids: Kid[];
  items: Item[];
  prefs: Prefs;
  queue: Queue | null;
  apiKey: string;
  lastBackup: number | null;
};

let opening: Promise<IDBPDatabase<Schema>> | null = null;
export function db() {
  opening ??= openDB<Schema>("little-wardrobe", 1, {
    upgrade(d) {
      d.createObjectStore("kids", { keyPath: "id" });
      d.createObjectStore("items", { keyPath: "id" });
      d.createObjectStore("photos", { keyPath: "id" });
      d.createObjectStore("kv");
    },
  }).catch((e) => {
    opening = null; // so Retry really retries
    throw e;
  });
  return opening;
}

export async function loadAll(): Promise<Data> {
  const t = (await db()).transaction(["kids", "items", "kv"]);
  const kv = t.objectStore("kv");
  const [kids, items, prefs, queue, apiKey, lastBackup] = await Promise.all([
    t.objectStore("kids").getAll(),
    t.objectStore("items").getAll(),
    kv.get("prefs"),
    kv.get("queue"),
    kv.get("apiKey"),
    kv.get("lastBackup"),
  ]);
  return {
    kids: kids.sort((a, b) => a.createdAt - b.createdAt),
    items: items.map(currentItem).sort((a, b) => b.createdAt - a.createdAt),
    prefs: currentPrefs(prefs as Prefs | undefined),
    queue: queue ? { ...(queue as Queue), drafts: (queue as Queue).drafts.map(currentDraft) } : null,
    apiKey: (apiKey as string | undefined) ?? "",
    lastBackup: (lastBackup as number | undefined) ?? null,
  };
}

export type Change = {
  kids?: Kid[];
  items?: Item[];
  photos?: Photo[];
  removeKids?: string[];
  removeItems?: string[];
  prefs?: Prefs;
  queue?: Queue | null;
  apiKey?: string;
  lastBackup?: number;
  /** Empty the wardrobe first (restore). The API key is left alone. */
  replaceAll?: boolean;
};

/** Everything in one transaction: it all saves, or none of it does. */
export async function write(c: Change) {
  const t = (await db()).transaction(["kids", "items", "photos", "kv"], "readwrite");
  const [kids, items, photos, kv] = [t.objectStore("kids"), t.objectStore("items"), t.objectStore("photos"), t.objectStore("kv")];
  const ops: Promise<unknown>[] = [];
  try {
    if (c.replaceAll) ops.push(kids.clear(), items.clear(), photos.clear(), kv.delete("queue"), kv.delete("prefs"));
    for (const id of c.removeKids ?? []) ops.push(kids.delete(id));
    for (const id of c.removeItems ?? []) ops.push(items.delete(id));
    for (const k of c.kids ?? []) ops.push(kids.put(k));
    for (const i of c.items ?? []) ops.push(items.put(i));
    for (const p of c.photos ?? []) ops.push(photos.put(p));
    for (const key of ["prefs", "queue", "apiKey", "lastBackup"] as const)
      if (c[key] !== undefined) ops.push(kv.put(c[key], key));
    await Promise.all([...ops, t.done]);
  } catch (e) {
    // Undo whatever had already been queued, and swallow the knock-on rejections.
    ops.forEach((o) => o.catch(() => {}));
    t.done.catch(() => {});
    try {
      t.abort();
    } catch {
      // already aborted
    }
    throw e;
  }
}

export async function getPhoto(id: string) {
  return (await (await db()).get("photos", id))?.blob ?? null;
}

/** Photos of deleted items are kept for Undo, then cleared the next time the app starts. */
export async function clearUnusedPhotos() {
  const t = (await db()).transaction(["items", "photos", "kv"], "readwrite");
  const [items, queue, ids] = await Promise.all([
    t.objectStore("items").getAll(),
    t.objectStore("kv").get("queue") as Promise<Queue | null | undefined>,
    t.objectStore("photos").getAllKeys(),
  ]);
  const used = new Set([...items.map((i) => i.photoId), ...(queue?.drafts ?? []).map((d) => d.photoId)]);
  await Promise.all([...ids.filter((id) => !used.has(id)).map((id) => t.objectStore("photos").delete(id)), t.done]);
}
