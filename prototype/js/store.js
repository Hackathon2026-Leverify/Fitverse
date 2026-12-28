// State and domain rules. Nothing in this file touches the page.
import { GYMS, PLANS, HIST, exo, EQUIP, FACIL, ROUTINES } from './data.js';
import { sum, target, rollover } from './nutri.js';
import { hexXY, xyHex, DIRS, places } from './map.js';
import { dkey, day, hour } from './ui.js';

const KEY = 'fitverse.proto.1';
// Six earlier days for the sample athlete, so trends have something to read. [breakfast, lunch, dinner, snacks] of [USDA id, servings].
const WEEK = [
  [[[2707715, 1], [2707159, 1], [2710506, 1]], [[2706538, 1.5]], [[2706437, 1], [2707713, 2]], [[2710541, 1], [2709224, 1]]],
  [[[2707154, 2], [2707713, 1], [2710506, 1]], [[2707424, 1], [2708408, 1]], [[2705968, 1.5], [2707713, 2]], [[2705418, .5]]],
  [[[2707715, 1], [2710506, 1]], [[2706890, 1], [2709461, 1], [2710541, 1]], [[2706388, 1], [2707613, .5]], [[2707909, 1]]],
  [[[2708389, 1], [2709224, 1]], [[2706538, 1.5]], [[2705968, 1], [2708408, 1]], [[2707486, 1]]],
  [[[2707159, 2], [2707598, 2], [2710506, 1]], [[2707415, 1], [2707713, 2]], [[2706490, 1.5]], [[2708730, 1], [2710541, 1]]],
  [[[2707154, 2], [2707715, 1], [2710506, 1]], [[2706437, 1], [2708408, 1]], [[2705968, 1.5], [2707713, 2], [2709719, 1]], [[2709215, 1]]],
];
const sampleWeek = () => Object.fromEntries(WEEK.map((m, i) => [dkey(day(i - 6)), { w: 3 + i % 3, f: m.flatMap((l, k) => l.map(([id, q]) => ({ meal: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'][k], id, q }))) }]));
const ago = n => day(-n).toISOString();
const fresh = () => ({
  user: { name: 'Zara Malik', city: 'Lahore', country: 'PK', sex: 'f', age: 27, kg: 63.4, cm: 167, goals: ['Get stronger'], level: 'Intermediate', now: 'Gym', where: 'Gym', mins: 60, style: ['Weights'], diet: 'Everything', allergies: [], restrict: [], meals: 3, habits: ['Eat out often'], ngoal: 'Hit my protein', facil: [], assumed: [], budget: 9000, km: 5, time: 'Evening', days: 4, vibe: 'Quiet', tier: 'Either', env: 'Mixed', equip: [0, 1, 2], pt: false, multi: true },
  x: 97, y: 0, points: 2340, charge: 150, xp: 3480, streak: 23, lastTrain: dkey(day(-1)), week: [52, 34, 47, 61, 28, 38, 44].map((m, i) => { const t = (new Date().getDay() + 6) % 7; return i < t && (i === t - 1 || i !== 1) ? m : 0; }),
  weights: [[ago(56), 65.2], [ago(42), 64.8], [ago(28), 64.4], [ago(14), 63.9], [ago(3), 63.4]],
  saved: ['still-movement'], pass: { plan: 'premium', used: 7, renews: day(12).toISOString(), auto: true, log: [['iron-hall', ago(1)], ['canal-strength', ago(3)], ['iron-hall', ago(6)], ['still-movement', ago(9)], ['the-cage', ago(12)], ['iron-hall', ago(14)], ['canal-strength', ago(17)]], pay: [[ago(18), 8900, 'Premium, monthly'], [ago(48), 8900, 'Premium, monthly']] },
  session: null, done: [], routines: [], prs: { bench: 76, squat: 105, deadlift: 126, ohp: 47.5, row: 69.7 },
  food: [{ meal: 'Breakfast', id: 2707154, q: 2 }, { meal: 'Breakfast', id: 2707715, q: 1 }, { meal: 'Lunch', id: 2706538, q: 1.5 }], water: 4, target: null, foodDay: dkey(), waterGoal: null, myfoods: [], hist: sampleWeek(),
  ob: { done: false, at: 0 }, draft: null, own: false, consent: { body: ago(60), food: ago(60) },
  zones: {}, took: 0, takenAt: {}, join: ['c1', 'c2'], reps: {}, notes: {}, posts: [], blocked: [], groups: ['Canal Crew'], books: [], redeemed: [], reviews: {},
  privacy: { profile: true, workouts: true, zones: false }, asks: [], follow: ['Sana Mir', 'Hira Javed'],
});
export let S = fresh();
try { const o = JSON.parse(localStorage.getItem(KEY)); if (o?.user) { S = { ...S, ...o, user: { ...S.user, ...o.user } }; if (o.user.goal && !o.user.goals) S.user.goals = [{ 'Weight loss': 'Lose weight', 'Muscle building': 'Build muscle', Bodybuilding: 'Build muscle', 'Strength training': 'Get stronger', 'Athletic performance': 'Build endurance' }[o.user.goal] || 'Improve fitness']; if (!o.hist) S.foodDay = dkey(); } } catch { }
export const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { } };
export const reset = () => { S = fresh(); save(); };
rollover();

/* a new person: an empty record of their own. Only the crew, its land and the trial pass stay as samples. */
export const blank = () => ({ name: '', country: '', city: '', sex: null, age: null, kg: null, cm: null, goals: [], level: null, now: null, days: null, mins: null, time: null, where: null, style: [], diet: null, allergies: [], restrict: [], meals: null, habits: [], ngoal: null, km: null, budget: null, tier: null, vibe: null, env: null, facil: [], equip: [], pt: false, multi: true });
const ASSUME = { name: ['Athlete'], level: ['Beginner', 'beginner level'], now: ['Starting'], days: [3, '3 training days a week'], mins: [45, '45 minutes a session'], time: ['Evening', 'evening training'], where: ['Gym', 'training in a gym'], diet: ['Everything', 'no diet limits'], meals: [3, '3 meals a day'], ngoal: ['Balanced eating'], km: [5, 'gyms within 5 km'], budget: [9000, 'a Rs 9,000 gym budget'], tier: ['Either'], vibe: ['Any'], env: ['Mixed', 'mixed gyms'] };
export function join() {
  const u = { ...blank(), ...S.draft }, was = S.own; u.assumed = []; if (!u.goals.length) { u.goals = ['Improve fitness']; u.assumed.push('general fitness as your goal'); }
  for (const k in ASSUME) if (u[k] == null || u[k] === '') { u[k] = ASSUME[k][0]; if (ASSUME[k][1]) u.assumed.push(ASSUME[k][1]); }
  const consent = S.consent; if (!was) { S = { ...fresh(), own: true, points: 0, charge: 100, xp: 0, streak: 0, lastTrain: null, week: [0, 0, 0, 0, 0, 0, 0], weights: [], saved: [], prs: {}, food: [], water: 0, hist: {}, join: [], follow: [], pass: { plan: 'premium', used: 0, renews: day(30).toISOString(), auto: false, log: [], pay: [] } }; if (u.kg) S.weights = [[new Date().toISOString(), u.kg]]; }
  else if (u.kg && u.kg !== S.user.kg) S.weights.push([new Date().toISOString(), u.kg]);
  S.user = u; S.consent = consent; S.today = null; S.draft = null; S.ob = { done: true, at: 0 }; save();
}

/* gyms */
// Between midnight and 7 am nearly every sample gym is shut, so the prototype shows 6 pm instead.
export const lateNight = () => new Date().getHours() < 7;
export const nowH = () => lateNight() ? 18 : new Date().getHours();
export const km = g => Math.hypot(g.x - S.x, g.y - S.y) * 4 / 1000;
export const isOpen = (g, h = nowH()) => g.hours.some(s => h >= s[0] && h < s[1]);
export const access = (g, h = nowH()) => g.hours.find(s => h >= s[0] && h < s[1])?.[2];
export const crowdAt = (g, h = nowH()) => g.src === 'none' ? null : g.crowd[h];
export const lvl = c => c == null ? null : c < 40 ? 'Quiet' : c < 70 ? 'Steady' : 'Packed';
export const SRC = { live: 'Live from check-ins', est: 'Estimate from past weeks', none: 'Not shared by this gym' };
const SLOT = { Morning: 8, Midday: 13, Evening: 18, Night: 21 };
export const slotH = () => SLOT[S.user.time];
export const canEnter = (g, u = S.user) => g.hours.some(s => s[2] === 'mixed' || (s[2] === 'women') === (u.sex === 'f') || u.sex === 'x');

// Gym match. Weights sum to 100. Each part also yields a plain reason, for or against.
export function match(g) {
  const u = S.user, yes = [], no = []; let t = 0; const d = km(g), h = slotH(), c = crowdAt(g, h);
  if (g.price <= u.budget) { t += 25; yes.push([25, `Rs ${(u.budget - g.price).toLocaleString('en')} under your budget`]); } else { const over = g.price / u.budget - 1; t += Math.max(0, 25 - over * 60); no.push(`Rs ${(g.price - u.budget).toLocaleString('en')} over your budget`); }
  if (d <= u.km) { t += 20 - 8 * d / u.km; yes.push([20 - 8 * d / u.km, `${d.toFixed(1)} km away`]); } else { t += Math.max(0, 12 - (d - u.km) * 3); no.push(`${d.toFixed(1)} km away, past your ${u.km} km limit`); }
  const has = u.equip.filter(e => g.equip.includes(e)); if (u.equip.length) { t += (u.facil.length ? 12 : 18) * has.length / u.equip.length; has.length === u.equip.length ? yes.push([18, `has ${has.map(e => EQUIP[e].toLowerCase()).join(', ')}`]) : no.push(`no ${u.equip.filter(e => !g.equip.includes(e)).map(e => EQUIP[e].toLowerCase()).join(' or ')}`);  } else t += 12;
  if (u.facil.length) { const f = u.facil.filter(e => g.facil.includes(e)); t += 6 * f.length / u.facil.length; f.length === u.facil.length ? yes.push([11, `has ${f.map(e => FACIL[e] === 'AC' ? 'AC' : FACIL[e].toLowerCase()).join(', ')}`]) : no.push(`no ${u.facil.filter(e => !g.facil.includes(e)).map(e => FACIL[e] === 'AC' ? 'AC' : FACIL[e].toLowerCase()).join(' or ')}`); }
  if (c != null) { const fit = u.vibe === 'Quiet' ? 1 - c / 100 : u.vibe === 'Energetic' ? c / 100 : .8; t += 15 * fit; if (fit > .5 && u.vibe !== 'Any') yes.push([15 * fit, u.vibe === 'Quiet' ? `usually ${c}% full at ${hour(h)}` : `lively at ${hour(h)}`]); else if (u.vibe === 'Quiet') no.push(`usually ${c}% full at ${hour(h)}`); } else if (g.src === 'none') { t += 6; no.push('no crowd data'); }
  const who = access(g, h), sexOK = !who ? false : who === 'mixed' || (who === 'women') === (u.sex === 'f') || u.sex === 'x';
  if (sexOK) { t += 8; if (u.env === 'Women only' && who === 'women') { t += 5; yes.push([16, 'women-only when you train']); } else if (u.env === 'Mixed' && who === 'mixed') t += 5; } else no.push(who ? `${who}-only when you like to train` : `closed at ${hour(h)}`);
  t += (g.rating - 3.5) / 1.5 * 9; if (u.multi && g.passport) { t += 2; yes.push([3, 'on Gym Passport']); }
  if (u.pt && g.trainers) t += 2; if (u.tier !== 'Either' && (u.tier === 'Premium') === (g.price >= 9000)) t += 3;
  if (!canEnter(g)) t = Math.min(t, 10);
  return { score: Math.round(Math.max(5, Math.min(99, t))), yes: yes.sort((a, b) => b[0] - a[0]).map(r => r[1]), no };
}
export const F0 = { q: '', max: 20000, km: 15, rating: 0, crowd: 'Any', who: 'Any', tier: 'Any', equip: [], facil: [], open: false, pass: false, pt: false, sort: 'Best match' };
export function findGyms(f) {
  const q = f.q.trim().toLowerCase();
  const r = GYMS.filter(g => (!q || `${g.name} ${g.area}`.toLowerCase().includes(q)) && g.price <= f.max && km(g) <= f.km && g.rating >= f.rating && (f.crowd === 'Any' || lvl(crowdAt(g)) === f.crowd)
    && (f.who === 'Any' || g.hours.some(s => s[2] === (f.who === 'Women-only hours' ? 'women' : 'men'))) && (f.tier === 'Any' || (f.tier === 'Premium') === (g.price >= 9000)) && f.equip.every(e => g.equip.includes(e)) && f.facil.every(e => g.facil.includes(e)) && (!f.open || isOpen(g)) && (!f.pass || g.passport) && (!f.pt || g.trainers))
    .map(g => ({ g, m: match(g) }));
  const by = { 'Best match': (a, b) => b.m.score - a.m.score, Nearest: (a, b) => km(a.g) - km(b.g), Cheapest: (a, b) => a.g.price - b.g.price, 'Top rated': (a, b) => b.g.rating - a.g.rating, Quietest: (a, b) => (crowdAt(a.g) ?? 101) - (crowdAt(b.g) ?? 101) };
  return r.sort(by[f.sort]);
}

/* passport */
export const plan = () => PLANS.find(p => p.id === S.pass.plan);
export const left = () => Math.max(0, plan().visits - S.pass.used);
export function checkIn(g) {
  if (!g.passport) return { ok: false, why: `${g.name} isn’t a Passport gym.` };
  if (g.passport > plan().tier) return { ok: false, why: `${g.name} needs the ${PLANS[g.passport - 1].name} plan.` };
  if (S.pass.log.some(l => dkey(new Date(l[1])) === dkey())) return { ok: false, why: 'You’ve already checked in today. Passport allows one visit a day.' };
  if (!left()) return { ok: false, why: 'No visits left this month.' };
  if (!isOpen(g)) return { ok: false, why: `${g.name} is closed right now.` };
  const w = access(g); if (w !== 'mixed' && S.user.sex !== 'x' && (w === 'women') !== (S.user.sex === 'f')) return { ok: false, why: `${g.name} is ${w}-only at this hour.` };
  S.pass.used++; S.pass.log.unshift([g.id, new Date().toISOString()]); earn(60); save(); return { ok: true };
}

/* points: capped daily so nobody can farm them */
export const CAP = 300;
export function earn(n) { const k = dkey(); if (S.capDay !== k) { S.capDay = k; S.capped = 0; } const a = Math.max(0, Math.min(n, CAP - S.capped)); S.capped += a; S.points += a; S.charge += a; S.xp += a; return a; }
export const level = () => { const n = Math.floor(S.xp / 400) + 1; return { n, into: S.xp % 400, of: 400 }; };

/* workout */
export const e1rm = (w, r) => r <= 1 ? w : w * (1 + r / 30); // Epley
export const startW = e => ({ bar: 20, db: S.user.level === 'Advanced' ? 12 : 5, stack: 15, dist: 1 })[e.load] || 0; // empty bar, light bells: a safe place to begin
// For a real person, never prescribe the sample athlete's weights, and fit the session to the time they have.
export function tune(r) {
  if (!S.own || r.mine || r.id === 'coach' || !r.ex) return r; const per = r.mins / r.ex.length, n = Math.max(2, Math.min(r.ex.length, Math.floor(S.user.mins / per + .15)));
  return { ...r, mins: Math.round(n * per), ex: r.ex.slice(0, n).map(([id, s, reps, w]) => { const e = exo(id); return [id, s, reps, !w ? 0 : e.load === 'dist' ? w : S.prs[id] ? Math.max(startW(e), Math.round(S.prs[id] * .7 / 2.5) * 2.5) : startW(e)]; }) };
}
export function start(routine) { S.session = { name: routine.name, id: routine.id, t0: Date.now(), i: 0, note: '', list: routine.ex.map(([id, n, r, w]) => ({ id, n, r, w, sets: [] })) }; save(); }
export const cur = () => S.session?.list[S.session.i];
export function logSet() {
  const c = cur(), e = exo(c.id); c.sets.push([c.w, c.r]); let pr = false;
  if (['bar', 'db', 'stack'].includes(e.load)) { const v = e1rm(c.w, c.r), best = S.prs[c.id]; if (best && v > best + .05) { pr = true; S.session.pr = [...new Set([...(S.session.pr || []), c.id])]; } if (!best || v > best) S.prs[c.id] = +v.toFixed(1); }
  save(); return pr;
}
export function finish() {
  const s = S.session, sets = s.list.reduce((n, c) => n + c.sets.length, 0), vol = s.list.reduce((n, c) => n + (['bar', 'db', 'stack'].includes(exo(c.id).load) ? c.sets.reduce((a, x) => a + x[0] * x[1] * (exo(c.id).load === 'db' ? 2 : 1), 0) : 0), 0);
  const plan = s.list.reduce((n, c) => n + c.n, 0), first = S.lastTrain !== dkey(); const parts = [['Sets logged', Math.min(sets, 25) * 6], ['Finished the plan', sets >= plan ? 40 : 0], ['Showed up today', first ? 50 : 0], ['Personal records', (s.pr?.length || 0) * 25]].filter(p => p[1]);
  const total = parts.reduce((n, p) => n + p[1], 0), got = earn(total); if (first) { const y = dkey(day(-1)); S.streak = S.lastTrain === y ? S.streak + 1 : 1; S.lastTrain = dkey(); }
  const mins = Math.max(1, Math.round((Date.now() - s.t0) / 60000)); S.week[(new Date().getDay() + 6) % 7] += mins;
  const r = { name: s.name, id: s.id, when: new Date().toISOString(), sets, vol, mins, parts, total, got, pr: s.pr || [], first, list: s.list, note: s.note }; S.done.unshift(r); S.session = null; save(); return r;
}

/* nutrition lives in nutri.js */
export const eaten = (l = S.food) => sum(l);
export { target };

/* territory */
const base = {}; let built;
const seeds = { me: [[97, 0, 330]], a: [[-420, -1050, 760], [300, -1500, 420]], b: [[1080, 620, 640], [1450, -150, 380]], c: [[-1080, 1000, 720], [-300, 1650, 420]] };
export function zones() {
  if (!built) { built = true; for (let r = -14; r <= 14; r++) for (let q = -22; q <= 22; q++) { const [x, y] = hexXY(q, r); if (Math.abs(x) > 2750 || Math.abs(y) > 2400) continue; let own = null, best = 1; for (const k in seeds) for (const [a, b, c] of seeds[k]) { const v = Math.hypot(x - a, y - b) / c + ((q * 31 + r * 17) % 7) * .025; if (v < best) { best = v; own = k; } } base[q + ',' + r] = { own, s: own ? 1 + Math.abs(q * 7 + r * 13) % 4 : 0 }; } }
  return new Proxy(base, { get: (t, k) => S.zones[k] ?? (S.own && t[k]?.own === 'me' ? { own: null, s: 0 } : t[k]) }); // the sample athlete's zones are not yours
}
export const keys = () => { zones(); return Object.keys(base); };
export const mine = () => keys().filter(k => zones()[k].own === 'me');
export const nbrs = k => { const [q, r] = k.split(',').map(Number); return DIRS.map(d => `${q + d[0]},${r + d[1]}`).filter(n => base[n]); };
export function siege() { // one of your border zones is always under pressure until you defend it
  if (S.siege === undefined) { const z = zones(), k = mine().filter(k => nbrs(k).some(n => z[n].own && z[n].own !== 'me')).sort((a, b) => z[a].s - z[b].s)[0]; S.siege = k ? { k, by: nbrs(k).map(n => z[n].own).find(o => o && o !== 'me'), end: Date.now() + 3.4 * 3600e3 } : null; if (k) S.zones[k] = { own: 'me', s: 2 }; save(); }
  return S.siege;
}
export function zoneName(k) { const [q, r] = k.split(',').map(Number), [x, y] = hexXY(q, r); let b, d = 1e9; for (const p of places()) { const e = Math.hypot(p[1] - x, p[2] - y) * (p[3] === 'suburb' ? 1 : 1.8); if (e < d) { d = e; b = p[0]; } } return b ? (d < 130 ? b : `${b} ${['east', 'south', 'west', 'north'][Math.round((Math.atan2(y - places().find(p => p[0] === b)[2], x - places().find(p => p[0] === b)[1]) / Math.PI * 2 + 4)) % 4]}`) : 'Zone ' + k; }
export const COST = { claim: 40, hit: 30, hold: 20 }, CLAIMS = 8;
export function zoneMove(k) {
  const z = zones()[k], near = !z.own && !mine().length || nbrs(k).some(n => zones()[n].own === 'me') || GYMS.some(g => xyHex(g.x, g.y).join() === k && S.pass.log.some(l => l[0] === g.id)), today = S.claimDay === dkey() ? S.claims : 0;
  if (z.own === 'me') return z.s >= 5 ? { do: null, why: 'Fully defended. Nothing to add here.' } : { do: 'hold', cost: COST.hold, label: 'Reinforce' };
  if (!near) return { do: null, why: 'Out of reach. Capture a zone that touches yours, or check in at a gym inside this one.' };
  if (today >= CLAIMS) return { do: null, why: `You’ve made ${CLAIMS} moves today. The limit resets at midnight.` };
  return z.own ? { do: 'hit', cost: COST.hit, label: 'Attack' } : { do: 'claim', cost: COST.claim, label: 'Claim zone' };
}
export function act(k) {
  const m = zoneMove(k); if (!m.do || S.charge < m.cost) return null; const z = { ...zones()[k] }, was = z.own; S.charge -= m.cost; let won = false;
  if (m.do !== 'hold') { if (S.claimDay !== dkey()) { S.claimDay = dkey(); S.claims = 0; } S.claims++; }
  if (m.do === 'hold') z.s++; else if (m.do === 'claim' || z.s <= 1) { z.own = 'me'; z.s = 1; won = true; S.took++; S.takenAt[k] = Date.now(); } else z.s--;
  S.zones[k] = z; let saved = false; if (S.siege?.k === k && z.own === 'me' && z.s >= 4) { S.siege = null; saved = true; } save(); return { ...m, won, was, saved, s: z.s };
}
export const routineOf = id => { const r = [...S.routines, S.coachPlan, ...ROUTINES].filter(Boolean).find(r => r.id === id); return r && tune(r); };
/* the training week: which routines, how often, and why */
export function program(u = S.user) {
  const g = x => u.goals.includes(x), beg = /eginner/.test(u.level), home = u.where === 'Home', cap = u.level === 'Complete beginner' ? 3 : u.level === 'Beginner' ? 4 : 6, days = Math.min(u.days, cap);
  const cardio = g('Build endurance') || u.style.includes('Cardio') || u.style.includes('Intervals'), r = home ? ['home'] : beg ? (u.where === 'Both' ? ['first', 'home'] : ['first']) : cardio && !g('Build muscle') ? ['engine', 'legs', 'engine', 'push'] : u.level === 'Advanced' && g('Get stronger') ? ['heavy', 'pull', 'push', 'legs'] : cardio ? ['push', 'engine', 'pull', 'legs'] : ['push', 'pull', 'legs'];
  const slots = { 1: [2], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] }[days]; return { days, cut: days < u.days, r, week: Array.from({ length: 7 }, (_, i) => { const k = slots.indexOf(i); return k < 0 ? null : r[k % r.length]; }) };
}
export const todayRoutine = () => { const r = S.today && routineOf(S.today); if (r) return r; if (!S.own) return ROUTINES[0]; const p = program(); return routineOf(p.r[S.done.length % p.r.length]); };
export { HIST };
