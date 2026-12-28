import { z } from 'zod';
import type { Sql } from '../lib/db.ts';
import { invalid } from '../lib/errors.ts';
import { text, type Ctx, type Router } from '../lib/http.ts';
import { trainingDays, type Person } from '../domain/nutrition.ts';

const some = <T extends [string, ...string[]]>(...v: T) => z.array(z.enum(v)).max(v.length).transform(a => [...new Set(a)]);
const answers = z.strictObject({
  goals: some('lose_weight', 'build_muscle', 'gain_weight', 'improve_fitness', 'get_stronger', 'build_endurance', 'maintain', 'general_health'),
  experience: z.enum(['complete_beginner', 'beginner', 'intermediate', 'advanced']).nullable(), situation: z.enum(['gym', 'home', 'starting']).nullable(),
  daysPerWeek: z.int().min(1).max(7), sessionMinutes: z.int().min(10).max(240).nullable(), preferredHour: z.int().min(0).max(23), trainWhere: z.enum(['gym', 'home', 'both']).nullable(),
  styles: some('weights', 'cardio', 'intervals', 'bodyweight', 'functional', 'unsure'),
  diet: z.enum(['everything', 'vegetarian', 'vegan', 'pescatarian', 'eggs_no_meat']).nullable(), mealsPerDay: z.int().min(1).max(8).nullable(), habits: z.array(text(60)).max(12), nutritionGoal: z.enum(['protein', 'eat_less', 'eat_enough', 'fibre', 'less_sugar', 'balanced']).nullable(),
  body: z.strictObject({ heightCm: z.number().min(90).max(250), weightKg: z.number().min(25).max(400) }).partial(),
  food: z.strictObject({ allergens: some('milk', 'egg', 'gluten', 'nuts', 'fish'), rules: some('halal', 'kosher', 'low_salt', 'low_sugar') }).partial(),
}).partial();
type Answers = z.output<typeof answers>;
const KINDS = ['body', 'food'] as const;
// The words people agreed to. Change this when the notice changes, so old agreements can be told apart.
export const NOTICE = '2026-12';

export const consented = async (sql: Sql, userId: string, kind: typeof KINDS[number]) => !!await sql.one('select 1 from consents where user_id = $1 and kind = $2 and withdrawn_at is null', [userId, kind]);
async function checkConsent(t: Sql, userId: string, a: Answers) {
  // Locking the user makes saving and withdrawing take turns.
  await t.one('select 1 from users where id = $1 for update', [userId]);
  for (const kind of KINDS) if (a[kind] && Object.keys(a[kind]).length && !await consented(t, userId, kind)) throw invalid('consent_required', kind === 'body' ? 'Agree to store your body numbers first, or leave them out.' : 'Agree to store allergies and food rules first, or leave them out.', { kind });
}
const consentList = async (sql: Sql, userId: string) => { const open = await sql.many('select kind, notice_version "noticeVersion", granted_at "grantedAt" from consents where user_id = $1 and withdrawn_at is null', [userId]); return Object.fromEntries(KINDS.map(k => { const c = open.find(o => o.kind === k); return [k, c ? { granted: true, noticeVersion: c.noticeVersion, grantedAt: c.grantedAt } : { granted: false }]; })); };

export async function getAnswers(sql: Sql, userId: string) {
  const p = await sql.one(`select goals, experience, situation, session_minutes "sessionMinutes", train_where "trainWhere", styles, diet, meals_per_day "mealsPerDay", habits, nutrition_goal "nutritionGoal" from fitness_profiles where user_id = $1`, [userId]);
  const s = await sql.one('select days_per_week, preferred_hour, height_cm from user_preferences where user_id = $1', [userId]), w = await sql.one(`select value from body_measurements where user_id = $1 and kind = 'weight_kg' order by measured_at desc, id limit 1`, [userId]);
  const f = await sql.one('select allergens, rules from food_restrictions where user_id = $1', [userId]);
  return { goals: [] as string[], experience: null as string | null, situation: null, sessionMinutes: null, trainWhere: null, styles: [], diet: null as string | null, mealsPerDay: null, habits: [], nutritionGoal: null, ...p, daysPerWeek: (s?.days_per_week ?? 3) as number, preferredHour: (s?.preferred_hour ?? 18) as number,
    body: { heightCm: (s?.height_cm ?? null) as number | null, weightKg: (w?.value ?? null) as number | null }, food: { allergens: (f?.allergens ?? []) as string[], rules: (f?.rules ?? []) as string[] } };
}
export async function getPerson(sql: Sql, userId: string, today: string): Promise<Person & { diet: string | null; allergens: string[] }> {
  const a = await getAnswers(sql, userId), u = (await sql.one(`select gender, date_part('year', age($2::date, birth_date))::int age from users where id = $1`, [userId, today]))!;
  return { ...a.body, age: u.age, gender: u.gender, goals: a.goals, daysPerWeek: a.daysPerWeek, experience: a.experience, diet: a.diet, allergens: a.food.allergens };
}

export function profileRoutes(api: Router, ctx: Ctx) {
  const { db } = ctx, now = () => ctx.now().toISOString();
  const GOAL: Record<string, string> = { lose_weight: 'weight_loss', build_muscle: 'muscle_building', gain_weight: 'muscle_building', get_stronger: 'strength', improve_fitness: 'general_fitness', build_endurance: 'athletic', maintain: 'general_fitness', general_health: 'health' };

  async function store(t: Sql, userId: string, a: Answers) {
    await t.run('insert into fitness_profiles (user_id, updated_at) values ($1, $2) on conflict (user_id) do update set updated_at = excluded.updated_at', [userId, now()]);
    const cols = { goals: 'goals', experience: 'experience', situation: 'situation', sessionMinutes: 'session_minutes', trainWhere: 'train_where', styles: 'styles', diet: 'diet', mealsPerDay: 'meals_per_day', habits: 'habits', nutritionGoal: 'nutrition_goal' } as const;
    // Column names come from the fixed list above, never from the request.
    for (const [k, col] of Object.entries(cols)) { const v = a[k as keyof typeof cols]; if (v !== undefined) await t.run(`update fitness_profiles set ${col} = $2 where user_id = $1`, [userId, v]); }
    // Gym matching reads user_preferences, so the shared answers go there as well.
    await t.run('insert into user_preferences (user_id, updated_at) values ($1, $2) on conflict (user_id) do nothing', [userId, now()]);
    const level = a.experience === undefined ? undefined : a.experience === 'complete_beginner' ? 'beginner' : a.experience, goal = a.goals === undefined ? undefined : a.goals[0] ? GOAL[a.goals[0]] : null;
    for (const [col, v] of [['goal', goal], ['level', level], ['days_per_week', a.daysPerWeek], ['preferred_hour', a.preferredHour], ['height_cm', a.body?.heightCm]] as const) if (v !== undefined) await t.run(`update user_preferences set ${col} = $2, updated_at = $3 where user_id = $1`, [userId, v, now()]);
    if (a.body?.weightKg !== undefined) { const last = await t.one(`select value from body_measurements where user_id = $1 and kind = 'weight_kg' order by measured_at desc, id limit 1`, [userId]); if (last?.value !== a.body.weightKg) await t.run(`insert into body_measurements (user_id, kind, value, measured_at) values ($1, 'weight_kg', $2, $3)`, [userId, a.body.weightKg, now()]); }
    if (a.food && Object.keys(a.food).length) await t.run('insert into food_restrictions (user_id, allergens, rules, updated_at) values ($1, coalesce($2::text[], $5::text[]), coalesce($3::text[], $5::text[]), $4) on conflict (user_id) do update set allergens = coalesce($2::text[], food_restrictions.allergens), rules = coalesce($3::text[], food_restrictions.rules), updated_at = $4', [userId, a.food.allergens ?? null, a.food.rules ?? null, now(), []]);
  }

  api.get('/v1/me/onboarding', {
    summary: 'Where you left off in setup', tag: 'Setup', auth: 'user',
    async run({ user }) { const p = await db.one('select step, draft, completed_at "completedAt" from onboarding_progress where user_id = $1', [user.id]); return { step: p?.step ?? 1, draft: p?.draft ?? {}, completedAt: p?.completedAt ?? null, consents: await consentList(db, user.id), noticeVersion: NOTICE }; },
  });
  api.put('/v1/me/onboarding', {
    summary: 'Save unfinished answers', tag: 'Setup', auth: 'user', body: z.strictObject({ step: z.int().min(1).max(7), draft: answers }),
    run: ({ user, body }) => db.tx(async t => { await checkConsent(t, user.id, body.draft); await t.run('insert into onboarding_progress (user_id, step, draft, updated_at) values ($1, $2, $3::jsonb, $4) on conflict (user_id) do update set step = $2, draft = $3::jsonb, updated_at = $4', [user.id, body.step, JSON.stringify(body.draft), now()]); }),
  });
  api.post('/v1/me/onboarding/complete', {
    summary: 'Finish setup. Every answer is optional', tag: 'Setup', auth: 'user', body: answers,
    run: ({ user, body }) => db.tx(async t => { await checkConsent(t, user.id, body); await store(t, user.id, body); await t.run(`insert into onboarding_progress (user_id, step, completed_at, updated_at) values ($1, 7, $2, $2) on conflict (user_id) do update set step = 7, draft = '{}', completed_at = $2, updated_at = $2`, [user.id, now()]); const a = await getAnswers(t, user.id); return { answers: a, suggestedDays: trainingDays(a) }; }),
  });
  api.get('/v1/me/fitness-profile', { summary: 'Your setup answers', tag: 'Setup', auth: 'user', run: async ({ user }) => ({ ...await getAnswers(db, user.id), consents: await consentList(db, user.id) }) });
  api.patch('/v1/me/fitness-profile', {
    summary: 'Change some of your answers', tag: 'Setup', auth: 'user', body: answers,
    run: ({ user, body }) => db.tx(async t => { await checkConsent(t, user.id, body); await store(t, user.id, body); return getAnswers(t, user.id); }),
  });
  api.put('/v1/me/consents/:kind', {
    summary: 'Agree to store optional data, or withdraw and delete it', tag: 'Setup', auth: 'user', params: z.object({ kind: z.enum(KINDS) }), body: z.strictObject({ granted: z.boolean(), noticeVersion: z.literal(NOTICE) }),
    run: ({ user, params, body }) => db.tx(async t => {
      await t.one('select 1 from users where id = $1 for update', [user.id]);
      if (body.granted) await t.run('insert into consents (user_id, kind, notice_version, granted_at) select $1, $2, $3, $4 where not exists (select 1 from consents where user_id = $1 and kind = $2 and withdrawn_at is null)', [user.id, params.kind, body.noticeVersion, now()]);
      else {
        await t.run('update consents set withdrawn_at = $3 where user_id = $1 and kind = $2 and withdrawn_at is null', [user.id, params.kind, now()]);
        await t.run('update onboarding_progress set draft = draft - $2::text where user_id = $1', [user.id, params.kind]);
        if (params.kind === 'body') { await t.run('delete from body_measurements where user_id = $1', [user.id]); await t.run('update user_preferences set height_cm = null where user_id = $1', [user.id]); }
        else await t.run('delete from food_restrictions where user_id = $1', [user.id]);
      }
      return consentList(t, user.id);
    }),
  });
}
