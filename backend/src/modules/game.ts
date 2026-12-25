import { z } from 'zod';
import { isUniqueViolation } from '../lib/db.ts';
import { conflict, invalid, notFound } from '../lib/errors.ts';
import { idParam, page, text, type Ctx, type Router } from '../lib/http.ts';
import { getSetting } from '../lib/settings.ts';
import { addDays, localTime } from '../lib/time.ts';
import { HEX_M, loadCity, moveOnZone, sideOf, zoneEdge } from '../domain/territory.ts';

export function gameRoutes(api: Router, ctx: Ctx) {
  const { db } = ctx;
  api.get('/v1/zones', {
    summary: 'Zones that are held. Every other hexagon is free', tag: 'Game', auth: 'user',
    query: z.object({ cityId: text(40), west: z.coerce.number().min(-180).max(180), south: z.coerce.number().min(-90).max(90), east: z.coerce.number().min(-180).max(180), north: z.coerce.number().min(-90).max(90) }).refine(b => b.west < b.east && b.south < b.north && b.east - b.west <= 1.5 && b.north - b.south <= 1.5, 'Ask for a smaller area.'),
    async run({ query: b, user }) {
      const city = await loadCity(db, b.cityId); if (!city) throw notFound('City');
      const side = await sideOf(db, user.id), rules = await getSetting(db, 'territory'), now = ctx.now();
      const held = await db.many(`select z.id, z.q, z.r, o.side_id, o.side_kind, o.strength, o.protected_until > $6::timestamptz protected, coalesce(c.name, case when p.name_on_zones then u.full_name end) name from zone_ownership o join zones z on z.id = o.zone_id
        left join crews c on o.side_kind = 'crew' and c.id = o.side_id left join users u on o.side_kind = 'user' and u.id = o.side_id left join privacy_settings p on p.user_id = u.id
        where z.city_id = $1 and z.center && ST_MakeEnvelope($2::float8, $3::float8, $4::float8, $5::float8, 4326)::geography limit 5000`, [city.id, b.west, b.south, b.east, b.north, now.toISOString()]);
      const used = (await db.one('select count(*) n from zone_events where user_id = $1 and local_date = $2', [user.id, localTime(now, user.tz).date]))!.n;
      return {
        grid: { cityId: city.id, originLng: city.lng, originLat: city.lat, hexM: HEX_M, radiusM: city.radiusM }, movesLeft: Math.max(0, rules.movesPerDay - used), charge: (await db.one('select charge from point_balances where user_id = $1', [user.id]))?.charge ?? 0,
        costs: { claim: rules.claimCost, attack: rules.attackCost, reinforce: rules.reinforceCost },
        // No dates and no member names inside a crew: a zone must not show where a person was, or when.
        zones: held.map(z => ({ id: z.id, edge: zoneEdge(city, z.q, z.r), strength: z.strength, protected: z.protected, mine: z.side_id === side.id, holder: { kind: z.side_kind, name: z.name ?? (z.side_id === side.id ? user.fullName : null) } })),
      };
    },
  });
  api.post('/v1/zones/:id/act', { summary: 'Claim, attack or reinforce a zone', tag: 'Game', auth: 'user', params: z.object({ id: text(60) }), body: z.strictObject({ move: z.enum(['claim', 'attack', 'reinforce']) }), run: ({ params, body, user }) => moveOnZone(ctx, user, params.id, body.move) });

  api.get('/v1/crews', {
    summary: 'Crews in your city', tag: 'Game', auth: 'user', query: z.object(page),
    run: async ({ user, query }) => ({ crews: await db.many('select c.id, c.name, (select count(*) from crew_members m where m.crew_id = c.id) members, (select count(*) from zone_ownership o where o.side_id = c.id) zones, exists (select 1 from crew_members m where m.crew_id = c.id and m.user_id = $2) mine from crews c where c.city_id = $1 order by zones desc, c.name limit $3 offset $4', [user.cityId, user.id, query.limit, query.offset]) }),
  });
  const joinAs = async (crewId: string, userId: string, role: 'captain' | 'member', t: import('../lib/db.ts').Sql) => {
    await t.run('insert into crew_members (user_id, crew_id, role, joined_at) values ($1, $2, $3, $4)', [userId, crewId, role, ctx.now().toISOString()]);
    await t.run(`update zone_ownership set side_id = $2, side_kind = 'crew' where side_id = $1`, [userId, crewId]); // solo zones come along
  };
  const once = async <T>(work: () => Promise<T>) => { try { return await work(); } catch (error: any) { if (isUniqueViolation(error)) throw String(error.constraint ?? error.message).includes('crews_name') ? conflict('name_taken', 'A crew already has that name.') : conflict('already_in_crew', 'Leave your current crew first.'); throw error; } };
  api.post('/v1/crews', {
    summary: 'Start a crew', tag: 'Game', auth: 'user', status: 201, body: z.strictObject({ name: text(40, 3) }),
    run: ({ body, user }) => { if (!user.cityId) throw invalid('city_needed', 'Set your city first.'); return once(() => db.tx(async t => { const c = (await t.one('insert into crews (name, city_id, created_by) values ($1, $2, $3) returning id, name', [body.name, user.cityId, user.id]))!; await joinAs(c.id, user.id, 'captain', t); return c; })); },
  });
  api.post('/v1/crews/:id/join', {
    summary: 'Join a crew in your city', tag: 'Game', auth: 'user', params: idParam,
    run: ({ params, user }) => once(() => db.tx(async t => {
      const c = await t.one('select city_id from crews where id = $1 for update', [params.id]); if (!c) throw notFound('Crew');
      if (c.city_id !== user.cityId) throw invalid('other_city', 'That crew plays in another city.');
      if ((await t.one('select count(*) n from crew_members where crew_id = $1', [params.id]))!.n >= (await getSetting(t, 'territory')).maxCrewSize) throw conflict('crew_full', 'That crew is full.');
      await joinAs(params.id, user.id, 'member', t);
    })),
  });
  api.post('/v1/crews/leave', {
    summary: 'Leave your crew. Its zones stay with it', tag: 'Game', auth: 'user',
    run: ({ user }) => db.tx(async t => {
      const m = await t.one('select crew_id, role from crew_members where user_id = $1', [user.id]); if (!m) throw notFound('Crew membership');
      await t.one('select 1 from crews where id = $1 for update', [m.crew_id]);
      await t.run('delete from crew_members where user_id = $1', [user.id]);
      const next = await t.one('select user_id from crew_members where crew_id = $1 order by joined_at, user_id limit 1', [m.crew_id]);
      if (!next) { await t.run('delete from zone_ownership where side_id = $1', [m.crew_id]); await t.run('delete from crews where id = $1', [m.crew_id]); }
      else if (m.role === 'captain') await t.run(`update crew_members set role = 'captain' where user_id = $1`, [next.user_id]);
    }),
  });

  api.get('/v1/leaderboards', {
    summary: 'Points rankings', tag: 'Game', auth: 'user', query: z.object({ scope: z.enum(['city', 'country', 'crew', 'friends']).default('city'), period: z.enum(['week', 'month', 'all']).default('week'), limit: page.limit }),
    async run({ query, user }) {
      const today = localTime(ctx.now(), user.tz), since = query.period === 'all' ? '1970-01-01' : query.period === 'month' ? `${today.date.slice(0, 7)}-01` : addDays(today.date, 1 - today.weekday);
      const who = { city: 'u.city_id = $4', country: 'c.country_code = $5', crew: 'u.id in (select m.user_id from crew_members m where m.crew_id = (select crew_id from crew_members where user_id = $1))', friends: `(u.id = $1 or u.id in (select case when f.user_a = $1 then f.user_b else f.user_a end from friendships f where $1 in (f.user_a, f.user_b) and f.status = 'accepted'))` }[query.scope];
      const rows = await db.many(`with ranked as (select u.id, sum(l.points)::int points, rank() over (order by sum(l.points) desc) place from points_ledger l join users u on u.id = l.user_id left join cities c on c.id = u.city_id
          where l.points > 0 and l.local_date >= $2::date and u.status = 'active' and $4::text is not distinct from $4::text and $5::text is not distinct from $5::text and ${who} group by u.id)
        select r.place, r.points, r.id = $1 "you", case when r.id = $1 or p.profile_public or exists (select 1 from friendships f where f.status = 'accepted' and f.user_a = least(r.id, $1) and f.user_b = greatest(r.id, $1)) then u.full_name end "name"
        from ranked r join users u on u.id = r.id left join privacy_settings p on p.user_id = r.id where r.place <= $3 or r.id = $1 order by r.place, r.id limit $3 + 1`, [user.id, since, query.limit, user.cityId, user.countryCode]);
      return { since: query.period === 'all' ? null : since, rows };
    },
  });
}
