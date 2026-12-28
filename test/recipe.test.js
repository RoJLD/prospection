import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRecipe } from '../src/index.js';
import { PARTNERS, SITES, code } from './tools.js';

test('the recipes of the folder are valid', () => { checkRecipe(SITES); checkRecipe(PARTNERS); });

test('a wrong recipe is refused, with what is wrong', () => {
  const rule = SITES.rules[0];
  for (const [change, says] of [
    [{ v: 2 }, /v is 1/], [{ from: ['x'] }, /from/], [{ group: 'x' }, /group/], [{ near_km: 0 }, /near_km/], [{ extra: 1 }, /unknown key « extra »/], [{ keep: [] }, /keep/], [{ rules: [] }, /rules/],
    [{ rules: [{ ...rule, reason: '' }] }, /no points without a reason/], [{ rules: [{ ...rule, points: 0 }] }, /points/], [{ rules: [{ ...rule, when: {} }] }, /empty/],
    [{ rules: [{ ...rule, when: { colour: 'red' } }] }, /unknown key « colour »/], [{ rules: [{ ...rule, when: { size: { min: 'x' } } }] }, /numbers/],
  ]) assert.throws(() => checkRecipe({ ...SITES, ...change }), e => code('recipe')(e) && says.test(e.message));
});
