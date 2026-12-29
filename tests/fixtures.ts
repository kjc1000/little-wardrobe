import type { Item, Kid } from "../src/lib/domain";

export const kid = (p: Partial<Kid> = {}): Kid => ({
  id: "k", name: "Test", color: "coral", clothingSize: "3-4", shoeSize: "UK 8 inf", hasOtherHouse: false,
  otherHouseLabel: "", offCategories: [], targets: {}, createdAt: 1, ...p,
});
export const item = (p: Partial<Item> = {}): Item => ({
  id: crypto.randomUUID(), kidId: "k", type: "tshirt", description: "", size: "3-4", sizeSource: "batch", fitsLike: null,
  fitsNow: false, brand: "", sub: null, sizeTo: null, tags: [], location: "home", gone: false, photoId: null, createdAt: 1, ...p,
});
