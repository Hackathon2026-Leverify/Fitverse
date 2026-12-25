import { z } from 'zod';
import type { Sql } from '../lib/db.ts';
import { audit } from '../lib/audit.ts';
import { conflict, invalid, notFound } from '../lib/errors.ts';
import { day, idParam, minor, page, text, uuid, type Ctx, type Router } from '../lib/http.ts';
import { defaultSettings, getSetting, settingSchemas, type Settings } from '../lib/settings.ts';
import { findGyms } from '../domain/gyms.ts';
import { settleWorkout } from '../domain/training.ts';
import { applyProfile } from './owner.ts';
import { refreshRating } from './gyms.ts';

export function adminRoutes(api: Router, ctx: Ctx) {
  const { db } = ctx, now = () => ctx.now().toISOString();
  const pick = z.strictObject({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(500).default('') });

  api.get('/v1/admin/gyms', { summary: 'Gyms by status', tag: 'Admin', auth: 'admin', query: z.object({ status: z.enum(['pending', 'verified', 'rejected', 'suspended']).default('pending'), search: text(80).optional(), ...page }), run: async ({ query }) => ({ gyms: await findGyms(db, { ...query, sort: 'name' }, ctx.now()) }) });
  api.post('/v1/admin/gyms/:id/decision', {
    summary: 'Approve, reject, suspend or restore a gym', tag: 'Admin', auth: 'admin', params: idParam, body: z.strictObject({ decision: z.enum(['approve', 'reject', 'suspend']), note: z.string().trim().max(500).default('') }),
    run: ({ params, body, user }) => db.tx(async t => {
      const gym = await t.one('select status from gyms where id = $1 for update', [params.id]); if (!gym) throw notFound('Gym');
      const next = { approve: 'verified', reject: 'rejected', suspend: 'suspended' }[body.decision];
      if (body.decision === 'reject' && gym.status !== 'pending') throw conflict('not_pending', 'Only a pending gym can be rejected. Suspend it instead.');
      await t.run(`update gyms set status = $2, verified_at = case when $2 = 'verified' then $3::timestamptz else verified_at end where id = $1`, [params.id, next, now()]);
      await audit(t, user.id, `gym.${body.decision}`, 'gym', params.id, { from: gym.status, note: body.note });
      return { status: next };
    }),
  });
  api.get('/v1/admin/claims', { summary: 'Ownership claims waiting', tag: 'Admin', auth: 'admin', query: z.object(page), run: async ({ query }) => ({ claims: await db.many(`select c.id, c.evidence, c.created_at "createdAt", g.id "gymId", g.name "gymName", u.id "userId", u.full_name "userName", u.email, (select count(*) from gym_staff s where s.gym_id = g.id and s.role = 'owner') "currentOwners" from gym_claims c join gyms g on g.id = c.gym_id join users u on u.id = c.user_id where c.status = 'pending' order by c.created_at limit $1 offset $2`, [query.limit, query.offset]) }) });
  api.post('/v1/admin/claims/:id/decision', {
    summary: 'Decide a claim. Approving makes that person an owner', tag: 'Admin', auth: 'admin', params: idParam, body: pick,
    run: ({ params, body, user }) => db.tx(async t => {
      const c = await t.one(`select gym_id, user_id from gym_claims where id = $1 and status = 'pending' for update`, [params.id]); if (!c) throw notFound('Pending claim');
      await t.run('update gym_claims set status = $2, decided_by = $3, decided_at = $4, note = $5 where id = $1', [params.id, body.decision === 'approve' ? 'approved' : 'rejected', user.id, now(), body.note]);
      if (body.decision === 'approve') await t.run(`insert into gym_staff (gym_id, user_id, role, added_by) values ($1, $2, 'owner', $3) on conflict (gym_id, user_id) do update set role = 'owner'`, [c.gym_id, c.user_id, user.id]);
      await audit(t, user.id, `claim.${body.decision}`, 'gym', c.gym_id, { claim: params.id, person: c.user_id, note: body.note });
    }),
  });
  api.get('/v1/admin/changes', { summary: 'Suggested corrections waiting', tag: 'Admin', auth: 'admin', query: z.object(page), run: async ({ query }) => ({ changes: await db.many(`select r.id, r.changes, r.created_at "createdAt", g.id "gymId", g.name "gymName" from gym_change_requests r join gyms g on g.id = r.gym_id where r.status = 'pending' order by r.created_at limit $1 offset $2`, [query.limit, query.offset]) }) });
  api.post('/v1/admin/changes/:id/decision', {
    summary: 'Decide a correction. Approving applies it', tag: 'Admin', auth: 'admin', params: idParam, body: pick,
    run: ({ params, body, user }) => db.tx(async t => {
      const c = await t.one(`select gym_id, changes from gym_change_requests where id = $1 and status = 'pending' for update`, [params.id]); if (!c) throw notFound('Pending correction');
      await t.run('update gym_change_requests set status = $2, decided_by = $3, decided_at = $4 where id = $1', [params.id, body.decision === 'approve' ? 'approved' : 'rejected', user.id, now()]);
      if (body.decision === 'approve') await applyProfile(t, c.gym_id, c.changes);
      await audit(t, user.id, `change.${body.decision}`, 'gym', c.gym_id, { request: params.id, changes: c.changes });
    }),
  });
  api.post('/v1/admin/reviews/:id/visibility', {
    summary: 'Hide or show a review', tag: 'Admin', auth: 'admin', params: idParam, body: z.strictObject({ visible: z.boolean(), note: z.string().trim().max(500).default('') }),
    run: ({ params, body, user }) => db.tx(async t => { const r = await t.one('update gym_reviews set status = $2 where id = $1 returning gym_id', [params.id, body.visible ? 'visible' : 'hidden']); if (!r) throw notFound('Review'); await refreshRating(t, r.gym_id); await audit(t, user.id, body.visible ? 'review.show' : 'review.hide', 'review', params.id, { note: body.note }); }),
  });

  const plan = { code: z.string().regex(/^[a-z0-9_-]{2,30}$/), countryCode: z.string().length(2), name: text(40), description: z.string().trim().max(300), tier: z.int().min(1).max(9), priceMinor: minor, visits: z.int().min(1).max(1000), maxVisitsPerDay: z.int().min(1).max(10), periodDays: z.int().min(1).max(366) };
  const planColumns = 'id, code, country_code "countryCode", name, description, tier, price_minor "priceMinor", currency, visits_per_period "visits", max_visits_per_day "maxVisitsPerDay", period_days "periodDays", active, is_sample "isSample"';
  api.get('/v1/admin/passport/plans', { summary: 'Every Passport plan', tag: 'Admin', auth: 'admin', run: async () => ({ plans: await db.many(`select ${planColumns} from passport_plans order by country_code, tier`) }) });
  api.post('/v1/admin/passport/plans', {
    summary: 'Add a plan, priced in its country’s currency', tag: 'Admin', auth: 'admin', status: 201, body: z.strictObject({ ...plan, description: plan.description.default(''), maxVisitsPerDay: plan.maxVisitsPerDay.default(1), periodDays: plan.periodDays.default(30) }),
    run: ({ body: b, user }) => db.tx(async t => {
      if (await t.one('select 1 from passport_plans where country_code = $1 and code = $2', [b.countryCode, b.code])) throw conflict('code_taken', 'That country already has a plan with this code.');
      const p = await t.one(`insert into passport_plans (code, country_code, name, description, tier, price_minor, currency, visits_per_period, max_visits_per_day, period_days) select $1, k.code, $3, $4, $5, $6, k.currency, $7, $8, $9 from countries k where k.code = $2 returning ${planColumns}`, [b.code, b.countryCode, b.name, b.description, b.tier, b.priceMinor, b.visits, b.maxVisitsPerDay, b.periodDays]);
      if (!p) throw invalid('unknown_country', 'That country is not set up.');
      await audit(t, user.id, 'plan.create', 'passport_plan', p.id, b); return p;
    }),
  });
  api.patch('/v1/admin/passport/plans/:id', {
    summary: 'Change a plan. People already subscribed keep the visits they paid for', tag: 'Admin', auth: 'admin', params: idParam, body: z.strictObject({ name: plan.name, description: plan.description, tier: plan.tier, priceMinor: plan.priceMinor, visits: plan.visits, maxVisitsPerDay: plan.maxVisitsPerDay, active: z.boolean() }).partial(),
    run: ({ params, body, user }) => db.tx(async t => {
      const columns: Record<string, string> = { name: 'name', description: 'description', tier: 'tier', priceMinor: 'price_minor', visits: 'visits_per_period', maxVisitsPerDay: 'max_visits_per_day', active: 'active' }, values: unknown[] = [params.id];
      const sets = Object.entries(body).filter(([, v]) => v !== undefined).map(([k, v]) => `${columns[k]} = $${values.push(v)}`); if (!sets.length) throw invalid('nothing_to_change', 'Say what should change.');
      const before = await t.one(`select ${planColumns} from passport_plans where id = $1 for update`, [params.id]); if (!before) throw notFound('Plan');
      await audit(t, user.id, 'plan.update', 'passport_plan', params.id, { before, change: body });
      return t.one(`update passport_plans set ${sets.join(', ')} where id = $1 returning ${planColumns}`, values);
    }),
  });
  const partnerColumns = 'pp.gym_id "gymId", g.name "gymName", pp.status, pp.tier, pp.payout_kind "payoutKind", pp.payout_minor "payoutMinor", pp.revenue_share_bp "revenueShareBp", pp.currency, pp.daily_visit_limit "dailyVisitLimit"';
  api.get('/v1/admin/passport/partners', { summary: 'Partner gyms and their terms', tag: 'Admin', auth: 'admin', query: z.object(page), run: async ({ query }) => ({ partners: await db.many(`select ${partnerColumns} from passport_partners pp join gyms g on g.id = pp.gym_id order by g.name limit $1 offset $2`, [query.limit, query.offset]) }) });
  api.put('/v1/admin/passport/partners/:gymId', {
    summary: 'Set a gym’s Passport terms. A revenue share is in basis points: 2500 is 25%', tag: 'Admin', auth: 'admin', params: z.object({ gymId: uuid }),
    body: z.discriminatedUnion('payoutKind', [
      z.strictObject({ payoutKind: z.enum(['per_visit', 'monthly']), payoutMinor: minor, status: z.enum(['proposed', 'active', 'paused', 'ended']), tier: plan.tier, dailyVisitLimit: z.int().min(1).max(5000).nullable().default(null) }),
      z.strictObject({ payoutKind: z.literal('revenue_share'), revenueShareBp: z.int().min(0).max(10000), status: z.enum(['proposed', 'active', 'paused', 'ended']), tier: plan.tier, dailyVisitLimit: z.int().min(1).max(5000).nullable().default(null) }),
    ]),
    run: ({ params, body: b, user }) => db.tx(async t => {
      const gym = await t.one('select g.status, k.currency from gyms g join cities c on c.id = g.city_id join countries k on k.code = c.country_code where g.id = $1 for update of g', [params.gymId]); if (!gym) throw notFound('Gym');
      if (b.status === 'active' && gym.status !== 'verified') throw conflict('gym_not_verified', 'Approve the gym before it joins Gym Passport.');
      await t.run(`insert into passport_partners (gym_id, status, tier, payout_kind, payout_minor, revenue_share_bp, currency, daily_visit_limit, approved_by, approved_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        on conflict (gym_id) do update set status = $2, tier = $3, payout_kind = $4, payout_minor = $5, revenue_share_bp = $6, currency = $7, daily_visit_limit = $8, approved_by = $9, approved_at = $10`,
        [params.gymId, b.status, b.tier, b.payoutKind, b.payoutKind === 'revenue_share' ? null : b.payoutMinor, b.payoutKind === 'revenue_share' ? b.revenueShareBp : null, gym.currency, b.dailyVisitLimit, user.id, now()]);
      await audit(t, user.id, 'partner.set', 'gym', params.gymId, b);
      return t.one(`select ${partnerColumns} from passport_partners pp join gyms g on g.id = pp.gym_id where pp.gym_id = $1`, [params.gymId]);
    }),
  });

  api.post('/v1/admin/payouts', {
    summary: 'Group unpaid earnings into one draft payout per gym', tag: 'Admin', auth: 'admin', status: 201, body: z.strictObject({ from: day, to: day }).refine(b => b.from <= b.to, 'The start must be before the end.'),
    async run({ body, user }) {
      // A day must be over everywhere on Earth before it is settled, so no later visit is left behind.
      if (new Date(`${body.to}T00:00:00Z`).getTime() + 36 * 36e5 > ctx.now().getTime()) throw invalid('period_not_over', 'That period has not finished everywhere yet.');
      return db.tx(async t => {
        const due = await t.many('select gym_id, currency, array_agg(id) ids, sum(amount_minor)::bigint amount from (select * from gym_earnings where payout_id is null and earned_on between $1 and $2 for update) e group by gym_id, currency', [body.from, body.to]), payouts = [];
        for (const d of due) {
          if (await t.one('select 1 from gym_payouts where gym_id = $1 and period_start = $2 and period_end = $3 and currency = $4', [d.gym_id, body.from, body.to, d.currency])) throw conflict('payout_exists', 'A payout for these exact dates already exists. Use different dates for the remaining earnings.');
          const p = (await t.one('insert into gym_payouts (gym_id, period_start, period_end, amount_minor, currency) values ($1, $2, $3, $4, $5) returning id, gym_id "gymId", amount_minor "amountMinor", currency, status', [d.gym_id, body.from, body.to, d.amount, d.currency]))!;
          await t.run('update gym_earnings set payout_id = $1 where id = any($2::uuid[])', [p.id, d.ids]); payouts.push({ ...p, entries: d.ids.length });
        }
        await audit(t, user.id, 'payout.draft', 'payout', `${body.from}/${body.to}`, { count: payouts.length }); return { payouts };
      });
    },
  });
  api.get('/v1/admin/payouts', { summary: 'Payouts', tag: 'Admin', auth: 'admin', query: z.object({ status: z.enum(['draft', 'approved', 'paid']).optional(), ...page }), run: async ({ query }) => ({ payouts: await db.many('select p.id, p.gym_id "gymId", g.name "gymName", p.period_start "from", p.period_end "to", p.amount_minor "amountMinor", p.currency, p.status, p.reference, p.paid_at "paidAt" from gym_payouts p join gyms g on g.id = p.gym_id where $1::text is null or p.status = $1 order by p.created_at desc, p.id limit $2 offset $3', [query.status ?? null, query.limit, query.offset]) }) });
  api.post('/v1/admin/payouts/:id/status', {
    summary: 'Approve a draft, or record that it was paid. This does not send money', tag: 'Admin', auth: 'admin', params: idParam, body: z.discriminatedUnion('status', [z.strictObject({ status: z.literal('approved') }), z.strictObject({ status: z.literal('paid'), reference: text(100, 3) })]),
    run: ({ params, body, user }) => db.tx(async t => {
      const changed = await t.run('update gym_payouts set status = $2, reference = coalesce($3, reference), paid_at = $4 where id = $1 and status = $5', [params.id, body.status, body.status === 'paid' ? body.reference : null, body.status === 'paid' ? now() : null, body.status === 'paid' ? 'approved' : 'draft']);
      if (!changed) throw conflict('wrong_status', 'A payout goes from draft to approved to paid.');
      await audit(t, user.id, `payout.${body.status}`, 'payout', params.id, body);
    }),
  });

  api.get('/v1/admin/users', { summary: 'Find people', tag: 'Admin', auth: 'admin', query: z.object({ search: text(100).optional(), status: z.enum(['active', 'suspended', 'deleted']).optional(), ...page }), run: async ({ query }) => ({ users: await db.many(`select u.id, u.email, u.full_name "fullName", u.status, u.city_id "cityId", u.created_at "createdAt", u.last_seen_at "lastSeenAt", array(select role from user_roles r where r.user_id = u.id) roles from users u where ($1::text is null or strpos(lower(u.email || ' ' || u.full_name), lower($1)) > 0) and ($2::text is null or u.status = $2) order by u.created_at desc, u.id limit $3 offset $4`, [query.search ?? null, query.status ?? null, query.limit, query.offset]) }) });
  api.post('/v1/admin/users/:id/status', {
    summary: 'Suspend or restore an account', tag: 'Admin', auth: 'admin', params: idParam, body: z.strictObject({ status: z.enum(['active', 'suspended']), note: text(500, 3) }),
    run: ({ params, body, user }) => db.tx(async t => {
      if (params.id === user.id) throw conflict('own_account', 'You cannot change your own account here.');
      if (!await t.run(`update users set status = $2 where id = $1 and status <> 'deleted'`, [params.id, body.status])) throw notFound('User');
      if (body.status === 'suspended') await t.run('update refresh_tokens set revoked_at = $2 where user_id = $1 and revoked_at is null', [params.id, now()]);
      await audit(t, user.id, `user.${body.status}`, 'user', params.id, { note: body.note });
    }),
  });
  api.put('/v1/admin/users/:id/roles', {
    summary: 'Set platform roles', tag: 'Admin', auth: 'admin', params: idParam, body: z.strictObject({ roles: z.array(z.enum(['admin', 'trainer'])).max(2) }),
    run: ({ params, body, user }) => db.tx(async t => {
      if (params.id === user.id && !body.roles.includes('admin')) throw conflict('own_account', 'Another admin has to remove your admin role.');
      if (!await t.one('select 1 from users where id = $1 for update', [params.id])) throw notFound('User');
      const before = (await t.many('select role from user_roles where user_id = $1', [params.id])).map(r => r.role);
      await t.run('delete from user_roles where user_id = $1 and role <> all($2::text[])', [params.id, body.roles]);
      for (const role of body.roles) await t.run('insert into user_roles (user_id, role, granted_by) values ($1, $2, $3) on conflict do nothing', [params.id, role, user.id]);
      await audit(t, user.id, 'user.roles', 'user', params.id, { before, after: body.roles });
    }),
  });

  api.get('/v1/admin/flags', { summary: 'Activity waiting for review', tag: 'Admin', auth: 'admin', query: z.object({ status: z.enum(['open', 'cleared', 'confirmed']).default('open'), ...page }), run: async ({ query }) => ({ flags: await db.many('select f.id, f.user_id "userId", u.full_name "userName", f.reason, f.subject_type "subjectType", f.subject_id "subjectId", f.detail, f.status, f.created_at "createdAt" from activity_flags f join users u on u.id = f.user_id where f.status = $1 order by f.created_at, f.id limit $2 offset $3', [query.status, query.limit, query.offset]) }) });
  api.post('/v1/admin/flags/:id/decision', {
    summary: 'Clear or confirm a flag. Clearing a workout gives its points', tag: 'Admin', auth: 'admin', params: idParam, body: z.strictObject({ decision: z.enum(['clear', 'confirm']) }),
    run: ({ params, body, user }) => db.tx(async t => {
      const f = await t.one(`select * from activity_flags where id = $1 and status = 'open' for update`, [params.id]); if (!f) throw notFound('Open flag');
      await t.run('update activity_flags set status = $2, reviewed_by = $3, reviewed_at = $4 where id = $1', [f.id, body.decision === 'clear' ? 'cleared' : 'confirmed', user.id, now()]);
      await audit(t, user.id, `flag.${body.decision}`, f.subject_type, f.subject_id, { reason: f.reason, person: f.user_id });
      if (body.decision === 'confirm' || f.subject_type !== 'workout') return { points: 0 };
      const w = (await t.one('select id, user_id, started_at, finished_at, local_date from workouts where id = $1 for update', [f.subject_id]))! as any;
      return { points: (await settleWorkout(t, { ...w, started_at: new Date(w.started_at), finished_at: new Date(w.finished_at) }, ctx.now(), true)).points };
    }),
  });

  const keys = Object.keys(settingSchemas) as (keyof Settings)[];
  api.get('/v1/admin/settings', { summary: 'Rules that can change without a release', tag: 'Admin', auth: 'admin', async run() { const out: Record<string, unknown> = {}; for (const k of keys) out[k] = { value: await getSetting(db, k), default: defaultSettings[k] }; return out; } });
  api.put('/v1/admin/settings/:key', {
    summary: 'Replace one group of rules', tag: 'Admin', auth: 'admin', params: z.object({ key: z.enum(keys as [keyof Settings]) }), body: z.record(z.string(), z.unknown()),
    run: ({ params, body, user }) => db.tx(async t => {
      const checked = settingSchemas[params.key].safeParse(body); if (!checked.success) throw invalid('invalid_setting', 'Some values are missing or out of range.', checked.error.issues.map(i => ({ field: i.path.join('.'), problem: i.message })));
      const before = await getSetting(t, params.key); await t.run('insert into app_config (key, value, updated_by, updated_at) values ($1, $2::jsonb, $3, $4) on conflict (key) do update set value = $2::jsonb, updated_by = $3, updated_at = $4', [params.key, JSON.stringify(checked.data), user.id, now()]);
      await audit(t, user.id, 'settings.update', 'setting', params.key, { before, after: checked.data }); return checked.data;
    }),
  });
  api.get('/v1/admin/audit', { summary: 'Audit log', tag: 'Admin', auth: 'admin', query: z.object({ subjectId: text(80).optional(), ...page }), run: async ({ query }) => ({ entries: await db.many('select a.id, a.actor_id "actorId", u.full_name "actorName", a.action, a.subject_type "subjectType", a.subject_id "subjectId", a.detail, a.at from audit_logs a left join users u on u.id = a.actor_id where $1::text is null or a.subject_id = $1 order by a.at desc, a.id limit $2 offset $3', [query.subjectId ?? null, query.limit, query.offset]) }) });

  api.get('/v1/admin/analytics', {
    summary: 'Platform totals for the last 1 to 366 days', tag: 'Admin', auth: 'admin', query: z.object({ days: z.coerce.number().int().min(1).max(366).default(30) }),
    async run({ query }) {
      const since = [new Date(ctx.now().getTime() - query.days * 864e5).toISOString()], q = (sql: Sql, text: string, p: unknown[] = []) => sql.many(text, p);
      return {
        days: query.days,
        users: await db.one(`select count(*) total, count(*) filter (where created_at >= $1) "new", count(*) filter (where last_seen_at >= $1) active from users where status = 'active'`, since),
        gyms: await q(db, 'select status, count(*) n from gyms group by status order by status'),
        passport: await q(db, `select p.name plan, p.country_code "countryCode", count(*) active from subscriptions s join passport_plans p on p.id = s.plan_id where s.status = 'active' group by 1, 2 order by 3 desc`),
        // One row per currency. Adding rupees to dollars would mean nothing.
        revenue: await q(db, `select purpose, currency, sum(amount_minor)::bigint "amountMinor", count(*) payments from payments where status = 'succeeded' and settled_at >= $1 group by 1, 2`, since),
        owedToGyms: await q(db, `select e.currency, sum(e.amount_minor)::bigint "amountMinor" from gym_earnings e left join gym_payouts p on p.id = e.payout_id where p.status is distinct from 'paid' group by 1`),
        visits: (await db.one('select count(*) n from checkins where at >= $1', since))!.n,
        workouts: (await db.one(`select count(*) n from workouts where status = 'finished' and finished_at >= $1`, since))!.n,
        zonesHeld: (await db.one('select count(*) n from zone_ownership'))!.n,
        openFlags: (await db.one(`select count(*) n from activity_flags where status = 'open'`))!.n,
        busiestGyms: await q(db, 'select g.id, g.name, count(*) visits from checkins c join gyms g on g.id = c.gym_id where c.at >= $1 group by g.id order by visits desc, g.name limit 10', since),
      };
    },
  });
}
