import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Db } from './lib/db.ts';

const load = (name: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, '../seeds', name), 'utf8'));

/** Real reference data. Safe to run again: it updates what is there. */
export const seedReference = (db: Db) => db.tx(async t => {
  const d = load('reference.json');
  for (const c of d.countries) await t.run('insert into countries (code, name, currency, phone_prefix, units, active) values ($1, $2, $3, $4, $5, $6) on conflict (code) do nothing', [c.code, c.name, c.currency, c.phonePrefix, c.units, c.active]);
  for (const c of d.cities) await t.run('insert into cities (id, country_code, name, timezone, center, radius_m) values ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5::float8, $6::float8), 4326)::geography, $7) on conflict (id) do nothing', [c.id, c.country, c.name, c.timezone, c.lng, c.lat, c.radiusM]);
  for (const x of d.equipment) await t.run('insert into equipment_types values ($1, $2) on conflict (code) do update set name = excluded.name', [x.code, x.name]);
  for (const x of d.facilities) await t.run('insert into facility_types values ($1, $2) on conflict (code) do update set name = excluded.name', [x.code, x.name]);
  for (const e of d.exercises) await t.run('insert into exercises (id, name, category, muscles, load_kind, level, instructions) values ($1, $2, $3, $4, $5, $6, $7) on conflict (id) do update set name = excluded.name, category = excluded.category, muscles = excluded.muscles, level = excluded.level, instructions = excluded.instructions', [e.id, e.name, e.category, e.muscles, e.loadKind, e.level, e.instructions]);
  for (const r of d.routines) {
    const row = (await t.one('insert into routines (code, name, level, est_minutes) values ($1, $2, $3, $4) on conflict (code) do update set name = excluded.name, level = excluded.level, est_minutes = excluded.est_minutes returning id', [r.code, r.name, r.level, r.minutes]))!;
    await t.run('delete from routine_exercises where routine_id = $1', [row.id]);
    for (const [i, x] of r.exercises.entries()) await t.run('insert into routine_exercises (routine_id, position, exercise_id, sets, reps) values ($1, $2, $3, $4, $5)', [row.id, i, x.exercise, x.sets, x.reps]);
  }
  const foodCols = { name: 'name', ref: 'source_ref', kcal: 'kcal', protein: 'protein_g', carbs: 'carbs_g', fat: 'fat_g', fibre: 'fibre_g', serving: 'serving_name', grams: 'serving_g', sugar: 'sugar_g', satFat: 'sat_fat_g', sodiumMg: 'sodium_mg', calciumMg: 'calcium_mg', ironMg: 'iron_mg', magnesiumMg: 'magnesium_mg', potassiumMg: 'potassium_mg', vitaminCMg: 'vitamin_c_mg', vitaminAUg: 'vitamin_a_ug', folateUg: 'folate_ug', b12Ug: 'b12_ug', group: 'food_group', kind: 'kind', search: 'search_words' };
  const cols = Object.values(foodCols);
  for (const f of d.foods) await t.run(`insert into foods (source, verified, allergens, ${cols.join(', ')}) values ('usda_fndds', true, $1, ${cols.map((_, i) => '$' + (i + 2)).join(', ')}) on conflict (source, source_ref) do update set allergens = excluded.allergens, ${cols.map(c => `${c} = excluded.${c}`).join(', ')}`, [(f.allergens ?? '').split(',').filter(Boolean), ...Object.keys(foodCols).map(k => f[k] ?? (k === 'search' ? '' : null))]);
});

/** Invented gyms and prices for development. Every row is marked is_sample. */
export const seedSample = (db: Db) => db.tx(async t => {
  const d = load('sample.json');
  for (const p of d.plans) await t.run(`insert into passport_plans (code, country_code, name, description, tier, price_minor, currency, visits_per_period, is_sample) values ($1, 'PK', $2, $3, $4, $5, 'PKR', $6, true) on conflict (country_code, code) do nothing`, [p.code, p.name, p.description, p.tier, p.priceMinor, p.visits]);
  for (const g of d.gyms) {
    const row = await t.one(`insert into gyms (slug, name, description, city_id, address, location, capacity, tier, has_trainers, status, source, is_sample, verified_at) values ($1, $2, $3, 'lahore', $4, ST_SetSRID(ST_MakePoint($5::float8, $6::float8), 4326)::geography, $7, $8, $9, 'verified', 'admin', true, now()) on conflict (slug) do nothing returning id`, [g.slug, g.name, g.description, g.address, g.lng, g.lat, g.capacity, g.tier, g.hasTrainers]);
    if (!row) continue;
    for (const [kind, amount] of Object.entries(g.prices)) await t.run(`insert into gym_prices (gym_id, kind, amount_minor, currency) values ($1, $2, $3, 'PKR')`, [row.id, kind, amount]);
    await t.run('insert into gym_equipment (gym_id, code) select $1, unnest($2::text[])', [row.id, g.equipment]);
    await t.run('insert into gym_facilities (gym_id, code) select $1, unnest($2::text[])', [row.id, g.facilities]);
    for (const h of g.hours) await t.run('insert into gym_hours (gym_id, weekday, opens_min, closes_min, access) select $1, d, $2, $3, $4 from generate_series(1, 7) d', [row.id, h.opensMin, h.closesMin, h.access]);
    if (g.passportTier) await t.run(`insert into passport_partners (gym_id, status, tier, payout_kind, payout_minor, currency) values ($1, 'active', $2, 'per_visit', $3, 'PKR')`, [row.id, g.passportTier, d.payoutByTier[g.passportTier]]);
  }
});
