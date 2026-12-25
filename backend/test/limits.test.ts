import assert from 'node:assert/strict';
import { test } from 'node:test';
import { world } from './helpers.ts';

test('too many sign-in attempts are slowed down, and no sandbox exists when it is off', async () => {
  const w = await world({ signInRateLimit: 5, sandboxPayments: false }), p = await w.join();
  const codes: string[] = [];
  for (let i = 0; i < 7; i++) codes.push((await w.call(null, 'POST', '/v1/auth/login', { email: 'a@example.com', password: 'wrong wrong' })).body.error.code);
  assert.deepEqual(codes, [...Array(5).fill('wrong_credentials'), 'too_many_requests', 'too_many_requests']);
  const plan = (await w.ok(p, 'GET', '/v1/passport/plans')).plans[0];
  await w.no('payments_unavailable', p, 'POST', '/v1/passport/subscribe', { planId: plan.id, provider: 'sandbox', idempotencyKey: 'abcdefgh' });
  await w.no('not_found', p, 'POST', `/v1/sandbox/payments/${plan.id}/complete`, {});
  await w.no('not_found', null, 'POST', '/v1/webhooks/payments/sandbox', {});
});
