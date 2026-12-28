// Named weights and a reason for each. Pure: the same input gives the same score.
const fits = (v, want) => {
  if (v === null || v === undefined) return false; // an unknown fact never earns points
  if (Array.isArray(want)) return want.includes(v);
  if (typeof want === 'object') return typeof v === 'number' && v >= (want.min ?? -Infinity) && v <= (want.max ?? Infinity);
  return v === want;
};
export const holds = (facts, when) => Object.entries(when).every(([k, want]) => fits(facts[k], want));

/** `members`: the facts of each permit of a site, or the one set of a company. A rule holds when one member meets all of it. */
export function score(members, rules) {
  const sets = new Set(), out = { points: 0, reasons: [], cautions: [] };
  for (const r of rules) {
    if ((r.set && sets.has(r.set)) || !members.some(m => holds(m, r.when))) continue;
    if (r.set) sets.add(r.set); // the first rule of a set wins: « under 10 km », else « under 25 km »
    out.points += r.points;
    (r.points > 0 ? out.reasons : out.cautions).push(r.reason);
  }
  return out;
}
