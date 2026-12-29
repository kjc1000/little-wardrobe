// Pure wardrobe rules: categories, sizes, grouping and gaps. No storage or UI in here.

export type Location = "home" | "other";
export type SizeSource = "batch" | "label" | "manual";

export type Kid = {
  id: string;
  name: string;
  color: string;
  clothingSize: string;
  shoeSize: string;
  hasOtherHouse: boolean;
  otherHouseLabel: string;
  /** Categories switched OFF for this child, so new categories show up by default. */
  offCategories: string[];
  /** Next-size targets that differ from the defaults. */
  targets: Record<string, number>;
  createdAt: number;
};

export type Item = {
  id: string;
  kidId: string;
  type: string;
  /** Sub-category, such as "joggers" within trousers. */
  sub: string | null;
  description: string;
  size: string;
  /** The largest size covered, when one item covers several (8-10 years is 8-9 to 9-10). */
  sizeTo: string | null;
  sizeSource: SizeSource;
  fitsLike: string | null;
  fitsNow: boolean;
  brand: string;
  tags: string[];
  location: Location;
  gone: boolean;
  photoId: string | null;
  createdAt: number;
};

export type CustomCategory = { value: string; label: string; footwear: boolean };
export type Sub = { value: string; label: string };
export type Prefs = {
  custom: CustomCategory[];
  hidden: string[];
  /** Keyed by category, or by "category/sub-category". */
  targets: Record<string, number>;
  subs: Record<string, Sub[]>;
  /** Items with one of these tags are shown on their own and never counted. */
  separateTags: string[];
};
export const DEFAULT_SUBS: Record<string, Sub[]> = {
  trousers: [
    { value: "joggers", label: "Joggers" },
    { value: "leggings", label: "Leggings" },
    { value: "jeans", label: "Jeans" },
  ],
};
export const EMPTY_PREFS: Prefs = { custom: [], hidden: [], targets: {}, subs: DEFAULT_SUBS, separateTags: ["christmas"] };

export type Category = { value: string; label: string; singular: string; target: number; footwear: boolean };

const cat = (value: string, label: string, singular: string, target: number, footwear = false): Category => ({
  value, label, singular, target, footwear,
});

export const BUILT_IN: Category[] = [
  cat("tshirt", "T-shirts", "T-shirt", 5),
  cat("longsleeve", "Long-sleeve tops", "Long-sleeve top", 4),
  cat("jumper", "Jumpers & hoodies", "Jumper", 3),
  cat("trousers", "Trousers & leggings", "Trousers", 5),
  cat("shorts", "Shorts", "Shorts", 2),
  cat("dress", "Dresses & skirts", "Dress / skirt", 0),
  cat("pyjamas", "Pyjamas", "Pyjamas", 3),
  cat("coat", "Coats & jackets", "Coat", 1),
  cat("underwear", "Underwear", "Underwear", 7),
  cat("socks", "Socks", "Socks", 7, true),
  cat("trainers", "Trainers", "Trainers", 1, true),
  cat("shoes-casual", "Casual shoes", "Casual shoes", 1, true),
  cat("sandals", "Sandals & crocs", "Sandals / crocs", 1, true),
  cat("swimwear", "Swimwear", "Swimwear", 1),
  cat("other", "Other", "Other", 0),
];
const OTHER = BUILT_IN[BUILT_IN.length - 1]!;

export const TAGS = ["nursery", "school", "holiday", "smart", "summer", "winter", "christmas", "hand-me-down"];
export const COLORS = ["coral", "sage", "sky", "sun"];

export function slugify(label: string) {
  return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Everything the user can pick from: built-ins that aren't hidden, plus their own. */
export function activeCategories(p: Prefs): Category[] {
  return [
    ...BUILT_IN.filter((c) => !p.hidden.includes(c.value)),
    ...p.custom
      .filter((c) => !BUILT_IN.some((b) => b.value === c.value))
      .map((c) => ({ ...c, singular: c.label, target: 0 })),
  ];
}
export function categoriesFor(kid: Kid, p: Prefs) {
  return activeCategories(p).filter((c) => !kid.offCategories.includes(c.value));
}
/** Hidden built-ins keep their name; deleted custom categories show as "Other". */
export function categoryOf(type: string, p: Prefs): Category {
  return activeCategories(p).find((c) => c.value === type) ?? BUILT_IN.find((c) => c.value === type) ?? OTHER;
}
export function defaultTarget(c: Category, p: Prefs) {
  return p.targets[c.value] ?? c.target;
}
export function targetFor(kid: Kid, c: Category, p: Prefs) {
  return kid.targets[c.value] ?? defaultTarget(c, p);
}
/** Shoes have their own tab. Socks use shoe sizes but stay with the clothes. */
export const isShoes = (c: Category) => c.footwear && c.value !== "socks";
/** The tag that keeps this item apart from the everyday clothes, if any. */
export const separateTag = (i: Pick<Item, "tags">, p: Prefs) => p.separateTags.find((t) => i.tags.includes(t)) ?? null;
export const subsOf = (type: string, p: Prefs): Sub[] => p.subs[type] ?? [];
/** Null when it isn't set, or when that sub-category has since been removed. */
export const subOf = (i: { type: string; sub: string | null }, p: Prefs) => subsOf(i.type, p).find((s) => s.value === i.sub) ?? null;
export const subKey = (type: string, sub: string) => `${type}/${sub}`;
/** Sub-category targets are optional, so this is 0 unless one has been set. */
export const subTargetFor = (kid: Kid, key: string, p: Prefs) => kid.targets[key] ?? p.targets[key] ?? 0;
export const houseName = (k: Kid) => k.otherHouseLabel.trim() || "Other house";

// ---------- Sizes ----------
// Clothing sizes are "2-3" or "12-18m". Shoe sizes are always "UK 8 inf" or "UK 8",
// so infant and adult sizes can never be mixed up.

export const CLOTHING_SIZES = [
  "0-3m", "3-6m", "6-9m", "9-12m", "12-18m", "18-24m",
  "2-3", "3-4", "4-5", "5-6", "6-7", "7-8", "8-9", "9-10", "10-11", "11-12", "12-13", "13-14", "14-15",
];

// n is the position on one continuous scale: infant k is k, junior/adult k is k + 13.
type Shoe = { value: string; n: number; uk: string; eu: number };
const EU_TABLE = [
  20, 21, 21, 22, 23, 23, 24, 25, 25, 26, 26, 27, 28, 28, 29, 30, 30, 31, 32, 32, // 4 inf to 13.5 inf
  33, 33, 34, 35, 35, 36, 37, 37, 38, 38, 39, 40, 40, 41, 42, 42, 43, // 1 to 9
];
const half = (k: number) => (k % 1 ? `${Math.floor(k)}½` : `${k}`);
export const SHOES: Shoe[] = EU_TABLE.map((eu, i) => {
  const n = 4 + i / 2;
  return n <= 13.5
    ? { value: `UK ${n} inf`, n, uk: `${half(n)} inf`, eu }
    : { value: `UK ${n - 13}`, n, uk: half(n - 13), eu };
});
const shoe = (v: string | null | undefined) => SHOES.find((s) => s.value === v);

export const isShoeSize = (v: string) => v.startsWith("UK ");
export const isKnownSize = (v: unknown): v is string =>
  typeof v === "string" && (CLOTHING_SIZES.includes(v) || !!shoe(v));

/** The upper size, or null unless it's the same kind of size and really is bigger. */
export function upTo(from: string, to: string | null | undefined): string | null {
  if (!to) return null;
  const [a, b] = [shoe(from), shoe(to)];
  if (a && b) return b.n > a.n ? to : null;
  const i = CLOTHING_SIZES.indexOf(from);
  return i >= 0 && CLOTHING_SIZES.indexOf(to) > i ? to : null;
}
const ends = (v: string) => v.replace("m", "").split("-") as [string, string];

export function sizeLabel(v: string, to?: string | null): string {
  const s = shoe(v);
  const top = upTo(v, to);
  if (top) {
    const t = shoe(top);
    if (s && t) {
      const inf = (x: Shoe) => x.n < 14;
      const uk = inf(s) === inf(t) ? `${s.uk.replace(" inf", "")}-${t.uk}` : `${s.uk} to ${t.uk}`;
      return `${uk} (EU ${s.eu}-${t.eu})`;
    }
    const [a, b] = [ends(v)[0], ends(top)[1]];
    if (v.endsWith("m") === top.endsWith("m")) return `${a}-${b} ${v.endsWith("m") ? "months" : "years"}`;
    return `${a} months to ${b} years`;
  }
  if (s) return `${s.uk} (EU ${s.eu})`;
  if (v.endsWith("m")) return `${v.slice(0, -1)} months`;
  return `${v} years`;
}
/** Compact version for badges. */
export function sizeShort(v: string, to?: string | null): string {
  if (upTo(v, to)) {
    const long = sizeLabel(v, to);
    return shoe(v) ? `UK ${long.replace(/ \(.*/, "")}` : long.replace(" months", "m").replace(" years", " yrs");
  }
  const s = shoe(v);
  return s ? `UK ${s.uk}` : v.endsWith("m") ? v : `${v} yrs`;
}

export function nextSize(v: string): string | null {
  const s = shoe(v);
  if (s) return SHOES.find((x) => x.n === s.n + 1)?.value ?? null;
  const i = CLOTHING_SIZES.indexOf(v);
  return i < 0 ? null : (CLOTHING_SIZES[i + 1] ?? null);
}

/** EU sizes cover more than one UK size, so prefer the whole one. */
export function shoeFromEu(eu: number): string | null {
  const hits = SHOES.filter((s) => s.eu === Math.ceil(eu));
  return (hits.find((s) => s.n % 1 === 0) ?? hits[0])?.value ?? null;
}

/** UK 4 to 9 exist as both infant and adult sizes; if unmarked, use the one nearer the child. */
export function shoeFromUk(k: number, range: "infant" | "adult" | null, near: string): string | null {
  const infant = shoe(`UK ${k} inf`);
  const adult = shoe(`UK ${k}`);
  if (range === "infant" && infant) return infant.value;
  if (range === "adult" && adult) return adult.value;
  if (infant && adult) {
    const at = shoe(near)?.n ?? 4;
    return (Math.abs(infant.n - at) <= Math.abs(adult.n - at) ? infant : adult).value;
  }
  return (infant ?? adult)?.value ?? null;
}

// ---------- Grouping ----------
/** For sorting smallest to largest. */
export function sizeOrder(i: Pick<Item, "size" | "fitsLike">) {
  const v = realSize(i);
  return shoe(v)?.n ?? CLOTHING_SIZES.indexOf(v);
}
export type Band = "now" | "next" | "older";

/** Steps up from the child's current size, or null when it can't be compared. */
function stepsUp(kid: Kid, size: string): number | null {
  const a = shoe(size);
  if (a) {
    const b = shoe(kid.shoeSize);
    return b ? a.n - b.n : null;
  }
  const i = CLOTHING_SIZES.indexOf(size);
  const j = CLOTHING_SIZES.indexOf(kid.clothingSize);
  return i < 0 || j < 0 ? null : i - j;
}
type Sized = Pick<Item, "size" | "sizeTo" | "fitsLike" | "fitsNow">;
export const realSize = (i: Pick<Item, "size" | "fitsLike">) => i.fitsLike ?? i.size;
const topSize = (i: Pick<Item, "size" | "sizeTo" | "fitsLike">) => i.fitsLike ?? upTo(i.size, i.sizeTo) ?? i.size;

/** Decided by the smallest size covered: once that fits, it's being worn now. */
export function bandOf(kid: Kid, item: Sized): Band {
  if (item.fitsNow) return "now";
  const d = stepsUp(kid, realSize(item));
  // 0.5 and 1.5 only happen with half shoe sizes.
  if (d === null || d <= 0.5) return "now";
  return d <= 1.5 ? "next" : "older";
}
/** Only once even the largest size covered is too small. */
export function maybeSmall(kid: Kid, item: Sized) {
  return !item.fitsNow && (stepsUp(kid, topSize(item)) ?? 0) < 0;
}
/** Worn now, and covers the next size as well. */
export function alsoNext(kid: Kid, item: Sized) {
  return !item.fitsNow && bandOf(kid, item) === "now" && (stepsUp(kid, topSize(item)) ?? 0) >= 1;
}

export type Gap = { cat: Category; sub: Sub | null; have: number; target: number; size: string | null };
export type When = "now" | "next";
/** Things that are probably too small don't count towards what fits now. */
export function gapsFor(kid: Kid, items: Item[], p: Prefs, when: When): Gap[] {
  const fits = (i: Item) => (when === "now" ? bandOf(kid, i) === "now" && !maybeSmall(kid, i) : bandOf(kid, i) === "next" || alsoNext(kid, i));
  const fitting = items.filter((i) => i.kidId === kid.id && !i.gone && !separateTag(i, p) && fits(i));
  return categoriesFor(kid, p)
    .filter((c) => c.value !== "other")
    .flatMap((c) => {
      const mine = fitting.filter((i) => i.type === c.value);
      const current = c.footwear ? kid.shoeSize : kid.clothingSize;
      const size = when === "now" ? current : nextSize(current);
      return [
        { cat: c, sub: null, have: mine.length, target: targetFor(kid, c, p), size },
        ...subsOf(c.value, p).map((s) => ({
          cat: c, sub: s, have: mine.filter((i) => i.sub === s.value).length, target: subTargetFor(kid, subKey(c.value, s.value), p), size,
        })),
      ];
    })
    .filter((g) => g.size !== null && g.have < g.target)
    .sort((a, b) => a.have / a.target - b.have / b.target);
}

/** Bump one size. Groups follow from the size, so only old "fits now" flags need clearing. */
export function moveUp(kid: Kid, items: Item[], kind: "clothes" | "shoes"): { kid: Kid; items: Item[] } | null {
  const to = nextSize(kind === "shoes" ? kid.shoeSize : kid.clothingSize);
  if (!to) return null;
  const moved = kind === "shoes" ? { ...kid, shoeSize: to } : { ...kid, clothingSize: to };
  const changed = items
    .filter((i) => i.kidId === kid.id && i.fitsNow && isShoeSize(realSize(i)) === (kind === "shoes"))
    .filter((i) => (stepsUp(moved, topSize(i)) ?? 1) <= 0)
    .map((i) => ({ ...i, fitsNow: false }));
  return { kid: moved, items: changed };
}

// ---------- Drafts (things waiting to be checked) ----------
export type LabelRead = {
  text: string;
  clothing: string | null;
  clothingTo: string | null;
  shoe: string | null;
  shoeTo: string | null;
};
export type Draft = {
  id: string;
  type: string;
  sub: string | null;
  description: string;
  brand: string;
  tags: string[];
  location: Location;
  photoId: string | null;
  batchClothing: string;
  batchClothingTo: string | null;
  batchShoe: string;
  batchShoeTo: string | null;
  batchTags: string[];
  label: LabelRead | null;
  manualSize: string | null;
  manualTo: string | null;
  /** Fields the user has edited, which Claude must not overwrite. */
  touched: string[];
  ai: "none" | "reading" | "done" | "failed";
  note: string;
};

/** Your own choice wins, then the label, then the batch size. */
export function draftSize(d: Draft, footwear: boolean): { size: string; to: string | null; source: SizeSource } {
  const pick = (size: string, to: string | null | undefined, source: SizeSource) => ({ size, to: upTo(size, to), source });
  if (d.manualSize && isShoeSize(d.manualSize) === footwear) return pick(d.manualSize, d.manualTo, "manual");
  if (footwear) return d.label?.shoe ? pick(d.label.shoe, d.label.shoeTo, "label") : pick(d.batchShoe, d.batchShoeTo, "batch");
  return d.label?.clothing ? pick(d.label.clothing, d.label.clothingTo, "label") : pick(d.batchClothing, d.batchClothingTo, "batch");
}

/** An item whose size is the wrong kind for its category, such as socks saved before they used shoe sizes. */
export function needsSizeCheck(i: Item, p: Prefs) {
  const known = [...BUILT_IN, ...activeCategories(p)].find((c) => c.value === i.type);
  return !!known && known.footwear !== isShoeSize(i.size);
}

// ---------- Data saved by earlier versions ----------
// Applied whenever data is read, so nothing on the phone has to be rewritten in one go.
type Old<T> = Partial<T> & { occasion?: unknown };
function tagsWithOccasion(o: { tags?: string[]; occasion?: unknown }) {
  const extra = o.occasion === "school" ? "nursery" : o.occasion === "occasion" ? "smart" : null;
  const tags = o.tags ?? [];
  return extra && !tags.includes(extra) ? [...tags, extra] : tags;
}
export function currentItem(old: Old<Item>): Item {
  const { occasion: _, ...i } = old;
  return { ...(i as Item), tags: tagsWithOccasion(old), sub: i.sub ?? null, sizeTo: i.sizeTo ?? null };
}
export function currentDraft(old: Old<Draft>): Draft {
  const { occasion: _, ...d } = old;
  return {
    ...(d as Draft), tags: tagsWithOccasion(old), sub: d.sub ?? null, manualTo: d.manualTo ?? null,
    batchClothingTo: d.batchClothingTo ?? null, batchShoeTo: d.batchShoeTo ?? null, batchTags: d.batchTags ?? [],
    label: d.label ? { ...d.label, clothingTo: d.label.clothingTo ?? null, shoeTo: d.label.shoeTo ?? null } : null,
  };
}
export const currentPrefs = (old: Partial<Prefs> | undefined): Prefs => ({ ...EMPTY_PREFS, ...old });
