import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { estimateMax } from '../src/domain/training.ts';
import { DAY, five, world } from './helpers.ts';

const w = await world();
test('library and routines', async () => {
  const p = await w.join(), q = await w.join();
  assert.equal((await w.ok(p, 'GET', '/v1/exercises')).exercises.length, 24); assert.deepEqual((await w.ok(p, 'GET', '/v1/exercises?search=curl')).exercises.map((e: any) => e.id).sort(), ['curl', 'hammer']);
  const body = { name: 'Mine', exercises: [{ exerciseId: 'squat', sets: 5, reps: 5, weightKg: 80 }, { exerciseId: 'plank', sets: 3, reps: 40 }] }, { id } = await w.ok(p, 'POST', '/v1/routines', body);
  const list = (await w.ok(p, 'GET', '/v1/routines')).routines; assert.equal(list.length, 8); assert.deepEqual(list.find((r: any) => r.id === id).exercises.map((e: any) => e.exerciseId), ['squat', 'plank']);
  assert.equal((await w.ok(q, 'GET', '/v1/routines')).routines.length, 7); await w.no('not_found', q, 'PUT', `/v1/routines/${id}`, body); await w.no('not_found', p, 'DELETE', `/v1/routines/${list.find((r: any) => r.builtIn).id}`);
  await w.no('unknown_exercise', p, 'PUT', `/v1/routines/${id}`, { ...body, exercises: [{ exerciseId: 'nope', sets: 1, reps: 1 }] }); assert.equal((await w.ok(p, 'GET', '/v1/routines')).routines.find((r: any) => r.id === id).exercises.length, 2, 'a failed change leaves it alone');
  await w.ok(p, 'DELETE', `/v1/routines/${id}`);
});
test('log a workout, with retries that never duplicate', async () => {
  const p = await w.join(), clientId = randomUUID(), a = await w.ok(p, 'POST', '/v1/workouts', { clientId, title: 'Push' }), b = await w.ok(p, 'POST', '/v1/workouts', { clientId, title: 'Push' }); assert.equal(a.id, b.id);
  const set = { clientId: randomUUID(), exerciseId: 'bench', weightKg: 60, reps: 8 }, one = await w.ok(p, 'POST', `/v1/workouts/${a.id}/sets`, set), two = await w.ok(p, 'POST', `/v1/workouts/${a.id}/sets`, set); assert.equal(one.id, two.id); assert.equal(one.estimatedMaxKg, 76);
  const add = (s: object) => w.ok(p, 'POST', `/v1/workouts/${a.id}/sets`, { clientId: randomUUID(), ...s });
  await add({ exerciseId: 'bench', weightKg: 60, reps: 8 }); await add({ exerciseId: 'pushup', reps: 20 }); await add({ exerciseId: 'plank', durationS: 60 }); await add({ exerciseId: 'treadmill', distanceM: 1600, durationS: 600 });
  const spare = await add({ exerciseId: 'bench', weightKg: 100, reps: 5 }); await w.ok(p, 'DELETE', `/v1/workouts/${a.id}/sets/${spare.id}`);
  const lacks = await w.no('missing_values', p, 'POST', `/v1/workouts/${a.id}/sets`, { clientId: randomUUID(), exerciseId: 'treadmill', reps: 5 }); assert.deepEqual(lacks.detail.missing, ['distanceM', 'durationS']); await w.no('invalid_request', p, 'POST', `/v1/workouts/${a.id}/sets`, { ...set, clientId: randomUUID(), weightKg: 5000 });
  w.pass(40); const done = await w.ok(p, 'POST', `/v1/workouts/${a.id}/finish`, {});
  assert.deepEqual([done.totalSets, done.volumeKg, done.minutes, done.streak, done.verification], [5, 960, 40, 1, 'unverified']); assert.equal(done.points, 50 + 15 + 5, 'first records set a baseline and earn nothing');
  assert.deepEqual(done.records.map((r: any) => [r.exerciseId, r.kind, r.value]).sort(), [['bench', 'e1rm', 76], ['plank', 'duration', 60], ['pushup', 'reps', 20], ['treadmill', 'distance', 1600]]);
  await w.no('workout_closed', p, 'POST', `/v1/workouts/${a.id}/finish`, {}); await w.no('workout_closed', p, 'POST', `/v1/workouts/${a.id}/sets`, { ...set, clientId: randomUUID() });
  assert.equal((await w.ok(p, 'GET', `/v1/workouts/${a.id}`)).sets.length, 5); assert.equal((await w.ok(p, 'GET', '/v1/me')).points.points, 70);
  const other = await w.join(); await w.no('not_found', other, 'GET', `/v1/workouts/${a.id}`); await w.no('not_found', other, 'POST', `/v1/workouts/${a.id}/finish`, {});
});
test('improvement earns the same for a beginner and a strong lifter', async () => {
  const novice = await w.join(), strong = await w.join(), earned: number[][] = [];
  for (const [p, kg] of [[novice, 20], [strong, 180]] as const) { w.clock.at = new Date('2026-12-21T13:00:00Z'); const a = await w.train(p, five('squat', kg)); w.pass(DAY); const b = await w.train(p, five('squat', kg * 1.05)); assert.equal(b.records[0].previous, estimateMax(kg, 5)); earned.push([a.points, b.points]); }
  assert.deepEqual(earned[0], earned[1]); assert.deepEqual(earned[0], [70, 50 + 15 + 25 + 10]);
  const h = (await w.ok(novice, 'GET', '/v1/exercises/squat/progress')).history; assert.equal(h.length, 2); assert.equal(h[1].estimatedMaxKg, estimateMax(20, 5)); assert.equal(estimateMax(100, 13), null, 'no estimate from high reps');
});
test('streaks survive two rest days, not three', async () => {
  const p = await w.join(), streaks: number[] = []; w.clock.at = new Date('2026-12-21T13:00:00Z');
  for (const rest of [0, 1, 3, 4]) { w.pass(rest * DAY); streaks.push((await w.train(p, five('row', 40), 20)).streak); } assert.deepEqual(streaks, [1, 2, 3, 1]); assert.equal((await w.ok(p, 'GET', '/v1/me')).streak.longest, 3);
});
test('points stop at the daily cap', async () => {
  const p = await w.join(); w.clock.at = new Date('2026-12-21T04:00:00Z'); const got: number[] = []; for (let i = 0; i < 6; i++) got.push((await w.train(p, five('row', 40), 30)).points);
  assert.equal(got.reduce((a, b) => a + b), 300); assert.equal(got.at(-1), 0); assert.equal((await w.ok(p, 'GET', '/v1/me/points')).today, 300);
});
test('impossible and overlapping workouts earn nothing until an admin clears them', async () => {
  const p = await w.join(), boss = await w.admin(); w.clock.at = new Date('2026-12-21T13:00:00Z');
  const quick = await w.train(p, five('squat', 200, 20), 1); assert.deepEqual([quick.verification, quick.points, quick.records.length], ['flagged', 0, 0]); assert.equal((await w.ok(p, 'GET', '/v1/me/records')).records.length, 0);
  w.pass(60); const at = (m: number) => new Date(w.clock.at.getTime() + m * 6e4).toISOString();
  const run = async (from: number, to: number) => { const x = await w.ok(p, 'POST', '/v1/workouts', { clientId: randomUUID(), startedAt: at(from) }); for (let i = 0; i < 4; i++) await w.ok(p, 'POST', `/v1/workouts/${x.id}/sets`, { clientId: randomUUID(), exerciseId: 'row', weightKg: 40, reps: 8 }); return w.ok(p, 'POST', `/v1/workouts/${x.id}/finish`, { finishedAt: at(to) }); };
  assert.ok((await run(-50, -10)).points > 0); assert.equal((await run(-30, -5)).verification, 'flagged');
  const flags = (await w.ok(boss, 'GET', '/v1/admin/flags')).flags.filter((f: any) => f.userId === p.id); assert.deepEqual(flags.map((f: any) => f.reason).sort(), ['overlapping_workouts', 'too_fast']);
  const [slow, fast] = ['overlapping_workouts', 'too_fast'].map(r => flags.find((f: any) => f.reason === r)); assert.equal((await w.ok(boss, 'POST', `/v1/admin/flags/${slow.id}/decision`, { decision: 'clear' })).points, 62);
  assert.equal((await w.ok(boss, 'POST', `/v1/admin/flags/${fast.id}/decision`, { decision: 'confirm' })).points, 0); await w.no('not_found', boss, 'POST', `/v1/admin/flags/${slow.id}/decision`, { decision: 'clear' });
});
test('times from the phone must be believable, and short sessions earn nothing', async () => {
  const p = await w.join(), at = (h: number) => new Date(w.clock.at.getTime() + h * 36e5).toISOString(), start = (h: number) => ({ clientId: randomUUID(), startedAt: at(h) });
  await w.no('time_in_future', p, 'POST', '/v1/workouts', start(1)); await w.no('time_too_old', p, 'POST', '/v1/workouts', start(-24 * 8));
  const old = await w.ok(p, 'POST', '/v1/workouts', start(-72)); await w.no('no_sets', p, 'POST', `/v1/workouts/${old.id}/finish`, { finishedAt: at(-71) }); for (let i = 0; i < 4; i++) await w.ok(p, 'POST', `/v1/workouts/${old.id}/sets`, { clientId: randomUUID(), exerciseId: 'row', weightKg: 40, reps: 8 });
  await w.no('too_long', p, 'POST', `/v1/workouts/${old.id}/finish`, {}); await w.no('finish_before_start', p, 'POST', `/v1/workouts/${old.id}/finish`, { finishedAt: at(-73) });
  const late = await w.ok(p, 'POST', `/v1/workouts/${old.id}/finish`, { finishedAt: at(-71) }); assert.equal(late.points, 0); assert.match(late.note, /48 hours/); assert.equal(late.records.length, 1, 'the record still counts');
  const short = await w.train(p, [['row', 40, 8]], 5); assert.equal(short.points, 0); assert.match(short.note, /3 sets/);
});
