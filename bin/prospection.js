#!/usr/bin/env node
// Tries a recipe on lists already downloaded. In memory: nothing is kept, no one is contacted.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { communeCentre, prospecting } from '../src/index.js';

const USAGE = 'prospection --recipe recipe.json --commune <INSEE code> [--near km] [--limit n] list.json...';
try {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { recipe: { type: 'string' }, commune: { type: 'string' }, near: { type: 'string' }, limit: { type: 'string', default: '10' } } });
  if (!v.recipe || !v.commune || !positionals.length) throw new Error(USAGE);
  const json = f => JSON.parse(readFileSync(f, 'utf8')), at = communeCentre(v.commune);
  if (!at) throw new Error(`no commune ${v.commune}`);
  const p = prospecting(new DatabaseSync(':memory:'));
  for (const f of positionals) { const r = p.load(json(f)); console.log(`${r.topic}: ${r.loaded} loaded, ${r.skipped} skipped`); }
  const out = p.leads('trial', json(v.recipe), { at, limit: Number(v.limit), ...(v.near && { near: Number(v.near) }) });
  console.log(`${out.counts.open} leads, ${out.unplaced} without a place\n`);
  for (const l of out.leads) console.log(`${String(l.points).padStart(3)}  ${l.name}, ${l.town} (${l.distance_km} km)${l.opposed === null ? ' [opposition not checked]' : ''}\n     ${[...l.reasons, ...l.cautions.map(c => `mais ${c}`)].join('; ')}`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
