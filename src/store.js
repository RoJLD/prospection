import { day, daysBetween, paris } from './dates.js';
import { isSiren, readFeed } from './feeds.js';
import { keyOf, makeLeads } from './leads.js';
import { checkRecipe } from './recipe.js';
import { checkCall } from './contact.js';
import { ProspectingError } from './errors.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS prospection_records (
  topic TEXT NOT NULL, ref TEXT NOT NULL, siren TEXT NOT NULL, lat REAL, lon REAL, body TEXT NOT NULL, PRIMARY KEY (topic, ref)
) STRICT;
CREATE INDEX IF NOT EXISTS prospection_records_siren ON prospection_records(siren);
CREATE TABLE IF NOT EXISTS prospection_lists (topic TEXT PRIMARY KEY, written_at TEXT NOT NULL, loaded_at INTEGER NOT NULL, rows INTEGER NOT NULL) STRICT;
-- What the official register says: 1, the company refuses to be prospected. NULL: it never said. answered: the day of that answer; checked: the last day it was asked. failed: the times in a row it could not be.
CREATE TABLE IF NOT EXISTS prospection_oppositions (siren TEXT PRIMARY KEY, opposed INTEGER CHECK (opposed IN (0,1)), answered TEXT NOT NULL, checked TEXT NOT NULL, failed INTEGER NOT NULL DEFAULT 0) STRICT;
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
const STALE = 90; // days after which a « does not refuse » has to be asked again before a call
const NOTE = 4000;
const SHRINK = 0.5; // an edition with less than this share of the former one is taken for a broken file

/** `db` is the app's own SQLite (`node:sqlite`). Each app has its base; in one base, each account sees its own leads alone. */
export function prospecting(db) {
  db.exec(SCHEMA);
  const ready = new Map(), sql = q => { if (!ready.has(q)) { const s = db.prepare(q); s.setReadBigInts(false); ready.set(q, s); } return ready.get(q); };
  const one = (q, ...p) => sql(q).get(...p), all = (q, ...p) => sql(q).all(...p), run = (q, ...p) => sql(q).run(...p);
  let depth = 0;
  const whole = f => { // a savepoint: it also works inside the app's own transaction
    const name = `prospection_${depth++}`;
    db.exec(`SAVEPOINT ${name}`);
    try { const r = f(); db.exec(`RELEASE ${name}`); return r; } catch (e) { db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`); throw e; } finally { depth--; }
  };
  const owner = a => { if (typeof a !== 'string' || !a) throw new ProspectingError('account', 'no account'); return a; };
  const company = s => { if (!isSiren(s)) throw new ProspectingError('siren', 'a company number is a text of 9 figures'); return s; };
  const opposition = siren => { const o = one('SELECT opposed FROM prospection_oppositions WHERE siren=?', siren)?.opposed; return o === undefined || o === null ? null : o === 1; };
  const refused = (account, siren) => !!one('SELECT 1 FROM prospection_refusals WHERE account=? AND siren=?', account, siren);
  const recordsOf = (recipe, { siren, at, radius } = {}) => {
    const T = `topic IN (${recipe.from.map(() => '?').join(',')})`, from = recipe.from, parsed = L => L.map(r => JSON.parse(r.body));
    if (siren) return parsed(all(`SELECT body FROM prospection_records WHERE ${T} AND siren=?`, ...from, siren));
    if (radius === undefined) return parsed(all(`SELECT body FROM prospection_records WHERE ${T}`, ...from));
    // A square around the place first, with all the lines of its companies; the exact circle comes after.
    const arc = radius / 6350, dLat = arc * 180 / Math.PI, ratio = Math.sin(Math.min(arc, Math.PI / 2)) / Math.cos(at.lat * Math.PI / 180), dLon = ratio < 1 ? Math.asin(ratio) * 180 / Math.PI : 360;
    return parsed(all(`SELECT body FROM prospection_records WHERE ${T} AND siren IN (SELECT siren FROM prospection_records WHERE ${T} AND (lat IS NULL OR (lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?)))`,
      ...from, ...from, at.lat - dLat, at.lat + dLat, at.lon - dLon, at.lon + dLon));
  };
  const todayOf = t => paris(t).date;

  function noteOpposition(siren, opposed, checked, now = Date.now()) {
    if (![true, false, null, undefined].includes(opposed)) throw new ProspectingError('opposition', 'true, false, or null when the register did not say');
    if (!day(checked)) throw new ProspectingError('date', 'the day of the answer is missing');
    const today = todayOf(now), on = day(checked) < today ? day(checked) : today; // a day to come would silence every later answer
    // A silence never erases an answer, and of two answers of one day the refusal is kept.
    run(`INSERT INTO prospection_oppositions (siren, opposed, answered, checked) VALUES (:siren,:said,:day,:day) ON CONFLICT (siren) DO UPDATE SET checked=max(checked, :day), failed=0,
      answered=CASE WHEN :said IS NOT NULL AND (opposed IS NULL OR :day>answered OR (:day=answered AND :said=1)) THEN :day ELSE answered END,
      opposed=CASE WHEN :said IS NOT NULL AND (opposed IS NULL OR :day>answered OR (:day=answered AND :said=1)) THEN :said ELSE opposed END`, { siren: company(siren), said: opposed === undefined || opposed === null ? null : opposed ? 1 : 0, day: on });
  }
  /** The register could not be asked for this company: it is asked again, after the others. */
  function noteFailure(siren) { run("INSERT INTO prospection_oppositions (siren, answered, checked, failed) VALUES (?,'','',1) ON CONFLICT (siren) DO UPDATE SET failed=failed+1", company(siren)); }
  const refsOf = l => l.refs ?? l.items.map(i => `${l.siren} ${i.ref}`);
  /** An address reworded gives a site another key: its permits still tell that it is the one followed. Two sites that become one give two. */
  const matching = (follows, lead) => { const R = new Set(refsOf(lead)); return follows.filter(f => f.key === lead.key || refsOf(JSON.parse(f.body)).some(r => R.has(r))).sort((a, b) => (b.key === lead.key) - (a.key === lead.key)); };
  const followsOf = (account, recipe) => all('SELECT * FROM prospection_follows WHERE account=? AND recipe=? ORDER BY at DESC, key', account, recipe.id);

  /** The lead of this key as the lists give it now, or as it was kept. Read again here: what a page sends is not believed. */
  function find(account, recipe, key, siren, at, now) {
    company(siren);
    if (typeof key !== 'string') throw new ProspectingError('unknown_lead', 'no such lead');
    const L = recordsOf(recipe, { siren }).filter(r => keyOf(r, recipe.group) === key);
    const lead = L.length ? makeLeads(L, { ...recipe, keep: undefined }, { at, today: todayOf(now), near: null }).leads[0] : null;
    if (lead) return lead;
    const kept = one('SELECT body FROM prospection_follows WHERE account=? AND recipe=? AND key=? AND siren=?', account, recipe.id, key, siren);
    if (!kept) throw new ProspectingError('unknown_lead', 'no such lead');
    return JSON.parse(kept.body);
  }

  return {
    /**
     * Replaces one public list by its new edition. What the accounts follow stays. An edition that is empty, older than the one
     * in place or suddenly much shorter is refused, and the former stays; `force` takes the last two all the same.
     */
    load(feed, { now = Date.now(), force = false } = {}) {
      const { topic, writtenAt, records, oppositions, lines } = readFeed(feed);
      if (!records.length) throw new ProspectingError('empty', 'no line of this list can be used: the former one stays');
      const former = one('SELECT written_at, rows FROM prospection_lists WHERE topic=?', topic);
      if (!force && former && writtenAt < former.written_at) throw new ProspectingError('older', 'this list is older than the one in place');
      if (!force && records.length < SHRINK * Math.max(lines, former?.rows ?? 0)) throw new ProspectingError('shrunk', `only ${records.length} lines can be used, less than half of what was expected: nothing is changed`);
      return whole(() => {
        run('DELETE FROM prospection_records WHERE topic=?', topic);
        let loaded = 0;
        for (const r of records) loaded += Number(run('INSERT OR IGNORE INTO prospection_records VALUES (?,?,?,?,?,?)', topic, r.ref, r.siren, r.lat, r.lon, JSON.stringify(r)).changes);
        for (const o of oppositions) noteOpposition(o.siren, o.opposed, o.read ?? day(writtenAt) ?? todayOf(now), now);
        run('INSERT OR REPLACE INTO prospection_lists VALUES (?,?,?,?)', topic, writtenAt, now, loaded);
        return { topic, loaded, skipped: lines - loaded };
      });
    },

    /** One account's leads for a recipe. `at`: where it works from, { lat, lon }. `near`: its own distance, else the recipe's. */
    leads(account, recipe, { at, view = 'open', near, limit = 30, offset = 0, now = Date.now() } = {}) {
      owner(account); checkRecipe(recipe);
      if (!VIEWS.includes(view)) throw new ProspectingError('view', `view: among ${VIEWS.join(', ')}`);
      const radius = near ?? recipe.near_km, placed = Number.isFinite(at?.lat) && Number.isFinite(at?.lon);
      if (radius !== undefined && !(Number.isFinite(radius) && radius > 0)) throw new ProspectingError('place', 'a distance is a number above 0');
      if (radius !== undefined && !placed && view === 'open') throw new ProspectingError('place', 'a distance needs the place it is counted from');
      const lists = recipe.from.map(t => ({ topic: t, ...(one('SELECT written_at, rows FROM prospection_lists WHERE topic=?', t) ?? { written_at: null, rows: 0 }) }));
      const follows = followsOf(account, recipe), keys = new Set(follows.map(f => f.key)), refs = new Set(follows.flatMap(f => refsOf(JSON.parse(f.body))));
      const no = new Set(all('SELECT siren FROM prospection_refusals WHERE account=?', account).map(r => r.siren));
      let open = null, unplaced = null; // unknown when the place is not given
      if (placed || radius === undefined) {
        const opposed = new Set(all('SELECT siren FROM prospection_oppositions WHERE opposed=1').map(r => r.siren));
        const made = makeLeads(recordsOf(recipe, { at, radius }).filter(r => !no.has(r.siren) && !opposed.has(r.siren)), recipe, { at: placed ? at : undefined, today: todayOf(now), near: radius });
        open = made.leads.filter(l => !keys.has(l.key) && !refsOf(l).some(r => refs.has(r))); unplaced = made.unplaced;
      }
      const shown = view === 'open' ? open : follows.filter(f => f.status === view).map(f => ({ ...JSON.parse(f.body), key: f.key, status: f.status, note: f.note, at: f.at }));
      const max = Math.min(500, Math.max(1, Math.trunc(limit) || 30)), first = Math.max(0, Math.trunc(offset) || 0);
      return {
        view, lists, unplaced, counts: { open: open?.length ?? null, contacted: follows.filter(f => f.status === 'contacted').length, dismissed: follows.filter(f => f.status === 'dismissed').length, refused: no.size },
        // true: it refuses to be prospected. false: it does not. null: nothing is known, and the screen must say so.
        leads: shown.slice(first, first + max).map(({ refs: _, ...l }) => ({ ...l, opposed: opposition(l.siren) })), more: Math.max(0, shown.length - first - max),
      };
    },

    /** Notes what a person did: 'contacted', 'dismissed', or 'open' to put the lead back in the list. Without `note` the former one stays. */
    follow(account, recipe, { key, siren, status, note, at }, now = Date.now()) {
      owner(account); checkRecipe(recipe);
      if (!VIEWS.includes(status)) throw new ProspectingError('status', `status: among ${VIEWS.join(', ')}`);
      if (typeof note === 'string' && note.length > NOTE) throw new ProspectingError('note', `a note has ${NOTE} characters at most`); // refused rather than cut
      const lead = find(account, recipe, key, siren, at, now);
      if (refused(account, siren)) throw new ProspectingError('refused', 'this company refused to be contacted');
      const before = matching(followsOf(account, recipe), lead);
      if (status === 'contacted' && !before.some(f => f.status === 'contacted') && opposition(siren)) throw new ProspectingError('opposed', 'this company refuses prospecting in the official register');
      whole(() => {
        for (const f of before) run('DELETE FROM prospection_follows WHERE account=? AND recipe=? AND key=?', account, recipe.id, f.key);
        if (status === 'open') return;
        // The line acted on, then those it absorbs: their notes are never lost, nor that one was contacted when only a note changes.
        const own = before.find(f => f.key === key) ?? before[0], others = before.filter(f => f !== own);
        const mine = note === undefined ? own?.note ?? '' : String(note ?? '').trim();
        const kept = [...new Set([mine, ...others.map(f => f.note)].filter(Boolean))].join(' / ');
        const said = own?.status === status && others.some(f => f.status === 'contacted') ? 'contacted' : status;
        // A permit once followed stays so, even when it moves to another address.
        const refs = [...new Set([lead, ...before.map(f => JSON.parse(f.body))].flatMap(refsOf))];
        run('INSERT INTO prospection_follows VALUES (?,?,?,?,?,?,?,?)', account, recipe.id, lead.key, siren, said, kept, before.find(f => f.status === said)?.at ?? now, JSON.stringify({ ...lead, refs }));
      });
    },

    /** The company said no: it leaves every list of this account, whatever the recipe or the site. It is always noted, even when the lists have changed since. */
    refuse(account, { siren, name }, now = Date.now()) {
      owner(account); company(siren);
      const said = one('SELECT body FROM prospection_records WHERE siren=? LIMIT 1', siren) ?? one('SELECT body FROM prospection_follows WHERE account=? AND siren=? LIMIT 1', account, siren);
      whole(() => {
        run('INSERT INTO prospection_refusals VALUES (?,?,?,?) ON CONFLICT DO NOTHING', account, siren, said ? JSON.parse(said.body).name : String(name ?? '').trim().slice(0, 300), now);
        run('DELETE FROM prospection_follows WHERE account=? AND siren=?', account, siren);
      });
    },
    refusals: account => all('SELECT siren, name, at FROM prospection_refusals WHERE account=? ORDER BY at DESC, siren', owner(account)).map(r => ({ ...r })),
    /** For a refusal noted by mistake. */
    liftRefusal(account, siren) { if (!run('DELETE FROM prospection_refusals WHERE account=? AND siren=?', owner(account), company(siren)).changes) throw new ProspectingError('unknown_refusal', 'no such refusal'); },

    /** Checks a call before a person makes it, and keeps the verdict without the number. It calls no one. */
    checkCall(account, siren, call, now = Date.now()) {
      owner(account); company(siren);
      const v = checkCall(call, now), o = one('SELECT opposed, answered FROM prospection_oppositions WHERE siren=?', siren);
      if (refused(account, siren)) v.reasons.push('refused');
      if (o?.opposed === 1) v.reasons.push('opposed'); else if (o?.opposed !== 0 || daysBetween(o.answered, todayOf(now)) > STALE) v.reasons.push('opposition_not_checked');
      v.allowed = !v.reasons.length;
      run('INSERT INTO prospection_checks (account, siren, at, allowed, verdict) VALUES (?,?,?,?,?)', account, siren, now, v.allowed ? 1 : 0, JSON.stringify(v));
      return v;
    },

    noteOpposition,
    noteFailure,
    /** The companies of the leads whose opposition is unknown or was read before this day. */
    toCheck: (before, topicsWanted) => all(`SELECT DISTINCT r.siren, o.failed FROM prospection_records r LEFT JOIN prospection_oppositions o ON o.siren=r.siren WHERE (o.siren IS NULL OR o.checked<?)${topicsWanted ? ` AND r.topic IN (${topicsWanted.map(() => '?').join(',')})` : ''} ORDER BY coalesce(o.failed, 0), r.siren`, before, ...(topicsWanted ?? [])).map(r => r.siren),

    /** Everything held for an account, erased. */
    forget(account) { owner(account); whole(() => { for (const t of ['follows', 'refusals', 'checks']) run(`DELETE FROM prospection_${t} WHERE account=?`, account); }); },
  };
}
