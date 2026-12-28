import { useSyncExternalStore } from "react";
import { clearUnusedPhotos, loadAll, write, type Change, type Data } from "./db";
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

function apply(d: Data, c: Change): Data {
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

/** Saves to the phone, then updates the screen. Rejects if the phone couldn't store it. */
export const save = (change: Change | ((d: Data) => Change)) =>
  inOrder(async () => {
    const c = typeof change === "function" ? change(data()) : change;
    await write(c);
    set({ status: "ready", ...apply(data(), c) });
  });

/** Edits one waiting item, using its latest version. Does nothing if it has been removed. */
export const patchDraft = (id: string, fn: (d: Draft) => Draft) =>
  save((d) =>
    d.queue ? { queue: { ...d.queue, drafts: d.queue.drafts.map((x) => (x.id === id ? fn(x) : x)) } } : {},
  );
