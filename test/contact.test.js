import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCall, checkOppositions, lineType } from '../src/index.js';
import { isHoliday } from '../src/dates.js';
import { NOW, open, permit, see, sites } from './tools.js';

const at = s => Date.parse(s), FIX = '04 65 71 00 01', MOBILE = '06 39 98 00 01';

test('the kind of a line', () => {
  assert.deepEqual([FIX, '+33 6 39 98 00 01', '0033465710001', '0465', '12', null].map(lineType), ['landline', 'mobile', 'landline', 'unknown', 'unknown', 'unknown']);
});

test('a company on a landline may be called; outside the hours it is a warning', () => {
  assert.equal(checkCall({ phone: FIX, person: false }, NOW).allowed, true);
  assert.deepEqual(checkCall({ phone: FIX, person: false }, at('2026-12-28T20:00:00Z')).warnings, ['outside_courtesy_hours', 'say_who_calls_and_offer_refusal']);
});

test('a person, a mobile or a doubt is on the strict side', () => {
  for (const c of [{ phone: MOBILE, person: false }, { phone: FIX, person: true }, { phone: FIX }]) assert.deepEqual(checkCall({ ...c, callsIn30Days: 0 }, NOW).reasons, ['consent_required']);
  assert.equal(checkCall({ phone: MOBILE, person: true, consent: true, callsIn30Days: 0 }, NOW).allowed, true);
  assert.deepEqual(checkCall({ phone: MOBILE, person: true, consent: true }, NOW).reasons, ['call_history_unknown']);
  assert.deepEqual(checkCall({ phone: MOBILE, person: true, consent: true, callsIn30Days: 4 }, NOW).reasons, ['too_many_calls']);
});

test('the hours are those of Paris, without week-ends nor holidays', () => {
  const ok = s => checkCall({ phone: MOBILE, person: true, consent: true, callsIn30Days: 0 }, at(s)).allowed;
  assert.deepEqual(['2026-12-28T08:59:00Z', '2026-12-28T09:00:00Z', '2026-12-28T12:30:00Z', '2026-12-28T18:59:00Z', '2026-12-28T19:00:00Z', '2027-07-05T08:00:00Z', '2026-12-26T10:00:00Z', '2026-12-25T10:00:00Z'].map(ok), [false, true, false, true, false, true, false, false]);
  for (const d of ['2027-03-29', '2027-05-06', '2027-05-17', '2027-07-14', '2024-04-01']) assert.ok(isHoliday(d), d);
  assert.equal(isHoliday('2027-03-30'), false);
});

test('for a lead, a refusal or an opposition blocks the call, and an unchecked opposition too', () => {
  const p = open(sites(permit(1))), { siren } = see(p).leads[0], call = { phone: FIX, person: false };
  assert.deepEqual(p.checkCall('a', siren, call, NOW).reasons, ['opposition_not_checked']);
  p.noteOpposition(siren, false, '2026-12-28'); assert.equal(p.checkCall('a', siren, call, NOW).allowed, true);
  p.noteOpposition(siren, true, '2026-12-28'); assert.deepEqual(p.checkCall('a', siren, call, NOW).reasons, ['opposed']);
  const kept = p.db.prepare('SELECT * FROM prospection_checks').all();
  assert.equal(kept.length, 3); assert.ok(!JSON.stringify(kept).includes('71 00 01'));
});

const answer = body => ({ ok: true, json: async () => body });
test('the official register is asked by SIREN alone, and its silence stays unknown', async () => {
  const p = open(sites(permit(1), permit(2), permit(3), permit(4))), asked = [];
  const said = { 900000051: { opposition_diffusion_commerciale: true, statut_diffusion: 'O' }, 900000052: { opposition_diffusion_commerciale: false, statut_diffusion: 'O' }, 900000053: { statut_diffusion: 'P' } };
  const request = async url => { asked.push(url); const siren = url.match(/q=(\d+)/)[1]; return answer({ results: said[siren] ? [{ siren, ...said[siren] }] : [] }); };
  const r = await checkOppositions(p, p.toCheck('2026-12-01'), { request, pause: 0, now: () => NOW });
  assert.deepEqual(r, { checked: 4, opposed: 2, unknown: 1, failed: 0, left: 0 });
  assert.deepEqual(see(p).leads.map(l => [l.siren, l.opposed]), [['900000052', false], ['900000054', null]]);
  assert.deepEqual(p.toCheck('2026-12-01'), []); assert.ok(asked.every(u => !u.includes('SOCIETE')));
});

test('a register that fails stops the check, and what was read stays', async () => {
  const p = open(sites(...[1, 2, 3, 4, 5].map(n => permit(n)))); let n = 0;
  const request = async url => { if (n++) throw new Error('down'); return answer({ results: [{ siren: url.match(/q=(\d+)/)[1], statut_diffusion: 'O', opposition_diffusion_commerciale: false }] }); };
  const r = await checkOppositions(p, p.toCheck('2026-12-01'), { request, pause: 0, patience: 3, now: () => NOW });
  assert.equal(r.checked, 1); assert.equal(r.left, 4); assert.match(r.stopped, /does not answer/); assert.equal(p.toCheck('2026-12-01').length, 4);
});

test('one company that always fails is passed over, the others are asked', async () => {
  const p = open(sites(permit(1), permit(2)));
  const request = async url => (url.includes('900000051') ? { ok: false, status: 400 } : answer({ results: [{ siren: '900000052', statut_diffusion: 'O', opposition_diffusion_commerciale: true }] }));
  assert.deepEqual(await checkOppositions(p, p.toCheck('2026-12-01'), { request, pause: 0, now: () => NOW }), { checked: 1, opposed: 1, unknown: 0, failed: 1, left: 1 });
});

test('a few companies in fault at the head of the list do not stop the check', async () => {
  const p = open(sites(...[1, 2, 3, 4].map(n => permit(n))));
  const request = async url => (url.includes('900000054') ? answer({ results: [] }) : { ok: false, status: 500 });
  assert.equal((await checkOppositions(p, p.toCheck('2026-12-01'), { request, pause: 0, now: () => NOW })).checked, 1);
});

test('an old answer has to be asked again before a call', () => {
  const p = open(sites(permit(1)));
  p.noteOpposition('900000051', false, '2026-06-01');
  assert.deepEqual(p.checkCall('a', '900000051', { phone: FIX, person: false }, NOW).reasons, ['opposition_not_checked']);
  assert.deepEqual(checkCall({ phone: MOBILE, consent: true, callsIn30Days: -1 }, NOW).reasons, ['call_history_unknown']);
});

test('a check stopped by an outage goes on to the end, whatever keeps failing', async () => {
  const all = Array.from({ length: 30 }, (_, i) => i + 1), p = open(sites(...all.map(n => permit(n)))), bad = new Set([1, 2, 3, 4, 5, 6].map(n => String(900000050 + n)));
  const request = async url => { const siren = url.match(/q=(\d+)/)[1]; return bad.has(siren) ? { ok: false, status: 400 } : answer({ results: [{ siren, statut_diffusion: 'O', opposition_diffusion_commerciale: false }] }); };
  const go = () => checkOppositions(p, p.toCheck('2026-12-01'), { request, pause: 0, now: () => NOW });
  assert.ok((await go()).stopped); assert.equal((await go()).checked, 24);
  assert.deepEqual(p.toCheck('2026-12-01').sort(), [...bad]);
});
