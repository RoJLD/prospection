import { day } from './dates.js';

// The State's company search says whether a company refuses commercial prospecting. Open to all, seven calls a second at most.
export const API = 'https://recherche-entreprises.api.gouv.fr/search';
const wait = ms => new Promise(r => setTimeout(r, ms));

/**
 * Asks the register for the companies given, one by one. Only their SIREN is sent.
 * It stops after several failures in a row; what was read is kept, so it can be started again.
 */
export async function checkOppositions(service, sirens, { request = fetch, pause = 200, patience = 5, now = Date.now } = {}) {
  const report = { checked: 0, opposed: 0, unknown: 0, left: sirens.length };
  let failures = 0;
  for (let i = 0; i < sirens.length;) {
    let body = null, retry = 0;
    try {
      const r = await request(`${API}?q=${sirens[i]}&per_page=1`, { signal: AbortSignal.timeout(15e3) });
      if (r.ok) body = await r.json(); else retry = Number(r.headers?.get('retry-after')) || 0;
    } catch { /* counted below */ }
    if (!Array.isArray(body?.results)) {
      if (++failures >= patience) return { ...report, stopped: 'the register does not answer' };
      if (pause) await wait(1000 * Math.min(60, retry || failures * 2));
      continue;
    }
    failures = 0;
    const x = body.results.find(c => c.siren === sirens[i]);
    // A company that hides its data is treated as one that refuses.
    const opposed = !x ? null : x.statut_diffusion && x.statut_diffusion !== 'O' ? true : typeof x.opposition_diffusion_commerciale === 'boolean' ? x.opposition_diffusion_commerciale : null;
    service.noteOpposition(sirens[i], opposed, day(new Date(now()).toISOString()));
    report.checked++; report.left--; if (opposed) report.opposed++; if (opposed === null) report.unknown++;
    i++;
    if (pause) await wait(pause);
  }
  return report;
}
