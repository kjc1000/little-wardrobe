import { useSyncExternalStore } from "react";
import { item, kid, prefs } from "./backup";
import { getPhoto, photoIds, type Change, type Data, type Sync } from "./db";
import type { Item } from "./domain";
import { toBase64 } from "./images";
import { data, isReady, keysOf, mark, save, useApp, whenEdited } from "./store";

declare const __SYNC_URL__: string;
export const SHARING = __SYNC_URL__ !== "";

const EVERY = 20_000;
const BATCH = 50;

const MESSAGES: Record<string, string> = {
  "invite-used": "That link has already been used or has run out. Ask for a new one.",
  "wrong-setup-code": "That setup code isn't right. It's the SETUP_CODE you chose in Cloudflare.",
  "too-many-tries": "Too many wrong codes. Try again in an hour.",
  "no-setup-code": "The sharing service needs its SETUP_CODE. Add it in Cloudflare, then redeploy.",
  "no-database": "The sharing service isn't connected to its database yet. Check it in Cloudflare.",
  "owner-only": "Only the person who set up sharing can do that.",
  full: "The online store is full, so the last changes haven't been shared. They're safe on this phone.",
};
export class SyncError extends Error {
  constructor(readonly code: string) {
    super(MESSAGES[code] ?? (code === "offline" ? "Couldn't reach the sharing service. Check your signal and try again." : "The sharing service had a problem. Try again in a minute."));
  }
}

async function call(token: string, method: string, path: string, body?: string): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(`${__SYNC_URL__}/api/${path}`, {
      method, body, signal: AbortSignal.timeout(30_000), referrerPolicy: "no-referrer",
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "text/plain" } : {}) },
    });
  } catch {
    throw new SyncError("offline");
  }
  if (r.ok) return r;
  const code = await r.json().then((v) => String(v.error), () => "server-error");
  throw new SyncError(code);
}
const ask = async <T>(token: string, method: string, path: string, body?: unknown): Promise<T> =>
  (await call(token, method, path, body === undefined ? undefined : JSON.stringify(body))).json();

// ---------- Turning what arrives into changes ----------
export type Row = { key: string; data: string | null; edited: number; mine: boolean };
type Reply = { rows: Row[]; since: number; after: string; more: boolean; missing: string[] };

/** Keeps anything edited here more recently, and skips anything that can't be read. */
export function changeFrom(rows: Row[], sync: Sync, d: Pick<Data, "queue">): { change: Change; applied: Row[] } {
  const c = { kids: [], items: [], removeKids: [], removeItems: [] } as Change & Required<Pick<Change, "kids" | "items" | "removeKids" | "removeItems">>;
  const applied = rows.filter((r) => {
    const here = sync.stamps[r.key] ?? 0;
    if (r.mine && r.edited === here) return false;
    if (sync.dirty.includes(r.key) && r.edited <= here) return false;
    const at = r.key.indexOf(":");
    const [kind, id] = [r.key.slice(0, at), r.key.slice(at + 1)];
    try {
      if (r.data === null) {
        if (kind === "kid") c.removeKids.push(id);
        else if (kind === "item") c.removeItems.push(id);
        return true;
      }
      const v = JSON.parse(r.data);
      if (kind !== "prefs" && v.id !== id) return false;
      if (kind === "kid") c.kids.push(kid(v));
      else if (kind === "item") c.items.push(item(v));
      else c.prefs = prefs(v);
      return true;
    } catch {
      return false;
    }
  });
  if (d.queue && c.removeKids.includes(d.queue.kidId)) c.queue = null;
  return { change: c, applied };
}
const read = (s: Sync, applied: Row[], r: Pick<Reply, "since" | "after">): Sync => {
  const got = new Set(applied.map((x) => x.key));
  return {
    ...s, since: r.since, after: r.after, dirty: s.dirty.filter((k) => !got.has(k)),
    stamps: { ...s.stamps, ...Object.fromEntries(applied.map((x) => [x.key, x.edited])) },
  };
};

type Sent = { key: string; data: string | null; photo: string | null; edited: number };
export function toSend(d: Data): Sent[] {
  const s = d.sync!;
  return s.dirty.slice(0, BATCH).map((key) => {
    const id = key.slice(key.indexOf(":") + 1);
    const v = key.startsWith("kid:") ? d.kids.find((k) => k.id === id) : key.startsWith("item:") ? d.items.find((i) => i.id === id) : d.prefs;
    return { key, data: v ? JSON.stringify(v) : null, photo: key.startsWith("item:") ? ((v as Item | undefined)?.photoId ?? null) : null, edited: s.stamps[key] ?? 1 };
  });
}

// ---------- Keeping in step ----------
export type Status = { state: "idle" | "busy" | "ok" | "offline" | "problem"; message?: string; last?: number };
let status: Status = { state: "idle" };
const listeners = new Set<() => void>();
const say = (s: Status) => {
  status = { last: status.last, ...s };
  listeners.forEach((l) => l());
};
export const useStatus = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => status);
export function useSync() {
  const a = useApp();
  return a.status === "ready" ? a.sync : null;
}

let checkPhotos = true; // after starting or sending, ask which photos the other phone still needs
async function round(): Promise<void> {
  for (;;) {
    const d = data();
    const s = d.sync;
    if (!s || s.ended) return;
    const sent = toSend(d);
    if (sent.length) checkPhotos = true;
    const last = sent.length < BATCH;
    const r = await ask<Reply>(s.token, "POST", "sync", { v: 1, since: s.since, after: s.after, changes: sent, wantMissing: checkPhotos && last });
    const edited = new Map(sent.map((x) => [x.key, x.edited]));
    // Something edited again while it was being sent still needs sending.
    const settle = (x: Sync): Sync => ({ ...x, dirty: x.dirty.filter((k) => edited.get(k) !== x.stamps[k]) });
    if (sent.length || r.rows.length)
      await save((now) => {
        if (now.sync?.token !== s.token) return {};
        const { change, applied } = changeFrom(r.rows, settle(now.sync), now);
        return { ...change, remote: true, sync: (x) => (x?.token === s.token ? read(settle(x), applied, r) : x) };
      });
    if (r.more || data().sync?.dirty.length) continue;
    if (checkPhotos && last) {
      for (const id of r.missing) {
        const blob = await getPhoto(id);
        if (blob) await call(s.token, "PUT", `photos/${id}`, await toBase64(blob));
      }
      checkPhotos = false;
    }
    await fetchPhotos(s.token);
    return;
  }
}

async function fetchPhotos(token: string) {
  const have = await photoIds();
  const want = [...new Set(data().items.map((i) => i.photoId))].filter((id): id is string => !!id && !have.has(id));
  let absent = 0;
  const one = async () => {
    for (let id = want.shift(); id && absent < 5; id = want.shift()) {
      try {
        const bytes = Uint8Array.from(atob(await (await call(token, "GET", `photos/${id}`)).text()), (c) => c.charCodeAt(0));
        await save({ remote: true, photos: [{ id, blob: new Blob([bytes], { type: "image/jpeg" }) }] });
      } catch (e) {
        // Not uploaded yet: the next round tries again.
        if (!(e instanceof SyncError && e.code === "no-photo")) throw e;
        absent++;
      }
    }
  };
  await Promise.all([one(), one(), one()]);
}

let running: Promise<void> | null = null;
let again = false;
/** Never runs twice at once, here or in another tab. */
export function syncNow(): Promise<void> {
  if (!SHARING || !isReady() || !data().sync || data().sync?.ended) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  const go = async () => {
    do {
      again = false;
      say({ state: "busy" });
      try {
        await round();
        say({ state: "ok", last: Date.now() });
      } catch (e) {
        if (e instanceof SyncError && e.code === "not-a-member") await save({ remote: true, sync: (s) => s && { ...s, ended: true } });
        say({ state: e instanceof SyncError && e.code === "offline" ? "offline" : "problem", message: e instanceof Error ? e.message : undefined });
        return;
      }
    } while (again);
  };
  running = (navigator.locks ? navigator.locks.request("little-wardrobe-sync", go) : go()).catch(() => {}).finally(() => { running = null; });
  return running;
}

export function startSync() {
  if (!SHARING) return;
  let soon: ReturnType<typeof setTimeout> | undefined;
  whenEdited(() => {
    clearTimeout(soon);
    soon = setTimeout(() => void syncNow(), 800);
  });
  const ifOpen = () => { if (document.visibilityState === "visible") void syncNow(); };
  document.addEventListener("visibilitychange", () => {
    // Leaving the app straight after an edit still sends it, if the phone allows.
    if (document.visibilityState === "visible" || (isReady() && data().sync?.dirty.length)) void syncNow();
  });
  addEventListener("online", ifOpen);
  setInterval(ifOpen, EVERY);
  ifOpen();
}

// ---------- Joining and leaving ----------
const newToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
let token = ""; // kept between tries, so a lost reply doesn't waste the link

export type Joined = { hasData: boolean; finish: () => Promise<void>; cancel: () => Promise<void> };
export async function join(how: { setupCode: string } | { invite: string }, name: string): Promise<Joined> {
  const t = (token ||= newToken());
  const r = await ask<{ id: string; owner: boolean; hasData: boolean }>("", "POST", "join", { ...how, name, token: t });
  const base: Sync = { token: t, id: r.id, name, owner: r.owner, since: 0, after: "", stamps: {}, dirty: [] };
  const guest = "invite" in how;
  return {
    hasData: r.hasData,
    async finish() {
      if (!guest && !r.hasData) {
        await save((d) => ({ remote: true, sync: () => mark([...keysOf(d, { replaceAll: true }), "prefs:all"])(base) }));
      } else {
        // Fetch all of it before replacing anything here.
        const rows: Row[] = [];
        let at: Pick<Reply, "since" | "after" | "more"> = { since: 0, after: "", more: true };
        while (at.more) {
          const page = await ask<Reply>(t, "POST", "sync", { v: 1, since: at.since, after: at.after, changes: [] });
          rows.push(...page.rows);
          at = page;
        }
        const { change, applied } = changeFrom(rows.map((x) => ({ ...x, mine: false })), base, { queue: null });
        await save({ ...change, replaceAll: true, remote: true, sync: () => read(base, applied, at) });
      }
      token = "";
      checkPhotos = true;
      void syncNow();
    },
    async cancel() {
      token = "";
      await ask(t, "DELETE", `members/${r.id}`);
    },
  };
}

const mine = () => {
  const s = data().sync;
  if (!s) throw new SyncError("not-a-member");
  return s;
};
/** The code goes after the #, which browsers never send to a website. */
export const inviteLink = async () => `${location.origin}${location.pathname}#/join?c=${(await ask<{ code: string }>(mine().token, "POST", "invite")).code}`;
export const codeIn = (s: string) => /(?:[?&]c=|^)([\w-]{32,100})\s*$/.exec(s.trim())?.[1] ?? null;
export type Member = { id: string; name: string; owner: boolean; seen: number; me: boolean };
export const members = async () => (await ask<{ members: Member[] }>(mine().token, "GET", "members")).members;
export const removeMember = (id: string) => ask(mine().token, "DELETE", `members/${id}`);

export type Activity = { key: string; data: string; deleted: boolean; isNew: boolean; at: number; by: string };
export const activity = async () => (await ask<{ changes: Activity[] }>(mine().token, "GET", "activity")).changes;

/** Stops sharing. This phone keeps its copy. */
export async function leave(everyone: boolean) {
  const s = mine();
  if (!s.ended) await ask(s.token, "DELETE", everyone ? "everything" : `members/${s.id}`);
  await save({ remote: true, sync: () => null });
}
