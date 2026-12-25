import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, world } from './helpers.ts';

const w = await world(), CENTRE = 'lat=31.51&lng=74.34';
const names = (r: any) => r.gyms.map((g: any) => g.name);

test('search by distance, filters, text and opening', async () => {
  const p = await w.join();
  const near = await w.ok(p, 'GET', `/v1/gyms?${CENTRE}&radiusM=3000`);
  assert.deepEqual(names(near), ['Iron Hall', 'Canal Strength', 'Still Movement', 'The Cage']); assert.ok(near.gyms.every((g: any, i: number) => g.distanceM <= 3000 && (!i || g.distanceM >= near.gyms[i - 1].distanceM)));
  assert.ok(near.gyms.every((g: any) => g.isSample === true), 'sample gyms say so');
  const all = await w.ok(p, 'GET', '/v1/gyms?limit=100'); assert.equal(all.gyms.length, 14);
  const pools = await w.ok(p, 'GET', '/v1/gyms?facilities=pool,sauna&limit=100'); assert.deepEqual(names(pools).sort(), ['Phase Five Performance', 'Summit Club']);
  const cheap = await w.ok(p, 'GET', '/v1/gyms?maxMonthlyMinor=350000&sort=price'); assert.deepEqual(names(cheap), ['Anarkali Akhara', 'Township Power', 'Shadman Weight Room']);
  assert.deepEqual(names(await w.ok(p, 'GET', '/v1/gyms?access=women&limit=100')).sort(), ['Canal Strength', 'Daylight Women’s Gym', 'Iron Hall', 'Still Movement', 'Studio Noor']);
  assert.deepEqual(names(await w.ok(p, 'GET', '/v1/gyms?search=iron%20hal')), ['Iron Hall']);
  assert.deepEqual(names(await w.ok(p, 'GET', '/v1/gyms?search=%25')), [], 'a percent sign is only text');
  assert.deepEqual(names(await w.ok(p, 'GET', `/v1/gyms?search=${encodeURIComponent("'; drop table gyms; --")}`)), []);
  await w.no('invalid_request', p, 'GET', '/v1/gyms?lat=31.5');
});
test('opening follows the clock in the gym’s own city', async () => {
  const p = await w.join(), before = w.clock.at, open = async (at: string) => { w.clock.at = new Date(at); return names(await w.ok(p, 'GET', '/v1/gyms?openNow=true&limit=100')); };
  assert.ok((await open('2026-12-21T13:00:00Z')).includes('Block Barbell'), '6 pm');
  assert.ok(!(await open('2026-12-21T08:30:00Z')).includes('Block Barbell'), '1:30 pm, between sessions');
  assert.deepEqual(await open('2026-12-20T22:00:00Z'), [], '3 am'); w.clock.at = before;
});
test('recommendations are ranked, explained and respect who may enter', async () => {
  const man = await w.join(), woman = await w.join({ gender: 'female' });
  await w.no('location_needed', man, 'GET', '/v1/gyms/recommended');
  const want = { budgetMinor: 650000, maxDistanceM: 6000, preferredHour: 18, equipment: ['barbells', 'squat_racks'], home: { lat: 31.5, lng: 74.33 } };
  await w.ok(man, 'PUT', '/v1/me/preferences', want); await w.ok(woman, 'PUT', '/v1/me/preferences', { ...want, access: 'women', wantsMultiGym: true });
  const m = await w.ok(man, 'GET', '/v1/gyms/recommended?limit=30'), f = await w.ok(woman, 'GET', '/v1/gyms/recommended?limit=30');
  assert.equal(m.gyms[0].name, 'Canal Strength'); assert.ok(m.gyms.every((g: any, i: number) => g.match.score >= 0 && g.match.score <= 99 && (!i || g.match.score <= m.gyms[i - 1].match.score)));
  const codes = m.gyms[0].match.reasons.map((r: any) => r.code); for (const c of ['within_budget', 'close', 'has_equipment', 'open_at_your_hour']) assert.ok(codes.includes(c), c);
  assert.ok(m.gyms.find((g: any) => g.name === 'Iron Hall').match.reasons.some((r: any) => r.code === 'over_budget' && !r.good && r.data.overMinor === 300000));
  assert.ok(!names(m).includes('Studio Noor'), 'a man is not sent to a women-only gym'); assert.ok(!names(f).includes('Block Barbell'), 'a woman is not sent to a men-only gym');
  assert.ok(names(f).includes('Studio Noor'));
  assert.ok(m.gyms.every((g: any) => !g.match.reasons.some((r: any) => /busy|quiet/.test(r.code))), 'nothing is said about crowds without data');
});
test('crowd levels are labelled and never invented', async () => {
  const p = await w.join(), staff = await w.join(), { id } = await w.gym('iron-hall'), start = w.clock.at; await w.hire(id, staff, 'reception');
  const crowd = async () => (await w.ok(p, 'GET', `/v1/gyms/${id}`)).crowd, report = (people: number) => w.ok(staff, 'POST', `/v1/owner/gyms/${id}/occupancy`, { people });
  const none = await crowd(); assert.equal(none.label, 'unavailable'); assert.equal(none.people, null); assert.equal(none.percent, null);
  await report(60); const live = await crowd(); assert.deepEqual([live.label, live.people, live.percent], ['live', 60, 50]);
  w.pass(21); assert.equal((await crowd()).label, 'unavailable', 'an old count is not live');
  for (let i = 0; i < 5; i++) { const v = await w.join(); await w.db.run(`insert into checkins (user_id, gym_id, method, at, local_date) values ($1, $2, 'staff', $3, '2026-12-21')`, [v.id, id, w.clock.at.toISOString()]); }
  const guess = await crowd(); assert.deepEqual([guess.label, guess.people], ['estimated', 5]);
  await report(80); assert.equal((await crowd()).label, 'live');
  w.pass(7 * DAY); await report(70); w.pass(7 * DAY); await report(90); w.pass(7 * DAY);
  const usual = await crowd(); assert.equal(usual.label, 'historical'); assert.equal(usual.asOf, null); assert.ok(usual.people! > 60 && usual.people! < 90);
  w.clock.at = new Date('2026-12-21T20:30:00Z'); assert.equal((await crowd()).note, 'Closed now.'); w.clock.at = start;
});
test('suggesting, correcting, saving and reviewing gyms', async () => {
  const p = await w.join(), boss = await w.admin(), iron = await w.gym('iron-hall');
  const place = { name: 'Iron Hall Gym', address: 'Main Boulevard, Gulberg', cityId: 'lahore', location: { lat: iron.lat + .0005, lng: iron.lng } };
  const twin = await w.no('possible_duplicate', p, 'POST', '/v1/gyms', place); assert.equal(twin.detail.gyms[0].name, 'Iron Hall');
  await w.no('outside_city', p, 'POST', '/v1/gyms', { ...place, location: { lat: 24.8, lng: 67 } });
  const added = await w.ok(p, 'POST', '/v1/gyms', { ...place, notADuplicate: true }); assert.equal(added.status, 'pending');
  await w.no('not_found', p, 'GET', `/v1/gyms/${added.id}`);
  await w.ok(boss, 'POST', `/v1/admin/gyms/${added.id}/decision`, { decision: 'approve' }); assert.equal((await w.ok(p, 'GET', `/v1/gyms/${added.id}`)).name, 'Iron Hall Gym');

  await w.ok(p, 'POST', `/v1/gyms/${iron.id}/changes`, { phone: '+924255501234' }); await w.no('invalid_request', p, 'POST', `/v1/gyms/${iron.id}/changes`, { status: 'verified' });
  const [change] = (await w.ok(boss, 'GET', '/v1/admin/changes')).changes; assert.equal((await w.ok(p, 'GET', `/v1/gyms/${iron.id}`)).phone, null, 'nothing changes before approval');
  await w.ok(boss, 'POST', `/v1/admin/changes/${change.id}/decision`, { decision: 'approve' }); assert.equal((await w.ok(p, 'GET', `/v1/gyms/${iron.id}`)).phone, '+924255501234');

  await w.ok(p, 'PUT', `/v1/gyms/${iron.id}/favorite`); await w.ok(p, 'PUT', `/v1/gyms/${iron.id}/favorite`); assert.deepEqual(names(await w.ok(p, 'GET', '/v1/gyms/favorites')), ['Iron Hall']);
  await w.ok(p, 'DELETE', `/v1/gyms/${iron.id}/favorite`); assert.deepEqual(names(await w.ok(p, 'GET', '/v1/gyms/favorites')), []);

  const first = await w.ok(p, 'POST', `/v1/gyms/${iron.id}/reviews`, { stars: 5, body: 'Good racks' }); assert.equal(first.verifiedVisit, false);
  await w.ok(p, 'POST', `/v1/gyms/${iron.id}/reviews`, { stars: 2 }); const now = await w.ok(p, 'GET', `/v1/gyms/${iron.id}`); assert.deepEqual([now.rating, now.ratingCount], [2, 1], 'one review each');
  const seen = await w.ok(boss, 'GET', `/v1/gyms/${iron.id}/reviews`); assert.equal(seen.reviews[0].author, null, 'private profiles have no name');
  await w.ok(boss, 'POST', `/v1/admin/reviews/${first.id}/visibility`, { visible: false }); assert.equal((await w.ok(p, 'GET', `/v1/gyms/${iron.id}`)).ratingCount, 0);
});
