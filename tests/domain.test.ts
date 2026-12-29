import { describe, expect, it } from "vitest";
import {
  EMPTY_PREFS, SHOES, activeCategories, alsoNext, bandOf, categoriesFor, categoryOf, currentItem, draftSize, gapsFor, isShoes, maybeSmall, moveUp,
  needsSizeCheck, nextSize, shoeFromEu, shoeFromUk, separateTag, sizeLabel, sizeOrder, sizeShort, type Draft,
} from "../src/lib/domain";
import { item, kid } from "./fixtures";
import { readGuess, readSizes, readTurn } from "../src/lib/ai";

describe("grouping", () => {
  it.each([["2-3", "now", true], ["3-4", "now", false], ["4-5", "next", false], ["5-6", "older", false], ["18-24m", "now", true]])(
    "clothes %s -> %s", (size, band, small) => {
      expect(bandOf(kid(), item({ size }))).toBe(band);
      expect(maybeSmall(kid(), item({ size }))).toBe(small);
    });
  it.each([["UK 7.5 inf", "now", true], ["UK 8.5 inf", "now", false], ["UK 9 inf", "next", false], ["UK 9.5 inf", "next", false], ["UK 10 inf", "older", false], ["UK 8", "older", false]])(
    "shoes %s -> %s", (size, band, small) => {
      expect(bandOf(kid(), item({ size, type: "trainers" }))).toBe(band);
      expect(maybeSmall(kid(), item({ size }))).toBe(small);
    });
  it("UK 1 is next after 13.5 infant", () => {
    expect(bandOf(kid({ shoeSize: "UK 13 inf" }), item({ size: "UK 1" }))).toBe("next");
    expect(bandOf(kid({ shoeSize: "UK 13.5 inf" }), item({ size: "UK 1" }))).toBe("now");
  });
  it("fits now and fits like override the label", () => {
    expect(bandOf(kid(), item({ size: "5-6", fitsNow: true }))).toBe("now");
    expect(bandOf(kid(), item({ size: "2-3", fitsLike: "4-5" }))).toBe("next");
    expect(maybeSmall(kid(), item({ size: "2-3", fitsNow: true }))).toBe(false);
  });
  it("correcting a child's size back also corrects the groups", () => {
    const i = item({ size: "3-4" });
    expect(maybeSmall(kid({ clothingSize: "4-5" }), i)).toBe(true);
    expect(maybeSmall(kid(), i)).toBe(false);
  });
});

describe("sizes", () => {
  it("steps and labels", () => {
    expect(nextSize("18-24m")).toBe("2-3");
    expect(nextSize("14-15")).toBeNull();
    expect(nextSize("UK 13.5 inf")).toBe("UK 1.5");
    expect(nextSize("UK 9")).toBeNull();
    expect(sizeLabel("UK 4.5 inf")).toBe("4½ inf (EU 21)");
    expect(sizeLabel("12-18m")).toBe("12-18 months");
    expect(SHOES).toHaveLength(37);
  });
  it("every EU size converts to a UK size with that same EU size", () => {
    for (let eu = 20; eu <= 43; eu++) expect(SHOES.find((s) => s.value === shoeFromEu(eu))?.eu).toBe(eu);
    expect(shoeFromEu(23)).toBe("UK 6 inf");
    expect(shoeFromEu(60)).toBeNull();
  });
  it("an unmarked UK 8 follows the child", () => {
    expect(shoeFromUk(8, null, "UK 6 inf")).toBe("UK 8 inf");
    expect(shoeFromUk(8, null, "UK 5")).toBe("UK 8");
    expect(shoeFromUk(8, "adult", "UK 6 inf")).toBe("UK 8");
    expect(shoeFromUk(2, null, "UK 6 inf")).toBe("UK 2");
  });
});

describe("gaps", () => {
  it("counts next size only, with per-child targets, off categories and zero targets", () => {
    const k = kid({ targets: { tshirt: 2, socks: 0 }, offCategories: ["coat"] });
    const items = [item({ size: "4-5" }), item({ size: "3-4" }), item({ size: "4-5", gone: true })];
    const gaps = gapsFor(k, items, EMPTY_PREFS, "next");
    expect(gaps.find((g) => g.cat.value === "tshirt")).toMatchObject({ have: 1, target: 2, size: "4-5" });
    expect(gaps.some((g) => ["socks", "coat", "other", "dress"].includes(g.cat.value))).toBe(false);
    expect(gaps.find((g) => g.cat.value === "trainers")?.size).toBe("UK 9 inf");
    expect(gaps[gaps.length - 1]?.cat.value).toBe("tshirt");
  });
});

it("moving up clears old fits-now flags for that kind only", () => {
  const a = item({ size: "3-4", fitsNow: true }), b = item({ size: "6-7", fitsNow: true }), s = item({ size: "UK 8 inf", type: "trainers", fitsNow: true });
  const r = moveUp(kid(), [a, b, s], "clothes")!;
  expect(r.kid).toMatchObject({ clothingSize: "4-5", shoeSize: "UK 8 inf" });
  expect(r.items.map((i) => i.id)).toEqual([a.id]);
  expect(maybeSmall(r.kid, r.items[0]!)).toBe(true);
  expect(moveUp(kid({ clothingSize: "14-15" }), [], "clothes")).toBeNull();
});

it("merges categories", () => {
  const p = { ...EMPTY_PREFS, hidden: ["shorts"], custom: [{ value: "wellies", label: "Wellies", footwear: true }, { value: "coat", label: "x", footwear: false }], targets: {} };
  const v = activeCategories(p).map((c) => c.value);
  expect(v).not.toContain("shorts");
  expect(v.filter((x) => x === "coat")).toHaveLength(1);
  expect(categoriesFor(kid({ offCategories: ["dress"] }), p).map((c) => c.value)).toContain("wellies");
  expect(categoryOf("shorts", p).label).toBe("Shorts");
  expect(categoryOf("deleted-thing", p).label).toBe("Other");
});

describe("items covering several sizes", () => {
  const top = item({ size: "8-9", sizeTo: "9-10" });
  it.each([["7-8", "next", false, false], ["8-9", "now", true, false], ["9-10", "now", false, false], ["10-11", "now", false, true], ["6-7", "older", false, false]])(
    "8-10 top on a child in %s", (clothingSize, band, also, small) => {
      const k = kid({ clothingSize });
      expect([bandOf(k, top), alsoNext(k, top), maybeSmall(k, top)]).toEqual([band, also, small]);
    });
  it("counts towards the next size while being worn now", () => {
    const have = (clothingSize: string) => gapsFor(kid({ clothingSize }), [top], EMPTY_PREFS, "next").find((g) => g.cat.value === "tshirt")?.have;
    expect([have("7-8"), have("8-9"), have("9-10")]).toEqual([1, 1, 0]);
  });
  it("fits-like overrides the whole range", () => {
    const i = { ...top, fitsLike: "8-9" };
    expect(maybeSmall(kid({ clothingSize: "9-10" }), i)).toBe(true);
    expect(alsoNext(kid({ clothingSize: "8-9" }), i)).toBe(false);
  });
  it("labels", () => {
    expect(sizeLabel("8-9", "9-10")).toBe("8-10 years");
    expect(sizeLabel("0-3m", "3-6m")).toBe("0-6 months");
    expect(sizeLabel("18-24m", "2-3")).toBe("18 months to 3 years");
    expect(sizeLabel("UK 6 inf", "UK 8.5 inf")).toBe("6-8½ inf (EU 23-26)");
    expect(sizeLabel("UK 12 inf", "UK 2")).toBe("12 inf to 2 (EU 30-34)");
    expect(sizeShort("UK 6 inf", "UK 8.5 inf")).toBe("UK 6-8½ inf");
    expect(sizeShort("8-9", "9-10")).toBe("8-10 yrs");
    expect(sizeLabel("9-10", "8-9")).toBe("9-10 years");
  });
});

it("gaps now count only what fits today", () => {
  const k = kid({ clothingSize: "8-9", shoeSize: "UK 1" });
  const shirt = (o: Parameters<typeof item>[0]) => item({ type: "tshirt", ...o });
  const items = [
    shirt({ size: "8-9" }), shirt({ size: "8-9", sizeTo: "9-10" }), shirt({ size: "7-8", sizeTo: "8-9" }), shirt({ size: "9-10", fitsNow: true }),
    shirt({ size: "7-8" }), shirt({ size: "9-10" }), shirt({ size: "8-9", tags: ["christmas"] }), shirt({ size: "8-9", gone: true }),
  ];
  const all = { ...k, targets: { tshirt: 20, trainers: 2 } };
  const g = (w: "now" | "next", type: string) => gapsFor(all, items, EMPTY_PREFS, w).find((x) => x.cat.value === type);
  expect(g("now", "tshirt")).toMatchObject({ have: 4, size: "8-9" });
  expect(g("next", "tshirt")).toMatchObject({ have: 2, size: "9-10" });
  expect(g("now", "trainers")).toMatchObject({ have: 0, size: "UK 1" });
  expect(gapsFor({ ...all, targets: { tshirt: 4 } }, items, EMPTY_PREFS, "now").some((x) => x.cat.value === "tshirt")).toBe(false);
});

it("Christmas clothes never count towards gaps", () => {
  const i = item({ size: "4-5", tags: ["christmas"] });
  const have = (p = EMPTY_PREFS) => gapsFor(kid(), [i], p, "next").find((g) => g.cat.value === "tshirt")?.have;
  expect(separateTag(i, EMPTY_PREFS)).toBe("christmas");
  expect(have()).toBe(0);
  expect(have({ ...EMPTY_PREFS, separateTags: [] })).toBe(1);
});

it("shoes sort by size, and socks aren't shoes", () => {
  const sizes = ["UK 1", "UK 6.5 inf", "UK 13 inf", "UK 6 inf"].map((size) => item({ size })).sort((a, b) => sizeOrder(a) - sizeOrder(b)).map((i) => i.size);
  expect(sizes).toEqual(["UK 6 inf", "UK 6.5 inf", "UK 13 inf", "UK 1"]);
  expect(["trainers", "socks", "coat"].map((t) => isShoes(categoryOf(t, EMPTY_PREFS)))).toEqual([true, false, false]);
});

it("sub-categories have optional targets of their own", () => {
  const k = kid({ targets: { "trousers/joggers": 3 } });
  const items = [item({ type: "trousers", sub: "joggers", size: "4-5" }), item({ type: "trousers", size: "4-5" })];
  const g = gapsFor(k, items, EMPTY_PREFS, "next").filter((x) => x.cat.value === "trousers").map((x) => [x.sub?.value ?? null, x.have, x.target]);
  expect(g).toHaveLength(2);
  expect(g).toContainEqual([null, 2, 5]);
  expect(g).toContainEqual(["joggers", 1, 3]);
});

it("brings earlier data up to date", () => {
  const { sub: _s, sizeTo: _t, ...old } = item({ type: "socks", size: "3-4", tags: ["summer"] });
  const now = currentItem({ ...old, occasion: "school" });
  expect(now).toMatchObject({ tags: ["summer", "nursery"], sub: null, sizeTo: null });
  expect(now).not.toHaveProperty("occasion");
  expect(currentItem(now)).toEqual(now);
  expect(currentItem({ ...old, occasion: "occasion" }).tags).toContain("smart");
  expect(needsSizeCheck(now, EMPTY_PREFS)).toBe(true);
  expect(needsSizeCheck({ ...now, size: "UK 6 inf" }, EMPTY_PREFS)).toBe(false);
});

describe("draft sizes", () => {
  const d = { batchClothing: "3-4", batchShoe: "UK 8 inf", label: null, manualSize: null } as unknown as Draft;
  const label = { text: "", clothing: "4-5", clothingTo: "5-6", shoe: null, shoeTo: null };
  it("your choice, then label, then batch", () => {
    expect(draftSize(d, false)).toEqual({ size: "3-4", to: null, source: "batch" });
    expect(draftSize({ ...d, label }, false)).toEqual({ size: "4-5", to: "5-6", source: "label" });
    expect(draftSize({ ...d, label, manualSize: "5-6" }, false)).toEqual({ size: "5-6", to: null, source: "manual" });
  });
  it("never puts a clothing size on shoes", () => {
    expect(draftSize({ ...d, label, manualSize: "5-6" }, true)).toEqual({ size: "UK 8 inf", to: null, source: "batch" });
  });
});

describe("Claude's answers", () => {
  const choices = { cats: activeCategories(EMPTY_PREFS), prefs: EMPTY_PREFS, tags: ["nursery", "smart"] };
  it("reads ranges", () => {
    const sizes = (r: object) => { const { text: _, ...x } = readSizes(r as Record<string, unknown>, "UK 6 inf"); return x; };
    const none = { clothing: null, clothingTo: null, shoe: null, shoeTo: null };
    expect(sizes({ clothing_size: "8-9", clothing_size_to: "9-10" })).toEqual({ ...none, clothing: "8-9", clothingTo: "9-10" });
    expect(sizes({ clothing_size: "8-9", clothing_size_to: "8-9" })).toEqual({ ...none, clothing: "8-9" });
    expect(sizes({ shoe_number: 6, shoe_number_to: 8.5, shoe_system: "UK" })).toEqual({ ...none, shoe: "UK 6 inf", shoeTo: "UK 8.5 inf" });
    expect(sizes({ shoe_number: 9, shoe_number_to: 12, shoe_system: "UK" })).toEqual({ ...none, shoe: "UK 9 inf", shoeTo: "UK 12 inf" });
    expect(sizes({ shoe_number: 12.5, shoe_number_to: 3.5, shoe_system: "UK" })).toEqual({ ...none, shoe: "UK 12.5 inf", shoeTo: "UK 3.5" });
    expect(sizes({ shoe_number: 12, shoe_number_to: 4, shoe_system: "UK", shoe_range: "infant" })).toEqual({ ...none, shoe: "UK 12 inf", shoeTo: "UK 4" });
    expect(sizes({ shoe_number: 23, shoe_number_to: 26, shoe_system: "EU" })).toEqual({ ...none, shoe: "UK 6 inf", shoeTo: "UK 9 inf" });
  });
  it("only accepts a sub-category of the chosen category, and known tags", () => {
    expect(readGuess({ category: "trousers", sub_category: "trousers/joggers", tags: ["smart", "made-up"] }, choices, "UK 6 inf")).toMatchObject({ sub: "joggers", tags: ["smart"] });
    expect(readGuess({ category: "shorts", sub_category: "trousers/joggers" }, choices, "UK 6 inf").sub).toBeNull();
  });
  it("converts sizes in code", () => {
    const none = { size_text: null, clothing_size: null, shoe_number: null, shoe_system: null, shoe_range: null };
    expect(readSizes(none, "UK 6 inf")).toEqual({ text: "", clothing: null, clothingTo: null, shoe: null, shoeTo: null });
    expect(readSizes({ ...none, shoe_number: 25, shoe_system: "EU" }, "UK 6 inf").shoe).toBe("UK 8 inf");
    expect(readSizes({ ...none, shoe_number: 8, shoe_system: "UK" }, "UK 6 inf").shoe).toBe("UK 8 inf");
    expect(readSizes({ ...none, clothing_size: "XL" }, "UK 6 inf").clothing).toBeNull();
  });
  it("turns the top of the item to the top", () => {
    expect(["up", "left", "down", "right", "sideways", undefined].map(readTurn)).toEqual([0, 90, 180, 270, 0, 0]);
  });
  it("tidies bad values", () => {
    expect(readGuess({ category: "hat", quantity: 500 }, choices, "UK 6 inf")).toMatchObject({ type: "other", sub: null, tags: [], quantity: 20, label: null });
  });
});
