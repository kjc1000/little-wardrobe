import { useCallback, useEffect, useState, type ReactNode } from "react";
import { History, Send, UserMinus } from "lucide-react";
import { Confirm, Dialog, Field, attempt, messageOf, plural, toast } from "../components/ui";
import { item } from "../lib/backup";
import { categoryOf } from "../lib/domain";
import { save, useData } from "../lib/store";
import {
  SHARING, activity, codeIn, inviteLink, join, leave, members, removeMember, syncNow, useStatus, useSync,
  type Activity, type Joined, type Member,
} from "../lib/sync";

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${plural(Math.round(m / 60), "hour")} ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const Panel = ({ children }: { children: ReactNode }) => <section className="panel space-y-3"><h2 className="text-xl">Sharing</h2>{children}</section>;
const ONLINE = "The children's names, sizes, clothes and photos are stored online in your own Cloudflare account, and only invited phones can open them.";

export function Sharing() {
  const sync = useSync();
  if (!SHARING) return null;
  if (!sync) return <TurnOn />;
  if (sync.ended)
    return (
      <Panel>
        <p>This phone no longer has access to the shared wardrobe. Everything that was here is still here, but it won't update.</p>
        <button className="btn btn-line w-full" onClick={() => void attempt(() => leave(false))}>OK</button>
      </Panel>
    );
  return <Connected />;
}

function TurnOn() {
  const { kids } = useData();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Joined | null>(null);
  async function go() {
    setBusy(true);
    await attempt(async () => {
      const j = await join({ setupCode: code }, name.trim());
      if (j.hasData && kids.length) return setFound(j);
      await j.finish();
      toast("Sharing is on");
    });
    setBusy(false);
  }
  return (
    <Panel>
      <p className="text-sm text-dim">Keep the same wardrobe on two phones, so you can both add and change things. {ONLINE}</p>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Field label="Your name" hint="Shown next to your changes."><input className="field" maxLength={40} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Setup code" hint="The SETUP_CODE you chose in Cloudflare."><input className="field" type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <button className="btn btn-main w-full" disabled={busy || !name.trim() || !code.trim()}>{busy ? "Connecting…" : "Turn on sharing"}</button>
      </form>
      <details>
        <summary className="min-h-11 content-center text-sm font-bold">I've been sent a link</summary>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const c = codeIn(link); if (c) location.hash = `#/join?c=${c}`; else toast("That doesn't look like an invite link.", { bad: true }); }}>
          <input className="field" aria-label="Invite link" placeholder="Paste the link" autoComplete="off" value={link} onChange={(e) => setLink(e.target.value)} />
          <button className="btn btn-soft" disabled={!link.trim()}>Open</button>
        </form>
      </details>
      {found && (
        <Confirm title="Use the shared wardrobe?" action="Replace what's here" danger onClose={() => { const j = found; setFound(null); void j.cancel().catch(() => {}); }}
          onYes={async () => { await found.finish(); toast("Connected to the shared wardrobe"); }}>
          <p>There's already a wardrobe online. Connecting replaces everything on this phone with it, including items you're still checking. If you're not sure, cancel and make a backup first.</p>
        </Confirm>
      )}
    </Panel>
  );
}

function Connected() {
  const { sync } = useData();
  const status = useStatus();
  const [people, setPeople] = useState<Member[] | null>(null);
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState("");
  const [history, setHistory] = useState(false);
  const [remove, setRemove] = useState<Member | null>(null);
  const [stop, setStop] = useState(false);
  const load = useCallback(() => members().then(setPeople, () => {}), []);
  useEffect(() => { void load(); }, [load, status.last]);
  if (!sync) return null;
  const waiting = sync.dirty.length;
  const line =
    status.state === "offline" ? "No connection. The shared wardrobe will catch up when you're back online."
    : status.state === "problem" ? status.message
    : waiting ? "Sending your changes…"
    : status.last ? `Up to date, checked ${ago(status.last)}` : "Checking for changes…";
  async function invite() {
    setInviting(true);
    await attempt(async () => setLink(await inviteLink()));
    setInviting(false);
  }
  async function send() {
    const text = "Join our Little Wardrobe. Open this link on your phone. It works once, and runs out after a day.";
    try {
      if (navigator.share) await navigator.share({ text, url: link });
      else {
        await navigator.clipboard.writeText(link);
        toast("Link copied");
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) toast(messageOf(e), { bad: true });
    }
  }
  return (
    <Panel>
      <p role="status" className={`text-sm font-semibold ${status.state === "problem" ? "text-danger" : ""}`}>{line}</p>
      {waiting > 0 && (status.state === "offline" || status.state === "problem") && <p className="text-sm">{plural(waiting, "change")} waiting to be sent. {waiting === 1 ? "It's" : "They're"} saved on this phone.</p>}
      {(status.state === "offline" || status.state === "problem") && <button className="btn btn-soft w-full" onClick={() => void syncNow()}>Try now</button>}
      {people?.map((m) => (
        <div key={m.id} className="flex min-h-11 items-center gap-2">
          <span className="min-w-0 flex-1"><b className="block truncate">{m.name}{m.me && " (this phone)"}</b>{!m.me && <span className="text-xs text-dim">Last seen {ago(m.seen)}</span>}</span>
          {sync.owner && !m.me && <button className="btn-icon text-danger" aria-label={`Remove ${m.name}`} onClick={() => setRemove(m)}><UserMinus className="size-5" /></button>}
        </div>
      ))}
      {sync.owner && <button className="btn btn-main w-full" disabled={inviting} onClick={invite}><Send className="size-4" /> {inviting ? "Making a link…" : "Invite someone"}</button>}
      <button className="btn btn-line w-full" onClick={() => setHistory(true)}><History className="size-4" /> Recent changes</button>
      <button className="btn w-full text-sm text-danger" onClick={() => setStop(true)}>Stop sharing</button>

      {link && (
        <Dialog title="Send this link" onClose={() => setLink("")}>
          <div className="space-y-3">
            <p className="text-sm text-dim">Send it straight to the person you're inviting. Whoever opens it first gets full access to the wardrobe. It works once, runs out after a day, and replaces any earlier link.</p>
            <input className="field text-sm" readOnly aria-label="Invite link" value={link} onFocus={(e) => e.target.select()} />
            <button className="btn btn-main w-full" onClick={send}><Send className="size-4" /> Send link</button>
          </div>
        </Dialog>
      )}
      {history && <Changes onClose={() => setHistory(false)} />}
      {remove && (
        <Confirm title={`Remove ${remove.name}?`} action="Remove" danger onClose={() => setRemove(null)} onYes={async () => { await removeMember(remove.id); await load(); toast(`${remove.name} no longer has access`); }}>
          <p>Their phone stops getting updates. It keeps the copy it already has.</p>
        </Confirm>
      )}
      {stop && (
        <Confirm title="Stop sharing?" action={sync.owner ? "Stop and delete online copy" : "Stop sharing"} danger onClose={() => setStop(false)} onYes={async () => { await leave(sync.owner); toast("Sharing is off"); }}>
          <p>{sync.owner ? "This ends sharing for everyone and deletes the online copy. Each phone keeps what it has now." : "This phone keeps what it has now, but won't get updates or send changes."}</p>
          {waiting > 0 && <p className="font-semibold">{plural(waiting, "change")} from this phone won't be sent.</p>}
        </Confirm>
      )}
    </Panel>
  );
}

function Changes({ onClose }: { onClose: () => void }) {
  const { prefs, kids } = useData();
  const [list, setList] = useState<Activity[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { activity().then(setList, (e) => setError(messageOf(e))); }, []);
  const describe = (a: Activity) => {
    const v = JSON.parse(a.data);
    const did = a.deleted ? "deleted" : a.isNew ? "added" : "changed";
    if (a.key.startsWith("prefs")) return { what: "the settings", did: "changed" };
    if (a.key.startsWith("kid")) return { what: String(v.name), did };
    const i = item(v);
    const whose = kids.find((k) => k.id === i.kidId)?.name;
    return { what: `${i.description || categoryOf(i.type, prefs).singular}${whose ? ` (${whose})` : ""}`, did: !a.deleted && i.gone ? "gave away" : did, item: a.deleted && whose ? i : undefined };
  };
  return (
    <Dialog title="Recent changes" onClose={onClose}>
      {error && <p className="text-danger">{error}</p>}
      {!list && !error && <p className="text-dim">Loading…</p>}
      {list?.length === 0 && <p className="text-dim">Nothing yet.</p>}
      <p className="mb-2 text-sm text-dim">The latest change to each thing. Deleted clothes can be put back for 30 days.</p>
      <ul>
        {list?.map((a) => {
          let d: ReturnType<typeof describe>;
          try { d = describe(a); } catch { return null; }
          const back = d.item;
          return (
            <li key={a.key} className="flex min-h-12 items-center gap-2 border-t py-1 text-sm">
              <span className="min-w-0 flex-1"><b>{a.by}</b> {d.did} <b>{d.what}</b><span className="block text-xs text-dim">{ago(a.at)}</span></span>
              {back && <button className="btn btn-soft text-sm" onClick={async () => { if (await attempt(() => save({ items: [back] }))) { toast("Put back"); setList(list.filter((x) => x !== a)); } }}>Put back</button>}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

export function Join({ code }: { code: string | null }) {
  const { kids } = useData();
  const sync = useSync();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const good = code && codeIn(code);
  const home = <a className="btn btn-main w-full" href="#/">Go to the wardrobe</a>;
  if (!SHARING || !good) return <div className="panel space-y-3"><h1 className="text-2xl">This link isn't complete</h1><p>Ask for a new one.</p>{home}</div>;
  if (sync && !sync.ended) return <div className="panel space-y-3"><h1 className="text-2xl">You're already sharing</h1><p>This phone is connected to a shared wardrobe. If you made this link, send it to the other person instead. It hasn't been used.</p>{home}</div>;
  async function go() {
    setBusy(true);
    void navigator.storage?.persist?.().catch(() => {});
    const ok = await attempt(async () => (await join({ invite: good as string }, name.trim())).finish());
    setBusy(false);
    if (ok) {
      toast("You're connected");
      location.replace("#/");
    }
  }
  return (
    <form className="panel space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <h1 className="text-2xl">Join a shared wardrobe</h1>
      <p>You'll see the same children and clothes as the person who invited you. You can both add and change things.</p>
      <p className="text-sm text-dim">What you add, including photos, is stored online in their Cloudflare account.</p>
      {kids.length > 0 && <p className="rounded-xl bg-warn p-3 text-sm font-semibold text-on-warn">This phone already has a wardrobe. Joining replaces it, including items you're still checking. <a className="underline" href="#/settings">Back it up first</a></p>}
      <Field label="Your name" hint="Shown next to your changes."><input className="field" maxLength={40} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <button className={`btn w-full ${kids.length ? "btn-danger" : "btn-main"}`} disabled={busy || !name.trim()}>{busy ? "Getting the wardrobe…" : kids.length ? "Replace and join" : "Join"}</button>
    </form>
  );
}
