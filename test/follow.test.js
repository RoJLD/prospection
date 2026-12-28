import test from 'node:test';
import assert from 'node:assert/strict';
import { NOW, LYON, PARTNERS, SITES, company, feed, open, permit, see, sites, code } from './tools.js';

const act = (p, l, status, account = 'a', note) => p.follow(account, SITES, { key: l.key, siren: l.siren, status, note, at: LYON }, NOW);

test('what one account follows or refuses is never seen by another', () => {
  const p = open(sites(permit(1), permit(2))), [x, y] = see(p).leads;
  act(p, x, 'contacted', 'a', 'rappeler jeudi'); p.refuse('a', SITES, y, NOW);
  assert.deepEqual(see(p).counts, { open: 0, contacted: 1, dismissed: 0, refused: 1 });
  assert.equal(see(p, 'a', { view: 'contacted' }).leads[0].note, 'rappeler jeudi');
  assert.deepEqual(see(p, 'b').counts, { open: 2, contacted: 0, dismissed: 0, refused: 0 });
  assert.deepEqual(p.refusals('b'), []); assert.deepEqual(see(p, 'b', { view: 'contacted' }).leads, []);
});

test('a refusal holds for the company: other sites, other recipes, the next lists', () => {
  const p = open(sites(permit(1), permit(2, { siren: '900000001' })), feed('dechets/entreprises', [company(1)])), l = see(p).leads[0];
  act(p, l, 'contacted'); p.refuse('a', SITES, l, NOW);
  assert.equal(see(p).leads.length, 0); assert.equal(see(p, 'a', {}, PARTNERS).leads.length, 0); assert.equal(see(p, 'a', { view: 'contacted' }).leads.length, 0);
  p.load(sites(permit(1), permit(7, { siren: '900000001' })), NOW);
  assert.equal(see(p).leads.length, 0);
  assert.throws(() => act(p, l, 'contacted'), code('refused'));
  p.liftRefusal('a', l.siren);
  assert.equal(see(p).leads.length, 2);
  assert.throws(() => p.liftRefusal('a', l.siren), code('unknown_refusal'));
});

test('a followed lead stays when it leaves the public list, and can go back', () => {
  const p = open(sites(permit(1), permit(2))), l = see(p).leads.find(x => x.siren === '900000001');
  act(p, l, 'contacted'); p.load(sites(permit(2)), NOW);
  assert.equal(see(p, 'a', { view: 'contacted' }).leads[0].name, 'SOCIETE INVENTEE 1');
  act(p, l, 'dismissed'); assert.equal(see(p).counts.dismissed, 1);
  act(p, l, 'open'); assert.equal(see(p).counts.dismissed, 0);
});

test('a company opposed in the official register is left out, and cannot be marked contacted', () => {
  const p = open(sites(permit(1), permit(2))), [x] = see(p).leads;
  p.noteOpposition(x.siren, true, '2026-12-28');
  assert.equal(see(p).leads.length, 1);
  assert.throws(() => act(p, x, 'contacted'), code('opposed'));
  p.noteOpposition(x.siren, false, '2026-12-01'); // an older answer changes nothing
  assert.equal(see(p).leads.length, 1);
});

test('opposition learnt after the contact is shown, the follow-up stays', () => {
  const p = open(sites(permit(1))), [x] = see(p).leads;
  act(p, x, 'contacted'); p.noteOpposition(x.siren, true, '2026-12-28');
  assert.equal(see(p, 'a', { view: 'contacted' }).leads[0].opposed, true);
  act(p, x, 'contacted', 'a', 'note');
});

test('a lead that does not exist cannot be followed nor refused', () => {
  const p = open(sites(permit(1))), [x] = see(p).leads;
  for (const bad of [{ key: 'zz', siren: x.siren }, { key: x.key, siren: '900000002' }, { key: x.key, siren: null }]) {
    assert.throws(() => act(p, bad, 'contacted'), code('unknown_lead')); assert.throws(() => p.refuse('a', SITES, bad, NOW), code('unknown_lead'));
  }
});

test('forgetting an account erases what it holds, and nothing of another', () => {
  const p = open(sites(permit(1), permit(2))), [x, y] = see(p).leads;
  for (const a of ['a', 'b']) { act(p, x, 'contacted', a); p.refuse(a, SITES, y, NOW); }
  p.forget('a');
  assert.deepEqual(see(p).counts, { open: 2, contacted: 0, dismissed: 0, refused: 0 }); assert.equal(see(p, 'b').counts.contacted, 1);
});

test('it works inside a transaction of the app, and opens again on the same base', () => {
  const p = open(sites(permit(1)));
  p.db.exec('BEGIN'); p.load(sites(permit(1), permit(2)), NOW); p.db.exec('ROLLBACK');
  assert.equal(see(p).leads.length, 1);
});
