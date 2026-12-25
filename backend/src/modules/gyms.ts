import { z } from 'zod';
import { isUniqueViolation, type Sql } from '../lib/db.ts';
import { conflict, invalid, notFound } from '../lib/errors.ts';
import { flag, idParam, list, minor, currency, page, text, type Ctx, type Router } from '../lib/http.ts';
import { crowdNow, findGyms, history, similarGyms } from '../domain/gyms.ts';
import { matchGym } from '../domain/matching.ts';
import { getPreferences, point } from './account.ts';

export const contact = { name: text(100, 2), address: text(200, 4), description: z.string().trim().max(2000), phone: z.string().regex(/^\+[1-9]\d{6,14}$/).nullable(), website: z.url({ protocol: /^https$/ }).max(300).nullable() };
export const newGym = z.strictObject({ name: contact.name, address: contact.address, cityId: text(40), location: point, description: contact.description.default(''), phone: contact.phone.default(null), website: contact.website.default(null), notADuplicate: z.boolean().default(false) });

/** Every new gym starts pending, whoever adds it. */
export async function createGym(ctx: Ctx, t: Sql, g: z.output<typeof newGym>, userId: string, source: 'owner' | 'user_suggestion') {
  const near = await t.one('select ST_Distance(center, ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)::geography) <= radius_m ok from cities where id = $1', [g.cityId, g.location.lng, g.location.lat]);
  if (!near?.ok) throw invalid('outside_city', 'That location is not inside the chosen city.');
  const similar = await similarGyms(t, g.name, g.location.lat, g.location.lng);
  if (similar.length && !g.notADuplicate) throw conflict('possible_duplicate', 'A similar gym is already listed close by.', { gyms: similar });
  const slug = `${g.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'gym'}-${crypto.randomUUID().slice(0, 8)}`;
  return (await t.one('insert into gyms (slug, name, description, city_id, address, location, phone, website, source, created_by, created_at) values ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6::float8, $7::float8), 4326)::geography, $8, $9, $10, $11, $12) returning id, status',
    [slug, g.name, g.description, g.cityId, g.address, g.location.lng, g.location.lat, g.phone, g.website, source, userId, ctx.now().toISOString()]))! as { id: string; status: string };
}

export function gymRoutes(api: Router, ctx: Ctx) {
  const { db } = ctx;
  api.get('/v1/gyms', {
    summary: 'Search gyms', tag: 'Gyms', auth: 'user',
    query: z.object({
      lat: z.coerce.number().min(-90).max(90).optional(), lng: z.coerce.number().min(-180).max(180).optional(), radiusM: z.coerce.number().int().min(100).max(50000).default(10000), cityId: text(40).optional(), search: text(80).optional(),
      equipment: list.optional(), facilities: list.optional(), maxMonthlyMinor: z.coerce.number().int().min(0).optional(), currency: currency.optional(), access: z.enum(['mixed', 'women', 'men']).optional(), openNow: flag.optional(), passport: flag.optional(), trainers: flag.optional(),
      tier: z.enum(['budget', 'premium']).optional(), sort: z.enum(['distance', 'rating', 'price', 'name']).optional(), ...page,
    }).refine(q => (q.lat === undefined) === (q.lng === undefined), 'Send lat and lng together.'),
    async run({ query: { lat, lng, ...q }, user }) {
      const now = ctx.now(), from = lat !== undefined ? { lat, lng: lng! } : undefined;
      const gyms = await findGyms(db, { ...q, from, cityId: q.cityId ?? (from ? undefined : user.cityId ?? undefined) }, now), crowd = await crowdNow(db, gyms, now);
      return { gyms: gyms.map(g => ({ ...g, crowd: crowd.get(g.id) })) };
    },
  });
  api.get('/v1/gyms/recommended', {
    summary: 'Gyms ranked for you, with reasons', tag: 'Gyms', auth: 'user', query: z.object({ lat: z.coerce.number().min(-90).max(90).optional(), lng: z.coerce.number().min(-180).max(180).optional(), limit: z.coerce.number().int().min(1).max(30).default(10) }),
    async run({ query, user }) {
      const want = await getPreferences(db, user.id), now = ctx.now(), from = query.lat !== undefined && query.lng !== undefined ? { lat: query.lat, lng: query.lng } : want.home;
      if (!from) throw invalid('location_needed', 'Share your location or set a home area to get recommendations.');
      const gyms = await findGyms(db, { from, radiusM: want.maxDistanceM * 1.5, limit: 200 }, now), typical = await history(db, gyms.map(g => g.id), now, want.preferredHour), crowd = await crowdNow(db, gyms, now);
      const money = await db.one('select currency from countries where code = $1', [user.countryCode]);
      return { gyms: gyms.flatMap(g => { const match = matchGym(g, want, user.gender, money?.currency ?? null, typical.find(t => t.gym_id === g.id)?.people); return match ? [{ ...g, crowd: crowd.get(g.id), match }] : []; }).sort((a, b) => b.match.score - a.match.score || a.distanceM! - b.distanceM!).slice(0, query.limit) };
    },
  });
  api.get('/v1/gyms/favorites', { summary: 'Your saved gyms', tag: 'Gyms', auth: 'user', run: async ({ user }) => ({ gyms: await findGyms(db, { favoriteOf: user.id, limit: 100 }, ctx.now()) }) });
  api.get('/v1/gyms/:id', {
    summary: 'One gym in full', tag: 'Gyms', auth: 'user', params: idParam,
    async run({ params, user }) {
      const [gym] = await findGyms(db, { id: params.id }, ctx.now());
      if (!gym) throw notFound('Gym');
      const more = await db.one('select description, phone, website, socials from gyms where id = $1', [gym.id]);
      return { ...gym, ...more, crowd: (await crowdNow(db, [gym], ctx.now())).get(gym.id), saved: !!await db.one('select 1 from gym_favorites where gym_id = $1 and user_id = $2', [gym.id, user.id]) };
    },
  });
  const listed = async (id: string) => { if (!await db.one(`select 1 from gyms where id = $1 and status = 'verified'`, [id])) throw notFound('Gym'); };
  api.put('/v1/gyms/:id/favorite', { summary: 'Save a gym', tag: 'Gyms', auth: 'user', params: idParam, async run({ params, user }) { await listed(params.id); await db.run('insert into gym_favorites (user_id, gym_id) values ($1, $2) on conflict do nothing', [user.id, params.id]); } });
  api.del('/v1/gyms/:id/favorite', { summary: 'Remove a saved gym', tag: 'Gyms', auth: 'user', params: idParam, async run({ params, user }) { await db.run('delete from gym_favorites where user_id = $1 and gym_id = $2', [user.id, params.id]); } });
  api.post('/v1/gyms', { summary: 'Suggest a gym that is not listed', tag: 'Gyms', auth: 'user', status: 201, body: newGym, run: ({ body, user }) => db.tx(t => createGym(ctx, t, body, user.id, 'user_suggestion')) });
  api.post('/v1/gyms/:id/changes', {
    summary: 'Suggest a correction', tag: 'Gyms', auth: 'user', status: 201, params: idParam, body: z.strictObject(contact).partial().refine(b => Object.keys(b).length, 'Say what should change.'),
    async run({ params, body, user }) { await listed(params.id); return db.one('insert into gym_change_requests (gym_id, user_id, changes) values ($1, $2, $3::jsonb) returning id, status', [params.id, user.id, JSON.stringify(body)]); },
  });
  api.post('/v1/gyms/:id/claim', {
    summary: 'Ask to manage a gym you own', tag: 'Gyms', auth: 'user', status: 201, params: idParam, body: z.strictObject({ evidence: text(2000, 10) }),
    async run({ params, body, user }) {
      if (!await db.one(`select 1 from gyms where id = $1 and status in ('pending', 'verified')`, [params.id])) throw notFound('Gym');
      try { return await db.one('insert into gym_claims (gym_id, user_id, evidence) values ($1, $2, $3) returning id, status', [params.id, user.id, body.evidence]); }
      catch (error) { if (isUniqueViolation(error)) throw conflict('claim_pending', 'You already have a claim waiting for this gym.'); throw error; }
    },
  });
  api.get('/v1/gyms/:id/reviews', {
    summary: 'Reviews of a gym', tag: 'Gyms', auth: 'user', params: idParam, query: z.object(page),
    async run({ params, query }) {
      await listed(params.id);
      // A private profile shows no name.
      return { reviews: await db.many(`select r.id, r.stars, r.body, r.verified_visit "verifiedVisit", r.created_at "createdAt", case when p.profile_public then u.full_name end author from gym_reviews r join users u on u.id = r.user_id left join privacy_settings p on p.user_id = u.id
        where r.gym_id = $1 and r.status = 'visible' order by r.verified_visit desc, r.created_at desc limit $2 offset $3`, [params.id, query.limit, query.offset]) };
    },
  });
  api.post('/v1/gyms/:id/reviews', {
    summary: 'Write or replace your review', tag: 'Gyms', auth: 'user', status: 201, params: idParam, body: z.strictObject({ stars: z.int().min(1).max(5), body: z.string().trim().max(1000).default('') }),
    async run({ params, body, user }) {
      await listed(params.id);
      if (await db.one('select 1 from gym_staff where gym_id = $1 and user_id = $2', [params.id, user.id])) throw conflict('own_gym', 'You cannot review a gym you work at.');
      return db.tx(async t => {
        const visited = !!await t.one('select 1 from checkins where gym_id = $1 and user_id = $2 limit 1', [params.id, user.id]);
        const review = await t.one('insert into gym_reviews (gym_id, user_id, stars, body, verified_visit, created_at) values ($1, $2, $3, $4, $5, $6) on conflict (gym_id, user_id) do update set stars = $3, body = $4, verified_visit = $5 returning id, verified_visit "verifiedVisit"', [params.id, user.id, body.stars, body.body, visited, ctx.now().toISOString()]);
        await refreshRating(t, params.id);
        return review;
      });
    },
  });
}
export const refreshRating = (t: Sql, gymId: string) => t.run(`update gyms set rating_avg = coalesce(r.a, 0), rating_count = r.n from (select round(avg(stars), 2) a, count(*)::int n from gym_reviews where gym_id = $1 and status = 'visible') r where id = $1`, [gymId]);
export const priceList = z.strictObject({ day: minor.optional(), week: minor.optional(), month: minor.optional() });
