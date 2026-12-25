import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ApiError, conflict, notFound } from '../lib/errors.ts';
import { page, text, uuid, idParam, type Ctx, type Router } from '../lib/http.ts';
import { issuePassCode } from '../lib/security.ts';
import { applyPaymentEvent } from '../domain/passport.ts';
import { SandboxPayments } from '../providers/payments.ts';

export function passportRoutes(api: Router, ctx: Ctx, app: FastifyInstance) {
  const { db } = ctx;
  const active = (userId: string) => db.one(`select s.id, s.status, s.period_start "periodStart", s.period_end "periodEnd", s.visits_allowed "visitsAllowed", s.visits_used "visitsUsed", s.auto_renew "autoRenew", p.name "planName", p.code "planCode", p.tier
    from subscriptions s join passport_plans p on p.id = s.plan_id where s.user_id = $1 and s.status = 'active' and s.period_end > $2`, [userId, ctx.now().toISOString()]);

  api.get('/v1/passport/plans', {
    summary: 'Gym Passport plans in your country', tag: 'Passport', auth: 'user',
    run: async ({ user }) => ({ plans: await db.many(`select p.id, p.code, p.name, p.description, p.tier, p.price_minor "priceMinor", p.currency, p.visits_per_period "visits", p.max_visits_per_day "maxVisitsPerDay", p.period_days "periodDays", p.is_sample "isSample",
      (select count(*) from passport_partners pp join gyms g on g.id = pp.gym_id where pp.status = 'active' and g.status = 'verified' and pp.tier <= p.tier and g.city_id = $2) "gymsInYourCity" from passport_plans p where p.country_code = $1 and p.active order by p.tier`, [user.countryCode, user.cityId]) }),
  });
  api.get('/v1/passport', {
    summary: 'Your Passport and recent visits', tag: 'Passport', auth: 'user', query: z.object(page),
    run: async ({ user, query }) => ({ subscription: await active(user.id) ?? null, visits: await db.many('select c.id, c.at, c.method, g.id "gymId", g.name "gymName" from checkins c join gyms g on g.id = c.gym_id where c.user_id = $1 order by c.at desc limit $2 offset $3', [user.id, query.limit, query.offset]) }),
  });
  api.post('/v1/passport/subscribe', {
    summary: 'Start paying for a plan', tag: 'Passport', auth: 'user', status: 201, body: z.strictObject({ planId: uuid, provider: text(40), idempotencyKey: z.string().min(8).max(80) }),
    async run({ body, user }) {
      const provider = ctx.payments.get(body.provider);
      if (!provider || (provider.countries && !provider.countries.includes(user.countryCode ?? ''))) throw new ApiError(503, 'payments_unavailable', 'This payment method is not set up yet.');
      const plan = await db.one('select * from passport_plans where id = $1 and active and country_code = $2', [body.planId, user.countryCode]);
      if (!plan) throw notFound('Plan');
      const payment = await db.tx(async t => {
        await t.one('select 1 from users where id = $1 for update', [user.id]);
        const again = await t.one('select p.*, s.plan_id from payments p join subscriptions s on s.id = p.subject_id where p.user_id = $1 and p.idempotency_key = $2', [user.id, body.idempotencyKey]);
        if (again) { if (again.plan_id !== plan.id || again.provider !== provider.id) throw conflict('key_reused', 'That idempotency key was used for a different payment.'); return again; }
        const current = await t.one(`select visits_used, visits_allowed from subscriptions where user_id = $1 and status = 'active' and period_end > $2`, [user.id, ctx.now().toISOString()]);
        if (current && current.visits_used < current.visits_allowed) throw conflict('already_subscribed', 'You already have an active Passport with visits left.');
        const sub = (await t.one('insert into subscriptions (user_id, plan_id, visits_allowed, created_at) values ($1, $2, $3, $4) returning id', [user.id, plan.id, plan.visits_per_period, ctx.now().toISOString()]))!;
        return (await t.one(`insert into payments (user_id, provider, purpose, subject_id, amount_minor, currency, idempotency_key, created_at) values ($1, $2, 'passport', $3, $4, $5, $6, $7) returning *`, [user.id, provider.id, sub.id, plan.price_minor, plan.currency, body.idempotencyKey, ctx.now().toISOString()]))!;
      });
      // Outside the transaction: a slow payment company must not hold database locks. Retrying with the same key is safe.
      const charge = await provider.createCharge({ paymentId: payment.id, amountMinor: payment.amount_minor, currency: payment.currency, description: `FITVERSE Passport: ${plan.name}` });
      await db.run('update payments set provider_ref = $2 where id = $1 and provider_ref is null', [payment.id, charge.providerRef]);
      return { paymentId: payment.id, status: payment.status, amountMinor: payment.amount_minor, currency: payment.currency, checkoutUrl: charge.checkoutUrl };
    },
  });
  api.post('/v1/passport/cancel', {
    summary: 'Turn off renewal. Visits stay until the period ends', tag: 'Passport', auth: 'user',
    async run({ user }) { if (!await db.run(`update subscriptions set auto_renew = false where user_id = $1 and status = 'active'`, [user.id])) throw notFound('Active Passport'); },
  });
  api.post('/v1/passport/code', {
    summary: 'Get a 30-second code for the front desk', tag: 'Passport', auth: 'user',
    async run({ user }) { if (!await active(user.id)) throw conflict('no_subscription', 'You need an active Gym Passport.'); return issuePassCode(user.id, ctx.now(), ctx.config.passSecret); },
  });

  // Webhooks need the exact bytes, because the signature covers them.
  app.register(async raw => {
    raw.removeAllContentTypeParsers();
    raw.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    raw.post<{ Params: { provider: string }; Body: string }>('/v1/webhooks/payments/:provider', async req => {
      const provider = ctx.payments.get(req.params.provider);
      if (!provider) throw notFound('Payment provider');
      let event = null;
      try { event = provider.readWebhook(req.body ?? '', req.headers); } catch { /* unreadable: treated as unsigned */ }
      if (!event) throw new ApiError(401, 'bad_signature', 'The signature is not valid.');
      return { outcome: await applyPaymentEvent(ctx, provider.id, event) };
    });
  });
  const sandbox = ctx.payments.get('sandbox');
  if (sandbox instanceof SandboxPayments) api.post('/v1/sandbox/payments/:id/complete', {
    summary: 'Development only: pretend a payment went through', tag: 'Sandbox', auth: 'user', params: idParam, body: z.strictObject({ result: z.enum(['succeeded', 'failed']).default('succeeded') }),
    async run({ params, body, user }) {
      const p = await db.one(`select provider_ref, amount_minor, currency from payments where id = $1 and user_id = $2 and provider = 'sandbox' and provider_ref is not null`, [params.id, user.id]);
      if (!p) throw notFound('Payment');
      const message = sandbox.message({ kind: body.result, providerRef: p.provider_ref, amountMinor: p.amount_minor, currency: p.currency });
      return { outcome: await applyPaymentEvent(ctx, 'sandbox', sandbox.readWebhook(message.body, message.headers)!) };
    },
  });
}
