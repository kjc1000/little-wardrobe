import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { getPhoto, type Change, type Data, type Photo } from "./db";
import { COLORS, isKnownSize, isShoeSize, type Item, type Kid, type Prefs } from "./domain";

const APP = "little-wardrobe";
const VERSION = 1;

/** One zip with data.json and the photos. The API key and unsaved items are left out on purpose. */
export async function makeBackup(d: Pick<Data, "kids" | "items" | "prefs">, now = Date.now()): Promise<Blob> {
  const files: Zippable = {};
  for (const i of d.items) {
    const blob = i.photoId && (await getPhoto(i.photoId));
    if (blob) files[`photos/${i.photoId}.jpg`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
  }
  files["data.json"] = strToU8(JSON.stringify({ app: APP, version: VERSION, savedAt: now, kids: d.kids, items: d.items, prefs: d.prefs }));
  // The sync versions avoid background workers, which the security policy blocks.
  return new Blob([zipSync(files) as BlobPart], { type: "application/zip" });
}

export type Restore = { savedAt: number; change: Change; kids: number; items: number; photos: number; missingPhotos: number };

type Raw = Record<string, unknown>;
const bad = () => new Error("This backup is damaged, so nothing was changed.");
const text = (v: unknown) => (typeof v === "string" ? v : "");
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const need = (v: unknown) => {
  if (typeof v !== "string" || !v) throw bad();
  return v;
};
const list = (v: unknown): Raw[] => {
  if (!Array.isArray(v) || v.some((x) => !x || typeof x !== "object")) throw bad();
  return v as Raw[];
};
const targets = (v: unknown) =>
  Object.fromEntries(Object.entries((v ?? {}) as Raw).filter((e): e is [string, number] => typeof e[1] === "number" && e[1] >= 0));

function kid(r: Raw): Kid {
  if (!isKnownSize(r.clothingSize) || !isKnownSize(r.shoeSize) || isShoeSize(r.clothingSize) || !isShoeSize(r.shoeSize)) throw bad();
  return {
    id: need(r.id), name: need(r.name), color: COLORS.includes(text(r.color)) ? text(r.color) : "coral",
    clothingSize: r.clothingSize, shoeSize: r.shoeSize,
    hasOtherHouse: r.hasOtherHouse === true, otherHouseLabel: text(r.otherHouseLabel),
    offCategories: strings(r.offCategories), targets: targets(r.targets), createdAt: time(r.createdAt),
  };
}
function item(r: Raw): Item {
  if (!isKnownSize(r.size)) throw bad();
  return {
    id: need(r.id), kidId: need(r.kidId), type: need(r.type), description: text(r.description), size: r.size,
    sizeSource: r.sizeSource === "label" || r.sizeSource === "manual" ? r.sizeSource : "batch",
    fitsLike: isKnownSize(r.fitsLike) ? r.fitsLike : null, fitsNow: r.fitsNow === true, brand: text(r.brand),
    occasion: r.occasion === "school" || r.occasion === "occasion" ? r.occasion : "casual",
    tags: strings(r.tags), location: r.location === "other" ? "other" : "home", gone: r.gone === true,
    photoId: text(r.photoId) || null, createdAt: time(r.createdAt),
  };
}

/** Reads and checks the whole file before anything on the phone is touched. */
export async function readBackup(file: Blob): Promise<Restore> {
  let files: Record<string, Uint8Array>;
  let raw: Raw;
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()));
    raw = JSON.parse(strFromU8(files["data.json"]!));
  } catch {
    throw new Error("That isn't a Little Wardrobe backup, or it's damaged.");
  }
  if (raw?.app !== APP) throw new Error("That isn't a Little Wardrobe backup.");
  if (typeof raw.version !== "number" || raw.version > VERSION)
    throw new Error("This backup is from a newer version of the app. Update the app, then try again.");

  const kids = list(raw.kids).map(kid);
  const ids = new Set(kids.map((k) => k.id));
  const photos: Photo[] = [];
  let missingPhotos = 0;
  const items = list(raw.items).map(item).map((i) => {
    if (!ids.has(i.kidId)) throw bad();
    if (!i.photoId) return i;
    const bytes = files[`photos/${i.photoId}.jpg`];
    if (!bytes) {
      missingPhotos++;
      return { ...i, photoId: null };
    }
    photos.push({ id: i.photoId, blob: new Blob([bytes as BlobPart], { type: "image/jpeg" }) });
    return i;
  });
  const p = (raw.prefs ?? {}) as Raw;
  const prefs: Prefs = {
    custom: list(p.custom ?? []).map((c) => ({ value: need(c.value), label: need(c.label), footwear: c.footwear === true })),
    hidden: strings(p.hidden),
    targets: targets(p.targets),
  };
  const savedAt = time(raw.savedAt);
  return {
    savedAt, kids: kids.length, items: items.length, photos: photos.length, missingPhotos,
    change: { replaceAll: true, kids, items, photos, prefs, lastBackup: savedAt },
  };
}
