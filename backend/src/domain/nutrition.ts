/** Nutrition rules. Fixed and explainable: no AI, no guessing. The prototype's nutri.js follows the same rules. */
export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fibre', 'sugar', 'satFat', 'sodiumMg', 'calciumMg', 'ironMg', 'magnesiumMg', 'potassiumMg', 'vitaminCMg', 'vitaminAUg', 'folateUg', 'b12Ug'] as const;
export type Nutrient = typeof NUTRIENTS[number];
export type Food = Record<Nutrient, number | null> & { verified: boolean; group: string | null };
export interface Person { weightKg: number | null; heightCm: number | null; age: number | null; gender: string | null; goals: string[]; daysPerWeek: number; experience: string | null }
export interface Target { kcal: number; protein: number; carbs: number; fat: number; source: 'custom' | 'estimate' | 'general_guide'; assumptions: string[] }

/** Beginners get fewer days than they ask for, so joints and muscles can recover. */
export const trainingDays = (p: Pick<Person, 'daysPerWeek' | 'experience'>) => Math.min(p.daysPerWeek, p.experience === 'complete_beginner' ? 3 : p.experience === 'beginner' ? 4 : 6);
const NOT_MEDICAL = 'This is an estimate, not medical advice. If you are pregnant, have a health condition or have had an eating disorder, ask a doctor or dietitian first.';

export function estimateTarget(p: Person): Target {
  if (!p.weightKg || !p.heightCm || !p.age) return { kcal: 2000, protein: 50, carbs: 275, fat: 78, source: 'general_guide', assumptions: ['The general 2,000 kcal guide from US food labels. It is not about you. Add your height and weight for your own estimate.', NOT_MEDICAL] };
  const has = (g: string) => p.goals.includes(g), m = p.heightCm / 100, bmi = p.weightKg / m / m, days = trainingDays(p), activity = 1.3 + days * .05;
  const known = p.gender === 'male' || p.gender === 'female', rest = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.gender === 'male' ? 5 : p.gender === 'female' ? -161 : -78);
  let change = 1, why = 'No change for your goal.';
  if (has('lose_weight') && p.age < 18) why = 'Calories are not cut for anyone under 18.';
  else if (has('lose_weight') && bmi < 18.5) why = 'Your weight is already low for your height, so calories are not cut. Please talk to a doctor before losing more.';
  else if (has('lose_weight') && has('build_muscle')) [change, why] = [.9, '10% less, to lose fat and build muscle together.'];
  else if (has('lose_weight')) [change, why] = [.85, '15% less, for slow and steady weight loss.'];
  else if (has('gain_weight')) [change, why] = [1.12, '12% more, to gain weight gradually.'];
  else if (has('build_muscle')) [change, why] = [1.07, '7% more, to support building muscle.'];
  const kcal = Math.round(Math.max(rest * activity * change, p.gender === 'male' ? 1500 : 1200) / 10) * 10;
  const perKg = ['build_muscle', 'get_stronger', 'lose_weight', 'gain_weight'].some(has) ? 1.6 : 1.2, protein = Math.round(Math.min(p.weightKg, 25 * m * m) * perKg), fat = Math.round(kcal * .28 / 9);
  return { kcal, protein, fat, carbs: Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)), source: 'estimate', assumptions: [
    `Mifflin-St Jeor formula with ${p.weightKg} kg, ${p.heightCm} cm and age ${p.age}${known ? '' : ', using the midpoint because no gender was given'}.`,
    `Multiplied by ${activity.toFixed(2)} for training ${days} days a week.`, why, `Protein is ${perKg} g per kg of body weight, or of a mid-range weight for your height if that is lower. Fat is 28% of calories. Carbs fill the rest.`, NOT_MEDICAL] };
}

export type Totals = Record<Nutrient, number> & { verifiedShare: number; missing: Nutrient[]; gapKcal: Partial<Record<Nutrient, number>> };
/** A nutrient the source does not give is reported as missing, with how many calories it was missing for, so nobody reads the total as complete. */
export function total(items: { food: Food; grams: number }[]): Totals {
  const t = Object.fromEntries(NUTRIENTS.map(n => [n, 0])) as Record<Nutrient, number>, gap: Partial<Record<Nutrient, number>> = {}; let verified = 0;
  for (const { food, grams } of items) { for (const n of NUTRIENTS) { if (food[n] == null) gap[n] = (gap[n] ?? 0) + (food.kcal ?? 0) * grams / 100; else t[n] += food[n] * grams / 100; } if (food.verified) verified += (food.kcal ?? 0) * grams / 100; }
  const share = t.kcal ? verified / t.kcal : 1;
  for (const n of NUTRIENTS) t[n] = Math.round(t[n] * 100) / 100;
  return { ...t, verifiedShare: Math.round(share * 100) / 100, missing: Object.keys(gap) as Nutrient[], gapKcal: gap };
}

/** Recommended daily amounts for adults and teens, US National Institutes of Health; fibre from WHO. Unknown gender uses the higher figure. */
export function needs(gender: string | null, age: number | null): Partial<Record<Nutrient, number>> {
  const m = gender === 'male', f = gender === 'female', old = (age ?? 30) > 50, teen = (age ?? 30) < 19;
  return { fibre: 25, calciumMg: teen ? 1300 : old && !m ? 1200 : 1000, ironMg: m ? (teen ? 11 : 8) : old ? 8 : teen ? 15 : 18, magnesiumMg: f ? 310 : 400, potassiumMg: f ? 2600 : 3400, vitaminCMg: f ? 75 : 90, vitaminAUg: f ? 700 : 900, folateUg: 400, b12Ug: 2.4 };
}
export interface Finding { key: string; kind: 'over' | 'under' | 'high' | 'low'; average: number; guide: number; days?: number; source: string }
/** Needs three days with at least 800 kcal logged. A nutrient is judged only when at least 80% of the calories came from foods that list it. */
export function readWeek(days: Totals[], target: Target, need: Partial<Record<Nutrient, number>>) {
  const full = days.filter(d => d.kcal >= 800), n = full.length, base = { fullDays: n, neededDays: 3, enough: n >= 3 };
  if (!base.enough) return { ...base, average: null, findings: [] as Finding[], mineralsJudged: false };
  const avg = (k: Nutrient) => full.reduce((s, d) => s + d[k], 0) / n, round = (v: number) => Math.round(v * 10) / 10, kcal = avg('kcal'), out: Finding[] = [];
  const over = full.filter(d => d.kcal > target.kcal * 1.1).length, under = full.filter(d => d.kcal < target.kcal * .9).length, lowP = full.filter(d => d.protein < target.protein * .85).length;
  if (over > n / 2) out.push({ key: 'kcal', kind: 'over', average: round(kcal), guide: target.kcal, days: over, source: 'your target' });
  else if (under > n / 2) out.push({ key: 'kcal', kind: 'under', average: round(kcal), guide: target.kcal, days: under, source: 'your target' });
  if (lowP > n / 2) out.push({ key: 'protein', kind: 'low', average: round(avg('protein')), guide: target.protein, days: lowP, source: 'your target' });
  const cover = (k: Nutrient) => 1 - full.reduce((s, d) => s + (d.gapKcal[k] ?? 0), 0) / (kcal * n);
  if (cover('sodiumMg') >= .8 && avg('sodiumMg') > 2000) out.push({ key: 'sodiumMg', kind: 'high', average: round(avg('sodiumMg')), guide: 2000, source: 'WHO' });
  const sat = avg('satFat') * 900 / kcal; if (cover('satFat') >= .8 && sat > 10) out.push({ key: 'satFatPercent', kind: 'high', average: round(sat), guide: 10, source: 'WHO' });
  for (const [k, v] of Object.entries(need) as [Nutrient, number][]) if (cover(k) >= .8 && avg(k) / cover(k) < v * .7) out.push({ key: k, kind: 'low', average: round(avg(k)), guide: v, source: k === 'fibre' ? 'WHO' : 'US NIH' });
  return { ...base, average: Object.fromEntries(NUTRIENTS.map(k => [k, round(avg(k))])), findings: out, mineralsJudged: cover('ironMg') >= .8 };
}
