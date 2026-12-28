import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { prospecting } from '../src/index.js';

// Every company here is invented: its number fails the check digit of the real ones. The phone numbers are those kept for fiction.
export const NOW = Date.parse('2026-12-28T09:30:00Z'); // a Monday, 10:30 in Paris
export const LYON = { lat: 45.758, lon: 4.835 };
export const recipe = name => JSON.parse(readFileSync(new URL(`../recipes/${name}.json`, import.meta.url), 'utf8'));
export const SITES = recipe('skip-hire-worksites'), PARTNERS = recipe('waste-partners');
export const permit = (n, more = {}) => ({
  record_id: `sitadel-demolition:${n}@2026-11`, entity_id: `sitadel-demolition:${n}`, usage: 'open', source: 'SDES, Sitadel', event_time: '2026-12-01T00:00:00Z', available_time: '2026-12-28T05:00:00Z',
  kind: 'demolition', owner: `SOCIETE INVENTEE ${n}`, siren: String(900000050 + n), address: `${n} RUE DES ESSAIS`, postcode: '69100', town: 'VILLEURBANNE', commune: '69266', granted: '2026-12-01', begun: null, size: null, ...more,
});
export const company = (n, more = {}) => ({
  entity_id: `company:${900000050 + n}`, usage: 'open', source: 'Insee', event_time: '2026-12-28T05:00:00Z', available_time: '2026-12-28T05:00:00Z', siren: String(900000050 + n), name: `RECUP INVENTEE ${n}`, kind: 'recovery', naf: '38.32Z',
  address: '1 RUE FICTIVE', postcode: '69100', town: 'VILLEURBANNE', commune: '69266', lat: 45.77, lon: 4.88, created: '2010-01-01', open_establishments: 1, no_prospecting: false, ...more,
});
export const haulier = (n, more = {}) => ({ entity_id: `haulage:${900000050 + n}`, usage: 'open', source: 'Registre', event_time: '2026-12-20T00:00:00Z', available_time: '2026-12-28T05:00:00Z', siren: String(900000050 + n), name: `RECUP INVENTEE ${n}`, postcode: '69100', town: 'VILLEURBANNE', national_copies: 0, community_copies: 8, community_copies_light: 0, ...more });
export const feed = (topic, records) => ({ v: 1, topic, owner: 'etl', written_at: '2026-12-28T06:00:00Z', usage: 'open', records });
export const sites = (...r) => feed('dechets/chantiers', r);
export function open(...feeds) { const db = new DatabaseSync(':memory:'), p = prospecting(db); for (const f of feeds) p.load(f, { now: NOW }); return Object.assign(p, { db }); }
export const see = (p, account = 'a', more = {}, r = SITES) => p.leads(account, r, { at: LYON, now: NOW, ...more });
export const code = c => e => e.code === c;
