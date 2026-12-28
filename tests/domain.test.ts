import { describe, expect, it } from "vitest";
import {
  EMPTY_PREFS, SHOES, activeCategories, bandOf, categoriesFor, categoryOf, draftSize, gapsFor, maybeSmall, moveUp,
  nextSize, shoeFromEu, shoeFromUk, sizeLabel, type Draft,
} from "../src/lib/domain";
import { item, kid } from "./fixtures";
import { readGuess, readSizes } from "../src/lib/ai";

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
    const gaps = gapsFor(k, items, EMPTY_PREFS);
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
  const p = { hidden: ["shorts"], custom: [{ value: "wellies", label: "Wellies", footwear: true }, { value: "coat", label: "x", footwear: false }], targets: {} };
  const v = activeCategories(p).map((c) => c.value);
  expect(v).not.toContain("shorts");
  expect(v.filter((x) => x === "coat")).toHaveLength(1);
  expect(categoriesFor(kid({ offCategories: ["dress"] }), p).map((c) => c.value)).toContain("wellies");
  expect(categoryOf("shorts", p).label).toBe("Shorts");
  expect(categoryOf("deleted-thing", p).label).toBe("Other");
});

describe("draft sizes", () => {
  const d = { batchClothing: "3-4", batchShoe: "UK 8 inf", label: null, manualSize: null } as unknown as Draft;
  const label = { text: "", clothing: "4-5", shoe: null };
  it("your choice, then label, then batch", () => {
    expect(draftSize(d, false)).toEqual({ size: "3-4", source: "batch" });
    expect(draftSize({ ...d, label }, false)).toEqual({ size: "4-5", source: "label" });
    expect(draftSize({ ...d, label, manualSize: "5-6" }, false)).toEqual({ size: "5-6", source: "manual" });
  });
  it("never puts a clothing size on shoes", () => {
    expect(draftSize({ ...d, label, manualSize: "5-6" }, true)).toEqual({ size: "UK 8 inf", source: "batch" });
  });
});

describe("Claude's answers", () => {
  it("converts sizes in code", () => {
    const none = { size_text: null, clothing_size: null, shoe_number: null, shoe_system: null, shoe_range: null };
    expect(readSizes(none, "UK 6 inf")).toEqual({ text: "", clothing: null, shoe: null });
    expect(readSizes({ ...none, shoe_number: 25, shoe_system: "EU" }, "UK 6 inf").shoe).toBe("UK 8 inf");
    expect(readSizes({ ...none, shoe_number: 8, shoe_system: "UK" }, "UK 6 inf").shoe).toBe("UK 8 inf");
    expect(readSizes({ ...none, clothing_size: "XL" }, "UK 6 inf").clothing).toBeNull();
  });
  it("tidies bad values", () => {
    expect(readGuess({ category: "hat", quantity: 500 }, activeCategories(EMPTY_PREFS), "UK 6 inf")).toMatchObject({ type: "other", quantity: 20, label: null, occasion: "casual" });
  });
});
