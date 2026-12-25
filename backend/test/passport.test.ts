import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { runJobs } from '../src/domain/passport.ts';
import { DAY, world } from './helpers.ts';

const w = await world(), desk = await w.join(), iron = await w.gym('iron-hall'), canal = await w.gym('canal-strength'), still = await w.gym('still-movement'), noor = await w.gym('studio-noor'), phase = await w.gym('phase-five');
for (const g of [iron, canal, still, noor, phase]) await w.hire(g.id, desk, 'reception');
const reset = () => { w.clock.at = new Date('2026-12-21T13:00:00Z'); };

test('buying a plan: only a genuine, matching payment message activates it', async () => {
  reset(); const p = await w.join(), { plans } = await w.ok(p, 'GET', '/v1/passport/plans'); assert.deepEqual(plans.map((x: any) => [x.code, x.priceMinor, x.currency, x.isSample]), [['basic', 490000, 'PKR', true], ['premium', 890000, 'PKR', true], ['unlimited', 1490000, 'PKR', true]]);
  assert.ok(plans[0].gymsInYourCity < plans[2].gymsInYourCity);
  await w.no('no_subscription', p, 'POST', '/v1/passport/code');
  const ask = { planId: plans[0].id, provider: 'sandbox', idempotencyKey: 'first-try' }, a = await w.ok(p, 'POST', '/v1/passport/subscribe', ask), b = await w.ok(p, 'POST', '/v1/passport/subscribe', ask);
  assert.equal(a.paymentId, b.paymentId, 'a retry does not charge twice'); await w.no('key_reused', p, 'POST', '/v1/passport/subscribe', { ...ask, planId: plans[1].id });
  const good = { kind: 'succeeded' as const, providerRef: `sbx_${a.paymentId}`, amountMinor: 490000, currency: 'PKR' };
  const forged = w.sandbox.message(good); assert.equal((await w.webhook({ body: forged.body.replace('490000', '490001'), headers: forged.headers })).status, 401);
  assert.equal((await w.webhook({ body: forged.body, headers: { 'content-type': 'application/json' } })).status, 401);
  assert.equal((await w.webhook(w.sandbox.message({ ...good, amountMinor: 1 }))).body.outcome, 'amount_mismatch');
  assert.equal((await w.webhook(w.sandbox.message({ ...good, currency: 'USD' }))).body.outcome, 'amount_mismatch');
  assert.equal((await w.ok(p, 'GET', '/v1/passport')).subscription, null, 'still not active');
  assert.equal((await w.webhook(forged)).body.outcome, 'activated'); assert.equal((await w.webhook(forged)).body.outcome, 'already_handled'); assert.equal((await w.webhook(w.sandbox.message(good))).body.outcome, 'already_settled');
  const { subscription: s } = await w.ok(p, 'GET', '/v1/passport'); assert.deepEqual([s.planCode, s.visitsAllowed, s.visitsUsed, s.periodEnd], ['basic', 8, 0, '2027-01-20T13:00:00.000Z']);
  await w.no('already_subscribed', p, 'POST', '/v1/passport/subscribe', { ...ask, idempotencyKey: 'second-try' });
  const thief = await w.join(); await w.no('not_found', thief, 'POST', `/v1/sandbox/payments/${a.paymentId}/complete`, {});
});
test('a failed payment activates nothing, and paying twice is held for a person', async () => {
  reset(); const p = await w.join(), plan = (await w.ok(p, 'GET', '/v1/passport/plans')).plans[0], ask = () => w.ok(p, 'POST', '/v1/passport/subscribe', { planId: plan.id, provider: 'sandbox', idempotencyKey: randomUUID() });
  const one = await ask(), two = await ask(), three = await ask();
  assert.equal((await w.ok(p, 'POST', `/v1/sandbox/payments/${one.paymentId}/complete`, { result: 'failed' })).outcome, 'failed'); assert.equal((await w.ok(p, 'GET', '/v1/passport')).subscription, null);
  assert.equal((await w.ok(p, 'POST', `/v1/sandbox/payments/${two.paymentId}/complete`, {})).outcome, 'activated'); assert.equal((await w.ok(p, 'POST', `/v1/sandbox/payments/${three.paymentId}/complete`, {})).outcome, 'needs_refund');
  assert.equal((await w.db.one(`select count(*) n from audit_logs where action = 'payment.needs_refund' and subject_id = $1`, [three.paymentId]))!.n, 1);
});
test('check in once: the code works one time, the visit counts, the gym earns and points arrive', async () => {
  reset(); const p = await w.join(); await w.buy(p, 'premium');
  const { code, expiresAt } = await w.ok(p, 'POST', '/v1/passport/code'); assert.equal(expiresAt, '2026-12-21T13:00:30.000Z');
  const send = (c: string, g = iron) => w.ok(desk, 'POST', `/v1/owner/gyms/${g.id}/scan`, { code: c });
  const yes = await send(code); assert.deepEqual([yes.accepted, yes.planName, yes.visitsLeft, yes.pointsEarned], [true, 'Premium', 17, 20]);
  assert.equal((await send(code)).reason, 'code_used'); assert.equal((await send(code, canal)).reason, 'code_used');
  assert.equal((await w.scan(desk, iron.id, p)).reason, 'already_visited'); assert.equal((await w.scan(desk, canal.id, p)).reason, 'daily_limit');
  assert.equal((await w.ok(p, 'GET', '/v1/passport')).subscription.visitsUsed, 1, 'refusals cost nothing');
  assert.equal((await w.db.one('select amount_minor from gym_earnings where checkin_id = $1', [yes.checkinId]))!.amount_minor, 42000);
  w.pass(DAY); assert.equal((await w.scan(desk, iron.id, p)).accepted, true, 'the next day is fine');
});
test('late, altered and invented codes are refused', async () => {
  reset(); const p = await w.join(), q = await w.join(); await w.buy(p, 'basic');
  const { code } = await w.ok(p, 'POST', '/v1/passport/code'), send = async (c: string) => (await w.ok(desk, 'POST', `/v1/owner/gyms/${canal.id}/scan`, { code: c })).reason;
  const [v, body, sig] = code.split('.'), [id, , exp] = JSON.parse(Buffer.from(body, 'base64url').toString()), remake = (a: unknown[]) => `${v}.${Buffer.from(JSON.stringify(a)).toString('base64url')}.${sig}`;
  assert.equal(await send(remake([id, q.id, exp])), 'invalid_code'); assert.equal(await send(remake([id, p.id, exp + 1e9])), 'invalid_code'); assert.equal(await send('hello hello'), 'invalid_code'); assert.equal(await send(`${code}.x`), 'invalid_code');
  w.pass(.5); assert.equal(await send(code), 'code_expired');
});
test('two scans at the same moment cannot spend the last visit twice', async () => {
  reset(); const p = await w.join(); await w.buy(p, 'premium'); await w.db.run('update subscriptions set visits_used = visits_allowed - 1 where user_id = $1', [p.id]); await w.db.run('update passport_plans set max_visits_per_day = 5');
  const results = await Promise.all([iron, canal, still].map(g => w.scan(desk, g.id, p))); await w.db.run('update passport_plans set max_visits_per_day = 1');
  assert.deepEqual(results.map(r => r.accepted ? 'yes' : r.reason).sort(), ['no_visits_left', 'no_visits_left', 'yes']);
  const { code } = await (async () => { const q = await w.join(); await w.buy(q, 'premium'); return w.ok(q, 'POST', '/v1/passport/code'); })();
  const same = await Promise.all([1, 2, 3].map(() => w.ok(desk, 'POST', `/v1/owner/gyms/${iron.id}/scan`, { code }))); assert.equal(same.filter(r => r.accepted).length, 1);
});
test('plan level, opening hours, women-only sessions, gym limits and partner status are enforced', async () => {
  reset(); const man = await w.join(), woman = await w.join({ gender: 'female' }), unknown = await w.join({ gender: 'undisclosed' }); await w.buy(man, 'premium'); await w.buy(woman, 'premium'); await w.buy(unknown, 'premium');
  assert.equal((await w.scan(desk, phase.id, man)).reason, 'plan_too_low'); assert.equal((await w.scan(desk, noor.id, man)).reason, 'access_restricted'); assert.equal((await w.scan(desk, noor.id, unknown)).reason, 'access_restricted');
  assert.equal((await w.scan(desk, noor.id, woman)).accepted, true);
  w.clock.at = new Date('2026-12-22T07:00:00Z'); assert.equal((await w.scan(desk, iron.id, man)).reason, 'access_restricted', 'noon is a women-only session'); assert.equal((await w.scan(desk, iron.id, woman)).accepted, true);
  w.clock.at = new Date('2026-12-22T22:00:00Z'); assert.equal((await w.scan(desk, iron.id, man)).reason, 'gym_closed');
  w.clock.at = new Date('2026-12-23T13:00:00Z'); await w.db.run('update passport_partners set daily_visit_limit = 1 where gym_id = $1', [canal.id]);
  assert.equal((await w.scan(desk, canal.id, man)).accepted, true); assert.equal((await w.scan(desk, canal.id, woman)).reason, 'gym_full_today'); await w.db.run('update passport_partners set daily_visit_limit = null where gym_id = $1', [canal.id]);
  await w.db.run(`update passport_partners set status = 'paused' where gym_id = $1`, [still.id]); assert.equal((await w.scan(desk, still.id, woman)).reason, 'gym_not_partner'); await w.db.run(`update passport_partners set status = 'active' where gym_id = $1`, [still.id]);
  await w.buy(desk, 'premium'); assert.equal((await w.scan(desk, iron.id, desk)).reason, 'staff_member');
  const outsider = await w.join(), { code } = await w.ok(woman, 'POST', '/v1/passport/code'); await w.no('not_found', outsider, 'POST', `/v1/owner/gyms/${iron.id}/scan`, { code });
});
test('visits run out, a new purchase then replaces the old period, and periods end', async () => {
  reset(); const p = await w.join(); await w.buy(p, 'basic'); await w.db.run('update subscriptions set visits_used = visits_allowed where user_id = $1', [p.id]);
  assert.equal((await w.scan(desk, canal.id, p)).reason, 'no_visits_left'); await w.buy(p, 'basic'); assert.equal((await w.scan(desk, canal.id, p)).visitsLeft, 7);
  await w.ok(p, 'POST', '/v1/passport/cancel'); assert.equal((await w.ok(p, 'GET', '/v1/passport')).subscription.autoRenew, false); w.pass(DAY); assert.equal((await w.scan(desk, canal.id, p)).accepted, true, 'cancelling keeps paid visits');
  const { code } = await w.ok(p, 'POST', '/v1/passport/code'); w.pass(30 * DAY); assert.ok(code); await w.no('no_subscription', p, 'POST', '/v1/passport/code');
  assert.ok((await runJobs(w.ctx)).expired >= 1); assert.equal((await runJobs(w.ctx)).expired, 0);
});
test('revenue share and monthly partners earn the right amounts', async () => {
  reset(); const p = await w.join(), boss = await w.admin(); await w.buy(p, 'premium');
  await w.ok(boss, 'PUT', `/v1/admin/passport/partners/${iron.id}`, { status: 'active', tier: 2, payoutKind: 'revenue_share', revenueShareBp: 6000 });
  const a = await w.scan(desk, iron.id, p); assert.equal((await w.db.one('select amount_minor from gym_earnings where checkin_id = $1', [a.checkinId]))!.amount_minor, Math.floor(890000 * .6 / 18));
  await w.ok(boss, 'PUT', `/v1/admin/passport/partners/${iron.id}`, { status: 'active', tier: 2, payoutKind: 'monthly', payoutMinor: 5000000 }); w.pass(DAY); const b = await w.scan(desk, iron.id, p); assert.equal(await w.db.one('select 1 from gym_earnings where checkin_id = $1', [b.checkinId]), undefined);
  assert.equal((await runJobs(w.ctx)).monthly, 1); assert.equal((await runJobs(w.ctx)).monthly, 0, 'once a month'); w.pass(31 * DAY); assert.equal((await runJobs(w.ctx)).monthly, 1);
});
test('visiting far-apart gyms impossibly fast is flagged, not blocked', async () => {
  reset(); const p = await w.join(); await w.buy(p, 'unlimited'); await w.db.run('update passport_plans set max_visits_per_day = 5');
  await w.scan(desk, still.id, p); w.pass(1); assert.equal((await w.scan(desk, phase.id, p)).accepted, true); await w.db.run('update passport_plans set max_visits_per_day = 1');
  assert.equal((await w.db.one(`select reason from activity_flags where user_id = $1`, [p.id]))!.reason, 'impossible_travel');
});
