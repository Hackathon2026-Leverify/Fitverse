import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/lib/config.ts';
import { migrate } from '../src/lib/db.ts';
import { DAY, PASSWORD, world } from './helpers.ts';

const w = await world();

test('register, sign in, read and change your profile', async () => {
  const p = await w.join({ email: 'Mixed.Case@Example.com' });
  await w.no('email_taken', null, 'POST', '/v1/auth/register', { email: 'mixed.case@example.com', password: PASSWORD, fullName: 'B', birthDate: '1990-01-01', cityId: 'lahore' });
  await w.ok(null, 'POST', '/v1/auth/login', { email: ' mixed.case@example.com', password: PASSWORD });
  const wrong = await w.no('wrong_credentials', null, 'POST', '/v1/auth/login', { email: 'mixed.case@example.com', password: 'nope nope nope' });
  const nobody = await w.no('wrong_credentials', null, 'POST', '/v1/auth/login', { email: 'nobody@example.com', password: 'nope nope nope' });
  assert.deepEqual(wrong, nobody);
  await w.ok(p, 'PATCH', '/v1/me', { fullName: 'New Name', phone: '+923001234567' });
  await w.ok(p, 'PUT', '/v1/me/preferences', { goal: 'strength', budgetMinor: 600000, equipment: ['barbells'], home: { lat: 31.5, lng: 74.3 } });
  await w.no('unknown_code', p, 'PUT', '/v1/me/preferences', { equipment: ['jetpacks'] });
  const me = await w.ok(p, 'GET', '/v1/me');
  assert.equal(me.fullName, 'New Name'); assert.equal(me.birthDate, '1995-04-02'); assert.equal(me.units, 'metric');
  assert.equal(me.preferences.budgetMinor, 600000); assert.deepEqual(me.preferences.equipment, ['barbells']); assert.deepEqual(me.preferences.home, { lat: 31.5, lng: 74.3 });
  assert.deepEqual(me.privacy, { profilePublic: false, shareWorkouts: false, nameOnZones: false }, 'everything starts private');
  assert.ok(!JSON.stringify(me).includes('scrypt'));
});
test('age limit, unknown city and bad input are refused', async () => {
  const base = { email: 'x@example.com', password: PASSWORD, fullName: 'X', birthDate: '1995-01-01', cityId: 'lahore' };
  await w.no('too_young', null, 'POST', '/v1/auth/register', { ...base, birthDate: '2010-12-22' }); // 16 tomorrow
  await w.no('unknown_city', null, 'POST', '/v1/auth/register', { ...base, cityId: 'atlantis' });
  await w.no('invalid_request', null, 'POST', '/v1/auth/register', { ...base, password: 'short' });
  const extra = await w.no('invalid_request', null, 'POST', '/v1/auth/register', { ...base, roles: ['admin'] });
  assert.equal(extra.status, 400);
  const broken = await w.app.inject({ method: 'POST', url: '/v1/auth/login', headers: { 'content-type': 'application/json' }, payload: '{oops' });
  assert.equal(broken.statusCode, 400); assert.equal(broken.json().error.code, 'invalid_request');
});
test('refresh tokens change on use, and reusing one ends the session', async () => {
  const p = await w.join(), other = await w.ok(null, 'POST', '/v1/auth/login', { email: p.email, password: PASSWORD });
  const a = await w.ok(null, 'POST', '/v1/auth/refresh', { refreshToken: p.refresh });
  const b = await w.ok(null, 'POST', '/v1/auth/refresh', { refreshToken: a.refreshToken });
  await w.no('signed_out', null, 'POST', '/v1/auth/refresh', { refreshToken: p.refresh });
  await w.no('signed_out', null, 'POST', '/v1/auth/refresh', { refreshToken: b.refreshToken });
  const c = await w.ok(null, 'POST', '/v1/auth/refresh', { refreshToken: other.refreshToken });
  await w.ok(null, 'POST', '/v1/auth/logout', { refreshToken: c.refreshToken });
  await w.no('signed_out', null, 'POST', '/v1/auth/refresh', { refreshToken: c.refreshToken });
  const stored = await w.db.many('select token_hash from refresh_tokens');
  assert.ok(stored.every(r => r.token_hash !== p.refresh && r.token_hash.length === 64));
  const d = await w.ok(null, 'POST', '/v1/auth/login', { email: p.email, password: PASSWORD }); w.pass(31 * DAY);
  await w.no('signed_out', null, 'POST', '/v1/auth/refresh', { refreshToken: d.refreshToken });
});
test('forged, unsigned and expired access tokens are refused', async () => {
  const p = await w.join(), part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${part({ alg: 'none', typ: 'JWT' })}.${part({ sub: p.id, iss: 'fitverse', exp: 9999999999 })}.`;
  for (const token of ['x', unsigned, p.token.slice(0, -3) + 'abc', w.app.jwt.sign({ sub: p.id }, { expiresIn: -10 }), w.app.jwt.sign({ sub: p.id }, { iss: 'someone-else' })]) await w.no('signed_out', { ...p, token }, 'GET', '/v1/me');
});
test('every route except the public ones needs a sign-in, and admin routes need an admin', async () => {
  const p = await w.join(), fill = (path: string) => path.replace(/:\w+/g, '00000000-0000-4000-8000-000000000000');
  let locked = 0, admin = 0;
  for (const { method, path, spec } of w.docs) {
    if (spec.auth === 'public') continue;
    await w.no('signed_out', null, method, fill(path)); locked++;
    if (path.startsWith('/v1/admin')) { assert.equal(spec.auth, 'admin', path); await w.no('forbidden', p, method, fill(path)); admin++; }
  }
  assert.ok(locked > 60 && admin > 20, `${locked} locked, ${admin} admin`);
  assert.deepEqual(w.docs.filter(d => d.spec.auth === 'public').map(d => d.path).sort(), ['/v1/auth/login', '/v1/auth/logout', '/v1/auth/refresh', '/v1/auth/register', '/v1/cities', '/v1/gym-options']);
});
test('the API description covers every route', async () => {
  const doc = await w.ok(null, 'GET', '/openapi.json');
  assert.equal(Object.values(doc.paths).flatMap(p => Object.keys(p as object)).length, w.docs.length);
  assert.equal(doc.paths['/v1/auth/register'].post.requestBody.content['application/json'].schema.required.includes('email'), true);
});
test('production refuses to start with missing secrets or fake payments', () => {
  const good = { NODE_ENV: 'production', DATABASE_URL: 'postgres://x', JWT_SECRET: 'a'.repeat(40), PASS_SECRET: 'b'.repeat(40) };
  assert.doesNotThrow(() => loadConfig(good));
  for (const [change, says] of [[{ JWT_SECRET: '' }, /JWT_SECRET/], [{ PASS_SECRET: 'short' }, /PASS_SECRET/], [{ PASS_SECRET: good.JWT_SECRET }, /must differ/], [{ SANDBOX_PAYMENTS: 'true' }, /SANDBOX/], [{ DATABASE_URL: '' }, /DATABASE_URL/]] as const) assert.throws(() => loadConfig({ ...good, ...change }), says);
});
test('migrations run once and notice edits', async () => {
  assert.deepEqual(await migrate(w.db), []);
  await w.db.run(`update schema_migrations set hash = 'x' where name = '001_core.sql'`);
  await assert.rejects(migrate(w.db), /has changed/);
});
