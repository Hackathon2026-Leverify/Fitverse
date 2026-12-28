import { z } from 'zod';
import type { Row, Sql } from '../lib/db.ts';
import { conflict, invalid, notFound } from '../lib/errors.ts';
import { day, idParam, page, text, uuid, type Ctx, type Router, type Viewer } from '../lib/http.ts';
import { localTime } from '../lib/time.ts';
import { estimateTarget, needs, readWeek, total, type Food, type Target } from '../domain/nutrition.ts';
import { getPerson } from './profile.ts';

const FOOD = `f.id, f.name, f.source, f.source_ref "sourceRef", f.verified, f.created_by is not null mine, f.food_group "group", f.kind, f.allergens, f.serving_name "servingName", f.serving_g "servingG", f.kcal, f.protein_g protein, f.carbs_g carbs, f.fat_g fat, f.fibre_g fibre, f.sugar_g sugar, f.sat_fat_g "satFat",
  f.sodium_mg "sodiumMg", f.calcium_mg "calciumMg", f.iron_mg "ironMg", f.magnesium_mg "magnesiumMg", f.potassium_mg "potassiumMg", f.vitamin_c_mg "vitaminCMg", f.vitamin_a_ug "vitaminAUg", f.folate_ug "folateUg", f.b12_ug "b12Ug"`;
const EXCLUDES: Record<string, string[]> = { vegetarian: ['m', 's', 'e'], vegan: ['m', 's', 'e', 'd'], pescatarian: ['m'], eggs_no_meat: ['m', 's'] };
const nutrient = z.number().min(0).max(2000).nullable().default(null), meal = z.enum(['breakfast', 'lunch', 'dinner', 'snack']), grams = z.number().min(1).max(5000);
const dayParam = z.object({ date: day }), ownFood = z.strictObject({ name: text(80), servingName: text(40), servingG: z.number().min(1).max(3000), perServing: z.strictObject({ kcal: z.number().min(0).max(5000), protein: nutrient, carbs: nutrient, fat: nutrient, fibre: nutrient, sugar: nutrient, satFat: nutrient, sodiumMg: z.number().min(0).max(50000).nullable().default(null) }) });

export function nutritionRoutes(api: Router, ctx: Ctx) {
  const { db } = ctx, today = (u: Viewer) => localTime(ctx.now(), u.tz).date;
  const shift = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const checkDay = (u: Viewer, date: string) => { if (date > today(u)) throw invalid('day_in_future', 'That day hasn’t happened yet.'); if (date < shift(today(u), -365)) throw invalid('day_too_old', 'You can log up to a year back.'); };
  // Foods other people typed in are never shown.
  const visible = '(f.created_by is null or f.created_by = $1)';
  const flags = (f: Row, p: { diet: string | null; allergens: string[] }) => ({ ...f, conflicts: { allergens: f.allergens.filter((a: string) => p.allergens.includes(a)), diet: !!f.kind && (EXCLUDES[p.diet ?? ''] ?? []).includes(f.kind) } });
  async function targetFor(sql: Sql, u: Viewer): Promise<Target> {
    const t = await sql.one('select kcal, protein_g protein, carbs_g carbs, fat_g fat from nutrition_targets where user_id = $1 and is_custom', [u.id]);
    return t ? { ...t, source: 'custom', assumptions: ['You set these numbers yourself.'] } as Target : estimateTarget(await getPerson(sql, u.id, today(u)));
  }
  const logs = (sql: Sql, userId: string, from: string, to: string) => sql.many(`select l.id "logId", l.meal, l.grams, l.local_date "date", ${FOOD} from food_logs l join foods f on f.id = l.food_id where l.user_id = $1 and l.local_date between $2 and $3 order by l.logged_at, l.id`, [userId, from, to]);
  const sum = (rows: Row[]) => total(rows.map(r => ({ food: r as unknown as Food, grams: r.grams })));

  api.get('/v1/foods', {
    summary: 'Search verified foods and your own', tag: 'Nutrition', auth: 'user', query: z.object({ search: text(60).optional(), group: text(40).optional(), ...page }),
    async run({ user, query: q }) {
      const words = (q.search ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 6), p = await getPerson(db, user.id, today(user));
      // Every word has to begin a word in the name, so "cola" does not find chocolate.
      const rows = await db.many(`select ${FOOD} from foods f where ${visible} and ($2::text is null or f.food_group = $2) and not exists (select 1 from unnest($3::text[]) w where strpos(' ' || regexp_replace(lower(f.name || ' ' || f.search_words || ' ' || coalesce(f.food_group, '')), '[^[:alnum:]]+', ' ', 'g'), ' ' || w) = 0) order by f.created_by nulls last, f.name limit $4 offset $5`, [user.id, q.group ?? null, words, q.limit, q.offset]);
      return { foods: rows.map(f => flags(f, p)) };
    },
  });
  api.get('/v1/foods/:id', {
    summary: 'One food, per 100 g, with where the numbers came from', tag: 'Nutrition', auth: 'user', params: idParam,
    async run({ user, params }) { const f = await db.one(`select ${FOOD} from foods f where ${visible} and f.id = $2`, [user.id, params.id]); if (!f) throw notFound('Food'); return flags(f, await getPerson(db, user.id, today(user))); },
  });
  api.post('/v1/foods', {
    summary: 'Add your own food from a packet. Only you see it, marked as not verified', tag: 'Nutrition', auth: 'user', status: 201, body: ownFood,
    async run({ user, body: b }) {
      const s = b.perServing, macros = (s.protein ?? 0) * 4 + (s.carbs ?? 0) * 4 + (s.fat ?? 0) * 9; if (macros > s.kcal * 1.3 + 30) throw invalid('macros_exceed_kcal', `Those macros add up to about ${Math.round(macros)} kcal. Check the calories.`);
      if ((await db.one('select count(*)::int n from foods where created_by = $1', [user.id]))!.n >= 500) throw conflict('too_many_foods', 'You can keep up to 500 foods of your own.');
      const per = (v: number | null) => v == null ? null : Math.round(v / b.servingG * 1e4) / 100; if (per(s.kcal)! > 910) throw invalid('impossible_energy', 'No food has more than about 900 kcal in 100 g. Check the serving weight.');
      if (((s.protein ?? 0) + (s.carbs ?? 0) + (s.fat ?? 0)) > b.servingG * 1.02) throw invalid('macros_exceed_weight', 'Those macros weigh more than the serving does.');
      return db.one(`insert into foods (name, source, serving_name, serving_g, verified, created_by, kcal, protein_g, carbs_g, fat_g, fibre_g, sugar_g, sat_fat_g, sodium_mg) values ($1, 'user', $2, $3, false, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`, [b.name, b.servingName, b.servingG, user.id, per(s.kcal), per(s.protein), per(s.carbs), per(s.fat), per(s.fibre), per(s.sugar), per(s.satFat), per(s.sodiumMg)]);
    },
  });
  api.del('/v1/foods/:id', { summary: 'Delete your own food and every time you logged it', tag: 'Nutrition', auth: 'user', params: idParam, async run({ user, params }) { if (!await db.run('delete from foods where id = $1 and created_by = $2', [params.id, user.id])) throw notFound('Food'); } });

  api.get('/v1/nutrition/target', { summary: 'Your daily target, with every assumption behind it', tag: 'Nutrition', auth: 'user', run: ({ user }) => targetFor(db, user) });
  api.put('/v1/nutrition/target', {
    summary: 'Set your own daily target', tag: 'Nutrition', auth: 'user', body: z.strictObject({ kcal: z.int().min(1200).max(8000), protein: z.int().min(20).max(400), carbs: z.int().min(20).max(1200), fat: z.int().min(15).max(400) }),
    async run({ user, body: b }) { await db.run('insert into nutrition_targets (user_id, kcal, protein_g, carbs_g, fat_g, is_custom, updated_at) values ($1, $2, $3, $4, $5, true, $6) on conflict (user_id) do update set kcal = $2, protein_g = $3, carbs_g = $4, fat_g = $5, is_custom = true, updated_at = $6', [user.id, b.kcal, b.protein, b.carbs, b.fat, ctx.now().toISOString()]); return targetFor(db, user); },
  });
  api.del('/v1/nutrition/target', { summary: 'Go back to the estimate', tag: 'Nutrition', auth: 'user', async run({ user }) { await db.run('delete from nutrition_targets where user_id = $1', [user.id]); } });

  api.post('/v1/nutrition/logs', {
    summary: 'Log a food. Sending the same clientId again changes nothing', tag: 'Nutrition', auth: 'user', status: 201, body: z.strictObject({ clientId: uuid, foodId: uuid, meal, grams, date: day.optional() }),
    async run({ user, body: b }) {
      const date = b.date ?? today(user); checkDay(user, date);
      const row = await db.one(`insert into food_logs (user_id, food_id, meal, grams, local_date, client_id, logged_at) select $1, f.id, $3, $4, $5, $6, $7 from foods f where f.id = $2 and ${visible} on conflict (user_id, client_id) where client_id is not null do nothing returning id`, [user.id, b.foodId, b.meal, b.grams, date, b.clientId, ctx.now().toISOString()])
        ?? await db.one('select id from food_logs where user_id = $1 and client_id = $2', [user.id, b.clientId]);
      if (!row) throw notFound('Food'); return { id: row.id };
    },
  });
  api.patch('/v1/nutrition/logs/:id', { summary: 'Change an amount or meal', tag: 'Nutrition', auth: 'user', params: idParam, body: z.strictObject({ grams, meal }).partial(), async run({ user, params, body: b }) { if (!await db.run('update food_logs set grams = coalesce($3, grams), meal = coalesce($4, meal) where id = $1 and user_id = $2', [params.id, user.id, b.grams ?? null, b.meal ?? null])) throw notFound('Entry'); } });
  api.del('/v1/nutrition/logs/:id', { summary: 'Remove an entry', tag: 'Nutrition', auth: 'user', params: idParam, async run({ user, params }) { if (!await db.run('delete from food_logs where id = $1 and user_id = $2', [params.id, user.id])) throw notFound('Entry'); } });
  api.get('/v1/nutrition/days/:date', {
    summary: 'A day of food and water against your target', tag: 'Nutrition', auth: 'user', params: dayParam,
    async run({ user, params }) {
      const rows = await logs(db, user.id, params.date, params.date), t = sum(rows), target = await targetFor(db, user), w = await db.one('select ml from water_logs where user_id = $1 and local_date = $2', [user.id, params.date]);
      return { date: params.date, target, totals: t, remainingKcal: Math.round(target.kcal - t.kcal), waterMl: w?.ml ?? 0, entries: rows.map(r => ({ id: r.logId, meal: r.meal, grams: r.grams, foodId: r.id, name: r.name, verified: r.verified, kcal: Math.round(r.kcal * r.grams / 100) })) };
    },
  });
  api.put('/v1/nutrition/days/:date/water', {
    summary: 'Set how much water you drank', tag: 'Nutrition', auth: 'user', params: dayParam, body: z.strictObject({ ml: z.int().min(0).max(20000) }),
    async run({ user, params, body }) { checkDay(user, params.date); await db.run('insert into water_logs (user_id, local_date, ml) values ($1, $2, $3) on conflict (user_id, local_date) do update set ml = $3', [user.id, params.date, body.ml]); },
  });
  api.get('/v1/nutrition/week', {
    summary: 'Patterns in the last seven full days', tag: 'Nutrition', auth: 'user',
    async run({ user }) {
      const to = shift(today(user), -1), from = shift(to, -6), rows = await logs(db, user.id, from, to), p = await getPerson(db, user.id, today(user));
      const days = Array.from({ length: 7 }, (_, i) => { const date = shift(from, i), l = rows.filter(r => r.date === date); return { date, entries: l.length, totals: sum(l) }; });
      return { from, to, ...readWeek(days.map(d => d.totals), await targetFor(db, user), needs(p.gender, p.age)), days: days.map(d => ({ date: d.date, entries: d.entries, kcal: d.totals.kcal })), note: 'Worked out with fixed rules from what was logged, not by AI. It cannot diagnose a deficiency or a health problem.' };
    },
  });
}
