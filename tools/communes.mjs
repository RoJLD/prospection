// Writes data/communes.json: the centre of each commune, by INSEE code. Source: geo.api.gouv.fr (Licence Ouverte).
import { writeFileSync } from 'node:fs';

const url = 'https://geo.api.gouv.fr/communes?fields=code,centre&type=arrondissement-municipal,commune-actuelle';
const answer = await fetch(url, { signal: AbortSignal.timeout(60e3) });
if (!answer.ok) throw new Error(`geo.api.gouv.fr: ${answer.status}`);
const rows = (await answer.json()).filter(c => c.centre).map(c => [c.code, c.centre.coordinates[1], c.centre.coordinates[0]]);
if (rows.length < 34000) throw new Error(`only ${rows.length} communes: file left as it is`);
rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
writeFileSync(new URL('../data/communes.json', import.meta.url), `[\n${rows.map(r => JSON.stringify(r)).join(',\n')}\n]\n`);
console.log(`${rows.length} communes`);
