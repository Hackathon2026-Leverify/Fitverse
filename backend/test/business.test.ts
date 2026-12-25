import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, PASSWORD, world } from './helpers.ts';

const w = await world();
test('a gym from registration to payout', async () => {
  const owner = await w.join(), desk = await w.join(), manager = await w.join(), member = await w.join(), boss = await w.admin();
  const { id, status } = await w.ok(owner, 'POST', '/v1/owner/gyms', { name: 'Ravi Lifting Club', address: '12 Ravi Road, Lahore', cityId: 'lahore', location: { lat: 31.59, lng: 74.30 } }), at = `/v1/owner/gyms/${id}`; assert.equal(status, 'pending');
  await w.ok(owner, 'PATCH', at, { capacity: 80, tier: 'budget' }); await w.ok(owner, 'PUT', `${at}/prices`, { day: 50000, month: 500000 }); await w.ok(owner, 'PUT', `${at}/equipment`, { codes: ['barbells', 'dumbbells'] }); await w.ok(owner, 'PUT', `${at}/facilities`, { codes: ['parking'] });
  const hours = Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, opensMin: 360, closesMin: 1380 })); await w.no('hours_overlap', owner, 'PUT', `${at}/hours`, { hours: [...hours, { weekday: 1, opensMin: 600, closesMin: 700 }] }); await w.ok(owner, 'PUT', `${at}/hours`, { hours });
  await w.ok(owner, 'PUT', `${at}/staff`, { email: desk.email, role: 'reception' }); await w.ok(owner, 'PUT', `${at}/staff`, { email: manager.email, role: 'manager' }); await w.no('not_found', owner, 'PUT', `${at}/staff`, { email: 'nobody@example.com', role: 'reception' });

  await w.no('forbidden', desk, 'PUT', `${at}/prices`, { month: 1 }); await w.no('forbidden', desk, 'GET', `${at}/earnings`); await w.no('forbidden', manager, 'GET', `${at}/earnings`); await w.no('forbidden', manager, 'PUT', `${at}/staff`, { email: manager.email, role: 'owner' }); await w.ok(manager, 'PUT', `${at}/prices`, { day: 50000, month: 480000 });
  await w.no('not_found', member, 'PATCH', at, { name: 'Mine now' }); await w.no('last_owner', owner, 'DELETE', `${at}/staff/${owner.id}`); await w.no('last_owner', owner, 'PUT', `${at}/staff`, { email: owner.email, role: 'manager' });

  const terms = { status: 'active', tier: 1, payoutKind: 'per_visit', payoutMinor: 35000 }; await w.no('gym_not_verified', boss, 'PUT', `/v1/admin/passport/partners/${id}`, terms); assert.ok((await w.ok(boss, 'GET', '/v1/admin/gyms')).gyms.some((g: any) => g.id === id)); await w.no('forbidden', owner, 'POST', `/v1/admin/gyms/${id}/decision`, { decision: 'approve' });
  await w.ok(boss, 'POST', `/v1/admin/gyms/${id}/decision`, { decision: 'approve' }); await w.ok(boss, 'PUT', `/v1/admin/passport/partners/${id}`, terms); const shown = await w.ok(member, 'GET', `/v1/gyms/${id}`); assert.deepEqual([shown.passport.tier, shown.prices.month.amountMinor, shown.prices.month.currency, shown.isSample], [1, 480000, 'PKR', false]);

  await w.buy(member, 'basic'); const visit = await w.scan(desk, id, member); assert.equal(visit.accepted, true); assert.equal((await w.ok(desk, 'GET', `${at}/visits`)).visits[0].memberName, visit.memberName); await w.ok(desk, 'POST', `${at}/checkouts/${visit.checkinId}`); await w.no('not_found', desk, 'POST', `${at}/checkouts/${visit.checkinId}`); w.pass(DAY); await w.scan(desk, id, member);
  assert.equal((await w.ok(member, 'POST', `/v1/gyms/${id}/reviews`, { stars: 5 })).verifiedVisit, true); await w.no('own_gym', owner, 'POST', `/v1/gyms/${id}/reviews`, { stars: 5 });

  const money = await w.ok(owner, 'GET', `${at}/earnings`); assert.deepEqual(money.totals, [{ currency: 'PKR', amountMinor: 70000, entries: 2, notYetInPayoutMinor: 70000 }]); assert.equal(money.days.length, 2);
  const period = { from: '2026-12-01', to: '2026-12-22' }; await w.no('period_not_over', boss, 'POST', '/v1/admin/payouts', period); w.pass(3 * DAY); const { payouts } = await w.ok(boss, 'POST', '/v1/admin/payouts', period); assert.deepEqual(payouts.map((p: any) => [p.gymId, p.amountMinor, p.entries]), [[id, 70000, 2]]);
  assert.deepEqual((await w.ok(boss, 'POST', '/v1/admin/payouts', period)).payouts, [], 'nothing is paid twice'); const pay = `/v1/admin/payouts/${payouts[0].id}/status`; await w.no('wrong_status', boss, 'POST', pay, { status: 'paid', reference: 'TRX-1' }); await w.ok(boss, 'POST', pay, { status: 'approved' }); await w.ok(boss, 'POST', pay, { status: 'paid', reference: 'TRX-1' });
  const after = await w.ok(owner, 'GET', `${at}/earnings`); assert.equal(after.totals[0].notYetInPayoutMinor, 0); assert.deepEqual([after.payouts[0].status, after.payouts[0].reference], ['paid', 'TRX-1']);

  const a = await w.ok(boss, 'GET', '/v1/admin/analytics'); assert.deepEqual(a.revenue, [{ purpose: 'passport', currency: 'PKR', amountMinor: 490000, payments: 1 }]); assert.deepEqual(a.owedToGyms, []); assert.deepEqual([a.visits, a.busiestGyms[0].name, a.users.total, a.passport[0].active], [2, 'Ravi Lifting Club', 5, 1]);
  await w.ok(boss, 'POST', `/v1/admin/gyms/${id}/decision`, { decision: 'suspend', note: 'test' }); await w.no('not_found', member, 'GET', `/v1/gyms/${id}`); assert.equal((await w.scan(desk, id, member)).reason, 'gym_not_partner');
});
test('claiming an existing gym', async () => {
  const p = await w.join(), q = await w.join(), boss = await w.admin(), { id } = await w.gym('summit'); await w.ok(p, 'POST', `/v1/gyms/${id}/claim`, { evidence: 'Business registration 123' }); await w.no('claim_pending', p, 'POST', `/v1/gyms/${id}/claim`, { evidence: 'Business registration 123' }); await w.ok(q, 'POST', `/v1/gyms/${id}/claim`, { evidence: 'It is mine, honest' });
  await w.no('not_found', p, 'PATCH', `/v1/owner/gyms/${id}`, { capacity: 10 }); const { claims } = await w.ok(boss, 'GET', '/v1/admin/claims'), of = (u: any) => claims.find((c: any) => c.userId === u.id).id; await w.ok(boss, 'POST', `/v1/admin/claims/${of(p)}/decision`, { decision: 'approve' }); await w.ok(boss, 'POST', `/v1/admin/claims/${of(q)}/decision`, { decision: 'reject' });
  await w.ok(p, 'PATCH', `/v1/owner/gyms/${id}`, { capacity: 150 }); await w.no('not_found', q, 'PATCH', `/v1/owner/gyms/${id}`, { capacity: 10 }); assert.equal((await w.ok(p, 'GET', '/v1/owner/gyms')).gyms[0].capacity, 150);
});
test('suspending somebody works at once, and roles are protected', async () => {
  const p = await w.join(), boss = await w.admin(), second = await w.join(); await w.ok(boss, 'POST', `/v1/admin/users/${p.id}/status`, { status: 'suspended', note: 'Broke the rules' });
  await w.no('account_inactive', p, 'GET', '/v1/me'); await w.no('signed_out', null, 'POST', '/v1/auth/refresh', { refreshToken: p.refresh }); await w.no('account_inactive', null, 'POST', '/v1/auth/login', { email: p.email, password: PASSWORD }); await w.ok(boss, 'POST', `/v1/admin/users/${p.id}/status`, { status: 'active', note: 'Appeal accepted' }); await w.ok(p, 'GET', '/v1/me');
  await w.no('own_account', boss, 'POST', `/v1/admin/users/${boss.id}/status`, { status: 'suspended', note: 'oops' }); await w.no('own_account', boss, 'PUT', `/v1/admin/users/${boss.id}/roles`, { roles: [] }); await w.ok(boss, 'PUT', `/v1/admin/users/${second.id}/roles`, { roles: ['admin'] }); await w.ok(second, 'GET', '/v1/admin/users'); await w.ok(boss, 'PUT', `/v1/admin/users/${second.id}/roles`, { roles: [] }); await w.no('forbidden', second, 'GET', '/v1/admin/users');
});
test('plans and rules change without a release, and every change is logged for good', async () => {
  const boss = await w.admin(), p = await w.join(); const plan = await w.ok(boss, 'POST', '/v1/admin/passport/plans', { code: 'student', countryCode: 'PK', name: 'Student', tier: 1, priceMinor: 250000, visits: 5 }); assert.equal(plan.currency, 'PKR'); await w.no('code_taken', boss, 'POST', '/v1/admin/passport/plans', { code: 'student', countryCode: 'PK', name: 'Student', tier: 1, priceMinor: 1, visits: 5 });
  const gulf = await w.ok(boss, 'POST', '/v1/admin/passport/plans', { code: 'basic', countryCode: 'AE', name: 'Basic', tier: 1, priceMinor: 19900, visits: 8 }); assert.equal(gulf.currency, 'AED', 'other countries need no code change'); await w.ok(boss, 'PATCH', `/v1/admin/passport/plans/${plan.id}`, { priceMinor: 200000 }); assert.equal((await w.ok(p, 'GET', '/v1/passport/plans')).plans.find((x: any) => x.code === 'student').priceMinor, 200000);
  await w.ok(boss, 'PATCH', `/v1/admin/passport/plans/${plan.id}`, { active: false }); assert.ok(!(await w.ok(p, 'GET', '/v1/passport/plans')).plans.some((x: any) => x.code === 'student'));
  const { points } = await w.ok(boss, 'GET', '/v1/admin/settings'); await w.no('invalid_setting', boss, 'PUT', '/v1/admin/settings/points', { dailyCap: -1 }); await w.ok(boss, 'PUT', '/v1/admin/settings/points', { ...points.value, dailyCap: 60 }); assert.equal((await w.train(p, Array.from({ length: 5 }, () => ['squat', 60, 5] as [string, number, number]))).points, 60);
  const log = (await w.ok(boss, 'GET', '/v1/admin/audit?limit=100')).entries; for (const a of ['plan.create', 'plan.update', 'settings.update', 'gym.approve', 'payout.paid', 'user.suspended']) assert.ok(log.some((e: any) => e.action === a), a); assert.ok(log.every((e: any) => !JSON.stringify(e).includes('scrypt')));
  await assert.rejects(w.db.run('delete from audit_logs'), /append only/); await assert.rejects(w.db.run(`update audit_logs set action = 'x'`), /append only/);
});
