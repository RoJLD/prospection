import { daysBetween } from './dates.js';
import { kilometres } from './places.js';
import { holds, score } from './score.js';

const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Two permits of one company at one address are one lead. Without an address nothing says they are the same place. */
export const keyOf = (r, group) => (group === 'company' ? r.siren : plain(r.address) ? `${r.siren}/${r.commune || r.postcode}/${plain(r.address)}` : r.ref);

const known = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== ''));
function testable(f, distance, today) {
  return { ...f, distance_km: distance, age_days: f.since ? daysBetween(f.since, today) : null, begun: 'granted' in f ? !!f.begun : null, company_age_days: f.created ? daysBetween(f.created, today) : null };
}

/** Records of any of the recipe's lists, made into leads: grouped, placed, filtered, ranked. */
export function makeLeads(records, recipe, { at, today, near = recipe.near_km }) {
  const groups = new Map(), counts = { unplaced: 0 };
  for (const r of records) { const k = keyOf(r, recipe.group); groups.has(k) ? groups.get(k).push(r) : groups.set(k, [r]); }
  const leads = [];
  for (const [key, L] of groups) {
    L.sort((a, b) => recipe.from.indexOf(a.topic) - recipe.from.indexOf(b.topic) || (a.ref < b.ref ? -1 : 1));
    // A company whose first list has no place takes it from the next one.
    const first = L[0], placed = L.find(r => r.lat !== null), distance = at && placed ? kilometres(at, placed) : null;
    const all = recipe.group === 'company' ? [Object.assign({}, ...[...L].reverse().map(r => known(r.facts)))] : L.map(r => r.facts);
    const members = all.map(f => testable(f, distance, today));
    if (recipe.keep && !members.some(m => recipe.keep.some(w => holds(m, w)))) continue;
    if (near !== null && near !== undefined && distance === null) { counts.unplaced++; continue; }
    if (near !== null && near !== undefined && distance > near) continue;
    leads.push({
      key, siren: first.siren, name: first.name, address: first.address || placed?.address || '', postcode: first.postcode || placed?.postcode || '', town: first.town || placed?.town || '',
      lat: placed?.lat ?? null, lon: placed?.lon ?? null, place: placed?.place ?? null, distance_km: distance === null ? null : Math.round(distance * 10) / 10,
      ...score(members, recipe.rules), items: L.map(r => ({ ref: r.ref, topic: r.topic, source: r.source, dated: r.dated, read: r.read, ...known(r.facts) })),
    });
  }
  leads.sort((a, b) => b.points - a.points || (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity) || (a.key < b.key ? -1 : 1));
  return { leads, ...counts };
}
