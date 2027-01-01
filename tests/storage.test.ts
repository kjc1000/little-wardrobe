import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { clearUnusedPhotos, getPhoto, loadAll, write } from "../src/lib/db";
import { makeBackup, readBackup } from "../src/lib/backup";
import { EMPTY_PREFS } from "../src/lib/domain";
import { item, kid } from "./fixtures";

const jpg = (s: string) => new Blob([s], { type: "image/jpeg" });
beforeEach(async () => { await write({ replaceAll: true, queue: null, apiKey: "" }); });

it("backs up and restores everything except the API key", async () => {
  const i = item({ photoId: "p1", description: "Blue top", size: "UK 8 inf", sizeTo: "UK 9 inf", type: "wellies", sub: "red" });
  const prefs = { ...EMPTY_PREFS, custom: [{ value: "wellies", label: "Wellies", footwear: true }], targets: { tshirt: 9 }, separateTags: ["halloween"], subs: { wellies: [{ value: "red", label: "Red" }] } };
  await write({ kids: [kid({ targets: { socks: 3 } })], items: [i], photos: [{ id: "p1", blob: jpg("PIXELS") }], prefs, apiKey: "sk-secret-value" });
  const before = await loadAll();
  const file = await makeBackup(before, 123);
  expect(new TextDecoder().decode(await file.arrayBuffer())).not.toContain("sk-secret");

  await write({ replaceAll: true, kids: [kid({ id: "someone-else" })] });
  const r = await readBackup(file);
  expect(r).toMatchObject({ kids: 1, items: 1, photos: 1, missingPhotos: 0, savedAt: 123 });
  await write(r.change);
  const after = await loadAll();
  expect(after).toEqual({ ...before, lastBackup: 123 });
  expect(await (await getPhoto("p1"))!.text()).toBe("PIXELS");
});

it("still restores a backup from the first version", async () => {
  const { sub: _s, sizeTo: _t, ...old } = item({ type: "socks" });
  const v1 = { app: "little-wardrobe", version: 1, savedAt: 5, kids: [kid()], items: [{ ...old, occasion: "school" }], prefs: { custom: [], hidden: ["shorts"], targets: { tshirt: 2 } } };
  const r = await readBackup(new Blob([zipSync({ "data.json": strToU8(JSON.stringify(v1)) }) as BlobPart]));
  expect(r.change.items?.[0]).toEqual({ ...old, tags: ["nursery"], sub: null, sizeTo: null });
  expect(r.change.prefs).toEqual({ ...EMPTY_PREFS, hidden: ["shorts"], targets: { tshirt: 2 } });
});

it("rejects files that aren't usable backups", async () => {
  const z = (o: unknown) => new Blob([zipSync({ "data.json": strToU8(JSON.stringify(o)) }) as BlobPart]);
  await expect(readBackup(new Blob(["hello"]))).rejects.toThrow("isn't a Little Wardrobe backup");
  await expect(readBackup(z({ app: "x" }))).rejects.toThrow("isn't a Little Wardrobe backup");
  await expect(readBackup(z({ app: "little-wardrobe", version: 99 }))).rejects.toThrow("newer version");
  await expect(readBackup(z({ app: "little-wardrobe", version: 1, kids: [], items: [item()] }))).rejects.toThrow("damaged");
  const lost = await readBackup(z({ app: "little-wardrobe", version: 1, kids: [kid()], items: [item({ photoId: "gone" })] }));
  expect(lost.missingPhotos).toBe(1);
});

it("a failed save changes nothing", async () => {
  await expect(write({ kids: [kid()], items: [{ ...item(), id: undefined as never }] })).rejects.toThrow();
  expect((await loadAll()).kids).toHaveLength(0);
});

it("clears only photos nothing uses", async () => {
  await write({
    items: [item({ photoId: "a" })], queue: { kidId: "k", drafts: [{ photoId: "b" } as never] },
    photos: ["a", "b", "c"].map((id) => ({ id, blob: jpg(id) })),
  });
  await clearUnusedPhotos();
  expect([await getPhoto("a"), await getPhoto("b")].every(Boolean)).toBe(true);
  expect(await getPhoto("c")).toBeNull();
});
