// The sharing server for Little Wardrobe: one family, one database.
// Runs on Cloudflare Pages with a D1 database bound as DB and a secret called SETUP_CODE.
// The app on each phone keeps its own full copy. This only passes changes between them.

const DAY = 24 * 3600 * 1000;
const KEEP = 30 * DAY; // how long deleted things can be put back
const INVITE = DAY;
const PAGE = 300;
const MAX_CHANGES = 50;
const MAX_PHOTO = 1_900_000; // a D1 row can hold 2 MB

const TABLES = [
  "CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)",
  "INSERT OR IGNORE INTO meta VALUES ('seq', 0), ('cleaned', 0)",
  "CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, owner INTEGER NOT NULL, joined INTEGER NOT NULL, seen INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY, data TEXT, photo TEXT, deleted INTEGER NOT NULL, edited INTEGER NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL, added INTEGER NOT NULL, by TEXT NOT NULL, by_name TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS records_seq ON records (seq, key)",
  "CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)",
];
const ready = new WeakMap();
function prepare(db) {
  if (!ready.has(db)) {
    const p = db.batch(TABLES.map((s) => db.prepare(s)));
    ready.set(db, p);
    p.catch(() => ready.delete(db));
  }
  return ready.get(db);
}

class Refuse extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}
const sha = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const text = (v, max) => {
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new Refuse(400, "bad-request");
  return v.trim();
};
const secret = (v) => {
  if (typeof v !== "string" || !/^[\w-]{32,100}$/.test(v)) throw new Refuse(400, "bad-request");
  return v;
};
const ID = /^[\w-]{1,80}$/;
const KEY = /^(kid|item):[\w-]{1,80}$|^prefs:all$/;

async function body(request, max) {
  if (Number(request.headers.get("content-length") ?? 0) > max) throw new Refuse(413, "too-big");
  const s = await request.text();
  if (s.length > max) throw new Refuse(413, "too-big");
  return s;
}
async function json(request) {
  try {
    const v = JSON.parse(await body(request, 1_500_000));
    if (v && typeof v === "object") return v;
  } catch (e) {
    if (e instanceof Refuse) throw e;
  }
  throw new Refuse(400, "bad-request");
}

async function member(db, request, now) {
  const token = /^Bearer ([\w-]{32,100})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const me = token && (await db.prepare("SELECT * FROM members WHERE hash = ?").bind(await sha(token)).first());
  if (!me) throw new Refuse(401, "not-a-member");
  if (now - me.seen > 3600_000) await db.prepare("UPDATE members SET seen = ? WHERE id = ?").bind(now, me.id).run();
  return me;
}
const ownerOnly = (me) => {
  if (!me.owner) throw new Refuse(403, "owner-only");
};

/** With the setup code you join as the owner; with an invite, as a guest. Safe to repeat if the reply got lost. */
async function join(db, env, request, now) {
  const b = await json(request);
  const name = text(b.name, 40);
  const hash = await sha(secret(b.token));
  const already = await db.prepare("SELECT id, owner FROM members WHERE hash = ?").bind(hash).first();
  const id = already?.id ?? crypto.randomUUID();
  let owner = already?.owner ?? 0;
  if (!already && b.setupCode !== undefined) {
    if ((env.SETUP_CODE ?? "").length < 12) throw new Refuse(503, "no-setup-code");
    const hour = `fails-${Math.floor(now / 3600_000)}`;
    const fails = (await db.prepare("SELECT v FROM meta WHERE k = ?").bind(hour).first())?.v ?? 0;
    if (fails >= 20) throw new Refuse(429, "too-many-tries");
    if ((await sha(String(b.setupCode).trim())) !== (await sha(env.SETUP_CODE.trim()))) {
      await db.prepare("INSERT INTO meta VALUES (?, 1) ON CONFLICT (k) DO UPDATE SET v = v + 1").bind(hour).run();
      throw new Refuse(403, "wrong-setup-code");
    }
    owner = 1;
    await db.prepare("INSERT INTO members VALUES (?, ?, ?, 1, ?, ?)").bind(id, name, hash, now, now).run();
  } else if (!already) {
    const invite = await sha(secret(b.invite));
    // Both or neither, so one link can only ever let one phone in.
    const [added] = await db.batch([
      db.prepare("INSERT INTO members SELECT ?, ?, ?, 0, ?, ? WHERE EXISTS (SELECT 1 FROM invites WHERE hash = ? AND expires > ?)").bind(id, name, hash, now, now, invite, now),
      db.prepare("DELETE FROM invites WHERE hash = ?").bind(invite),
    ]);
    if (!added.meta.changes) throw new Refuse(403, "invite-used");
  }
  const any = await db.prepare("SELECT 1 AS n FROM records WHERE deleted = 0 LIMIT 1").first();
  return { id, owner: !!owner, hasData: !!any };
}

/** Takes this phone's changes, then returns everything it hasn't seen. The latest edit of each thing wins. */
async function sync(db, request, me, now) {
  const b = await json(request);
  const since = Number.isInteger(b.since) ? b.since : 0;
  const after = typeof b.after === "string" ? b.after : "";
  if (!Array.isArray(b.changes) || b.changes.length > MAX_CHANGES) throw new Refuse(400, "bad-request");
  const changes = b.changes.map((c) => {
    if (!c || !KEY.test(c.key) || !Number.isSafeInteger(c.edited) || (c.photo !== null && !ID.test(c.photo))) throw new Refuse(400, "bad-request");
    if (c.data !== null && (typeof c.data !== "string" || c.data.length > 30_000)) throw new Refuse(400, "bad-request");
    return { key: c.key, data: c.data, photo: c.data === null ? null : c.photo, edited: Math.min(c.edited, now + DAY) };
  });
  const last = await db.prepare("SELECT v FROM meta WHERE k = 'cleaned'").first();
  if (now - last.v > DAY) await clean(db, now);
  if (changes.length)
    await db.batch([
      db.prepare("UPDATE meta SET v = v + 1 WHERE k = 'seq'"),
      db.prepare(`
        INSERT INTO records (key, data, photo, deleted, edited, seq, at, added, by, by_name)
        SELECT value->>'key', value->>'data', value->>'photo', (value->>'data') IS NULL, value->>'edited',
          (SELECT v FROM meta WHERE k = 'seq'), ?1, ?1, ?2, ?3 FROM json_each(?4) WHERE true
        ON CONFLICT (key) DO UPDATE SET
          data = coalesce(excluded.data, records.data),
          photo = CASE WHEN excluded.deleted THEN records.photo ELSE excluded.photo END,
          deleted = excluded.deleted, edited = excluded.edited, seq = excluded.seq, at = excluded.at,
          by = excluded.by, by_name = excluded.by_name
        WHERE excluded.edited > records.edited`).bind(now, me.id, me.name, JSON.stringify(changes)),
    ]);
  const { results } = await db.prepare(`
    SELECT key, CASE WHEN deleted THEN NULL ELSE data END AS data, edited, seq, by FROM records
    WHERE seq > ?1 OR (seq = ?1 AND key > ?2) ORDER BY seq, key LIMIT ${PAGE + 1}`).bind(since, after).all();
  const rows = results.slice(0, PAGE);
  const end = rows.at(-1);
  const missing = b.wantMissing
    ? (await db.prepare("SELECT DISTINCT photo FROM records WHERE photo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM photos WHERE id = records.photo) LIMIT 200").all()).results.map((r) => r.photo)
    : [];
  return {
    rows: rows.map(({ key, data, edited, by }) => ({ key, data, edited, mine: by === me.id })),
    since: end?.seq ?? since, after: end?.key ?? after, more: results.length > PAGE, missing,
  };
}

async function clean(db, now) {
  await db.batch([
    db.prepare("UPDATE meta SET v = ? WHERE k = 'cleaned'").bind(now),
    db.prepare("DELETE FROM meta WHERE k LIKE 'fails-%'"),
    db.prepare("DELETE FROM invites WHERE expires < ?").bind(now),
    db.prepare("UPDATE records SET data = NULL, photo = NULL WHERE deleted = 1 AND data IS NOT NULL AND at < ?").bind(now - KEEP),
    // Recent ones are kept in case the item that uses them hasn't arrived yet.
    db.prepare("DELETE FROM photos WHERE at < ? AND id NOT IN (SELECT photo FROM records WHERE photo IS NOT NULL)").bind(now - DAY),
  ]);
}

async function route(request, env, path, now) {
  const db = env.DB;
  if (!db) throw new Refuse(503, "no-database");
  await prepare(db);
  const at = `${request.method} ${path[0] ?? ""}`;
  if (at === "GET status") return { database: true, setupCode: (env.SETUP_CODE ?? "").length >= 12 };
  if (at === "POST join") return join(db, env, request, now);

  const me = await member(db, request, now);
  if (at === "POST sync") return sync(db, request, me, now);
  if (path[0] === "photos") {
    const id = path[1] ?? "";
    if (!ID.test(id)) throw new Refuse(400, "bad-request");
    if (request.method === "GET") {
      const p = await db.prepare("SELECT body FROM photos WHERE id = ?").bind(id).first();
      if (!p) throw new Refuse(404, "no-photo");
      return p.body;
    }
    if (request.method === "PUT") {
      const b = await body(request, MAX_PHOTO);
      if (!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(b)) throw new Refuse(400, "not-a-jpeg");
      await db.prepare("INSERT OR IGNORE INTO photos VALUES (?, ?, ?)").bind(id, b, now).run();
      return {};
    }
  }
  if (at === "GET activity") {
    const { results } = await db.prepare("SELECT key, data, deleted, at, added, by_name FROM records WHERE data IS NOT NULL ORDER BY seq DESC, key LIMIT 60").all();
    return { changes: results.map((r) => ({ key: r.key, data: r.data, deleted: !!r.deleted, isNew: r.at === r.added, at: r.at, by: r.by_name })) };
  }
  if (at === "GET members") {
    const { results } = await db.prepare("SELECT id, name, owner, seen FROM members ORDER BY joined").all();
    return { members: results.map((m) => ({ ...m, owner: !!m.owner, me: m.id === me.id })) };
  }
  if (at === "DELETE members") {
    if (path[1] !== me.id) ownerOnly(me);
    await db.prepare("DELETE FROM members WHERE id = ?").bind(path[1] ?? "").run();
    return {};
  }
  if (at === "POST invite") {
    ownerOnly(me);
    const code = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll("+", "-").replaceAll("/", "_");
    await db.batch([
      db.prepare("DELETE FROM invites"), // only the newest link works
      db.prepare("INSERT INTO invites VALUES (?, ?)").bind(await sha(code), now + INVITE),
    ]);
    return { code };
  }
  if (at === "DELETE everything") {
    ownerOnly(me);
    await db.batch(["records", "photos", "invites", "members"].map((t) => db.prepare(`DELETE FROM ${t}`)));
    return {};
  }
  throw new Refuse(404, "not-found");
}

export async function onRequest({ request, env, params }) {
  const allowed = env.APP_ORIGIN ?? "https://kjc1000.github.io";
  const headers = {
    "access-control-allow-origin": allowed, vary: "origin",
    "cache-control": "no-store", "x-content-type-options": "nosniff",
  };
  if (request.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: { ...headers, "access-control-allow-methods": "GET,POST,PUT,DELETE", "access-control-allow-headers": "authorization,content-type", "access-control-max-age": "86400" },
    });
  const reply = (v, status = 200) =>
    typeof v === "string"
      ? new Response(v, { status, headers: { ...headers, "content-type": "text/plain" } })
      : Response.json(v, { status, headers });
  try {
    return reply(await route(request, env, [params.path ?? []].flat(), Date.now()));
  } catch (e) {
    if (e instanceof Refuse) return reply({ error: e.message }, e.status);
    console.error(e);
    return reply({ error: /SQLITE_FULL|maximum DB size/i.test(String(e)) ? "full" : "server-error" }, 500);
  }
}
