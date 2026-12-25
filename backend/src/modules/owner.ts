import { z } from 'zod';
import type { Sql } from '../lib/db.ts';
import { audit } from '../lib/audit.ts';
import { conflict, forbidden, invalid, notFound } from '../lib/errors.ts';
import { day, idParam, text, uuid, type Ctx, type Router, type Viewer } from '../lib/http.ts';
import { addDays, localTime } from '../lib/time.ts';
import { findGyms } from '../domain/gyms.ts';
import { scanPassport } from '../domain/passport.ts';
import { requireCodes } from './account.ts';
import { contact, createGym, newGym, priceList } from './gyms.ts';

type Role = 'owner' | 'manager' | 'reception';
const RUN: Role[] = ['owner', 'manager'], DESK: Role[] = ['owner', 'manager', 'reception'];

export function ownerRoutes(api: Router, ctx: Ctx) {
  const { db } = ctx;
  /** A gym somebody does not work at looks the same as one that does not exist. */
  async function staff(user: Viewer, gymId: string, roles: Role[]) {
    const s = await db.one('select s.role, g.status, c.timezone, k.currency from gym_staff s join gyms g on g.id = s.gym_id join cities c on c.id = g.city_id join countries k on k.code = c.country_code where s.gym_id = $1 and s.user_id = $2', [gymId, user.id]);
    if (!s) throw notFound('Gym');
    if (!roles.includes(s.role)) throw forbidden('Your role at this gym does not allow this.');
    return s as { role: Role; status: string; timezone: string; currency: string };
  }
  const change = (user: Viewer, gymId: string, action: string, detail: object, work: (t: Sql) => Promise<unknown>) => db.tx(async t => { await work(t); await t.run('update gyms set updated_at = $2 where id = $1', [gymId, ctx.now().toISOString()]); await audit(t, user.id, action, 'gym', gymId, detail); });

  api.get('/v1/owner/gyms', {
    summary: 'Gyms you work at', tag: 'Owner', auth: 'user',
    async run({ user }) { const roles = await db.many('select gym_id, role from gym_staff where user_id = $1', [user.id]); return { gyms: (await findGyms(db, { staffUserId: user.id, anyStatus: true, limit: 100 }, ctx.now())).map(g => ({ ...g, role: roles.find(r => r.gym_id === g.id)?.role })) }; },
  });
  api.post('/v1/owner/gyms', {
    summary: 'Register your gym. It stays hidden until an admin approves it', tag: 'Owner', auth: 'user', status: 201, body: newGym,
    run: ({ body, user }) => db.tx(async t => { const gym = await createGym(ctx, t, body, user.id, 'owner'); await t.run(`insert into gym_staff (gym_id, user_id, role, added_by) values ($1, $2, 'owner', $2)`, [gym.id, user.id]); await audit(t, user.id, 'gym.register', 'gym', gym.id, { name: body.name }); return gym; }),
  });
  api.patch('/v1/owner/gyms/:id', {
    summary: 'Change the profile', tag: 'Owner', auth: 'user', params: idParam, body: z.strictObject({ ...contact, capacity: z.int().min(1).max(5000).nullable(), tier: z.enum(['budget', 'premium']), hasTrainers: z.boolean() }).partial(),
    async run({ params, body: b, user }) {
      await staff(user, params.id, RUN);
      await change(user, params.id, 'gym.update', b, t => applyProfile(t, params.id, b));
    },
  });
  api.put('/v1/owner/gyms/:id/hours', {
    summary: 'Set weekly hours. After midnight, add a row for the next day', tag: 'Owner', auth: 'user', params: idParam,
    body: z.strictObject({ hours: z.array(z.strictObject({ weekday: z.int().min(1).max(7), opensMin: z.int().min(0).max(1439), closesMin: z.int().min(1).max(1440), access: z.enum(['mixed', 'women', 'men']).default('mixed') }).refine(h => h.closesMin > h.opensMin, 'Closing must be after opening.')).max(60) }),
    async run({ params, body, user }) {
      await staff(user, params.id, RUN);
      const sorted = [...body.hours].sort((a, b) => a.weekday - b.weekday || a.opensMin - b.opensMin);
      if (sorted.some((h, i) => i && sorted[i - 1].weekday === h.weekday && sorted[i - 1].closesMin > h.opensMin)) throw invalid('hours_overlap', 'Two sessions overlap on the same day.');
      await change(user, params.id, 'gym.hours', { sessions: sorted.length }, async t => { await t.run('delete from gym_hours where gym_id = $1', [params.id]); for (const h of sorted) await t.run('insert into gym_hours (gym_id, weekday, opens_min, closes_min, access) values ($1, $2, $3, $4, $5)', [params.id, h.weekday, h.opensMin, h.closesMin, h.access]); });
    },
  });
  api.put('/v1/owner/gyms/:id/prices', {
    summary: 'Set day, week and month prices in the gym’s currency', tag: 'Owner', auth: 'user', params: idParam, body: priceList,
    async run({ params, body, user }) {
      const s = await staff(user, params.id, RUN);
      await change(user, params.id, 'gym.prices', { ...body, currency: s.currency }, async t => { await t.run('delete from gym_prices where gym_id = $1', [params.id]); for (const [kind, amount] of Object.entries(body)) if (amount !== undefined) await t.run('insert into gym_prices (gym_id, kind, amount_minor, currency) values ($1, $2, $3, $4)', [params.id, kind, amount, s.currency]); });
    },
  });
  for (const [path, table, types] of [['equipment', 'gym_equipment', 'equipment_types'], ['facilities', 'gym_facilities', 'facility_types']] as const) api.put(`/v1/owner/gyms/:id/${path}`, {
    summary: `Set the ${path} list`, tag: 'Owner', auth: 'user', params: idParam, body: z.strictObject({ codes: z.array(text(40)).max(60) }),
    async run({ params, body, user }) {
      await staff(user, params.id, RUN); const codes = [...new Set(body.codes)]; await requireCodes(db, types, codes);
      await change(user, params.id, `gym.${path}`, { codes }, async t => { await t.run(`delete from ${table} where gym_id = $1`, [params.id]); await t.run(`insert into ${table} (gym_id, code) select $1, unnest($2::text[])`, [params.id, codes]); });
    },
  });

  api.get('/v1/owner/gyms/:id/staff', { summary: 'People who work here', tag: 'Owner', auth: 'user', params: idParam, async run({ params, user }) { await staff(user, params.id, RUN); return { staff: await db.many('select s.user_id "userId", u.full_name "fullName", u.email, s.role from gym_staff s join users u on u.id = s.user_id where s.gym_id = $1 order by s.added_at', [params.id]) }; } });
  api.put('/v1/owner/gyms/:id/staff', {
    summary: 'Add somebody, or change their role', tag: 'Owner', auth: 'user', params: idParam, body: z.strictObject({ email: z.string().trim().toLowerCase().pipe(z.email()), role: z.enum(['owner', 'manager', 'reception']) }),
    async run({ params, body, user }) {
      await staff(user, params.id, ['owner']);
      const person = await db.one(`select id from users where email = $1 and status = 'active'`, [body.email]); if (!person) throw notFound('A FITVERSE account with that email');
      await change(user, params.id, 'gym.staff_set', { person: person.id, role: body.role }, async t => { await t.run('insert into gym_staff (gym_id, user_id, role, added_by) values ($1, $2, $3, $4) on conflict (gym_id, user_id) do update set role = $3', [params.id, person.id, body.role, user.id]); await needOwner(t, params.id); });
    },
  });
  api.del('/v1/owner/gyms/:id/staff/:userId', {
    summary: 'Remove somebody', tag: 'Owner', auth: 'user', params: z.object({ id: uuid, userId: uuid }),
    async run({ params, user }) { await staff(user, params.id, ['owner']); await change(user, params.id, 'gym.staff_remove', { person: params.userId }, async t => { if (!await t.run('delete from gym_staff where gym_id = $1 and user_id = $2', [params.id, params.userId])) throw notFound('Staff member'); await needOwner(t, params.id); }); },
  });
  const needOwner = async (t: Sql, gymId: string) => { if (!await t.one(`select 1 from gym_staff where gym_id = $1 and role = 'owner'`, [gymId])) throw conflict('last_owner', 'A gym needs at least one owner.'); };

  api.post('/v1/owner/gyms/:id/scan', {
    summary: 'Check in a member from their Passport code', tag: 'Owner', auth: 'user', params: idParam, body: z.strictObject({ code: z.string().min(10).max(600) }),
    async run({ params, body, user }) { await staff(user, params.id, DESK); return scanPassport(ctx, params.id, user.id, body.code); },
  });
  api.post('/v1/owner/gyms/:id/checkouts/:checkinId', {
    summary: 'Record that a member left', tag: 'Owner', auth: 'user', params: z.object({ id: uuid, checkinId: uuid }),
    async run({ params, user }) { await staff(user, params.id, DESK); if (!await db.run('update checkins set left_at = $3 where id = $1 and gym_id = $2 and left_at is null', [params.checkinId, params.id, ctx.now().toISOString()])) throw notFound('Open check-in'); },
  });
  api.post('/v1/owner/gyms/:id/occupancy', {
    summary: 'Report how many people are in the gym now', tag: 'Owner', auth: 'user', status: 201, params: idParam, body: z.strictObject({ people: z.int().min(0).max(5000) }),
    async run({ params, body, user }) { await staff(user, params.id, DESK); return db.one(`insert into occupancy_reports (gym_id, people, source, reported_by, at) values ($1, $2, 'staff', $3, $4) returning id, at`, [params.id, body.people, user.id, ctx.now().toISOString()]); },
  });
  api.get('/v1/owner/gyms/:id/visits', {
    summary: 'Passport visits on one day', tag: 'Owner', auth: 'user', params: idParam, query: z.object({ date: day.optional() }),
    async run({ params, query, user }) { const s = await staff(user, params.id, DESK), date = query.date ?? localTime(ctx.now(), s.timezone).date; return { date, visits: await db.many('select c.id, u.full_name "memberName", c.at, c.left_at "leftAt", c.method from checkins c join users u on u.id = c.user_id where c.gym_id = $1 and c.local_date = $2 order by c.at desc', [params.id, date]) }; },
  });
  api.get('/v1/owner/gyms/:id/earnings', {
    summary: 'Passport earnings, by day and by payout', tag: 'Owner', auth: 'user', params: idParam, query: z.object({ from: day.optional(), to: day.optional() }),
    async run({ params, query, user }) {
      const s = await staff(user, params.id, ['owner']), today = localTime(ctx.now(), s.timezone).date, from = query.from ?? addDays(today, -29), to = query.to ?? today;
      return {
        from, to, totals: await db.many('select currency, sum(amount_minor)::bigint "amountMinor", count(*) entries, coalesce(sum(amount_minor) filter (where payout_id is null), 0)::bigint "notYetInPayoutMinor" from gym_earnings where gym_id = $1 and earned_on between $2 and $3 group by currency', [params.id, from, to]),
        days: await db.many('select earned_on "date", currency, sum(amount_minor)::bigint "amountMinor", count(checkin_id) visits from gym_earnings where gym_id = $1 and earned_on between $2 and $3 group by 1, 2 order by 1', [params.id, from, to]),
        payouts: await db.many('select id, period_start "from", period_end "to", amount_minor "amountMinor", currency, status, reference, paid_at "paidAt" from gym_payouts where gym_id = $1 order by period_start desc limit 24', [params.id]),
      };
    },
  });
}

export async function applyProfile(t: Sql, gymId: string, b: { name?: string; address?: string; description?: string; phone?: string | null; website?: string | null; capacity?: number | null; tier?: string; hasTrainers?: boolean }) {
  const columns = { name: 'name', address: 'address', description: 'description', phone: 'phone', website: 'website', capacity: 'capacity', tier: 'tier', hasTrainers: 'has_trainers' } as const, sets: string[] = [], params: unknown[] = [gymId];
  for (const [key, column] of Object.entries(columns)) if (key in b) sets.push(`${column} = $${params.push((b as any)[key])}`);
  if (sets.length) await t.run(`update gyms set ${sets.join(', ')} where id = $1`, params);
}
