import type { Ctx, Viewer } from '../lib/http.ts';
import type { Sql } from '../lib/db.ts';
import { conflict, forbidden, invalid } from '../lib/errors.ts';
import { getSetting } from '../lib/settings.ts';
import { localTime } from '../lib/time.ts';
import { spendCharge } from './points.ts';

/** Centre to corner, in metres. Changing this would move every zone, so it is fixed. */
export const HEX_M = 470;
export interface City { id: string; lng: number; lat: number; radiusM: number }
const M = 111320, S3 = Math.sqrt(3);
const toMetres = (c: City, lng: number, lat: number) => [(lng - c.lng) * M * Math.cos(c.lat * Math.PI / 180), (lat - c.lat) * M];
const toLngLat = (c: City, x: number, y: number): [number, number] => [+(c.lng + x / (M * Math.cos(c.lat * Math.PI / 180))).toFixed(6), +(c.lat + y / M).toFixed(6)];
const centreM = (q: number, r: number) => [HEX_M * S3 * (q + r / 2), HEX_M * 1.5 * r];

export const zoneId = (city: string, q: number, r: number) => `${city}:${q}:${r}`;
export function parseZone(id: string) { const m = /^([a-z0-9-]+):(-?\d{1,4}):(-?\d{1,4})$/.exec(id); return m ? { city: m[1], q: +m[2] || 0, r: +m[3] || 0 } : null; }
export function hexAt(c: City, lng: number, lat: number) {
  const [x, y] = toMetres(c, lng, lat), fr = y / (1.5 * HEX_M), fq = x / (S3 * HEX_M) - fr / 2, fs = -fq - fr;
  let q = Math.round(fq), r = Math.round(fr); const s = Math.round(fs), dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  return { q: q || 0, r: r || 0 };
}
export const zoneCentre = (c: City, q: number, r: number) => { const [x, y] = centreM(q, r); return toLngLat(c, x, y); };
export const zoneEdge = (c: City, q: number, r: number) => { const [x, y] = centreM(q, r); return Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 180 * (60 * i - 30); return toLngLat(c, x + HEX_M * Math.cos(a), y + HEX_M * Math.sin(a)); }); };
export const neighbours = (q: number, r: number) => [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]].map(([a, b]) => ({ q: q + a, r: r + b }));
const inCity = (c: City, q: number, r: number) => Math.hypot(...centreM(q, r)) <= c.radiusM;

export const loadCity = (sql: Sql, id: string) => sql.one<City>('select id, ST_X(center::geometry) lng, ST_Y(center::geometry) lat, radius_m "radiusM" from cities where id = $1', [id]);
export const sideOf = async (sql: Sql, userId: string): Promise<{ id: string; kind: 'crew' | 'user' }> => {
  const crew = await sql.one('select crew_id from crew_members where user_id = $1', [userId]);
  return crew ? { id: crew.crew_id, kind: 'crew' } : { id: userId, kind: 'user' };
};
export type Move = 'claim' | 'attack' | 'reinforce';

export async function moveOnZone(ctx: Ctx, viewer: Viewer, id: string, move: Move) {
  const hex = parseZone(id), now = ctx.now(), date = localTime(now, viewer.tz).date;
  const city = hex && await loadCity(ctx.db, hex.city);
  if (!hex || !city || !inCity(city, hex.q, hex.r)) throw invalid('no_such_zone', 'That zone is not on the map.');
  if (viewer.cityId !== city.id) throw forbidden('You can only play in your own city.');
  const zone = zoneId(city.id, hex.q, hex.r);
  return ctx.db.tx(async t => {
    const rules = await getSetting(t, 'territory');
    const balance = await t.one('select charge from point_balances where user_id = $1 for update', [viewer.id]);
    const [lng, lat] = zoneCentre(city, hex.q, hex.r);
    await t.run('insert into zones (id, city_id, q, r, center) values ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5::float8, $6::float8), 4326)::geography) on conflict do nothing', [zone, city.id, hex.q, hex.r, lng, lat]);
    await t.one('select 1 from zones where id = $1 for update', [zone]);
    const side = await sideOf(t, viewer.id), held = await t.one('select side_id, strength, protected_until from zone_ownership where zone_id = $1', [zone]);
    const possible: Move = !held ? 'claim' : held.side_id === side.id ? 'reinforce' : 'attack';
    if (possible !== move) throw conflict('zone_changed', 'This zone has changed. Look again before you move.', { possible });
    if (move === 'reinforce' && held!.strength >= 5) throw conflict('zone_full', 'This zone is already at full strength.');
    if (move === 'attack' && new Date(held!.protected_until) > now) throw conflict('zone_protected', 'This zone changed hands recently and cannot be attacked yet.');

    const today = (await t.one('select count(*) n, count(*) filter (where zone_id = $3) here from zone_events where user_id = $1 and local_date = $2', [viewer.id, date, zone]))!;
    if (today.n >= rules.movesPerDay) throw conflict('no_moves_left', 'You have used all of today’s moves.');
    if (today.here >= rules.movesPerZonePerDay) throw conflict('zone_cooldown', 'You have done enough here today. Try another zone.');
    const cost = { claim: rules.claimCost, attack: rules.attackCost, reinforce: rules.reinforceCost }[move];
    if ((balance?.charge ?? 0) < cost) throw conflict('not_enough_charge', 'Finish a workout to earn more charge.', { cost, charge: balance?.charge ?? 0 });

    if (move !== 'reinforce') {
      const around = neighbours(hex.q, hex.r).map(n => zoneId(city.id, n.q, n.r));
      const reach = (await t.one('select count(*) filter (where o.zone_id = any($2::text[])) near, count(*) all_held from zone_ownership o join zones z on z.id = o.zone_id where o.side_id = $1 and z.city_id = $3', [side.id, around, city.id]))!;
      const allowed = reach.near > 0 || (move === 'claim' && reach.all_held === 0) || await visitedRecently(t, viewer.id, city, hex, now, rules.visitDays);
      if (!allowed) throw conflict('out_of_reach', 'Move next to a zone your side holds, or one with a gym you visited recently.');
    }
    const until = new Date(now.getTime() + rules.protectHours * 36e5).toISOString();
    let strength = 1, action: Move | 'capture' = move;
    if (move === 'reinforce') { strength = held!.strength + 1; await t.run('update zone_ownership set strength = $2 where zone_id = $1', [zone, strength]); }
    else if (move === 'attack' && held!.strength > 1) { strength = held!.strength - 1; await t.run('update zone_ownership set strength = $2 where zone_id = $1', [zone, strength]); }
    else {
      if (move === 'attack') action = 'capture';
      await t.run(`insert into zone_ownership (zone_id, side_id, side_kind, captured_by, strength, captured_at, protected_until) values ($1, $2, $3, $4, 1, $5, $6)
        on conflict (zone_id) do update set side_id = excluded.side_id, side_kind = excluded.side_kind, captured_by = excluded.captured_by, strength = 1, captured_at = excluded.captured_at, protected_until = excluded.protected_until`, [zone, side.id, side.kind, viewer.id, now.toISOString(), until]);
    }
    const event = (await t.one('insert into zone_events (zone_id, user_id, side_id, action, charge, strength_after, local_date, at) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id', [zone, viewer.id, side.id, action, cost, strength, date, now.toISOString()]))!;
    await spendCharge(t, viewer.id, event.id, cost, date, now);
    return { zoneId: zone, result: action, strength, mine: move !== 'attack' || action === 'capture', chargeLeft: balance!.charge - cost, movesLeft: rules.movesPerDay - today.n - 1 };
  });
}
async function visitedRecently(t: Sql, userId: string, city: City, hex: { q: number; r: number }, now: Date, days: number) {
  const gyms = await t.many('select distinct ST_X(g.location::geometry) lng, ST_Y(g.location::geometry) lat from checkins c join gyms g on g.id = c.gym_id where c.user_id = $1 and g.city_id = $2 and c.at > $3::timestamptz - make_interval(days => $4::int)', [userId, city.id, now.toISOString(), days]);
  return gyms.some(g => { const h = hexAt(city, g.lng, g.lat); return h.q === hex.q && h.r === hex.r; });
}
