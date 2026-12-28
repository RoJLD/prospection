import { day } from './dates.js';
import { communeCentre } from './places.js';
import { ProspectingError } from './errors.js';

const text = v => (typeof v === 'string' ? v.trim().slice(0, 300) : '');
const number = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// Some permits were encoded twice at the source: « Ã\x89 » for « É ».
const mended = v => {
  const t = text(v);
  if (!/[ÃÂ]/.test(t) || /[^\0-\xff]/.test(t)) return t;
  const r = Buffer.from(t, 'latin1').toString('utf8');
  return r.includes('\ufffd') ? t : r;
};

// What each public list says, as facts a recipe can test. A topic that is not here is refused.
const TOPICS = {
  'dechets/chantiers': r => {
    const granted = day(r.granted), begun = day(r.begun);
    return granted && { type: text(r.kind), size: number(r.size), granted, begun, since: begun ?? granted };
  },
  'dechets/entreprises': r => ({ type: text(r.kind), naf: text(r.naf), created: day(r.created), establishments: number(r.open_establishments) }),
  'transport/entreprises': r => ({ national_copies: number(r.national_copies), community_copies: number(r.community_copies), light_copies: number(r.community_copies_light) }),
};
export const topics = Object.keys(TOPICS);

/** One line of a list, or null when it cannot name a company or a public body. */
function record(topic, r) {
  if (!r || typeof r !== 'object' || r.usage !== 'open' || typeof r.entity_id !== 'string' || !/^\d{9}$/.test(r.siren ?? '')) return null;
  const facts = TOPICS[topic](r), name = mended(r.owner ?? r.name);
  if (!facts || !name) return null;
  const exact = Number.isFinite(r.lat) && Number.isFinite(r.lon) ? { lat: r.lat, lon: r.lon } : null, at = exact ?? communeCentre(text(r.commune));
  return {
    ref: r.entity_id, topic, siren: r.siren, name, address: mended(r.address), postcode: text(r.postcode), town: mended(r.town), commune: text(r.commune),
    lat: at?.lat ?? null, lon: at?.lon ?? null, place: exact ? 'address' : at ? 'commune' : null,
    source: text(r.source), dated: day(r.event_time), read: day(r.available_time), facts,
    opposed: typeof r.no_prospecting === 'boolean' ? r.no_prospecting : null,
  };
}

/** Reads a feed of Aqueduc (feed format 1, whole lists). */
export function readFeed(feed) {
  if (feed?.v !== 1 || !Array.isArray(feed.records)) throw new ProspectingError('feed', 'not a feed of format 1');
  if (!Object.hasOwn(TOPICS, feed.topic)) throw new ProspectingError('topic', `no reader for the list ${feed.topic}`);
  if (feed.usage !== 'open') throw new ProspectingError('usage', 'only a list anyone may use is read');
  const records = feed.records.map(r => record(feed.topic, r)).filter(Boolean);
  return { topic: feed.topic, writtenAt: text(feed.written_at), records, skipped: feed.records.length - records.length };
}
