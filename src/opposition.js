import { paris } from './dates.js';

// The State's company search says whether a company refuses commercial prospecting. Open to all, seven calls a second at most.
export const API = 'https://recherche-entreprises.api.gouv.fr/search';
const wait = ms => new Promise(r => setTimeout(r, ms));

/**
 * Asks the register for the companies given, one by one. Only their SIREN is sent.
 * One that keeps failing is passed over; after `patience` companies in a row it stops. What was read is kept: start it again.
 */
export async function checkOppositions(service, sirens, { request = fetch, pause = 200, patience = 5, now = Date.now } = {}) {
  const report = { checked: 0, opposed: 0, unknown: 0, failed: 0, left: sirens.length };
  let failures = 0;
  for (const siren of sirens) {
    let body = null;
    for (let tries = 0; tries < 2 && !body; tries++) {
      let retry = 0, status = 0;
      try {
        const r = await request(`${API}?q=${siren}&per_page=1`, { signal: AbortSignal.timeout(15e3) });
        status = r.status; if (r.ok) body = await r.json(); else retry = Number(r.headers?.get('retry-after')) || 0;
      } catch { /* counted below */ }
      if (Array.isArray(body?.results)) break;
      body = null;
      if (status >= 400 && status < 500 && status !== 429) break; // this one alone is refused: asking again changes nothing
      if (pause) await wait(1000 * Math.min(60, retry || (failures + 1) * 2));
    }
    if (!body) {
      report.failed++; service.noteFailure(siren);
      if (++failures >= patience) return { ...report, stopped: 'the register does not answer' };
      continue;
    }
    failures = 0;
    const x = body.results.find(c => c.siren === siren);
    // A company that hides its data is treated as one that refuses.
    const opposed = !x ? null : x.statut_diffusion && x.statut_diffusion !== 'O' ? true : typeof x.opposition_diffusion_commerciale === 'boolean' ? x.opposition_diffusion_commerciale : null;
    service.noteOpposition(siren, opposed, paris(now()).date, now());
    report.checked++; report.left--; if (opposed) report.opposed++; if (opposed === null) report.unknown++;
    if (pause) await wait(pause);
  }
  return report;
}
