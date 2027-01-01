import "fake-indexeddb/auto";
// @ts-expect-error no Node types in this project
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import type { Sync } from "../src/lib/db";
import { mark } from "../src/lib/store";
import { changeFrom, codeIn } from "../src/lib/sync";
// @ts-expect-error plain JavaScript, run by Cloudflare
import { onRequest } from "../server/functions/api/[[path]].js";
import { item, kid } from "./fixtures";

// ---------- A stand-in for Cloudflare's database, using the same SQLite ----------
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
function d1() {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return {
    raw: db,
    prepare: (sql: string) => stmt(sql),
    batch: async (list: ReturnType<typeof stmt>[]) => {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of list) out.push(await s.run());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
const SETUP = "a-long-setup-code";
const tok = (c: string) => c.repeat(40);
let env: { DB: ReturnType<typeof d1>; SETUP_CODE?: string };
beforeEach(() => { env = { DB: d1(), SETUP_CODE: SETUP }; });

async function api(token: string, method: string, path: string, body?: unknown) {
  const r: Response = await onRequest({
    env, params: { path: path.split("/") },
    request: new Request(`https://x/api/${path}`, { method, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), headers: token ? { authorization: `Bearer ${token}` } : {} }),
  });
  const s = await r.text();
  return { status: r.status, body: s.startsWith("{") ? JSON.parse(s) : s };
}
const change = (id: string, edited: number, data: object | null = { id, n: edited }, photo: string | null = null) =>
  ({ key: `item:${id}`, edited, photo, data: data && JSON.stringify(data) });
const push = (t: string, changes: unknown[], since = 0, more = {}) => api(t, "POST", "sync", { since, after: "", changes, ...more });
const owner = () => api("", "POST", "join", { setupCode: SETUP, name: "Mum", token: tok("m") });
async function pair() {
  await owner();
  const { body } = await api(tok("m"), "POST", "invite");
  return api("", "POST", "join", { invite: body.code, name: "Dad", token: tok("d") });
}

describe("getting in", () => {
  it("needs the setup code, and slows down guessing", async () => {
    const guess = () => api("", "POST", "join", { setupCode: "nope", name: "X", token: tok("x") });
    expect(await guess()).toEqual({ status: 403, body: { error: "wrong-setup-code" } });
    for (let i = 0; i < 19; i++) await guess();
    expect((await guess()).status).toBe(429);
    env = { DB: d1() };
    expect((await guess()).body.error).toBe("no-setup-code");
  });
  it("one link lets in one phone", async () => {
    await owner();
    const { code } = (await api(tok("m"), "POST", "invite")).body;
    const dad = () => api("", "POST", "join", { invite: code, name: "Dad", token: tok("d") });
    expect((await dad()).body).toMatchObject({ owner: false, hasData: false });
    expect((await dad()).status).toBe(200); // the same phone trying again after a lost reply
    expect((await api("", "POST", "join", { invite: code, name: "X", token: tok("x") })).body.error).toBe("invite-used");
  });
  it("links run out, and a new one cancels the last", async () => {
    await owner();
    const a = (await api(tok("m"), "POST", "invite")).body.code;
    const b = (await api(tok("m"), "POST", "invite")).body.code;
    const use = (invite: string) => api("", "POST", "join", { invite, name: "X", token: tok("x") });
    expect((await use(a)).status).toBe(403);
    env.DB.raw.exec("UPDATE invites SET expires = 1");
    expect((await use(b)).status).toBe(403);
  });
  it("strangers get nothing, and guests can't manage", async () => {
    await pair();
    for (const [m, p] of [["POST", "sync"], ["GET", "photos/a"], ["GET", "activity"], ["GET", "members"], ["POST", "invite"], ["DELETE", "everything"]] as const) {
      expect((await api("", m, p)).status).toBe(401);
      expect((await api(tok("z"), m, p)).status).toBe(401);
    }
    const mum = (await api(tok("m"), "GET", "members")).body.members[0].id;
    for (const [m, p] of [["POST", "invite"], ["DELETE", "everything"], ["DELETE", `members/${mum}`]] as const) expect((await api(tok("d"), m, p)).status).toBe(403);
  });
  it("removing someone ends their access at once", async () => {
    const dad = (await pair()).body.id;
    expect((await push(tok("d"), [])).status).toBe(200);
    await api(tok("m"), "DELETE", `members/${dad}`);
    expect((await push(tok("d"), [change("a", 1)])).body.error).toBe("not-a-member");
  });
  it("stores no usable secrets", async () => {
    await pair();
    expect(JSON.stringify(env.DB.raw.prepare("SELECT * FROM members").all())).not.toContain(tok("m"));
  });
});

describe("passing changes on", () => {
  it("sends each change once, and the latest edit wins whatever order they arrive in", async () => {
    await pair();
    await push(tok("m"), [change("a", 200), change("b", 100)]);
    const first = (await push(tok("d"), [change("a", 150)])).body;
    expect(first.rows.map((r: { key: string; edited: number; mine: boolean }) => [r.key, r.edited, r.mine])).toEqual([["item:a", 200, false], ["item:b", 100, false]]);
    const at = { since: first.since, after: first.after, changes: [] };
    expect((await api(tok("d"), "POST", "sync", at)).body.rows).toEqual([]);
    await push(tok("m"), [change("b", 300, null)]);
    expect((await api(tok("d"), "POST", "sync", at)).body.rows).toMatchObject([{ key: "item:b", data: null, edited: 300 }]);
  });
  it("pages through a big wardrobe without missing any", async () => {
    await owner();
    for (let n = 0; n < 14; n++) await push(tok("m"), Array.from({ length: 50 }, (_, i) => change(`${n}-${i}`, 1)), 1e9);
    const seen = new Set<string>();
    let at = { since: 0, after: "", more: true };
    while (at.more) {
      const { body } = await api(tok("m"), "POST", "sync", { ...at, changes: [] });
      body.rows.forEach((r: { key: string }) => seen.add(r.key));
      at = body;
    }
    expect(seen.size).toBe(700);
  });
  it("asks for missing photos, and only takes JPEGs", async () => {
    await pair();
    expect((await push(tok("m"), [change("a", 1, {}, "p1")], 0, { wantMissing: true })).body.missing).toEqual(["p1"]);
    expect((await api(tok("m"), "PUT", "photos/p1", "<script>")).status).toBe(400);
    expect((await api(tok("m"), "PUT", "photos/p1", "/9j/AAAA")).status).toBe(200);
    expect((await api(tok("d"), "GET", "photos/p1")).body).toBe("/9j/AAAA");
    expect((await push(tok("m"), [], 0, { wantMissing: true })).body.missing).toEqual([]);
  });
  it("keeps deleted things for 30 days, then clears them and their photos", async () => {
    await pair();
    await push(tok("m"), [change("a", 1, { id: "a" }, "p1"), change("b", 1, { id: "b" }, "p2")]);
    for (const p of ["p1", "p2"]) await api(tok("m"), "PUT", `photos/${p}`, "/9j/AAAA");
    await push(tok("d"), [change("a", 2, null)]);
    expect((await api(tok("m"), "GET", "activity")).body.changes[0]).toMatchObject({ key: "item:a", deleted: true, by: "Dad", data: '{"id":"a"}' });
    const tidy = async (days: number) => {
      env.DB.raw.exec(`UPDATE records SET at = at - ${days * 864e5}; UPDATE photos SET at = at - ${days * 864e5}; UPDATE meta SET v = 0 WHERE k = 'cleaned'`);
      await push(tok("m"), []);
      return env.DB.raw.prepare("SELECT id FROM photos ORDER BY id").all().map((r: { id: string }) => r.id);
    };
    expect(await tidy(29)).toEqual(["p1", "p2"]);
    expect(await tidy(2)).toEqual(["p2"]);
    expect((await api(tok("m"), "GET", "activity")).body.changes.map((c: { key: string }) => c.key)).toEqual(["item:b"]);
  });
  it("refuses nonsense", async () => {
    await owner();
    for (const c of [{ key: "other:x", edited: 1, photo: null, data: null }, change("a", 1.5), change("a b", 1), change("a", 1, {}, "../x"), null])
      expect((await push(tok("m"), [c])).status).toBe(400);
    expect((await push(tok("m"), Array.from({ length: 51 }, () => change("a", 1)))).status).toBe(400);
  });
  it("stopping deletes everything online", async () => {
    await pair();
    await push(tok("m"), [change("a", 1)]);
    await api(tok("m"), "DELETE", "everything");
    expect((await push(tok("d"), [])).status).toBe(401);
    expect((await owner()).body.hasData).toBe(false);
  });
});

describe("on the phone", () => {
  const sync = (p: Partial<Sync> = {}): Sync => ({ token: "t", id: "me", name: "Mum", owner: true, since: 0, after: "", stamps: {}, dirty: [], ...p });
  const row = (v: { id: string } | null, edited: number, key = `item:${v?.id}`, mine = false) => ({ key, data: v && JSON.stringify(v), edited, mine });
  it("marks edits as later than what they replace, even with a slow clock", () => {
    expect(mark(["item:a"], 50)(sync({ stamps: { "item:a": 100 } }))).toMatchObject({ stamps: { "item:a": 101 }, dirty: ["item:a"] });
    expect(mark(["item:a"])(null)).toBeNull();
  });
  it("keeps a newer edit made here, and takes a newer one from there", () => {
    const i = item({ id: "a" });
    const s = sync({ stamps: { "item:a": 100 }, dirty: ["item:a"] });
    expect(changeFrom([row(i, 90)], s, { queue: null }).applied).toHaveLength(0);
    expect(changeFrom([row(i, 110)], s, { queue: null }).change.items).toEqual([i]);
  });
  it("skips damaged entries but reads the rest, and drops drafts for a removed child", () => {
    const k = kid({ id: "z" });
    const r = changeFrom([row({ id: "bad" }, 1), { key: "item:x", data: "{oops", edited: 1, mine: false }, row(item({ id: "evil" }), 1, "item:other"), row(k, 1, "kid:z"), row(null, 1, "kid:k")],
      sync(), { queue: { kidId: "k", drafts: [] } });
    expect(r.change).toMatchObject({ kids: [k], items: [], removeKids: ["k"], queue: null });
  });
  it("finds the code in a pasted link", () => {
    expect(codeIn(`https://x.github.io/y/#/join?c=${tok("a")}`)).toBe(tok("a"));
    expect(codeIn(`Join us: https://x/#/join?c=${tok("a")} `)).toBe(tok("a"));
    expect(codeIn("hello")).toBeNull();
  });
});
