import test from 'node:test';
import assert from 'node:assert/strict';
import { NOW, LYON, PARTNERS, SITES, company, feed, open, permit, see, sites, code } from './tools.js';

const act = (p, l, status, account = 'a', note) => p.follow(account, SITES, { key: l.key, siren: l.siren, status, note, at: LYON }, NOW);

test('what one account follows or refuses is never seen by another', () => {
  const p = open(sites(permit(1), permit(2))), [x, y] = see(p).leads;
  act(p, x, 'contacted', 'a', 'rappeler jeudi'); p.refuse('a', y, NOW);
  assert.deepEqual(see(p).counts, { open: 0, contacted: 1, dismissed: 0, refused: 1 });
  assert.equal(see(p, 'a', { view: 'contacted' }).leads[0].note, 'rappeler jeudi');
  assert.deepEqual(see(p, 'b').counts, { open: 2, contacted: 0, dismissed: 0, refused: 0 });
  assert.deepEqual(p.refusals('b'), []); assert.deepEqual(see(p, 'b', { view: 'contacted' }).leads, []);
});

test('a refusal holds for the company: other sites, other recipes, the next lists', () => {
  const p = open(sites(permit(1), permit(2, { siren: '900000051' })), feed('dechets/entreprises', [company(1)])), l = see(p).leads[0];
  act(p, l, 'contacted'); p.refuse('a', l, NOW);
  assert.equal(see(p).leads.length, 0); assert.equal(see(p, 'a', {}, PARTNERS).leads.length, 0); assert.equal(see(p, 'a', { view: 'contacted' }).leads.length, 0);
  p.load(sites(permit(1), permit(7, { siren: '900000051' })), { now: NOW });
  assert.equal(see(p).leads.length, 0);
  assert.throws(() => act(p, l, 'contacted'), code('refused'));
  p.liftRefusal('a', l.siren);
  assert.equal(see(p).leads.length, 2);
  assert.throws(() => p.liftRefusal('a', l.siren), code('unknown_refusal'));
});

test('a followed lead stays when it leaves the public list, and can go back', () => {
  const p = open(sites(permit(1), permit(2))), l = see(p).leads.find(x => x.siren === '900000051');
  act(p, l, 'contacted'); p.load(sites(permit(2)), { now: NOW });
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

test('a lead that does not exist cannot be followed, and a company number is a text', () => {
  const p = open(sites(permit(1))), [x] = see(p).leads;
  for (const bad of [{ key: 'zz', siren: x.siren }, { key: x.key, siren: '900000052' }, { siren: x.siren }]) assert.throws(() => act(p, bad, 'contacted'), code('unknown_lead'));
  // A number is not a text: it would be stored where no search finds it.
  for (const siren of [null, 900000051, '90000005', '']) for (const f of [() => act(p, { key: x.key, siren }, 'contacted'), () => p.refuse('a', { siren }, NOW), () => p.liftRefusal('a', siren), () => p.noteOpposition(siren, true, '2026-12-28'), () => p.checkCall('a', siren, {}, NOW)]) assert.throws(f, code('siren'));
});

test('forgetting an account erases what it holds, and nothing of another', () => {
  const p = open(sites(permit(1), permit(2))), [x, y] = see(p).leads;
  for (const a of ['a', 'b']) { act(p, x, 'contacted', a); p.refuse(a, y, NOW); }
  p.forget('a');
  assert.deepEqual(see(p).counts, { open: 2, contacted: 0, dismissed: 0, refused: 0 }); assert.equal(see(p, 'b').counts.contacted, 1);
});

test('it works inside a transaction of the app, and opens again on the same base', () => {
  const p = open(sites(permit(1)));
  p.db.exec('BEGIN'); p.load(sites(permit(1), permit(2)), { now: NOW }); p.db.exec('ROLLBACK');
  assert.equal(see(p).leads.length, 1);
});

test('a refusal is noted even when the lists have changed since the page was opened', () => {
  const p = open(sites(permit(1), permit(2))), l = see(p).leads.find(x => x.siren === '900000051');
  p.load(sites(permit(2)), { now: NOW }); p.refuse('a', { siren: l.siren, name: l.name }, NOW);
  assert.equal(p.refusals('a')[0].name, 'SOCIETE INVENTEE 1');
  p.load(sites(permit(1), permit(2)), { now: NOW });
  assert.deepEqual(see(p).leads.map(x => x.siren), ['900000052']);
});

test('a site followed stays followed when its address or its commune is written otherwise', () => {
  for (const [was, is] of [[{}, { address: '1 R. DES ESSAIS' }], [{ address: '' }, {}], [{ commune: '' }, {}], [{}, { commune: '69123' }]]) {
    const p = open(sites(permit(1, was))), [l] = p.leads('a', { ...SITES, near_km: undefined }, { at: LYON, now: NOW }).leads;
    act(p, l, 'dismissed', 'a', 'déjà servi'); p.load(sites(permit(1, is)), { now: NOW });
    const r = see(p); assert.deepEqual([r.counts.open, r.counts.dismissed], [0, 1]);
    const now = p.leads('b', SITES, { at: LYON, now: NOW }).leads[0]; act(p, now, 'contacted'); // told by its new key: one line, not two
    const c = see(p, 'a', { view: 'contacted' }); assert.deepEqual([c.counts.contacted, c.counts.dismissed, c.leads[0].note], [1, 0, 'déjà servi']);
  }
});

test('a permit without an address never hides another company', () => {
  const p = open(sites(permit(1, { address: '' }))), [l] = see(p).leads;
  act(p, l, 'dismissed'); p.load(sites(permit(1, { address: '', siren: '900000052' })), { now: NOW });
  assert.equal(see(p).leads[0].siren, '900000052');
});

test('a note stays until it is written again', () => {
  const p = open(sites(permit(1))), [l] = see(p).leads, note = () => see(p, 'a', { view: 'dismissed' }).leads[0].note;
  act(p, l, 'contacted', 'a', 'rappeler'); act(p, l, 'dismissed'); assert.equal(note(), 'rappeler');
  act(p, l, 'dismissed', 'a', null); assert.equal(note(), '');
  act(p, l, 'dismissed', 'a', 'y'.repeat(4000)); assert.throws(() => act(p, l, 'dismissed', 'a', 'x'.repeat(4001)), code('note')); assert.equal(note(), 'y'.repeat(4000));
});

test('a silence or an answer of the same day never erases an opposition', () => {
  const p = open(feed('dechets/entreprises', [company(1, { no_prospecting: true }), company(1, { no_prospecting: false })])), seen = () => see(p, 'a', {}, PARTNERS).leads.length;
  const LATER = NOW + 60 * 864e5;
  assert.equal(seen(), 0);
  p.noteOpposition('900000051', null, '2027-02-01', LATER); assert.equal(seen(), 0);
  p.noteOpposition('900000051', false, '2026-12-28'); assert.equal(seen(), 0);
  p.noteOpposition('900000051', false, '2026-12-29', LATER); assert.equal(seen(), 1); // a later answer counts, though a silence came after it
});

test('a line that cannot be shown still says that its company refuses', () => {
  const p = open(sites(permit(1)));
  p.load(feed('dechets/entreprises', [company(1, { name: '', no_prospecting: true }), company(2)]), { now: NOW });
  assert.equal(see(p).leads.length, 0);
});

test('every follow-up can be reached, without giving a place', () => {
  const p = open(sites(...Array.from({ length: 9 }, (_, i) => permit(i + 1))));
  for (const l of see(p).leads) act(p, l, 'contacted');
  const page = offset => p.leads('a', SITES, { view: 'contacted', limit: 4, offset, now: NOW });
  assert.deepEqual([0, 4, 8].map(o => [page(o).leads.length, page(o).more]), [[4, 5], [4, 1], [1, 0]]);
  assert.equal(new Set([0, 4, 8].flatMap(o => page(o).leads.map(l => l.key))).size, 9); assert.equal(page(0).counts.open, null);
});

test('the day of an answer is a day, not later than today, and a missing answer is a silence', () => {
  const p = open(sites(permit(1))), said = () => p.checkCall('a', '900000051', { phone: '04 65 71 00 01', person: false }, NOW).reasons;
  const note = (o, d) => p.noteOpposition('900000051', o, d, NOW);
  note(false, '2062-01-01'); assert.deepEqual(said(), []);
  note(true, '2026-12-28'); assert.deepEqual(said(), ['opposed']);
  note(false, '2026-12-28T23:00:00Z'); note(undefined, '2026-12-28'); assert.deepEqual(said(), ['opposed']);
  assert.throws(() => note('no', '2026-12-28'), code('opposition')); assert.throws(() => note(true, 'today'), code('date'));
});

const SAME = { siren: '900000051' }, counts = p => { const { open: o, contacted, dismissed } = see(p).counts; return [o, contacted, dismissed]; };
test('a site that splits stays followed whole, whatever is noted since', () => {
  const p = open(sites(permit(1), permit(2, { ...SAME, address: '1 RUE DES ESSAIS' }))), [l] = see(p).leads;
  act(p, l, 'dismissed'); p.load(sites(permit(1), permit(2, { ...SAME, address: '9 RUE DES ESSAIS' })), { now: NOW });
  act(p, l, 'dismissed', 'a', 'note'); assert.deepEqual(counts(p), [0, 0, 1]);
  act(p, l, 'open'); assert.deepEqual(counts(p), [2, 0, 0]);
});

test('two sites followed that become one are one line, with both notes', () => {
  const p = open(sites(permit(1), permit(2, SAME))), [x, y] = see(p).leads;
  act(p, x, 'contacted', 'a', 'un'); act(p, y, 'dismissed', 'a', 'deux');
  p.load(sites(permit(1, { address: '5 RUE NEUVE' }), permit(2, { ...SAME, address: '5 RUE NEUVE' })), { now: NOW });
  const l = see(p, 'b').leads[0]; act(p, l, 'contacted');
  assert.deepEqual(counts(p), [0, 1, 0]);
  const [seen] = see(p, 'a', { view: 'contacted' }).leads; assert.deepEqual(seen.note.split(' / ').sort(), ['deux', 'un']); assert.equal(seen.refs, undefined);
  act(p, l, 'open'); assert.deepEqual(counts(p), [1, 0, 0]);
});

test('correcting one note after a merge loses neither the other note nor the contact', () => {
  const p = open(sites(permit(1), permit(2, SAME))), L = see(p).leads, x = L.find(l => l.address.startsWith('1')), y = L.find(l => l.address.startsWith('2'));
  act(p, x, 'dismissed', 'a', 'un'); act(p, y, 'contacted', 'a', 'd'.repeat(500));
  p.load(sites(permit(1), permit(2, { ...SAME, address: '1 RUE DES ESSAIS' })), { now: NOW }); p.noteOpposition(x.siren, true, '2026-12-28', NOW);
  act(p, x, 'dismissed', 'a', 'c'.repeat(500));
  const r = see(p, 'a', { view: 'contacted' }); assert.deepEqual([r.counts.contacted, r.counts.dismissed], [1, 0]);
  assert.equal(r.leads[0].note, `${'c'.repeat(500)} / ${'d'.repeat(500)}`);
});
