import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { estimateTarget, readWeek, total, type Food } from '../src/domain/nutrition.ts';
import { DAY, world, type Person } from './helpers.ts';

const w = await world(), NOTICE = '2026-12';
const agree = (p: Person, kind: string, granted = true) => w.ok(p, 'PUT', `/v1/me/consents/${kind}`, { granted, noticeVersion: NOTICE });
const find = async (p: Person, search: string) => (await w.ok(p, 'GET', `/v1/foods?search=${encodeURIComponent(search)}`)).foods;
const log = (p: Person, foodId: string, grams: number, extra: object = {}) => w.ok(p, 'POST', '/v1/nutrition/logs', { clientId: randomUUID(), foodId, meal: 'lunch', grams, ...extra });

test('setup can be left half done, resumed, and finished with nothing answered', async () => {
  const p = await w.join();
  assert.deepEqual([(await w.ok(p, 'GET', '/v1/me/onboarding')).step, (await w.ok(p, 'GET', '/v1/me/onboarding')).completedAt], [1, null]);
  await w.ok(p, 'PUT', '/v1/me/onboarding', { step: 3, draft: { goals: ['lose_weight'], experience: 'complete_beginner' } });
  const back = await w.ok(p, 'GET', '/v1/me/onboarding'); assert.equal(back.step, 3); assert.deepEqual(back.draft.goals, ['lose_weight']);
  await w.no('invalid_request', p, 'PUT', '/v1/me/onboarding', { step: 3, draft: { password: 'x' } });
  await w.ok(p, 'POST', '/v1/me/onboarding/complete', {});
  const done = await w.ok(p, 'GET', '/v1/me/onboarding'); assert.ok(done.completedAt); assert.deepEqual(done.draft, {});
  const t = await w.ok(p, 'GET', '/v1/nutrition/target'); assert.equal(t.source, 'general_guide'); assert.equal(t.kcal, 2000);
});
test('answers reach training days, gym matching and the food target', async () => {
  const p = await w.join({ birthDate: '1995-04-02' }); await agree(p, 'body');
  const r = await w.ok(p, 'POST', '/v1/me/onboarding/complete', { goals: ['lose_weight', 'get_stronger'], experience: 'complete_beginner', daysPerWeek: 5, sessionMinutes: 40, preferredHour: 18, body: { heightCm: 178, weightKg: 92 } });
  assert.equal(r.suggestedDays, 3); assert.equal(r.answers.body.weightKg, 92);
  const me = await w.ok(p, 'GET', '/v1/me'); assert.deepEqual([me.preferences.goal, me.preferences.level, me.preferences.daysPerWeek, me.preferences.heightCm], ['weight_loss', 'beginner', 5, 178]);
  const t = await w.ok(p, 'GET', '/v1/nutrition/target'), rest = 920 + 6.25 * 178 - 5 * 31 + 5;
  assert.equal(t.source, 'estimate'); assert.equal(t.kcal, Math.round(rest * 1.45 * .85 / 10) * 10); assert.ok(t.assumptions.some((a: string) => a.includes('not medical advice')));
  await w.ok(p, 'PATCH', '/v1/me/fitness-profile', { diet: 'vegetarian' });
  const a = await w.ok(p, 'GET', '/v1/me/fitness-profile'); assert.equal(a.diet, 'vegetarian'); assert.deepEqual(a.goals, ['lose_weight', 'get_stronger'], 'a partial change keeps the rest');
});
test('body numbers and allergies need consent, and withdrawing deletes them', async () => {
  const p = await w.join(), body = { heightCm: 170, weightKg: 70 }, food = { allergens: ['nuts'], rules: ['halal'] };
  for (const [method, url, wrap] of [['PUT', '/v1/me/onboarding', (d: object) => ({ step: 1, draft: d })], ['POST', '/v1/me/onboarding/complete', (d: object) => d], ['PATCH', '/v1/me/fitness-profile', (d: object) => d]] as const) { await w.no('consent_required', p, method, url, wrap({ body })); await w.no('consent_required', p, method, url, wrap({ food })); }
  await w.no('consent_required', p, 'PUT', '/v1/me/preferences', { heightCm: 170 });
  await w.no('invalid_request', p, 'PUT', '/v1/me/consents/body', { granted: true, noticeVersion: 'old' });
  await agree(p, 'body'); await agree(p, 'body'); await agree(p, 'food');
  assert.equal((await w.db.one('select count(*)::int n from consents where user_id = $1', [p.id]))!.n, 2, 'agreeing twice is one record');
  await w.ok(p, 'PUT', '/v1/me/onboarding', { step: 2, draft: { body, food, goals: ['maintain'] } });
  await w.ok(p, 'PATCH', '/v1/me/fitness-profile', { body, food });
  await agree(p, 'body', false); await agree(p, 'food', false);
  const a = await w.ok(p, 'GET', '/v1/me/fitness-profile'); assert.deepEqual([a.body, a.food], [{ heightCm: null, weightKg: null }, { allergens: [], rules: [] }]); assert.equal(a.consents.body.granted, false);
  assert.deepEqual((await w.ok(p, 'GET', '/v1/me/onboarding')).draft, { goals: ['maintain'] });
  for (const table of ['body_measurements', 'food_restrictions']) assert.equal((await w.db.one(`select count(*)::int n from ${table} where user_id = $1`, [p.id]))!.n, 0);
  assert.equal((await w.db.one('select count(*)::int n from consents where user_id = $1 and withdrawn_at is not null', [p.id]))!.n, 2, 'the record of consent stays');
});
test('food search matches whole word starts and flags diet and allergies', async () => {
  const p = await w.join(); await agree(p, 'food'); await w.ok(p, 'PATCH', '/v1/me/fitness-profile', { diet: 'vegetarian', food: { allergens: ['nuts'] } });
  const chicken = await find(p, 'chicken'); assert.ok(chicken.length > 1); assert.ok(chicken.every((f: any) => f.verified && f.source === 'usda_fndds' && f.sourceRef));
  assert.equal((await find(p, 'hicken')).length, 0); assert.equal((await find(p, "%' or 1=1")).length, 0);
  await w.db.run(`insert into foods (name, source, source_ref, serving_name, serving_g, verified, kcal, kind, allergens) values ('Zed cashew chicken', 'test', 'z1', '1', 100, true, 100, 'm', '{nuts}')`);
  assert.deepEqual((await find(p, 'zed'))[0].conflicts, { allergens: ['nuts'], diet: true });
});
test('your own food is yours alone, marked unverified and sanity checked', async () => {
  const p = await w.join(), other = await w.join(), good = { name: 'Aunt’s halwa', servingName: '1 bowl', servingG: 200, perServing: { kcal: 500, protein: 8, carbs: 60, fat: 25 } };
  const { id } = await w.ok(p, 'POST', '/v1/foods', good), f = await w.ok(p, 'GET', `/v1/foods/${id}`);
  assert.deepEqual([f.verified, f.mine, f.kcal, f.protein, f.ironMg], [false, true, 250, 4, null]);
  await w.no('not_found', other, 'GET', `/v1/foods/${id}`); assert.equal((await find(other, 'halwa')).length, 0);
  await w.no('not_found', other, 'POST', '/v1/nutrition/logs', { clientId: randomUUID(), foodId: id, meal: 'snack', grams: 100 }); await w.no('not_found', other, 'DELETE', `/v1/foods/${id}`);
  await w.no('macros_exceed_kcal', p, 'POST', '/v1/foods', { ...good, perServing: { kcal: 100, protein: 50, carbs: 50, fat: 50 } });
  await w.no('impossible_energy', p, 'POST', '/v1/foods', { ...good, servingG: 20 }); await w.no('macros_exceed_weight', p, 'POST', '/v1/foods', { ...good, servingG: 60, perServing: { kcal: 540, protein: 30, carbs: 60, fat: 25 } });
  await log(p, id, 100); await w.ok(p, 'DELETE', `/v1/foods/${id}`);
  assert.equal((await w.ok(p, 'GET', '/v1/nutrition/days/' + today())).entries.length, 0);
});
const today = () => new Date(w.clock.at.getTime() + 5 * 36e5).toISOString().slice(0, 10);
test('a day adds up, retries do not double it, and other people cannot touch it', async () => {
  const p = await w.join(), other = await w.join(), rice = (await find(p, 'white rice'))[0], clientId = randomUUID(), entry = { clientId, foodId: rice.id, meal: 'dinner', grams: 200 };
  const a = await w.ok(p, 'POST', '/v1/nutrition/logs', entry), b = await w.ok(p, 'POST', '/v1/nutrition/logs', entry); assert.equal(a.id, b.id);
  await w.ok(p, 'PUT', `/v1/nutrition/days/${today()}/water`, { ml: 750 });
  let d = await w.ok(p, 'GET', `/v1/nutrition/days/${today()}`); assert.equal(d.entries.length, 1); assert.equal(d.totals.kcal, Math.round(rice.kcal * 200) / 100); assert.equal(d.remainingKcal, Math.round(2000 - d.totals.kcal)); assert.equal(d.waterMl, 750);
  await w.no('not_found', other, 'PATCH', `/v1/nutrition/logs/${a.id}`, { grams: 1 }); await w.no('not_found', other, 'DELETE', `/v1/nutrition/logs/${a.id}`); assert.equal((await w.ok(other, 'GET', `/v1/nutrition/days/${today()}`)).entries.length, 0);
  await w.ok(p, 'PATCH', `/v1/nutrition/logs/${a.id}`, { grams: 100 }); d = await w.ok(p, 'GET', `/v1/nutrition/days/${today()}`); assert.equal(d.entries[0].grams, 100); assert.equal(d.entries[0].meal, 'dinner');
  await w.no('day_in_future', p, 'POST', '/v1/nutrition/logs', { ...entry, clientId: randomUUID(), date: '2027-06-01' });
  await w.no('invalid_request', p, 'PUT', '/v1/nutrition/target', { kcal: 900, protein: 50, carbs: 100, fat: 30 });
  assert.equal((await w.ok(p, 'PUT', '/v1/nutrition/target', { kcal: 2300, protein: 130, carbs: 260, fat: 70 })).source, 'custom'); await w.ok(p, 'DELETE', '/v1/nutrition/target'); assert.equal((await w.ok(p, 'GET', '/v1/nutrition/target')).source, 'general_guide');
});
test('the week stays quiet until there is enough, then reports patterns', async () => {
  const p = await w.join(); const f = (await w.db.one(`insert into foods (name, source, source_ref, serving_name, serving_g, verified, kcal, protein_g, carbs_g, fat_g, fibre_g, sugar_g, sat_fat_g, sodium_mg, calcium_mg, iron_mg, magnesium_mg, potassium_mg, vitamin_c_mg, vitamin_a_ug, folate_ug, b12_ug)
    values ('Test plate', 'test', 'plate', '1', 100, true, 250, 2, 30, 14, .5, 1, 6, 500, 200, 2, 80, null, 20, 200, 90, 1) returning id`))!;
  for (let i = 0; i < 2; i++) { await log(p, f.id, 1000); w.pass(DAY); }
  assert.deepEqual([(await w.ok(p, 'GET', '/v1/nutrition/week')).enough, (await w.ok(p, 'GET', '/v1/nutrition/week')).findings], [false, []]);
  await log(p, f.id, 1000); w.pass(DAY); const r = await w.ok(p, 'GET', '/v1/nutrition/week'), keys = r.findings.map((x: any) => x.key);
  assert.equal(r.fullDays, 3); assert.deepEqual(keys, ['kcal', 'protein', 'sodiumMg', 'satFatPercent', 'fibre']); assert.equal(r.findings[0].kind, 'over');
  assert.ok(!keys.includes('potassiumMg'), 'a nutrient with gaps in the data is not judged');
});
test('estimates never cut calories for teenagers or people already light, and never go below the floor', () => {
  const base = { weightKg: 60, heightCm: 170, age: 17, gender: 'female', goals: ['lose_weight'], daysPerWeek: 3, experience: 'beginner' }, hold = { ...base, goals: [] };
  assert.equal(estimateTarget(base).kcal, estimateTarget(hold).kcal);
  const light = { ...base, age: 25, weightKg: 50 }; assert.equal(estimateTarget(light).kcal, estimateTarget({ ...light, goals: [] }).kcal);
  assert.equal(estimateTarget({ ...base, age: 85, weightKg: 45, heightCm: 145 }).kcal >= 1200, true);
  const own = { kcal: 250, protein: 1, verified: false } as unknown as Food, day = total([{ food: own, grams: 1000 }]); assert.ok(day.missing.includes('ironMg'));
  assert.equal(readWeek([day, day, day], estimateTarget(hold), { ironMg: 18 }).mineralsJudged, false);
});
test('deleting an account removes setup answers, consent, foods and logs', async () => {
  const p = await w.join(); await agree(p, 'body'); await w.ok(p, 'POST', '/v1/me/onboarding/complete', { goals: ['maintain'], body: { weightKg: 80 } });
  const { id } = await w.ok(p, 'POST', '/v1/foods', { name: 'Mine', servingName: '1', servingG: 100, perServing: { kcal: 100 } }); await log(p, id, 50);
  await w.db.run('delete from users where id = $1', [p.id]);
  for (const t of ['consents', 'onboarding_progress', 'fitness_profiles', 'body_measurements', 'food_logs']) assert.equal((await w.db.one(`select count(*)::int n from ${t} where user_id = $1`, [p.id]))!.n, 0, t);
  assert.equal((await w.db.one('select count(*)::int n from foods where id = $1', [id]))!.n, 0);
});
