import { day, paris } from './dates.js';
import { readFeed } from './feeds.js';
import { keyOf, makeLeads } from './leads.js';
import { checkRecipe } from './recipe.js';
import { checkCall } from './contact.js';
import { ProspectingError } from './errors.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS prospection_records (
  ref TEXT PRIMARY KEY, topic TEXT NOT NULL, siren TEXT NOT NULL, lat REAL, lon REAL, body TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS prospection_records_topic ON prospection_records(topic, siren);
CREATE TABLE IF NOT EXISTS prospection_lists (topic TEXT PRIMARY KEY, written_at TEXT NOT NULL, loaded_at INTEGER NOT NULL, rows INTEGER NOT NULL) STRICT;
-- What the official register says: 1, the company refuses to be prospected. NULL: it was asked and did not say.
CREATE TABLE IF NOT EXISTS prospection_oppositions (siren TEXT PRIMARY KEY, opposed INTEGER CHECK (opposed IN (0,1)), checked TEXT NOT NULL) STRICT;
-- From here on, each line belongs to one account. body: the lead as it was, kept when it leaves the public list.
CREATE TABLE IF NOT EXISTS prospection_follows (
  account TEXT NOT NULL, recipe TEXT NOT NULL, key TEXT NOT NULL, siren TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('contacted','dismissed')),
  note TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (account, recipe, key)
) STRICT;
-- Just enough to recognise a company that said no.
CREATE TABLE IF NOT EXISTS prospection_refusals (account TEXT NOT NULL, siren TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, siren)) STRICT;
CREATE TABLE IF NOT EXISTS prospection_checks (id INTEGER PRIMARY KEY, account TEXT NOT NULL, siren TEXT NOT NULL, at INTEGER NOT NULL, allowed INTEGER NOT NULL, verdict TEXT NOT NULL) STRICT;
`;
const VIEWS = ['open', 'contacted', 'dismissed'];

/** `db` is the app's own SQLite (`node:sqlite`). Each app has its base; in one base, each account sees its own leads alone. */
export function prospecting(db) {
  db.exec(SCHEMA);
  const one = (q, ...p) => db.prepare(q).get(...p), all = (q, ...p) => db.prepare(q).all(...p), run = (q, ...p) => db.prepare(q).run(...p);
  let depth = 0;
  const whole = f => { // a savepoint: it also works inside the app's own transaction
    const name = `prospection_${depth++}`;
    db.exec(`SAVEPOINT ${name}`);
    try { const r = f(); db.exec(`RELEASE ${name}`); return r; } catch (e) { db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`); throw e; } finally { depth--; }
  };
  const owner = a => { if (typeof a !== 'string' || !a) throw new ProspectingError('account', 'no account'); return a; };
  const opposition = siren => { const o = one('SELECT opposed FROM prospection_oppositions WHERE siren=?', siren)?.opposed; return o === undefined || o === null ? null : o === 1; };
  const refused = (account, siren) => !!one('SELECT 1 FROM prospection_refusals WHERE account=? AND siren=?', account, siren);
  const recordsOf = (recipe, siren) => {
    const T = recipe.from.map(() => '?').join(',');
    return all(`SELECT body FROM prospection_records WHERE topic IN (${T})${siren ? ' AND siren=?' : ''}`, ...recipe.from, ...(siren ? [siren] : [])).map(r => JSON.parse(r.body));
  };
  const todayOf = t => paris(t).date;

  function noteOpposition(siren, opposed, checked) {
    run(`INSERT INTO prospection_oppositions VALUES (?,?,?) ON CONFLICT (siren) DO UPDATE SET opposed=excluded.opposed, checked=excluded.checked WHERE excluded.checked>=checked`, siren, opposed === null ? null : opposed ? 1 : 0, checked);
  }

  /** The lead of this key as the lists give it now, or as it was kept. Read again here: what a page sends is not believed. */
  function find(account, recipe, key, siren, at, now) {
    if (typeof key !== 'string' || !/^\d{9}$/.test(siren ?? '')) throw new ProspectingError('unknown_lead', 'no such lead');
    const L = recordsOf(recipe, siren).filter(r => keyOf(r, recipe.group) === key);
    const lead = L.length ? makeLeads(L, { ...recipe, keep: undefined }, { at, today: todayOf(now), near: null }).leads[0] : null;
    if (lead) return lead;
    const kept = one('SELECT body FROM prospection_follows WHERE account=? AND recipe=? AND key=? AND siren=?', account, recipe.id, key, siren);
    if (!kept) throw new ProspectingError('unknown_lead', 'no such lead');
    return JSON.parse(kept.body);
  }

  return {
    /** Replaces one public list by its new edition. What the accounts follow stays. */
    load(feed, now = Date.now()) {
      const { topic, writtenAt, records, skipped } = readFeed(feed);
      if (!records.length) throw new ProspectingError('empty', 'no line of this list can be used: the former one stays');
      return whole(() => {
        run('DELETE FROM prospection_records WHERE topic=?', topic);
        const put = db.prepare('INSERT OR REPLACE INTO prospection_records VALUES (?,?,?,?,?,?)');
        for (const { opposed, ...r } of records) {
          put.run(r.ref, topic, r.siren, r.lat, r.lon, JSON.stringify(r));
          if (opposed !== null) noteOpposition(r.siren, opposed, r.read ?? day(writtenAt) ?? todayOf(now));
        }
        const { rows } = one('SELECT count(*) AS rows FROM prospection_records WHERE topic=?', topic);
        run('INSERT OR REPLACE INTO prospection_lists VALUES (?,?,?,?)', topic, writtenAt, now, rows);
        return { topic, loaded: rows, skipped };
      });
    },

    /** One account's leads for a recipe. `at`: where it works from, { lat, lon }. `near`: its own distance, else the recipe's. */
    leads(account, recipe, { at, view = 'open', near, limit = 30, now = Date.now() } = {}) {
      owner(account); checkRecipe(recipe);
      if (!VIEWS.includes(view)) throw new ProspectingError('view', `view: among ${VIEWS.join(', ')}`);
      const radius = near ?? recipe.near_km;
      if (radius !== undefined && !(Number.isFinite(at?.lat) && Number.isFinite(at?.lon))) throw new ProspectingError('place', 'a distance needs the place it is counted from');
      const lists = recipe.from.map(t => ({ topic: t, ...(one('SELECT written_at, rows FROM prospection_lists WHERE topic=?', t) ?? { written_at: null, rows: 0 }) }));
      const follows = all('SELECT * FROM prospection_follows WHERE account=? AND recipe=? ORDER BY at DESC, key', account, recipe.id), followed = new Set(follows.map(f => f.key));
      const no = new Set(all('SELECT siren FROM prospection_refusals WHERE account=?', account).map(r => r.siren)), opposed = new Set(all('SELECT siren FROM prospection_oppositions WHERE opposed=1').map(r => r.siren));
      const free = recordsOf(recipe).filter(r => !no.has(r.siren) && !opposed.has(r.siren)), made = makeLeads(free, recipe, { at, today: todayOf(now), near: radius });
      const open = made.leads.filter(l => !followed.has(l.key));
      const shown = view === 'open' ? open : follows.filter(f => f.status === view).map(f => ({ ...JSON.parse(f.body), status: f.status, note: f.note, at: f.at }));
      const max = Math.min(500, Math.max(1, Math.trunc(limit) || 30));
      return {
        view, lists, unplaced: made.unplaced, counts: { open: open.length, contacted: follows.filter(f => f.status === 'contacted').length, dismissed: follows.filter(f => f.status === 'dismissed').length, refused: no.size },
        // true: it refuses to be prospected. false: it does not. null: not checked, and the screen must say so.
        leads: shown.slice(0, max).map(l => ({ ...l, opposed: opposition(l.siren) })), more: Math.max(0, shown.length - max),
      };
    },

    /** Notes what a person did: 'contacted', 'dismissed', or 'open' to put the lead back in the list. */
    follow(account, recipe, { key, siren, status, note = '', at }, now = Date.now()) {
      owner(account); checkRecipe(recipe);
      if (!VIEWS.includes(status)) throw new ProspectingError('status', `status: among ${VIEWS.join(', ')}`);
      const lead = find(account, recipe, key, siren, at, now);
      if (refused(account, siren)) throw new ProspectingError('refused', 'this company refused to be contacted');
      if (status === 'open') { run('DELETE FROM prospection_follows WHERE account=? AND recipe=? AND key=?', account, recipe.id, key); return; }
      const already = one('SELECT status FROM prospection_follows WHERE account=? AND recipe=? AND key=?', account, recipe.id, key)?.status;
      if (status === 'contacted' && already !== 'contacted' && opposition(siren)) throw new ProspectingError('opposed', 'this company refuses prospecting in the official register');
      run(`INSERT INTO prospection_follows VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (account, recipe, key) DO UPDATE SET at=CASE WHEN status=excluded.status THEN at ELSE excluded.at END, status=excluded.status, note=excluded.note, body=excluded.body`,
        account, recipe.id, key, siren, status, String(note).trim().slice(0, 500), now, JSON.stringify(lead));
    },

    /** The company said no: it leaves every list of this account, whatever the recipe or the site, and does not come back. */
    refuse(account, recipe, { key, siren }, now = Date.now()) {
      owner(account); checkRecipe(recipe);
      const { name } = find(account, recipe, key, siren, undefined, now);
      whole(() => {
        run('INSERT INTO prospection_refusals VALUES (?,?,?,?) ON CONFLICT DO NOTHING', account, siren, name, now);
        run('DELETE FROM prospection_follows WHERE account=? AND siren=?', account, siren);
      });
    },
    refusals: account => all('SELECT siren, name, at FROM prospection_refusals WHERE account=? ORDER BY at DESC, siren', owner(account)).map(r => ({ ...r })),
    /** For a refusal noted by mistake. */
    liftRefusal(account, siren) { if (!run('DELETE FROM prospection_refusals WHERE account=? AND siren=?', owner(account), siren).changes) throw new ProspectingError('unknown_refusal', 'no such refusal'); },

    /** Checks a call before a person makes it, and keeps the verdict without the number. It calls no one. */
    checkCall(account, siren, call, now = Date.now()) {
      const v = checkCall(call, now), o = opposition(siren);
      if (refused(owner(account), siren)) v.reasons.push('refused');
      if (o) v.reasons.push('opposed'); else if (o === null) v.reasons.push('opposition_not_checked');
      v.allowed = !v.reasons.length;
      run('INSERT INTO prospection_checks (account, siren, at, allowed, verdict) VALUES (?,?,?,?,?)', account, siren, now, v.allowed ? 1 : 0, JSON.stringify(v));
      return v;
    },

    noteOpposition,
    /** The companies of the leads whose opposition is unknown or was read before this day. */
    toCheck: (before, topicsWanted) => all(`SELECT DISTINCT r.siren FROM prospection_records r LEFT JOIN prospection_oppositions o ON o.siren=r.siren WHERE (o.siren IS NULL OR o.checked<?)${topicsWanted ? ` AND r.topic IN (${topicsWanted.map(() => '?').join(',')})` : ''} ORDER BY r.siren`, before, ...(topicsWanted ?? [])).map(r => r.siren),

    /** Everything held for an account, erased. */
    forget(account) { owner(account); whole(() => { for (const t of ['follows', 'refusals', 'checks']) run(`DELETE FROM prospection_${t} WHERE account=?`, account); }); },
  };
}
