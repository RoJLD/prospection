import test from 'node:test';
import assert from 'node:assert/strict';
import { NOW, LYON, PARTNERS, SITES, company, feed, haulier, open, permit, see, sites, code } from './tools.js';

test('a lead shows its points, the reasons, the source and its date', () => {
  const [l] = see(open(sites(permit(1)))).leads;
  assert.equal(l.points, 75);
  assert.deepEqual(l.reasons, ['une démolition sort beaucoup de gravats', 'le permis a moins de 3 mois', 'il est à moins de 10 km']);
  assert.equal(l.items[0].source, 'SDES, Sitadel'); assert.equal(l.items[0].dated, '2026-12-01');
  assert.equal(l.place, 'commune'); assert.equal(l.opposed, null);
});

test('the best come first, and the order does not depend on the file', () => {
  const A = permit(1, { granted: '2026-02-01' }), B = permit(2), C = permit(3, { begun: '2026-12-10' });
  const order = L => see(open(sites(...L))).leads.map(l => l.name.at(-1)).join('');
  assert.equal(order([A, B, C]), '321'); assert.equal(order([C, A, B]), '321');
});

test('two permits of one company at one address are one lead, with the reasons of both', () => {
  const p = open(sites(permit(1), permit(2, { siren: '900000051', address: '1, rue des Essais', kind: 'premises', size: 9000 })));
  const { leads } = see(p);
  assert.equal(leads.length, 1); assert.equal(leads[0].items.length, 2); assert.equal(leads[0].points, 95);
});

test('a rule needs one permit to meet all of it, not two permits half each', () => {
  const p = open(sites(permit(1, { granted: '2026-01-10' }), permit(2, { siren: '900000051', address: '1 rue des essais', kind: 'premises', size: 1200 }), permit(3, { siren: '900000051', address: '1 rue des essais', kind: 'housing', size: 6000, granted: '2026-01-10' })));
  const big = { ...SITES, rules: [{ when: { type: 'premises', size: { min: 5000 } }, points: 5, reason: 'x' }] };
  assert.equal(see(p, 'a', {}, big).leads[0].points, 0);
});

test('without an address, two permits stay apart; two companies at one address too', () => {
  assert.equal(see(open(sites(permit(1, { address: '' }), permit(2, { siren: '900000051', address: '' })))).leads.length, 2);
  assert.equal(see(open(sites(permit(1), permit(2, { address: '1 RUE DES ESSAIS' })))).leads.length, 2);
});

test('the distance is kept, and what has no place is counted, not hidden', () => {
  const r = see(open(sites(permit(1), permit(2, { commune: '13201' }), permit(3, { commune: '99999' }))));
  assert.equal(r.leads.length, 1); assert.equal(r.unplaced, 1);
  assert.equal(see(open(sites(permit(2, { commune: '13201' }))), 'a', { near: 400 }).leads.length, 1);
});

test('a company found in two lists is one lead, its facts joined', () => {
  const p = open(feed('dechets/entreprises', [company(1), company(2, { kind: 'collection' }), company(3, { no_prospecting: true })]), feed('transport/entreprises', [haulier(1), haulier(9)]));
  const { leads } = see(p, 'a', {}, PARTNERS);
  assert.deepEqual(leads.map(l => l.siren), ['900000051']); // 2 is not kept, 3 refuses prospecting, 9 is a haulier alone
  assert.equal(leads[0].points, 60); assert.equal(leads[0].opposed, false); assert.equal(leads[0].items.length, 2);
});

test('a caution takes points away and is shown apart', () => {
  const [l] = see(open(feed('dechets/entreprises', [company(1, { created: '2026-10-01' })])), 'a', {}, PARTNERS).leads;
  assert.deepEqual(l.cautions, ['elle a moins d’un an']); assert.equal(l.points, 35);
});

test('a broken line is skipped; an empty list leaves the former one', () => {
  const p = open(sites(permit(1)));
  assert.throws(() => p.load(sites(permit(2, { siren: 'x' })), { now: NOW }), code('empty'));
  assert.equal(see(p).leads.length, 1);
  assert.deepEqual(p.load(sites(permit(2), permit(3, { siren: null }), null, permit(4, { granted: '2026-02-31' }), permit(5, { usage: 'personal' })), { now: NOW, force: true }), { topic: 'dechets/chantiers', loaded: 1, skipped: 4 });
  assert.deepEqual(see(p).leads.map(l => l.siren), ['900000052']);
  assert.throws(() => p.load(feed('marche/cours', []), { now: NOW }), code('topic'));
  assert.throws(() => p.load({ ...sites(permit(1)), usage: 'personal' }, { now: NOW }), code('usage'));
});

test('a distance needs its starting point', () => {
  assert.throws(() => see(open(sites(permit(1))), 'a', { at: null }), code('place'));
  assert.throws(() => see(open(sites(permit(1))), ''), code('account'));
  assert.ok(LYON);
});

test('a list older or much shorter than the one in place is refused, unless it is forced', () => {
  const many = Array.from({ length: 9 }, (_, i) => permit(i + 1)), p = open(sites(...many)), at = { now: NOW };
  assert.throws(() => p.load({ ...sites(...many), written_at: '2026-12-01T00:00:00Z' }, at), code('older'));
  assert.throws(() => p.load(sites(permit(1)), at), code('shrunk')); assert.equal(see(p).leads.length, 9);
  assert.equal(p.load(sites(permit(1)), { ...at, force: true }).loaded, 1);
});

test('one identifier in two lists, or twice in one, takes nothing away in silence', () => {
  const p = open(sites(permit(1, { entity_id: 'same' })), feed('dechets/entreprises', [company(1, { entity_id: 'same' })]));
  assert.equal(see(p).leads.length, 1); assert.equal(see(p, 'a', {}, PARTNERS).leads.length, 1);
  assert.deepEqual(p.load(sites(permit(1), permit(1)), { now: NOW }), { topic: 'dechets/chantiers', loaded: 1, skipped: 1 });
});

test('a date to come earns nothing', () => {
  const [l] = see(open(sites(permit(1, { granted: '2062-12-01' })))).leads;
  assert.deepEqual(l.reasons, ['une démolition sort beaucoup de gravats', 'il est à moins de 10 km']);
  assert.ok(!see(open(sites(permit(1, { begun: '2027-09-01' })))).leads[0].reasons.includes('il a commencé il y a moins de 3 mois'));
});

test('permits grouped by company are still judged one by one', () => {
  const r = { ...SITES, group: 'company' }, p = open(sites(permit(1), permit(2, { siren: '900000051', kind: 'premises', granted: '2023-01-01', begun: '2024-02-01' })));
  const { leads } = see(p, 'a', {}, r);
  assert.equal(leads.length, 1); assert.deepEqual(leads[0].reasons, ['une démolition sort beaucoup de gravats', 'le permis a moins de 3 mois', 'il est à moins de 10 km']);
});

test('a distance that is not one is refused, never ignored', () => {
  const p = open(sites(permit(1)));
  for (const near of [NaN, 0, -1, '30', Infinity]) assert.throws(() => see(p, 'a', { near }), code('place'));
  assert.throws(() => see(p, 'a', {}, { ...SITES, near_km: '30' }), code('recipe'));
});

test('no invented company has the number of a real one', () => {
  const real = s => [...s].reduce((t, c, i) => { const n = Number(c) * (i % 2 ? 2 : 1); return t + (n > 9 ? n - 9 : n); }, 0) % 10 === 0;
  for (let n = 1; n <= 9; n++) assert.equal(real(permit(n).siren), false);
});
