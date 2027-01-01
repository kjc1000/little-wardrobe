import { useSyncExternalStore } from "react";
import { clearUnusedPhotos, loadAll, write, type Change, type Data, type Sync } from "./db";
import type { Draft } from "./domain";

type State = { status: "loading" } | { status: "error"; message: string } | ({ status: "ready" } & Data);
let state: State = { status: "loading" };
const listeners = new Set<() => void>();
const set = (s: State) => {
  state = s;
  listeners.forEach((l) => l());
};

// One thing at a time, so a reload can't overwrite a newer change.
let tail: Promise<unknown> = Promise.resolve();
function inOrder<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(fn, fn);
  tail = run.catch(() => {});
  return run;
}

export function useApp(): State {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);
}
/** For screens that only render once data has loaded. */
export function useData(): Data {
  const s = useApp();
  if (s.status !== "ready") throw new Error("Data not loaded");
  return s;
}
export function data(): Data {
  if (state.status !== "ready") throw new Error("Data not loaded");
  return state;
}

export const isReady = () => state.status === "ready";

export const reload = () =>
  inOrder(async () => {
    try {
      set({ status: "ready", ...(await loadAll()) });
    } catch (e) {
      set({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  });

export async function start() {
  await reload();
  if (state.status !== "ready") return;
  // Reading can't have survived a restart.
  const q = state.queue;
  if (q?.drafts.some((d) => d.ai === "reading"))
    await save({
      queue: { ...q, drafts: q.drafts.map((d) => (d.ai === "reading" ? { ...d, ai: "failed", note: "Reading was interrupted." } : d)) },
    });
  await inOrder(clearUnusedPhotos).catch(() => {});
}

function apply(d: Data, c: Change): Omit<Data, "sync"> {
  const merge = <T extends { id: string }>(old: T[], put: T[] = [], gone: string[] = []) => {
    const m = new Map((c.replaceAll ? [] : old).map((x) => [x.id, x]));
    gone.forEach((id) => m.delete(id));
    put.forEach((x) => m.set(x.id, x));
    return [...m.values()];
  };
  return {
    kids: merge(d.kids, c.kids, c.removeKids).sort((a, b) => a.createdAt - b.createdAt),
    items: merge(d.items, c.items, c.removeItems).sort((a, b) => b.createdAt - a.createdAt),
    prefs: c.prefs ?? d.prefs,
    queue: c.queue !== undefined ? c.queue : c.replaceAll ? null : d.queue,
    apiKey: c.apiKey ?? d.apiKey,
    lastBackup: c.lastBackup ?? d.lastBackup,
  };
}

/** What a change touches, as the keys used for sharing. */
export function keysOf(d: Data, c: Change): string[] {
  const kids = [...(c.replaceAll ? d.kids : []), ...(c.kids ?? [])].map((k) => k.id).concat(c.removeKids ?? []);
  const items = [...(c.replaceAll ? d.items : []), ...(c.items ?? [])].map((i) => i.id).concat(c.removeItems ?? []);
  return [...new Set([...kids.map((id) => `kid:${id}`), ...items.map((id) => `item:${id}`), ...(c.prefs ? ["prefs:all"] : [])])];
}
/** Always later than the version it replaces, even if this phone's clock is slow. */
export const mark = (keys: string[], now = Date.now()) => (s: Sync | null): Sync | null =>
  s && !s.ended
    ? { ...s, stamps: { ...s.stamps, ...Object.fromEntries(keys.map((k) => [k, Math.max(now, (s.stamps[k] ?? 0) + 1)])) }, dirty: [...new Set([...s.dirty, ...keys])] }
    : s;

// The app can be open twice, for example in Chrome and from the home screen.
const tabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("little-wardrobe");
let onEdit = () => {};
export const whenEdited = (fn: () => void) => { onEdit = fn; };
export function watchOtherTabs() {
  if (tabs) tabs.onmessage = () => void reload();
}

/** Saves to the phone, then updates the screen. Rejects if the phone couldn't store it. */
export const save = (change: Change | ((d: Data) => Change)) =>
  inOrder(async () => {
    const c = typeof change === "function" ? change(data()) : change;
    const d = data();
    const keys = c.remote || !d.sync || d.sync.ended ? [] : keysOf(d, c);
    const full = keys.length ? { ...c, sync: mark(keys) } : c;
    const sync = await write(full);
    set({ status: "ready", ...apply(d, c), sync: full.sync ? sync : d.sync });
    tabs?.postMessage(0);
    if (keys.length) onEdit();
  });

/** Edits one waiting item, using its latest version. Does nothing if it has been removed. */
export const patchDraft = (id: string, fn: (d: Draft) => Draft) =>
  save((d) =>
    d.queue ? { queue: { ...d.queue, drafts: d.queue.drafts.map((x) => (x.id === id ? fn(x) : x)) } } : {},
  );
