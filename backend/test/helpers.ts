import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after } from 'node:test';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/lib/config.ts';
import type { SandboxPayments } from '../src/providers/payments.ts';
import { templateDb } from './template.ts';

export const PASSWORD = 'correct horse battery';
export interface Person { id: string; email: string; token: string; refresh: string }
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function world(overrides: Partial<Config> = {}) {
  const db = await templateDb();
  const config = { ...loadConfig({ SANDBOX_PAYMENTS: 'true' }), rateLimit: 1e6, signInRateLimit: 1e6, ...overrides };
  const clock = { at: new Date('2026-12-21T13:00:00Z') }; // Monday, 6 pm in Lahore
  const { app, ctx, docs } = await buildApp({ db, config, now: () => new Date(clock.at) });
  after(async () => { await app.close(); await db.close(); });

  const call = async (who: Person | null, method: Method, url: string, body?: unknown) => {
    const r = await app.inject({ method, url, headers: who ? { authorization: `Bearer ${who.token}` } : {}, ...(body === undefined ? {} : { payload: body as object }) });
    return { status: r.statusCode, body: r.body ? r.json() : null };
  };
  /** Expects success and returns the body. */
  const ok = async (...args: Parameters<typeof call>) => { const r = await call(...args); assert.ok(r.status < 300, `${args[1]} ${args[2]} gave ${r.status}: ${JSON.stringify(r.body)}`); return r.body; };
  /** Expects one particular refusal. */
  const no = async (code: string, ...args: Parameters<typeof call>) => { const r = await call(...args); assert.equal(r.body?.error?.code, code, `${args[1]} ${args[2]} gave ${r.status}: ${JSON.stringify(r.body)}`); assert.ok(r.status >= 400); return { status: r.status, ...r.body.error }; };

  let n = 0;
  const join = async (extra: object = {}): Promise<Person> => {
    const email = `person${++n}@example.com`, r = await ok(null, 'POST', '/v1/auth/register', { email, password: PASSWORD, fullName: `Person ${n}`, birthDate: '1995-04-02', cityId: 'lahore', gender: 'male', ...extra });
    return { id: r.userId, email, token: r.accessToken, refresh: r.refreshToken };
  };
  const admin = async () => { const a = await join(); await db.run(`insert into user_roles (user_id, role) values ($1, 'admin')`, [a.id]); return a; };
  const gym = async (slug: string) => (await db.one('select id, ST_X(location::geometry) lng, ST_Y(location::geometry) lat from gyms where slug = $1', [`sample-${slug}`]))! as { id: string; lng: number; lat: number };
  const hire = (gymId: string, who: Person, role = 'owner') => db.run('insert into gym_staff (gym_id, user_id, role) values ($1, $2, $3)', [gymId, who.id, role]);
  const sandbox = ctx.payments.get('sandbox') as SandboxPayments;
  const webhook = async (message: { body: string; headers: Record<string, string> }) => { const r = await app.inject({ method: 'POST', url: '/v1/webhooks/payments/sandbox', headers: message.headers, payload: message.body }); return { status: r.statusCode, body: r.json() }; };
  const buy = async (who: Person, planCode: string) => {
    const plan = (await ok(who, 'GET', '/v1/passport/plans')).plans.find((p: any) => p.code === planCode);
    const p = await ok(who, 'POST', '/v1/passport/subscribe', { planId: plan.id, provider: 'sandbox', idempotencyKey: randomUUID() });
    const r = await webhook(sandbox.message({ kind: 'succeeded', providerRef: `sbx_${p.paymentId}`, amountMinor: p.amountMinor, currency: p.currency }));
    assert.equal(r.body.outcome, 'activated'); return p;
  };
  const scan = async (staff: Person, gymId: string, member: Person) => ok(staff, 'POST', `/v1/owner/gyms/${gymId}/scan`, { code: (await ok(member, 'POST', '/v1/passport/code')).code });
  const pass = (minutes: number) => { clock.at = new Date(clock.at.getTime() + minutes * 6e4); };
  /** A normal hour in the gym: sets of [exercise, kg, reps]. */
  const train = async (who: Person, sets: [string, number, number][], minutes = 45) => {
    const w = await ok(who, 'POST', '/v1/workouts', { clientId: randomUUID() });
    for (const [exerciseId, weightKg, reps] of sets) await ok(who, 'POST', `/v1/workouts/${w.id}/sets`, { clientId: randomUUID(), exerciseId, weightKg, reps });
    pass(minutes); return { id: w.id, ...await ok(who, 'POST', `/v1/workouts/${w.id}/finish`, {}) };
  };
  return { db, app, ctx, docs, clock, call, ok, no, join, admin, gym, hire, sandbox, webhook, buy, scan, pass, train };
}
export const DAY = 24 * 60;
export const five = (exercise: string, kg: number, reps = 5): [string, number, number][] => Array.from({ length: 5 }, () => [exercise, kg, reps]);
