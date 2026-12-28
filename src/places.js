import { readFileSync } from 'node:fs';

let centres;
/** The centre of a commune by its INSEE code: an approximate place, enough to say « within 30 km ». Nothing is sent out. */
export function communeCentre(code) {
  centres ??= new Map(JSON.parse(readFileSync(new URL('../data/communes.json', import.meta.url), 'utf8')).map(([c, lat, lon]) => [c, { lat, lon }]));
  return centres.get(code) ?? null;
}

/** Kilometres as the crow flies. */
export function kilometres(a, b) {
  const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
