import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexAt, neighbours, zoneCentre, zoneEdge, zoneId, type City } from '../src/domain/territory.ts';
import { DAY, world, type Person } from './helpers.ts';

const w = await world(), LAHORE: City = { id: 'lahore', lng: 74.34, lat: 31.51, radiusM: 25000 }, z = (q: number, r: number) => zoneId('lahore', q, r);
const charge = (p: Person, n = 1000) => w.db.run('update point_balances set charge = $2 where user_id = $1', [p.id, n]);
const act = (p: Person, zone: string, move: string) => w.ok(p, 'POST', `/v1/zones/${zone}/act`, { move }), refused = (code: string, p: Person, zone: string, move: string) => w.no(code, p, 'POST', `/v1/zones/${zone}/act`, { move });
const map = (p: Person) => w.ok(p, 'GET', '/v1/zones?cityId=lahore&west=74&south=31.2&east=74.7&north=31.8');

test('the hexagon grid is consistent', () => {
  for (let q = -30; q <= 30; q += 3) for (let r = -30; r <= 30; r += 3) {
    const c = zoneCentre(LAHORE, q, r); assert.deepEqual(hexAt(LAHORE, ...c), { q, r });
    for (const [x, y] of zoneEdge(LAHORE, q, r)) assert.deepEqual(hexAt(LAHORE, c[0] + (x - c[0]) * .98, c[1] + (y - c[1]) * .98), { q, r });
  }
  assert.equal(new Set(neighbours(0, 0).map(n => z(n.q, n.r))).size, 6);
});
test('claim, spread, reinforce and run out', async () => {
  w.clock.at = new Date('2026-12-21T13:00:00Z'); const p = await w.join(); await refused('not_enough_charge', p, z(0, 0), 'claim'); await charge(p, 200);
  const first = await act(p, z(0, 0), 'claim'); assert.deepEqual([first.result, first.strength, first.chargeLeft, first.movesLeft], ['claim', 1, 160, 7]);
  await refused('out_of_reach', p, z(5, 5), 'claim'); await act(p, z(1, 0), 'claim'); await refused('zone_changed', p, z(1, 0), 'claim');
  assert.equal((await act(p, z(0, 0), 'reinforce')).strength, 2); assert.equal((await act(p, z(0, 0), 'reinforce')).strength, 3); await refused('zone_cooldown', p, z(0, 0), 'reinforce');
  assert.equal((await w.ok(p, 'GET', '/v1/me')).points.charge, 80); await act(p, z(2, 0), 'claim'); await act(p, z(3, 0), 'claim'); await refused('not_enough_charge', p, z(4, 0), 'claim');
  await charge(p); await act(p, z(4, 0), 'claim'); await act(p, z(5, 0), 'claim'); await refused('no_moves_left', p, z(6, 0), 'claim'); w.pass(DAY); await act(p, z(6, 0), 'claim');
  for (const bad of ['lahore:9999:0', 'atlantis:0:0', 'lahore:0', 'lahore:60:0']) await refused('no_such_zone', p, bad, 'claim');
  await w.no('forbidden', p, 'POST', '/v1/zones/karachi:0:0/act', { move: 'claim' });
  const sums = await w.db.one('select (select coalesce(sum(charge), 0)::int from points_ledger where user_id = $1) ledger', [p.id]); assert.equal(sums!.ledger, -(6 * 40 + 40 + 40), 'every move is in the ledger');
});
test('attack: protection, wearing down and capture', async () => {
  w.clock.at = new Date('2026-12-21T04:00:00Z'); const a = await w.join(), b = await w.join(); await charge(a); await charge(b);
  await act(a, z(0, -10), 'claim'); await act(a, z(0, -10), 'reinforce'); await act(b, z(1, -10), 'claim'); await refused('zone_protected', b, z(0, -10), 'attack'); await refused('zone_changed', b, z(0, -10), 'reinforce');
  w.pass(12 * 60 + 1); const hit = await act(b, z(0, -10), 'attack'); assert.deepEqual([hit.result, hit.strength, hit.mine], ['attack', 1, false]); const won = await act(b, z(0, -10), 'attack'); assert.deepEqual([won.result, won.strength, won.mine], ['capture', 1, true]);
  await refused('zone_protected', a, z(0, -10), 'attack');
});
test('a recent gym visit opens the zone it is in, and nowhere else', async () => {
  w.clock.at = new Date('2026-12-21T13:00:00Z'); const p = await w.join(), g = await w.gym('phase-five'), h = hexAt(LAHORE, g.lng, g.lat); await charge(p); await act(p, z(0, 15), 'claim'); await refused('out_of_reach', p, z(h.q, h.r), 'claim');
  await w.db.run(`insert into checkins (user_id, gym_id, method, at, local_date) values ($1, $2, 'staff', $3, '2026-12-21')`, [p.id, g.id, w.clock.at.toISOString()]); await refused('out_of_reach', p, z(h.q, h.r + 1), 'claim');
  w.pass(8 * DAY); await refused('out_of_reach', p, z(h.q, h.r), 'claim'); w.pass(-3 * DAY); await act(p, z(h.q, h.r), 'claim');
});
test('crews share zones, and the map never says who was where or when', async () => {
  w.clock.at = new Date('2026-12-21T13:00:00Z'); const cap = await w.join(), mate = await w.join(), rival = await w.join(), far = await w.join({ cityId: 'karachi' }); for (const p of [cap, mate, rival]) await charge(p);
  await act(cap, z(-12, 0), 'claim'); const crew = await w.ok(cap, 'POST', '/v1/crews', { name: 'Canal Crew' }); await w.no('name_taken', rival, 'POST', '/v1/crews', { name: 'Canal Crew' }); await w.no('already_in_crew', cap, 'POST', '/v1/crews', { name: 'Another' });
  await w.no('other_city', far, 'POST', `/v1/crews/${crew.id}/join`); await w.ok(mate, 'POST', `/v1/crews/${crew.id}/join`); await act(mate, z(-12, 1), 'claim'); await act(mate, z(-12, 0), 'reinforce'); await act(rival, z(-14, 0), 'claim');
  const seen = await map(rival), find = (m: any, id: string) => m.zones.find((x: any) => x.id === id); assert.deepEqual(find(seen, z(-12, 1)).holder, { kind: 'crew', name: 'Canal Crew' }); assert.equal(find(seen, z(-12, 1)).mine, false); assert.equal(find(await map(cap), z(-12, 1)).mine, true);
  assert.equal(find(await map(cap), z(-14, 0)).holder.name, null, 'a person is unnamed unless they choose otherwise'); await w.ok(rival, 'PUT', '/v1/me/privacy', { profilePublic: false, shareWorkouts: false, nameOnZones: true }); assert.equal(find(await map(cap), z(-14, 0)).holder.name, 'Person ' + rival.email.match(/\d+/)![0]);
  for (const zone of seen.zones) assert.deepEqual(Object.keys(zone).sort(), ['edge', 'holder', 'id', 'mine', 'protected', 'strength']); assert.ok(!JSON.stringify(seen).includes(mate.id));
  await w.no('leave_crew_first', cap, 'PATCH', '/v1/me', { cityId: 'karachi' }); await w.ok(cap, 'POST', '/v1/crews/leave'); assert.equal(find(await map(mate), z(-12, 0)).mine, true, 'zones stay with the crew'); assert.equal((await w.db.one('select role from crew_members where user_id = $1', [mate.id]))!.role, 'captain');
  await w.ok(mate, 'POST', '/v1/crews/leave'); assert.equal(find(await map(mate), z(-12, 0)), undefined, 'an empty crew holds nothing');
});
test('rankings count points, hide private names and skip suspended people', async () => {
  w.clock.at = new Date('2026-12-23T13:00:00Z'); const [a, b, c, d] = [await w.join(), await w.join(), await w.join(), await w.join({ cityId: 'karachi' })], give = (p: Person, n: number, date: string) => w.db.run(`insert into points_ledger (user_id, kind, source_id, points, local_date) values ($1, 'workout', $2, $3, $4)`, [p.id, `${date}${n}`, n, date]);
  await give(a, 100, '2026-12-22'); await give(b, 200, '2026-12-21'); await give(c, 900, '2026-12-22'); await give(a, 5000, '2026-12-20'); await give(d, 700, '2026-12-22'); await w.ok(b, 'PUT', '/v1/me/privacy', { profilePublic: true, shareWorkouts: false, nameOnZones: false }); await w.db.run(`update users set status = 'suspended' where id = $1`, [c.id]);
  const week = await w.ok(a, 'GET', '/v1/leaderboards'); assert.equal(week.since, '2026-12-21'); assert.deepEqual(week.rows.map((r: any) => [r.place, r.points, r.you]), [[1, 200, false], [2, 100, true]]); assert.ok(week.rows[0].name && week.rows[1].name);
  assert.equal((await w.ok(b, 'GET', '/v1/leaderboards')).rows[1].name, null); assert.equal((await w.ok(a, 'GET', '/v1/leaderboards?scope=country')).rows[0].points, 700); assert.equal((await w.ok(a, 'GET', '/v1/leaderboards?period=all')).rows[0].points, 5100); assert.deepEqual((await w.ok(a, 'GET', '/v1/leaderboards?scope=friends')).rows.map((r: any) => r.points), [100]); assert.deepEqual((await w.ok(a, 'GET', '/v1/leaderboards?scope=crew')).rows, []);
});
