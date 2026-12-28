import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isUniqueViolation, type Sql } from '../lib/db.ts';
import { ApiError, conflict, invalid } from '../lib/errors.ts';
import { day, minor, page, text, type Ctx, type Router } from '../lib/http.ts';
import { checkPassword, hashPassword, hashToken, newToken } from '../lib/security.ts';
import { getSetting } from '../lib/settings.ts';
import { levelFor } from '../domain/points.ts';
import { localTime } from '../lib/time.ts';
import { consented } from './profile.ts';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const password = z.string().min(10).max(128);
const refreshBody = z.strictObject({ refreshToken: z.string().min(20).max(200) });
const REFRESH_DAYS = 30;
export const point = z.strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

export const defaultPreferences = { goal: null, level: null, heightCm: null, budgetMinor: null, maxDistanceM: 5000, preferredHour: 18, daysPerWeek: 3, vibe: 'any', tier: 'any', access: 'mixed', equipment: [] as string[], facilities: [] as string[], wantsTrainer: false, wantsMultiGym: false, home: null as { lat: number; lng: number } | null };
export async function getPreferences(sql: Sql, userId: string): Promise<typeof defaultPreferences & { access: 'mixed' | 'women' | 'men'; budgetMinor: number | null }> {
  const row = await sql.one(`select goal, level, height_cm "heightCm", budget_minor "budgetMinor", max_distance_m "maxDistanceM", preferred_hour "preferredHour", days_per_week "daysPerWeek", vibe, tier, access, equipment, facilities,
    wants_trainer "wantsTrainer", wants_multi_gym "wantsMultiGym", case when home is not null then jsonb_build_object('lat', ST_Y(home::geometry), 'lng', ST_X(home::geometry)) end home from user_preferences where user_id = $1`, [userId]);
  return (row ?? defaultPreferences) as any;
}

export function accountRoutes(api: Router, ctx: Ctx, app: FastifyInstance) {
  const { db } = ctx;
  async function session(sql: Sql, userId: string, family: string = randomUUID()) {
    const refreshToken = newToken(), expires = new Date(ctx.now().getTime() + REFRESH_DAYS * 864e5).toISOString();
    await sql.run('insert into refresh_tokens (user_id, family, token_hash, expires_at) values ($1, $2, $3, $4)', [userId, family, hashToken(refreshToken), expires]);
    return { accessToken: app.jwt.sign({ sub: userId }), accessTokenSeconds: 900, refreshToken };
  }

  api.post('/v1/auth/register', {
    summary: 'Create an account', tag: 'Auth', auth: 'public', signIn: true, status: 201,
    body: z.strictObject({ email, password, fullName: text(80), birthDate: day, cityId: text(40), gender: z.enum(['female', 'male', 'undisclosed']).optional(), locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/).default('en') }),
    async run({ body }) {
      const { minAge } = await getSetting(db, 'account');
      const born = new Date(`${body.birthDate}T00:00:00Z`), limit = ctx.now(); limit.setUTCFullYear(limit.getUTCFullYear() - minAge);
      if (born > limit) throw invalid('too_young', `You must be at least ${minAge} to use FITVERSE.`, { minAge });
      if (born.getUTCFullYear() < 1900) throw invalid('birth_date', 'Check the birth date.');
      const city = await db.one('select c.id, k.units from cities c join countries k on k.code = c.country_code where c.id = $1 and k.active', [body.cityId]);
      if (!city) throw invalid('unknown_city', 'FITVERSE is not available in that city yet.');
      const hash = await hashPassword(body.password);
      try {
        return await db.tx(async t => {
          const user = (await t.one('insert into users (email, password_hash, full_name, birth_date, gender, city_id, locale, units, created_at, last_seen_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) returning id', [body.email, hash, body.fullName, body.birthDate, body.gender ?? null, city.id, body.locale, city.units, ctx.now().toISOString()]))!;
          await t.run('insert into privacy_settings (user_id) values ($1)', [user.id]);
          await t.run('insert into point_balances (user_id) values ($1)', [user.id]);
          return { userId: user.id, ...await session(t, user.id) };
        });
      } catch (error) { if (isUniqueViolation(error)) throw conflict('email_taken', 'An account with this email already exists.'); throw error; }
    },
  });
  api.post('/v1/auth/login', {
    summary: 'Sign in', tag: 'Auth', auth: 'public', signIn: true, body: z.strictObject({ email, password: z.string().min(1).max(128) }),
    async run({ body }) {
      const user = await db.one('select id, password_hash, status from users where email = $1', [body.email]);
      if (!await checkPassword(body.password, user?.password_hash) || !user) throw new ApiError(401, 'wrong_credentials', 'Email or password is wrong.');
      if (user.status !== 'active') throw new ApiError(403, 'account_inactive', 'This account is not active.');
      await db.run('update users set last_seen_at = $2 where id = $1', [user.id, ctx.now().toISOString()]);
      return { userId: user.id, ...await session(db, user.id) };
    },
  });
  api.post('/v1/auth/refresh', {
    summary: 'Swap a refresh token for new tokens', tag: 'Auth', auth: 'public', signIn: true, body: refreshBody,
    async run({ body }) {
      // The result comes back as a value, because throwing inside the transaction would undo the revocation.
      const result = await db.tx(async t => {
        const token = await t.one('select r.id, r.user_id, r.family, r.used_at, r.revoked_at, r.expires_at, u.status from refresh_tokens r join users u on u.id = r.user_id where r.token_hash = $1 for update of r', [hashToken(body.refreshToken)]);
        const now = ctx.now().toISOString();
        if (!token || token.revoked_at || token.status !== 'active' || new Date(token.expires_at) <= ctx.now()) return null;
        if (token.used_at) { await t.run('update refresh_tokens set revoked_at = $2 where family = $1 and revoked_at is null', [token.family, now]); return null; }
        await t.run('update refresh_tokens set used_at = $2 where id = $1', [token.id, now]);
        await t.run('update users set last_seen_at = $2 where id = $1', [token.user_id, now]);
        return session(t, token.user_id, token.family);
      });
      if (!result) throw new ApiError(401, 'signed_out', 'Please sign in again.');
      return result;
    },
  });
  api.post('/v1/auth/logout', {
    summary: 'End this session', tag: 'Auth', auth: 'public', body: refreshBody,
    async run({ body }) { await db.run('update refresh_tokens set revoked_at = $2 where family = (select family from refresh_tokens where token_hash = $1) and revoked_at is null', [hashToken(body.refreshToken), ctx.now().toISOString()]); },
  });

  api.get('/v1/cities', {
    summary: 'Cities where FITVERSE is available', tag: 'Reference', auth: 'public',
    run: async () => ({ cities: await db.many(`select c.id, c.name, c.timezone, k.code "countryCode", k.name "countryName", k.currency, k.units, ST_Y(c.center::geometry) lat, ST_X(c.center::geometry) lng from cities c join countries k on k.code = c.country_code where k.active order by k.name, c.name`) }),
  });
  api.get('/v1/gym-options', {
    summary: 'Equipment and facilities a gym can list', tag: 'Reference', auth: 'public',
    run: async () => ({ equipment: await db.many('select code, name from equipment_types order by name'), facilities: await db.many('select code, name from facility_types order by name') }),
  });

  api.get('/v1/me', {
    summary: 'Your profile, preferences, privacy and totals', tag: 'Me', auth: 'user',
    async run({ user }) {
      const [profile, privacy, totals, streak, preferences, gyms] = [
        await db.one('select id, email, phone, full_name "fullName", birth_date "birthDate", gender, photo_url "photoUrl", city_id "cityId", locale, units, created_at "createdAt" from users where id = $1', [user.id]),
        await db.one('select profile_public "profilePublic", share_workouts "shareWorkouts", name_on_zones "nameOnZones" from privacy_settings where user_id = $1', [user.id]),
        await db.one('select points, charge, xp from point_balances where user_id = $1', [user.id]),
        await db.one('select current, longest, last_date "lastDate" from streaks where user_id = $1', [user.id]),
        await getPreferences(db, user.id),
        await db.many('select gym_id "gymId", role from gym_staff where user_id = $1', [user.id]),
      ];
      return { ...profile, roles: user.roles, gyms, privacy, preferences, points: { ...totals, level: levelFor(totals?.xp ?? 0) }, streak: streak ?? { current: 0, longest: 0, lastDate: null } };
    },
  });
  api.patch('/v1/me', {
    summary: 'Change your profile', tag: 'Me', auth: 'user',
    body: z.strictObject({ fullName: text(80), gender: z.enum(['female', 'male', 'undisclosed']), cityId: text(40), locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/), units: z.enum(['metric', 'imperial']), phone: z.string().regex(/^\+[1-9]\d{6,14}$/).nullable() }).partial(),
    async run({ body, user }) {
      if (body.cityId && !await db.one('select 1 from cities c join countries k on k.code = c.country_code where c.id = $1 and k.active', [body.cityId])) throw invalid('unknown_city', 'FITVERSE is not available in that city yet.');
      if (body.cityId && body.cityId !== user.cityId && await db.one('select 1 from crew_members where user_id = $1', [user.id])) throw conflict('leave_crew_first', 'Leave your crew before you change city.');
      try {
        await db.run('update users set full_name = coalesce($2, full_name), gender = coalesce($3, gender), city_id = coalesce($4, city_id), locale = coalesce($5, locale), units = coalesce($6, units), phone = case when $7::boolean then $8 else phone end where id = $1',
          [user.id, body.fullName ?? null, body.gender ?? null, body.cityId ?? null, body.locale ?? null, body.units ?? null, body.phone !== undefined, body.phone ?? null]);
      } catch (error) { if (isUniqueViolation(error)) throw conflict('phone_taken', 'That phone number is used by another account.'); throw error; }
    },
  });
  api.put('/v1/me/preferences', {
    summary: 'Set what you want from a gym', tag: 'Me', auth: 'user',
    body: z.strictObject({
      goal: z.enum(['weight_loss', 'muscle_building', 'strength', 'general_fitness', 'bodybuilding', 'athletic', 'health']).nullable().default(null), level: z.enum(['beginner', 'intermediate', 'advanced']).nullable().default(null),
      heightCm: z.number().min(90).max(250).nullable().default(null), budgetMinor: minor.nullable().default(null), maxDistanceM: z.int().min(500).max(50000).default(5000), preferredHour: z.int().min(0).max(23).default(18), daysPerWeek: z.int().min(1).max(7).default(3),
      vibe: z.enum(['quiet', 'energetic', 'any']).default('any'), tier: z.enum(['budget', 'premium', 'any']).default('any'), access: z.enum(['mixed', 'women', 'men']).default('mixed'), equipment: z.array(text(40)).max(30).default([]), facilities: z.array(text(40)).max(30).default([]),
      wantsTrainer: z.boolean().default(false), wantsMultiGym: z.boolean().default(false), home: point.nullable().default(null),
    }),
    async run({ body: b, user }) {
      if (b.heightCm != null && !await consented(db, user.id, 'body')) throw invalid('consent_required', 'Agree to store your body numbers first, or leave them out.', { kind: 'body' });
      await requireCodes(db, 'equipment_types', b.equipment); await requireCodes(db, 'facility_types', b.facilities);
      await db.run(`insert into user_preferences (user_id, goal, level, height_cm, budget_minor, max_distance_m, preferred_hour, days_per_week, vibe, tier, access, equipment, facilities, wants_trainer, wants_multi_gym, home, updated_at)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, case when $16::float8 is null then null else ST_SetSRID(ST_MakePoint($16::float8, $17::float8), 4326)::geography end, $18)
        on conflict (user_id) do update set goal = excluded.goal, level = excluded.level, height_cm = excluded.height_cm, budget_minor = excluded.budget_minor, max_distance_m = excluded.max_distance_m, preferred_hour = excluded.preferred_hour, days_per_week = excluded.days_per_week, vibe = excluded.vibe,
          tier = excluded.tier, access = excluded.access, equipment = excluded.equipment, facilities = excluded.facilities, wants_trainer = excluded.wants_trainer, wants_multi_gym = excluded.wants_multi_gym, home = excluded.home, updated_at = excluded.updated_at`,
        [user.id, b.goal, b.level, b.heightCm, b.budgetMinor, b.maxDistanceM, b.preferredHour, b.daysPerWeek, b.vibe, b.tier, b.access, b.equipment, b.facilities, b.wantsTrainer, b.wantsMultiGym, b.home?.lng ?? null, b.home?.lat ?? null, ctx.now().toISOString()]);
    },
  });
  api.put('/v1/me/privacy', {
    summary: 'Choose what other people can see', tag: 'Me', auth: 'user', body: z.strictObject({ profilePublic: z.boolean(), shareWorkouts: z.boolean(), nameOnZones: z.boolean() }),
    async run({ body: b, user }) { await db.run('insert into privacy_settings (user_id, profile_public, share_workouts, name_on_zones) values ($1, $2, $3, $4) on conflict (user_id) do update set profile_public = $2, share_workouts = $3, name_on_zones = $4', [user.id, b.profilePublic, b.shareWorkouts, b.nameOnZones]); },
  });
  api.get('/v1/me/points', {
    summary: 'Where your points came from', tag: 'Me', auth: 'user', query: z.object(page),
    async run({ user, query }) {
      const { dailyCap } = await getSetting(db, 'points');
      return { dailyCap, today: (await db.one('select coalesce(sum(points), 0)::int n from points_ledger where user_id = $1 and local_date = $2 and points > 0', [user.id, localTime(ctx.now(), user.tz).date]))!.n,
        entries: await db.many('select id, kind, points, charge, local_date "date", at from points_ledger where user_id = $1 order by at desc, id limit $2 offset $3', [user.id, query.limit, query.offset]) };
    },
  });
}

export async function requireCodes(sql: Sql, table: 'equipment_types' | 'facility_types', codes: string[]) {
  const known = (await sql.many(`select code from ${table} where code = any($1::text[])`, [codes])).map(r => r.code), unknown = codes.filter(c => !known.includes(c));
  if (unknown.length) throw invalid('unknown_code', `Not recognised: ${unknown.join(', ')}.`, { unknown });
}
