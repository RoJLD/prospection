import { topics } from './feeds.js';
import { ProspectingError } from './errors.js';

// A recipe is data an app gives: which lists, how far, what to keep, what makes a lead better and the words that say so.
export const FACTS = ['type', 'size', 'age_days', 'begun', 'distance_km', 'naf', 'company_age_days', 'establishments', 'national_copies', 'community_copies', 'light_copies'];
const KEYS = { recipe: ['v', 'id', 'title', 'from', 'group', 'near_km', 'keep', 'rules'], rule: ['when', 'points', 'reason', 'set'], range: ['min', 'max'] };
const stop = m => { throw new ProspectingError('recipe', `recipe: ${m}`); };
const closed = (o, keys, where) => { if (!o || typeof o !== 'object' || Array.isArray(o)) stop(`${where} is not an object`); for (const k of Object.keys(o)) if (!keys.includes(k)) stop(`${where}: unknown key « ${k} »`); };
const scalar = v => ['string', 'boolean'].includes(typeof v) || Number.isFinite(v);

function checkWhen(when, where) {
  closed(when, FACTS, where);
  if (!Object.keys(when).length) stop(`${where} is empty`);
  for (const [k, v] of Object.entries(when)) {
    if (scalar(v) || (Array.isArray(v) && v.length && v.every(scalar))) continue;
    closed(v, KEYS.range, `${where}.${k}`);
    if (!Object.keys(v).length || !Object.values(v).every(Number.isFinite)) stop(`${where}.${k}: min and max are numbers`);
  }
}

/** Returns the recipe, or throws saying what is wrong. A key it does not know is refused, never ignored. */
export function checkRecipe(r) {
  closed(r, KEYS.recipe, 'recipe');
  if (r.v !== 1) stop('v is 1');
  if (!/^[a-z0-9-]{1,60}$/.test(r.id ?? '')) stop('id: lower case letters, figures and dashes');
  if (typeof r.title !== 'string' || !r.title.trim()) stop('title is missing');
  if (!Array.isArray(r.from) || !r.from.length || r.from.some(t => !topics.includes(t))) stop(`from: among ${topics.join(', ')}`);
  if (!['site', 'company'].includes(r.group)) stop('group is « site » or « company »');
  if (r.near_km !== undefined && !(Number.isFinite(r.near_km) && r.near_km > 0)) stop('near_km is a distance');
  if (r.keep !== undefined) { if (!Array.isArray(r.keep) || !r.keep.length) stop('keep is a list'); r.keep.forEach((w, i) => checkWhen(w, `keep[${i}]`)); }
  if (!Array.isArray(r.rules) || !r.rules.length) stop('rules is a list');
  r.rules.forEach((x, i) => {
    closed(x, KEYS.rule, `rules[${i}]`); checkWhen(x.when, `rules[${i}].when`);
    if (!Number.isInteger(x.points) || x.points === 0) stop(`rules[${i}].points is a whole number, not 0`);
    if (typeof x.reason !== 'string' || !x.reason.trim()) stop(`rules[${i}]: no points without a reason`);
    if (x.set !== undefined && typeof x.set !== 'string') stop(`rules[${i}].set is a name`);
  });
  return r;
}
