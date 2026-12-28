// Nutrition rules. Nothing here touches the page. Food numbers are USDA's; every threshold below names its source.
import { FOODS } from './foods.js';
import { S, program } from './store.js';
import { day, dkey } from './ui.js';

export const food = id => FOODS.find(f => f.id === id) || S.myfoods.find(f => f.id === id);
export const NKEYS = ['k', 'p', 'c', 'f', 'fi', 'su', 'sf', 'na', 'ca', 'fe', 'mg', 'po', 'vc', 'va', 'fo', 'b12'];
// Name, unit, FDA Daily Value, what the body uses it for.
export const NUT = {
  p: ['Protein', 'g', 50, 'builds and repairs muscle'], fi: ['Fibre', 'g', 28, 'helps digestion and keeps you full'], ca: ['Calcium', 'mg', 1300, 'needed for bones and teeth'], fe: ['Iron', 'mg', 18, 'helps blood carry oxygen'],
  mg: ['Magnesium', 'mg', 420, 'used by muscles and nerves'], po: ['Potassium', 'mg', 4700, 'helps balance the effect of sodium'], vc: ['Vitamin C', 'mg', 90, 'helps you absorb iron from plants'], va: ['Vitamin A', 'µg', 900, 'needed for vision and immunity'],
  fo: ['Folate', 'µg', 400, 'needed to make new cells'], b12: ['Vitamin B12', 'µg', 2.4, 'needed for nerves and blood cells'],
};
/* Total any list of logged foods. "known" says how much of the energy comes from foods with full USDA data. */
export function sum(list) {
  const t = Object.fromEntries(NKEYS.map(k => [k, 0])); let free = 0; const gap = {};
  for (const x of list) { const f = food(x.id); if (!f) continue; const m = f.g * x.q / 100; for (const k of NKEYS) if (f[k] == null) gap[k] = (gap[k] || 0) + f.k * m; else t[k] += f[k] * m; if (FREE(f)) free += (f.su ?? 0) * m; }
  t.free = free; t.gap = gap; return t; // gap: calories from foods that don't list a nutrient
}
const FREE = f => f.group === 'Sweets' || f.id === 2710541; // foods whose sugar is nearly all added
/* ---------- daily log ---------- */
export function rollover() { const k = dkey(); if (S.foodDay === k) return; if (S.foodDay && (S.food.length || S.water)) S.hist[S.foodDay] = { f: S.food, w: S.water }; S.food = []; S.water = 0; S.foodDay = k; const old = dkey(day(-90)); for (const d in S.hist) if (d < old) delete S.hist[d]; }
export const dayLog = k => k === dkey() ? { f: S.food, w: S.water } : S.hist[k] ?? { f: [], w: 0 };
export const dayEdit = k => k === dkey() ? S.food : (S.hist[k] ??= { f: [], w: 0 }).f;
export const lastDays = n => Array.from({ length: n }, (_, i) => { const d = day(i - n + 1), k = dkey(d); return { ...sum(dayLog(k).f), d, key: k, today: k === dkey(), n: dayLog(k).f.length, w: dayLog(k).w }; });

/* ---------- targets: Mifflin-St Jeor, shown with every assumption ---------- */
const LABEL = { k: 2000, p: 50, c: 275, f: 78 };
export const bodyKnown = (u = S.user) => !!(u.kg && u.cm && u.age);
export function estimate(u = S.user) {
  if (!bodyKnown(u)) return { ...LABEL, src: 'label', why: ['This is the general 2,000 kcal guide printed on US food labels. It isn’t about you. Add your age, height and weight for your own estimate.'] };
  const g = x => u.goals.includes(x), m = u.cm / 100, bmi = u.kg / m / m, base = 10 * u.kg + 6.25 * u.cm - 5 * u.age + (u.sex === 'm' ? 5 : u.sex === 'f' ? -161 : -78), days = program(u).days, act = 1.3 + days * .05, why = [];
  let adj = 1, say = 'No change for your goal, so this should hold your weight steady.';
  if (g('Lose weight') && (bmi < 18.5 || u.age < 18)) say = u.age < 18 ? 'We don’t cut calories for anyone under 18, so this holds your weight steady.' : 'Your weight is already low for your height, so we haven’t cut calories. Please talk to a doctor before losing more.';
  else if (g('Lose weight') && g('Build muscle')) [adj, say] = [.9, '10% less, because you want to lose fat and build muscle together.'];
  else if (g('Lose weight')) [adj, say] = [.85, '15% less, for slow and steady weight loss.'];
  else if (g('Gain weight')) [adj, say] = [1.12, '12% more, to gain weight gradually.'];
  else if (g('Build muscle')) [adj, say] = [1.07, '7% more, to support building muscle.'];
  const k = Math.round(Math.max(base * act * adj, u.sex === 'm' ? 1500 : 1200) / 10) * 10;
  const per = ['Build muscle', 'Get stronger', 'Lose weight', 'Gain weight'].some(g) ? 1.6 : 1.2, ref = Math.min(u.kg, 25 * m * m), p = Math.round(ref * per), f = Math.round(k * .28 / 9);
  why.push(`At rest you use about ${Math.round(base / 10) * 10} kcal a day. That’s the Mifflin-St Jeor formula with ${u.kg} kg, ${u.cm} cm and age ${u.age}${u.sex === 'm' || u.sex === 'f' ? '' : ', using the midpoint because you didn’t give a gender'}.`, `We multiply by ${act.toFixed(2)} for training ${days} ${days === 1 ? 'day' : 'days'} a week and an ordinary day otherwise.`, say, `Protein is ${per} g for each kilogram${ref < u.kg ? ' of a mid-range weight for your height' : ''}. Fat is 28% of calories. Carbs fill the rest.`);
  return { k, p, f, c: Math.max(0, Math.round((k - p * 4 - f * 9) / 4)), src: 'estimate', why };
}
export const target = () => S.target ? { ...S.target, src: 'custom', why: ['You set these numbers yourself.'] } : estimate();
export const SRCNAME = { custom: 'Set by you', estimate: 'Our estimate', label: 'General guide' };
export const waterGoal = () => S.waterGoal || (S.user.sex === 'm' ? 8 : S.user.sex === 'f' ? 6 : 7); // EFSA adequate intake, about 80% from drinks, in 250 ml glasses

/* ---------- what suits this person ---------- */
export const DIETS = ['Everything', 'Vegetarian', 'Vegan', 'Pescatarian', 'Eggs, no meat'];
const NOT = { Vegetarian: 'mse', Vegan: 'msed', Pescatarian: 'm', 'Eggs, no meat': 'ms' };
export const ALLERGENS = [['milk', 'Milk'], ['egg', 'Egg'], ['gluten', 'Gluten or wheat'], ['nuts', 'Nuts'], ['fish', 'Fish']];
export function clash(f, u = S.user) { const hit = f.al.filter(a => u.allergies.includes(a)); if (hit.length) return `Usually contains ${hit.map(a => ALLERGENS.find(x => x[0] === a)[1].toLowerCase()).join(' and ')}, which you avoid`; return f.kind && (NOT[u.diet] || '').includes(f.kind) ? `Not ${u.diet === 'Eggs, no meat' ? 'meat-free' : u.diet.toLowerCase()}` : ''; }
export const swapsFor = f => (f.swaps || []).map(food).filter(x => x && !clash(x));
/* Best everyday foods for one nutrient, from foods this person eats. */
export const picks = (k, n = 3) => FOODS.filter(f => !['Fast food', 'Sweets', 'Snacks', 'Drinks'].includes(f.group) && !clash(f) && f[k] && f.k * f.g / 100 < 420).map(f => [f, f[k] * f.g / 100]).sort((a, b) => b[1] - a[1]).filter((x, i, a) => a.findIndex(y => y[0].name.split(',')[0].split(' ')[0] === x[0].name.split(',')[0].split(' ')[0]) === i).slice(0, n);

/* ---------- reading one food ---------- */
// "High" per 100 g follows the UK front-of-pack labels; drinks use half. FDA calls 20% of a Daily Value per serving high, and 10% a good source.
const HIGH = [['f', 17.5, 'fat', 'g'], ['sf', 5, 'saturated fat', 'g'], ['su', 22.5, 'sugar', 'g'], ['na', 600, 'sodium', 'mg']];
export function read(f, q = 1) {
  const m = f.g * q / 100, good = [], mind = [], t = target();
  for (const k in NUT) { const v = f[k]; if (v == null) continue; const pct = v * f.g / NUT[k][2]; if (pct >= 10) good.push([pct, `${pct >= 20 ? 'High in' : 'A good source of'} ${NUT[k][0].toLowerCase().replace(/ (a|c|b12)$/, x => x.toUpperCase())}`, NUT[k][3], `${Math.round(pct)}%`]); }
  for (const [k, lim, n, u] of HIGH) { const v = f[k], l = f.group === 'Drinks' ? lim / 2 : lim; if (!f.mine && v != null && v > l) mind.push(`High in ${n}: ${v < 10 ? +v.toFixed(1) : Math.round(v)} ${u} in every 100 g.${n === 'fat' && f.group === 'Nuts' ? ' In nuts it’s mostly unsaturated, so portion size is what matters.' : n === 'fat' && f.kind === 's' ? ' In oily fish it’s mostly unsaturated.' : ''}`); }
  if (f.id === 2710541) mind.push(`One can holds about ${Math.round(f.su * f.g / 100)} g of sugar. WHO suggests staying under 50 g a day.`);
  const share = f.k * m / t.k; if (share >= .25) mind.push(`This portion is ${Math.round(share * 100)}% of your calories for the day.`);
  const treat = f.group === 'Sweets' || mind.some(x => /^High in (sugar|saturated|sodium|salt)/.test(x)); // no praise for a trace of iron in a cookie
  return { good: good.filter(g => !treat || (f.group !== 'Sweets' && g[0] >= 20)).sort((a, b) => b[0] - a[0]).slice(0, 4), mind, clash: clash(f) };
}

/* ---------- reading the week ---------- */
// Recommended daily amounts for adults, US National Institutes of Health. Unknown gender uses the higher figure.
export function needs(u = S.user) { const m = u.sex === 'm', old = u.age > 50, teen = u.age && u.age < 19; return { fi: 25, ca: teen ? 1300 : old && !m ? 1200 : 1000, fe: m ? (teen ? 11 : 8) : old ? 8 : teen ? 15 : 18, mg: m ? 400 : u.sex === 'f' ? 310 : 400, po: m ? 3400 : u.sex === 'f' ? 2600 : 3400, vc: u.sex === 'f' ? 75 : 90, va: u.sex === 'f' ? 700 : 900, fo: 400, b12: 2.4 }; }
export const LONG = {
  na: 'Over years, a lot of sodium is linked to raised blood pressure, which raises the risk of heart disease and stroke.', sf: 'Over years, a lot of saturated fat can raise LDL cholesterol, a risk factor for heart disease.', free: 'Eating a lot of added sugar over time is linked to tooth decay and unwanted weight gain.',
  fi: 'People who eat more fibre over the years tend to have lower rates of heart disease, type 2 diabetes and bowel cancer.', ca: 'Bones need calcium throughout life. Very low intake over many years is linked to weaker bones.', fe: 'Going without enough iron for a long time can lead to iron deficiency. Only a blood test can show that.', mg: 'Most people get enough by eating whole grains, nuts and pulses often.', po: 'Diets rich in potassium are linked to healthier blood pressure.',
  vc: 'Very low intake for weeks can cause problems, but one or two pieces of fruit a day usually covers it.', va: 'Orange and dark green vegetables cover this for most people.', fo: 'Folate matters most before and during early pregnancy. A doctor can advise on that.', b12: 'B12 comes almost only from animal foods, so vegans usually need fortified food or a supplement.',
  over: 'Eating above what you use for months usually means gaining weight.', under: 'Eating far below what you use for a long time can mean tiredness and lost muscle.', p: 'Getting too little protein for long makes it harder to keep muscle, especially while losing weight.',
};
export function week() {
  const all = lastDays(8).slice(0, 7), full = all.filter(d => d.n), days = full.filter(d => d.k >= 800), t = target(), n = days.length;
  const out = { all, n, partial: full.length - n, t, enough: n >= 3, flags: [], good: [] }; if (!out.enough) return out;
  const avg = Object.fromEntries([...NKEYS, 'free'].map(k => [k, days.reduce((a, d) => a + d[k], 0) / n])); out.avg = avg;
  const over = days.filter(d => d.k > t.k * 1.1).length, under = days.filter(d => d.k < t.k * .9).length, lowP = days.filter(d => d.p < t.p * .85).length, add = (key, title, body, tip) => out.flags.push({ key, title, body, tip, long: LONG[key] }), pc = v => Math.round(v * 100) + '%', names = k => picks(k).map(([f]) => f.name.split(',')[0].split(' (')[0].toLowerCase());
  if (over > n / 2) add('over', 'Above your calories', `${over} of ${n} days went more than 10% over. Your average was ${Math.round(avg.k).toLocaleString('en')} kcal.`, 'Look at drinks and fried sides first. They add calories without filling you up.');
  else if (under > n / 2) add('under', 'Below your calories', `${under} of ${n} days fell more than 10% short. Your average was ${Math.round(avg.k).toLocaleString('en')} kcal.`, 'If you logged everything, add one snack a day. If you didn’t, log the small things too.');
  else out.good.push('Calories were close to target on most days');
  if (lowP > n / 2) add('p', 'Short on protein', `${lowP} of ${n} days fell short. You averaged ${Math.round(avg.p)} g of ${t.p} g.`, `Try ${names('p').join(', ')}.`); else out.good.push('Protein was on track');
  const cover = k => 1 - days.reduce((a, d) => a + (d.gap[k] || 0), 0) / (avg.k * n); out.known = cover('fe') >= .8;
  if (cover('na') >= .8 && avg.na > 2000) add('na', 'High in sodium', `About ${Math.round(avg.na / 100) * 100} mg a day. WHO suggests under 2,000 mg. Salt you add yourself isn’t counted here.`, 'Go lighter on crisps, fast food and salted gravy, and taste before you add salt.');
  if (cover('sf') >= .8 && avg.sf * 9 / avg.k > .1) add('sf', 'High in saturated fat', `${pc(avg.sf * 9 / avg.k)} of your calories. WHO suggests no more than 10%.`, 'Grill instead of fry, and cook with vegetable oil in place of ghee or butter.');
  if (avg.free * 4 / avg.k > .1) add('free', 'A lot of added sugar', `About ${Math.round(avg.free)} g a day from sweets and soft drinks alone. WHO suggests keeping it under 10% of calories.`, 'Swap one soft drink a day for water or tea without sugar.');
  const need = needs(); for (const [k, v] of Object.entries(need).map(([k, v]) => [k, cover(k) >= .8 ? avg[k] / cover(k) / v : 1]).filter(x => x[1] < .7).sort((a, b) => a[1] - b[1]).slice(0, 4)) add(k, `Low in ${NUT[k][0].toLowerCase().replace(/ (a|c|b12)$/, x => x.toUpperCase())}`, `About ${pc(v)} of the recommended amount: ${avg[k] < 10 ? avg[k].toFixed(1) : Math.round(avg[k])} of ${need[k]} ${NUT[k][1]} a day.`, `Try ${names(k).join(', ')}.`);
  if (avg.fi >= 25) out.good.push('Fibre met the WHO guide');
  return out;
}
export const SOURCES = [['WHO, healthy diet', 'https://www.who.int/news-room/fact-sheets/detail/healthy-diet'], ['US NIH, nutrient recommendations', 'https://ods.od.nih.gov/HealthInformation/nutrientrecommendations.aspx'], ['US FDA, Daily Values', 'https://www.fda.gov/food/nutrition-facts-label/daily-value-nutrition-and-supplement-facts-labels'], ['USDA FoodData Central', 'https://fdc.nal.usda.gov/']];
