// Real parallel connections: payments, scans, zone moves and finishes that arrive at the same moment.
// Needs a real PostgreSQL server and an empty database whose name ends in _test, because it ERASES that database:
//   RACE_DATABASE_URL=postgres://user:password@host/fitverse_test npm run test:race
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/lib/config.ts';
import { migrationsDir, openPostgres } from '../src/lib/db.ts';
import { seedReference, seedSample } from '../src/seed.ts';

const url = process.env.RACE_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) { console.error('Set RACE_DATABASE_URL to a database whose name ends in _test. Everything in it will be erased.'); process.exit(1); }
const db = await openPostgres(url);
await db.script('drop schema public cascade; create schema public');
const postgis = !!await db.one(`select 1 from pg_available_extensions where name = 'postgis'`);
// Without PostGIS, simple stand-ins are enough here: this file is about locking, not maps.
if (!postgis) await db.script(`create domain geometry as point; create domain geography as point;
  create function ST_MakePoint(float8, float8) returns geometry language sql immutable as 'select point($1,$2)::geometry'; create function ST_SetSRID(geometry, int) returns geometry language sql immutable as 'select $1';
  create function ST_X(geometry) returns float8 language sql immutable as 'select ($1::point)[0]'; create function ST_Y(geometry) returns float8 language sql immutable as 'select ($1::point)[1]';
  create function ST_Distance(geography, geography) returns float8 language sql immutable as 'select 111320 * sqrt(power((($1::point)[0]-($2::point)[0])*cos(radians(($1::point)[1])),2) + power(($1::point)[1]-($2::point)[1],2))'`);
for (const f of readdirSync(migrationsDir).sort()) { const sql = readFileSync(`${migrationsDir}/${f}`, 'utf8'); await db.script(postgis ? sql : sql.replace(/create extension if not exists postgis;/, '').replaceAll('geography(Point,4326)', 'geography').replace(/create index \w+ on \w+ using gist [^;]+;/g, '')); }
await seedReference(db); await seedSample(db);
console.log((await db.one('select version() v'))!.v.split(',')[0], postgis ? 'with PostGIS' : 'without PostGIS');
const clock = { at: new Date('2026-12-21T13:00:00Z') }, { app, ctx } = await buildApp({ db, config: { ...loadConfig({ SANDBOX_PAYMENTS: 'true' }), rateLimit: 1e6, signInRateLimit: 1e6 }, now: () => new Date(clock.at) });
const call = async (token: string | null, method: any, url: string, payload?: any) => { const r = await app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload }); return { s: r.statusCode, b: r.body ? r.json() : null }; };
let n = 0; const join = async () => { const r = await call(null, 'POST', '/v1/auth/register', { email: `p${++n}@example.com`, password: 'correct horse battery', fullName: `P${n}`, birthDate: '1995-01-01', cityId: 'lahore', gender: 'male' }); return { id: r.b.userId, t: r.b.accessToken }; };
const desk = await join(), gyms: string[] = (await db.many(`select id from gyms where slug in ('sample-iron-hall','sample-canal-strength','sample-still-movement') order by slug`)).map((r: any) => r.id); for (const g of gyms) await db.run(`insert into gym_staff (gym_id, user_id, role) values ($1,$2,'reception')`, [g, desk.id]);
await db.run('update passport_plans set max_visits_per_day = 5'); const plan = (await call(desk.t, 'GET', '/v1/passport/plans')).b.plans.find((p: any) => p.code === 'premium');
const tally = (rs: any[]) => { const o: Record<string, number> = {}; for (const r of rs) { const k = r.s < 300 ? (r.b?.accepted === true ? 'accepted' : r.b?.reason ?? r.b?.outcome ?? r.b?.result ?? 'ok') : `${r.s} ${r.b.error.code}`; o[k] = (o[k] ?? 0) + 1; } return o; }, sum = (a: any, b: any) => { for (const k in b) a[k] = (a[k] ?? 0) + b[k]; return a; };
const scan = (g: string, code: string) => call(desk.t, 'POST', `/v1/owner/gyms/${g}/scan`, { code }), code = async (p: any) => (await call(p.t, 'POST', '/v1/passport/code')).b.code;
const people = await Promise.all(Array.from({ length: 12 }, join)), A = {}, B = {}, C = {}, D = {}, E = {}, F = {};
for (const p of people) {
  const buy = (await call(p.t, 'POST', '/v1/passport/subscribe', { planId: plan.id, provider: 'sandbox', idempotencyKey: randomUUID() })).b, m = (ctx.payments.get('sandbox') as any).message({ kind: 'succeeded', providerRef: `sbx_${buy.paymentId}`, amountMinor: buy.amountMinor, currency: buy.currency });
  sum(A, tally(await Promise.all(Array.from({ length: 5 }, async () => { const r = await app.inject({ method: 'POST', url: '/v1/webhooks/payments/sandbox', headers: m.headers, payload: m.body }); return { s: r.statusCode, b: r.json() }; }))));
  await db.run('update subscriptions set visits_used = visits_allowed - 1 where user_id = $1', [p.id]);
  const codes = [await code(p), await code(p), await code(p)]; sum(B, tally(await Promise.all(gyms.map((g, i) => scan(g, codes[i])))));
  await db.run('update subscriptions set visits_used = 0 where user_id = $1', [p.id]); clock.at = new Date(clock.at.getTime() + 864e5); const c = await code(p); sum(C, tally(await Promise.all(Array.from({ length: 6 }, (_, i) => scan(gyms[i % 3], c)))));
  await db.run('update point_balances set charge = 100 where user_id = $1', [p.id]); const row = people.indexOf(p) * 3 - 16; await call(p.t, 'POST', `/v1/zones/lahore:0:${row}/act`, { move: 'claim' }); // 60 left: enough for exactly one more claim
  sum(D, tally(await Promise.all([1, -1].map(q => call(p.t, 'POST', `/v1/zones/lahore:${q}:${row}/act`, { move: 'claim' })))));
  const w = (await call(p.t, 'POST', '/v1/workouts', { clientId: randomUUID(), startedAt: new Date(clock.at.getTime() - 36e5).toISOString() })).b; for (let i = 0; i < 4; i++) await call(p.t, 'POST', `/v1/workouts/${w.id}/sets`, { clientId: randomUUID(), exerciseId: 'row', weightKg: 40, reps: 8 });
  sum(E, tally(await Promise.all(Array.from({ length: 4 }, () => call(p.t, 'POST', `/v1/workouts/${w.id}/finish`, {})))));
}
await db.run('update point_balances set charge = 1000'); for (let r = 0; r < 12; r++) { for (const p of people) await db.run('delete from zone_events where user_id = $1', [p.id]); sum(F, tally(await Promise.all(people.slice(0, 6).map(async p => { await db.run('delete from zone_ownership where side_id = $1', [p.id]); return p; })).then(ps => Promise.all(ps.map(p => call(p.t, 'POST', `/v1/zones/lahore:${20 - r}:-20/act`, { move: 'claim' })))))); }
const books = await db.one(`select (select count(*) from point_balances b where points <> (select coalesce(sum(greatest(points, 0)), 0) from points_ledger l where l.user_id = b.user_id)) "pointMismatches", (select count(*) from subscriptions where visits_used > visits_allowed) overspent, (select count(*) from checkins) checkins, (select count(*) from gym_earnings) earnings`);
let failed = 0;
for (const [what, got, want] of [
  ['one payment message, sent 5 times', A, { activated: 12, already_handled: 48 }], ['the last visit, spent at 3 gyms', B, { accepted: 12, no_visits_left: 24 }], ['one code, scanned 6 times at 3 gyms', C, { accepted: 12, code_used: 60 }],
  ['charge for one claim, used for two', D, { claim: 12, '409 not_enough_charge': 12 }], ['finish pressed 4 times', E, { ok: 12, '409 workout_closed': 36 }], ['one empty zone, claimed by 6 people', F, { claim: 12, '409 zone_changed': 60 }],
  ['totals afterwards', { ...books }, { pointMismatches: 0, overspent: 0, checkins: 24, earnings: 24 }],
] as const) { const good = isDeepStrictEqual({ ...got }, want); if (!good) failed++; console.log(good ? 'ok  ' : 'FAIL', what, good ? '' : JSON.stringify({ got, want })); }
await app.close(); await db.close(); process.exitCode = failed ? 1 : 0;
