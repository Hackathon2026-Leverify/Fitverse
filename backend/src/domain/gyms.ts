import type { Sql } from '../lib/db.ts';
import { localTime } from '../lib/time.ts';

export type Access = 'mixed' | 'women' | 'men';
export interface Session { weekday: number; opensMin: number; closesMin: number; access: Access }
export interface GymCard {
  id: string; slug: string; name: string; address: string; cityId: string; timezone: string; lat: number; lng: number; distanceM: number | null; tier: string; hasTrainers: boolean; capacity: number | null;
  rating: number; ratingCount: number; prices: Record<string, { amountMinor: number; currency: string }>; equipment: string[]; facilities: string[]; hours: Session[];
  passport: { tier: number } | null; openNow: boolean; isSample: boolean; status: string;
}
export interface GymFilter {
  id?: string; ids?: string[]; from?: { lat: number; lng: number }; radiusM?: number; cityId?: string; search?: string; equipment?: string[]; facilities?: string[]; maxMonthlyMinor?: number; currency?: string;
  access?: Access; openNow?: boolean; passport?: boolean; tier?: string; trainers?: boolean; anyStatus?: boolean; status?: string; staffUserId?: string; favoriteOf?: string;
  sort?: 'distance' | 'rating' | 'price' | 'name'; limit?: number; offset?: number;
}

export async function findGyms(sql: Sql, f: GymFilter, now: Date): Promise<GymCard[]> {
  const params: unknown[] = [], p = (v: unknown) => `$${params.push(v)}`;
  const at = `${p(now.toISOString())}::timestamptz at time zone c.timezone`;
  const point = f.from ? `ST_SetSRID(ST_MakePoint(${p(f.from.lng)}::float8, ${p(f.from.lat)}::float8), 4326)::geography` : null;
  const where = [f.status ? `g.status = ${p(f.status)}` : f.anyStatus ? 'true' : `g.status = 'verified'`];
  if (f.id) where.push(`g.id = ${p(f.id)}`);
  if (f.ids) where.push(`g.id = any(${p(f.ids)}::uuid[])`);
  if (point && f.radiusM) where.push(`ST_DWithin(g.location, ${point}, ${p(f.radiusM)}::float8)`);
  if (f.cityId) where.push(`g.city_id = ${p(f.cityId)}`);
  if (f.search) { const s = p(f.search); where.push(`(g.name ilike '%' || replace(replace(replace(${s}::text, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%' or similarity(g.name, ${s}::text) > 0.3)`); }
  if (f.equipment?.length) { const e = p(f.equipment); where.push(`(select count(*) from gym_equipment x where x.gym_id = g.id and x.code = any(${e}::text[])) = cardinality(${e}::text[])`); }
  if (f.facilities?.length) { const e = p(f.facilities); where.push(`(select count(*) from gym_facilities x where x.gym_id = g.id and x.code = any(${e}::text[])) = cardinality(${e}::text[])`); }
  if (f.maxMonthlyMinor !== undefined) where.push(`exists (select 1 from gym_prices x where x.gym_id = g.id and x.kind = 'month' and x.amount_minor <= ${p(f.maxMonthlyMinor)}::bigint and x.currency = coalesce(${p(f.currency ?? null)}, k.currency))`);
  if (f.access) where.push(`exists (select 1 from gym_hours x where x.gym_id = g.id and x.access = ${p(f.access)})`);
  if (f.tier) where.push(`g.tier = ${p(f.tier)}`);
  if (f.trainers) where.push('g.has_trainers');
  if (f.passport) where.push(`pp.status = 'active'`);
  if (f.staffUserId) where.push(`exists (select 1 from gym_staff x where x.gym_id = g.id and x.user_id = ${p(f.staffUserId)})`);
  if (f.favoriteOf) where.push(`exists (select 1 from gym_favorites x where x.gym_id = g.id and x.user_id = ${p(f.favoriteOf)})`);
  const open = `exists (select 1 from gym_hours x where x.gym_id = g.id and x.weekday = extract(isodow from ${at}) and extract(hour from ${at}) * 60 + extract(minute from ${at}) >= x.opens_min and extract(hour from ${at}) * 60 + extract(minute from ${at}) < x.closes_min)`;
  if (f.openNow) where.push(open);
  const order = { distance: point ? '"distanceM"' : 'g.name', rating: 'g.rating_avg desc, g.rating_count desc', price: `(select amount_minor from gym_prices x where x.gym_id = g.id and x.kind = 'month') nulls last`, name: 'g.name' }[f.sort ?? (point ? 'distance' : 'name')];
  return sql.many<GymCard>(`select g.id, g.slug, g.name, g.address, g.city_id "cityId", c.timezone, ST_Y(g.location::geometry) lat, ST_X(g.location::geometry) lng,
      ${point ? `round(ST_Distance(g.location, ${point}))::int` : 'null::int'} "distanceM", g.tier, g.has_trainers "hasTrainers", g.capacity, g.rating_avg rating, g.rating_count "ratingCount",
      coalesce((select jsonb_object_agg(x.kind, jsonb_build_object('amountMinor', x.amount_minor, 'currency', x.currency)) from gym_prices x where x.gym_id = g.id), '{}') prices,
      array(select x.code from gym_equipment x where x.gym_id = g.id order by 1) equipment, array(select x.code from gym_facilities x where x.gym_id = g.id order by 1) facilities,
      coalesce((select jsonb_agg(jsonb_build_object('weekday', x.weekday, 'opensMin', x.opens_min, 'closesMin', x.closes_min, 'access', x.access) order by x.weekday, x.opens_min) from gym_hours x where x.gym_id = g.id), '[]') hours,
      case when pp.status = 'active' then jsonb_build_object('tier', pp.tier) end passport, ${open} "openNow", g.is_sample "isSample", g.status
    from gyms g join cities c on c.id = g.city_id join countries k on k.code = c.country_code left join passport_partners pp on pp.gym_id = g.id
    where ${where.join(' and ')} order by ${order}, g.id limit ${p(f.limit ?? 20)}::int offset ${p(f.offset ?? 0)}::int`, params);
}

export interface Crowd { label: 'live' | 'estimated' | 'historical' | 'unavailable'; people: number | null; percent: number | null; asOf: string | null; note: string }
const LIVE_MINUTES = 20, STAY_MINUTES = 75, MIN_CHECKINS = 5, MIN_DAYS = 3, HISTORY_DAYS = 56;
const percent = (people: number, capacity: number | null) => capacity ? Math.min(100, Math.round(people / capacity * 100)) : null;

/** The best honest answer for each gym. Never fills a gap with a guess. */
export async function crowdNow(sql: Sql, gyms: Pick<GymCard, 'id' | 'capacity' | 'openNow' | 'timezone'>[], now: Date): Promise<Map<string, Crowd>> {
  const ids = gyms.map(g => g.id), ago = (min: number) => new Date(now.getTime() - min * 6e4).toISOString();
  const [live, visits, past] = [
    await sql.many(`select distinct on (gym_id) gym_id, people, at from occupancy_reports where gym_id = any($1::uuid[]) and at between $2 and $3 order by gym_id, at desc`, [ids, ago(LIVE_MINUTES), now.toISOString()]),
    await sql.many(`select gym_id, count(*) n from checkins where gym_id = any($1::uuid[]) and at between $2 and $3 and left_at is null group by gym_id`, [ids, ago(STAY_MINUTES), now.toISOString()]),
    await history(sql, ids, now, null),
  ];
  return new Map(gyms.map((g): [string, Crowd] => {
    if (!g.openNow) return [g.id, { label: 'unavailable', people: null, percent: null, asOf: null, note: 'Closed now.' }];
    const l = live.find(r => r.gym_id === g.id);
    if (l) return [g.id, { label: 'live', people: l.people, percent: percent(l.people, g.capacity), asOf: new Date(l.at).toISOString(), note: 'Counted at the gym in the last 20 minutes.' }];
    const v = visits.find(r => r.gym_id === g.id);
    if (v && v.n >= MIN_CHECKINS) return [g.id, { label: 'estimated', people: v.n, percent: percent(v.n, g.capacity), asOf: now.toISOString(), note: 'From recent app check-ins only, so the real number is likely higher.' }];
    const h = past.find(r => r.gym_id === g.id);
    if (h) return [g.id, { label: 'historical', people: h.people, percent: percent(h.people, g.capacity), asOf: null, note: 'Typical for this weekday and hour.' }];
    return [g.id, { label: 'unavailable', people: null, percent: null, asOf: null, note: 'Not enough information yet.' }];
  }));
}
/** Typical head count from staff reports at this weekday and hour, or at a given hour on any day. */
export async function history(sql: Sql, ids: string[], now: Date, hour: number | null): Promise<{ gym_id: string; people: number }[]> {
  return sql.many(`select r.gym_id, round(avg(r.people))::int people from occupancy_reports r join gyms g on g.id = r.gym_id join cities c on c.id = g.city_id
    where r.gym_id = any($1::uuid[]) and r.at > $2::timestamptz - make_interval(days => ${HISTORY_DAYS}) and r.at <= $2::timestamptz
      and case when $3::int is null then extract(isodow from r.at at time zone c.timezone) = extract(isodow from $2::timestamptz at time zone c.timezone) and extract(hour from r.at at time zone c.timezone) = extract(hour from $2::timestamptz at time zone c.timezone)
        else extract(hour from r.at at time zone c.timezone) = $3::int end
    group by r.gym_id having count(distinct (r.at at time zone c.timezone)::date) >= ${MIN_DAYS}`, [ids, now.toISOString(), hour]);
}

export const mayEnter = (access: Access, gender: string | null) => access === 'mixed' || (access === 'women' ? gender === 'female' : gender === 'male');
export function sessionAt(hours: Session[], at: Date, tz: string) {
  const t = localTime(at, tz);
  return hours.find(h => h.weekday === t.weekday && t.minute >= h.opensMin && t.minute < h.closesMin);
}
/** Gyms close by with a similar name: probably the same place entered twice. */
export const similarGyms = (sql: Sql, name: string, lat: number, lng: number) => sql.many<{ id: string; name: string; address: string; status: string; distanceM: number }>(
  `select * from (select id, name, address, status, round(ST_Distance(location, ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)::geography))::int "distanceM", similarity(lower(name), lower($1)) s from gyms
    where status <> 'rejected' and ST_DWithin(location, ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)::geography, 500)) x where s > 0.6 or (s > 0.35 and "distanceM" < 150) order by s desc limit 5`, [name, lng, lat]);
