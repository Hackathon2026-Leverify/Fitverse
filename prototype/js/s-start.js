// First run: a seven-step setup, the personal plan it produces, and Preferences, which reuses the same questions.
import { $, esc, nf, strokes, range, sim, toast, sheet, closeSheet, clamp } from './ui.js';
import { GYMS, EQUIP, FACIL, ROUTINES } from './data.js';
import * as D from './store.js';
import { S, save } from './store.js';
import { target, estimate, bodyKnown, waterGoal, DIETS, ALLERGENS, SRCNAME } from './nutri.js';
import { go, here, redraw } from './nav.js';
import { wordmark } from './logo.js';

const CODES = 'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW'.split(' ');
const names = new Intl.DisplayNames(['en'], { type: 'region' }), country = c => c ? names.of(c) : '';
const LIST = CODES.map(c => [c, country(c)]).sort((a, b) => a[1].localeCompare(b[1]));
const guess = () => { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; return tz === 'Asia/Karachi' ? 'PK' : (navigator.language.split('-')[1] || '').toUpperCase(); };

/* answers go to the draft while setting up, and straight to the profile in Preferences */
const A = () => here().n === 'onboard' ? S.draft : S.user;
const card = (act, on, name, sub = '', cls = '') => `<button class="card ${cls}" data-a="${act}" aria-pressed="${!!on}"><i aria-hidden="true"></i><b>${name}</b>${sub ? `<span>${sub}</span>` : ''}</button>`;
const cards = (k, list, { multi, cls = '', label } = {}) => `<div class="cards ${cls}" role="group" aria-label="${label || k}">${list.map(x => { const [v, n = v, s] = Array.isArray(x) ? x : [x]; const cur = A()[k]; return card(`${multi ? 'qm' : 'qs'}:${k}:${v}`, multi ? cur.includes(v) : cur === v, n, s); }).join('')}</div>`;
const slide = (k, a, b, s, start, unit, label) => { const v = A()[k]; return `<div class="big ${v == null ? 'unset' : ''}" id="b-${k}"><b class="n">${nf2(v ?? start)}</b><span>${unit}</span><em>${v == null ? 'Slide to set' : ''}</em></div>${range('q-' + k, a, b, s, v ?? start, label)}`; };
const nf2 = v => v.toLocaleString('en'), why = t => `<details class="whyq"><summary>Why we ask</summary><p>${t}</p></details>`;
const consent = (k, title, text, inside) => `<button class="consent" role="switch" aria-checked="${!!S.consent[k]}" data-a="consent:${k}"><span class="sw"><i></i><i></i><i></i></span><span><b>${title}</b><span>${text}</span></span></button>${S.consent[k] ? inside() : ''}`;

const P = [
  { s: 0, h: 'What should we call you?', q: () => `<label class="vh" for="q-name">Full name</label><input class="inp huge" id="q-name" data-i="q-name" maxlength="60" autocomplete="name" placeholder="Your name" value="${esc(A().name)}">${why('So the app can greet you, and your Gym Passport can carry your name. A nickname is fine.')}` },
  { s: 0, h: 'Where do you train?', q: () => `<label for="q-country">Country</label><select class="inp" id="q-country" data-i="q-country"><option value="">Choose</option>${LIST.map(([c, n]) => `<option value="${c}" ${A().country === c ? 'selected' : ''}>${n}</option>`).join('')}</select><label for="q-city">City</label><input class="inp" id="q-city" data-i="q-city" maxlength="60" autocomplete="address-level2" placeholder="Your city" value="${esc(A().city)}">${why('To show gyms near you. We ask for your city, never your address, and nobody sees your live location.')}` },
  { s: 0, h: 'About your body', q: () => `${consent('body', 'Use my body numbers', 'Only to estimate your food targets. Turn it off and we delete them.', () => slide('age', 16, 90, 1, 28, 'years old', 'Age') + slide('cm', 130, 215, 1, 170, 'cm tall', 'Height in centimetres') + slide('kg', 35, 200, .5, 70, 'kg now', 'Current weight in kilograms'))}<h3>Gender, if you’d like to say</h3>${cards('sex', [['f', 'Woman'], ['m', 'Man'], ['x', 'Rather not say']], { cls: 'c3', label: 'Gender' })}${why('Age, height and weight feed a standard formula for daily energy. Gender makes it more accurate, and shows gyms and hours you can enter. All of this is optional and never appears on your profile.')}` },
  { s: 1, h: 'What do you want?', hint: 'Pick as many as you like.', q: () => cards('goals', [['Lose weight', , 'Slow and steady'], ['Build muscle', , 'Add size'], ['Gain weight', , 'Eat and grow'], ['Improve fitness', , 'Feel better all round'], ['Get stronger', , 'Lift more'], ['Build endurance', , 'Go for longer'], ['Maintain', 'Stay as I am', 'Keep what I have'], ['General health', , 'Health and wellness']], { multi: 1, label: 'Goals' }) },
  { s: 2, h: 'Where are you starting?', q: () => cards('level', [['Complete beginner', , 'I’ve never trained'], ['Beginner', , 'A few months, on and off'], ['Intermediate', , 'A year or more, and regular'], ['Advanced', , 'Years of planned training']], { cls: 'ladderc', label: 'Experience' }) + '<h3>And right now</h3>' + cards('now', [['Gym', 'I go to a gym'], ['Home', 'I train at home'], ['Starting', 'I’m about to start']], { cls: 'c3', label: 'Right now' }) },
  { s: 3, h: 'How much time?', q: () => `<h3>Days a week</h3><div class="dayp" role="group" aria-label="Days a week">${[1, 2, 3, 4, 5, 6, 7].map(n => `<button data-a="qs:days:${n}" class="${n <= A().days ? 'on' : ''}" aria-pressed="${n === A().days}" aria-label="${n} ${n === 1 ? 'day' : 'days'}"><i></i><span>${n}</span></button>`).join('')}</div>` + slide('mins', 15, 90, 5, 45, 'minutes a session', 'Minutes a session') },
  { s: 3, h: 'How do you like to train?', q: () => '<h3>Where</h3>' + cards('where', [['Gym', 'Gym'], ['Home', 'Home'], ['Both', 'Both']], { cls: 'c3', label: 'Where' }) + '<h3>When</h3>' + cards('time', ['Morning', 'Midday', 'Evening', 'Night'], { cls: 'c4', label: 'Time of day' }) + '<h3>What kind</h3>' + cards('style', ['Weights', 'Cardio', 'Intervals', 'Bodyweight', 'Functional', 'Not sure yet'], { multi: 1, cls: 'c3', label: 'Training style' }) },
  { s: 4, h: 'How do you eat?', q: () => cards('diet', [['Everything', , 'Meat, fish, dairy, eggs'], ['Vegetarian', , 'Dairy, no eggs or meat'], ['Eggs, no meat', , 'Eggs and dairy too'], ['Pescatarian', , 'Fish, no meat'], ['Vegan', , 'Only plants']], { label: 'Diet' }) + '<h3>What matters most with food?</h3>' + cards('ngoal', ['Hit my protein', 'Eat a bit less', 'Eat enough', 'More fibre and veg', 'Cut back on sugar', 'Balanced eating'], { cls: 'c2', label: 'Nutrition goal' }) },
  { s: 4, h: 'Your food habits', q: () => `<h3>Meals a day</h3>${cards('meals', [[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], { cls: 'c5', label: 'Meals a day' })}<h3>Which sound like you?</h3>${cards('habits', ['Cook at home', 'Eat out often', 'Skip breakfast', 'Snack late', 'Soft drinks most days', 'Irregular meals'], { multi: 1, cls: 'c2', label: 'Eating habits' })}${consent('food', 'Remember allergies and food rules', 'Optional. Used only to flag foods. Turn it off and we delete them.', () => `<h3>I avoid</h3>${cards('allergies', ALLERGENS, { multi: 1, cls: 'c3', label: 'Allergies' })}<h3>I also follow</h3>${cards('restrict', ['Halal', 'Kosher', 'Low salt', 'Low sugar'], { multi: 1, cls: 'c2', label: 'Food rules' })}<p class="sm dim">Flags are a guide, not a guarantee. With an allergy, always check the label or ask the kitchen.</p>`)}` },
  { s: 5, h: 'What’s a gym worth to you?', q: () => slide('km', 1, 15, 1, 5, 'km at most', 'Distance in kilometres') + slide('budget', 2500, 20000, 500, 9000, 'rupees a month', 'Monthly budget in rupees') + '<h3>Lean towards</h3>' + cards('tier', ['Budget', 'Premium', ['Either', 'No preference']], { cls: 'c3', label: 'Price range' }) + (A().country && A().country !== 'PK' ? '<p class="sm dim">Our sample gyms are in Lahore, so prices are in Pakistani rupees for now.</p>' : '') },
  { s: 5, h: 'What should it feel like?', q: () => cards('vibe', [['Quiet', , 'Space to think'], ['Energetic', , 'Loud and busy'], ['Any', 'Don’t mind']], { cls: 'c3', label: 'Atmosphere' }) + '<h3>Who’s on the floor</h3>' + cards('env', [['Mixed', 'Everyone'], ['Women only'], ['Men only']], { cls: 'c3', label: 'Who trains there' }) + '<h3>It has to have</h3>' + cards('facil', FACIL.map((n, i) => [i, n]), { multi: 1, cls: 'c4', label: 'Facilities' }) },
];
const STEP = ['You', 'Goals', 'Experience', 'Training', 'Food', 'Gym', 'Your plan'];

/* progress is a barbell: every page you finish slides another plate on */
const PL = [[92, 17], [92, 17], [76, 14], [76, 14], [60, 11], [44, 9]];
const bar = n => { const at = clamp(Math.ceil(n / P.length * 6), 0, 6), side = f => { let x = 46, o = ''; for (let i = 0; i < 6; i++) { const [h, w] = PL[i]; o += `<rect class="${i < at ? 'on' : ''}" x="${f > 0 ? 200 + x : 200 - x - w}" y="${50 - h / 2}" width="${w}" height="${h}" rx="2"/>`; x += w + 3; } return o; }; return `<svg class="obar" viewBox="40 0 320 100" aria-hidden="true"><path d="M46 50h308" stroke="#9CA59A" stroke-width="5"/>${side(1)}${side(-1)}</svg>`; };

function onboard(el, arg) {
  if (arg === 'edit' && !S.draft) { S.draft = { ...D.blank(), ...structuredClone(S.user) }; S.ob.at = 1; save(); }
  const at = S.ob.at;
  if (!S.draft || at < 1) {
    el.innerHTML = `<section class="hello"><div class="hwm">${wordmark()}</div><h1 class="x">Built<br>around<br>you.</h1><div class="hb"><p class="lead">A few quick questions, then your own training week, food targets and gyms.</p><div class="btns"><button class="btn blk grow" data-a="obgo">${S.draft ? 'Carry on' : 'Get started'}</button></div><button class="lnk blkl" data-a="obsample">Look around with a sample athlete</button><p class="sm">Takes about two minutes. Skip anything. Your answers stay on this device.</p></div>${bar(P.length).replace('class="obar"', 'class="obar hbar"')}</section>`; return;
  }
  const p = P[at - 1], done = P.filter((x, i) => x.s === p.s && i < at - 1).length, of = P.filter(x => x.s === p.s).length, last = at === P.length;
  el.innerHTML = `<section class="ob"><div class="obh"><div class="obp" role="progressbar" aria-valuemin="1" aria-valuemax="7" aria-valuenow="${p.s + 1}" aria-label="Step ${p.s + 1} of 7, ${STEP[p.s]}">${STEP.map((n, i) => `<i style="--v:${i < p.s ? 100 : i === p.s ? (done + .5) / of * 100 : 0}%"></i>`).join('')}</div><p class="obs"><b>${p.s + 1} of 7</b> ${STEP[p.s]}</p>${bar(at - 1)}</div><h1 class="x x1">${p.h}</h1>${p.hint ? `<p class="dim">${p.hint}</p>` : ''}<div class="obf">${p.q()}</div><div class="obnav"><button class="lnk" data-a="obb">Back</button><button class="lnk dimm" data-a="obskip">Skip</button><button class="btn" data-a="obn">${last ? 'Build my plan' : 'Next'}</button></div></section>`;
}
const keepScroll = () => { const y = scrollY; onboard($('#view')); scrollTo(0, y); };
const repaint = () => here().n === 'onboard' ? keepScroll() : redraw();

/* ---------- the plan ---------- */
const WD = ['M', 'T', 'W', 'T', 'F', 'S', 'S'], short = id => ({ push: 'Push', pull: 'Pull', legs: 'Legs', first: 'Full body', home: 'Home', heavy: 'Heavy', engine: 'Cardio' }[id]);
export const goalLine = u => u.goals.map(g => g === 'Maintain' ? 'stay as I am' : g.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1');
export const weekStrip = p => `<div class="pweek" role="img" aria-label="${p.days} training days a week">${p.week.map((r, i) => `<div class="${r ? 'on' : ''}"><i></i><b>${WD[i]}</b><span>${r ? short(r) : 'Rest'}</span></div>`).join('')}</div>`;
function advice() {
  const u = S.user, p = D.program(), o = [];
  if (p.cut) o.push([`Start with ${p.days} days, not ${u.days}`, 'New muscles and joints need rest days. Add a day after a month if you feel good.']);
  if (/eginner/.test(u.level)) o.push(['Begin lighter than you think', 'Your first weights are an empty bar or light dumbbells. Add a little when every rep feels easy.']);
  else o.push(['Leave two reps in the tank', 'Stop each set when you could still do two more. You’ll recover faster and progress for longer.']);
  if (u.habits.includes('Soft drinks most days')) o.push(['Change one drink a day', 'Swapping a soft drink for water is the easiest calorie cut there is.']);
  else if (u.habits.includes('Skip breakfast') && u.ngoal === 'Hit my protein') o.push(['Protein is harder in two meals', 'If you skip breakfast, put a bigger protein portion in lunch and dinner.']);
  else if (u.habits.includes('Eat out often')) o.push(['Look for grilled, not fried', 'When you eat out, that one word usually saves the most calories.']);
  else if (u.habits.includes('Snack late') || u.habits.includes('Irregular meals')) o.push(['Fix the time of one meal', 'One regular meal makes the rest of the day easier to keep steady.']);
  else o.push(['Log three days of food', 'That’s enough for FUEL to start spotting patterns.']);
  if (p.days * u.mins < 150) o.push(['Walk on your other days', `Your sessions add up to ${p.days * u.mins} minutes. WHO suggests 150 to 300 minutes of activity a week.`]);
  return o.slice(0, 4);
}
export const targetNote = () => `<details class="whyq"><summary>How we worked this out</summary><ul>${target().why.map(w => `<li>${w}</li>`).join('')}</ul><p>This is an estimate, not medical advice. If you’re pregnant or breastfeeding, have a health condition or have had an eating disorder, please ask a doctor or dietitian first.</p></details>`;
function plan(el) {
  const u = S.user, t = target(), p = D.program(), r = D.todayRoutine(), top = D.findGyms(D.F0)[0], first = esc(u.name.split(' ')[0]);
  el.innerHTML = `<section class="planh"><p>${S.own ? 'Your plan' : 'Sample athlete’s plan'}</p><h1 class="x x1">${first}, here’s your week.</h1><p class="lead">You want to <b>${esc(goalLine(u))}</b>. ${p.days} ${p.days === 1 ? 'session' : 'sessions'} of about ${r.mins} minutes, ${u.where === 'Home' ? 'at home' : u.where === 'Both' ? 'at the gym or at home' : 'at the gym'}, in the ${u.time === 'Midday' ? 'middle of the day' : u.time.toLowerCase()}.</p>${weekStrip(p)}</section>
  <div class="two"><div><section class="sec"><div class="sech"><h2 class="x x3">What to eat</h2><span class="tagk">${SRCNAME[t.src]}</span></div><div class="ptar"><div><b class="n">${nf(t.k)}</b><span>kcal a day</span></div><div><b class="n g">${t.p}</b><span>g protein</span></div><div><b class="n">${t.c}</b><span>g carbs</span></div><div><b class="n">${t.f}</b><span>g fat</span></div><div><b class="n">${waterGoal()}</b><span>glasses of water</span></div></div>${targetNote()}${bodyKnown() ? '' : '<a class="btn s alt" href="#prefs">Add my numbers</a>'}</section>
  <section class="sec"><h2 class="x x3">Start here</h2><ol class="adv">${advice().map(a => `<li><b>${a[0]}</b><span>${a[1]}</span></li>`).join('')}</ol></section></div>
  <div><section class="sec"><h2 class="x x3">First session</h2><div class="rows"><button class="row" data-a="nav:workout"><span class="grow"><b class="x x3">${esc(r.name)}</b><span class="blk sm dim">${r.ex.length} exercises, ${r.mins} minutes, ${r.level.toLowerCase()}</span></span></button></div></section>
  <section class="sec"><h2 class="x x3">${u.city && !/lahore/i.test(u.city) ? 'A sample gym that fits' : 'Your best gym match'}</h2><div class="rows"><a class="row gymrow" href="#gym-${top.g.id}"><span class="n score">${top.m.score}</span><span class="grow"><b class="x x4">${top.g.name}</b><span class="sm dim blk">${top.m.yes.slice(0, 2).join(', ')}</span></span></a></div>${u.city && !/lahore/i.test(u.city) ? `<p class="sm dim mt2">FITVERSE doesn’t list gyms in ${esc(u.city)} yet. This one is a sample from Lahore.</p>` : ''}</section>
  ${u.assumed?.length ? `<section class="sec"><h2 class="x x3">What we assumed</h2><p class="mt2">You skipped a few questions, so we used ${u.assumed.join(', ').replace(/, ([^,]*)$/, ' and $1')}.</p><a class="lnk" href="#prefs">Change my answers</a></section>` : ''}</div></div>
  <div class="sec btns"><a class="btn" href="#home">Go to Home</a><a class="btn alt" href="#fuel">Open FUEL</a><a class="lnk" href="#prefs">Edit my answers</a></div><div class="sec">${sim('Worked out from your answers with fixed rules, not by AI. General guidance only, not medical advice.')}</div>`;
}

/* ---------- preferences ---------- */
const EXTRA = () => `<h3>Equipment you need</h3>${cards('equip', EQUIP.map((e, i) => [i, e]), { multi: 1, cls: 'c4', label: 'Equipment' })}<div class="cards c2 mt2">${card('qt:pt', S.user.pt, 'I’d like a trainer')}${card('qt:multi', S.user.multi, 'One pass, many gyms')}</div>`;
let open = 0;
const prefs = el => { el.innerHTML = `<div class="narrow"><section class="sec"><h1 class="x x2">Your answers</h1><p class="lead mt2">Change anything. Your plan, food targets and gym matches update straight away.</p>${S.own ? '' : '<p class="sm dim">You’re looking at the sample athlete. <button class="lnk sm" data-a="obfresh">Set it up as yourself</button></p>'}</section>${STEP.slice(0, 6).map((n, s) => `<section class="acc"><button class="acch" data-a="acc:${s}" aria-expanded="${open === s}"><b class="x x3">${n}</b><span class="sm dim">${brief(s)}</span></button>${open === s ? `<div class="obf pad">${P.filter(p => p.s === s).map(p => `<h2 class="x x3 mt">${p.h}</h2>${p.q()}`).join('')}${s === 5 ? EXTRA() : ''}</div>` : ''}</section>`).join('')}<div class="sec btns"><a class="btn" href="#plan">See my plan</a><button class="lnk sm" data-a="wipe">Delete my body and food details</button></div><div class="sec">${sim('In this prototype your answers stay in this browser. In the live app they’re stored on the server, linked to your account and visible only to you.')}</div></div>`; };
const brief = s => { const u = S.user; return esc([`${u.name}, ${u.city || country(u.country) || 'no city'}`, u.goals.join(', '), u.level, `${u.days} days, ${u.mins} min`, `${u.diet}, ${u.meals} meals`, `Rs ${nf(u.budget)}, ${u.km} km`][s]); };

const NUMK = ['age', 'cm', 'kg', 'mins', 'km', 'budget'], isNum = v => /^\d+$/.test(v) ? +v : v;
const fresh = () => { S.draft = { ...D.blank(), country: LIST.some(x => x[0] === guess()) ? guess() : '' }; S.consent = { body: null, food: null }; };
export default {
  screens: { onboard, prefs, plan },
  acts: {
    obgo: () => { if (!S.draft) fresh(); S.ob.at = Math.max(1, S.ob.at); save(); onboard($('#view')); scrollTo(0, 0); }, obsample: () => { S.ob.done = true; save(); go('home'); },
    obfresh: () => { fresh(); S.ob.at = 1; save(); go('onboard'); },
    obn: () => { if (S.ob.at >= P.length) { D.join(); go('plan'); return; } S.ob.at++; save(); onboard($('#view')); scrollTo(0, 0); $('#view').focus({ preventScroll: true }); },
    obskip: () => { const p = P[S.ob.at - 1], b = D.blank(), K = [['name'], ['country', 'city'], ['age', 'cm', 'kg', 'sex'], ['goals'], ['level', 'now'], ['days', 'mins'], ['where', 'time', 'style'], ['diet', 'ngoal'], ['meals', 'habits', 'allergies', 'restrict'], ['km', 'budget', 'tier'], ['vibe', 'env', 'facil']][S.ob.at - 1]; if (p) for (const k of K) S.draft[k] = b[k]; if (S.ob.at === 3) S.consent.body = null; if (S.ob.at === 9) S.consent.food = null; save(); S.ob.at >= P.length ? (D.join(), go('plan')) : (S.ob.at++, save(), onboard($('#view')), scrollTo(0, 0)); },
    obb: () => { S.ob.at--; save(); onboard($('#view')); scrollTo(0, 0); },
    qs: (k, v) => { const a = A(); v = isNum(v); a[k] = a[k] === v && here().n === 'onboard' ? null : v; save(); repaint(); $(`[data-a="qs:${k}:${v}"]`)?.focus({ preventScroll: true }); },
    qm: (k, v) => { const a = A(); v = isNum(v); a[k] = a[k].includes(v) ? a[k].filter(x => x !== v) : k === 'style' && v === 'Not sure yet' ? [v] : [...a[k].filter(x => x !== 'Not sure yet'), v]; if (k === 'goals') { const no = { 'Lose weight': 'Gain weight', 'Gain weight': 'Lose weight' }[v]; if (no && a.goals.includes(v)) a.goals = a.goals.filter(x => x !== no); if (!a.goals.length && a === S.user) a.goals = ['Improve fitness']; } save(); repaint(); $(`[data-a="qm:${k}:${v}"]`)?.focus({ preventScroll: true }); },
    qt: k => { S.user[k] = !S.user[k]; save(); redraw(); },
    consent: k => { const on = !S.consent[k], a = A(); S.consent[k] = on ? new Date().toISOString() : null; if (!on) { if (k === 'body') { a.age = a.cm = a.kg = null; if (a === S.user) S.weights = []; } else a.allergies = a.restrict = []; } save(); repaint(); $(`[data-a="consent:${k}"]`)?.focus({ preventScroll: true }); if (!on) toast('Turned off, and those details are deleted.'); },
    acc: s => { open = open === +s ? -1 : +s; redraw(); $(`[data-a="acc:${s}"]`)?.focus({ preventScroll: true }); },
    wipe: () => sheet('<h2 class="x x2">Delete these details?</h2><p class="lead">This removes your age, height, weight history, allergies and food rules. Your training stays.</p><div class="btns"><button class="btn" data-a="wipeok">Delete them</button><button class="btn alt" data-a="shut">Keep them</button></div>', { label: 'Delete details' }),
    wipeok: () => { Object.assign(S.user, { age: null, cm: null, kg: null, allergies: [], restrict: [] }); S.weights = []; S.consent = { body: null, food: null }; save(); closeSheet(); redraw(); toast('Deleted.'); },
  },
  inputs: {
    'q-name': e => { A().name = e.value.trimStart() || (A() === S.user ? 'Athlete' : ''); save(); }, 'q-city': e => { A().city = e.value; save(); }, 'q-country': e => { A().country = e.value; save(); },
    ...Object.fromEntries(NUMK.map(k => ['q-' + k, e => { A()[k] = +e.value; const b = $('#b-' + k); b.classList.remove('unset'); $('.n', b).textContent = nf2(+e.value); $('em', b).textContent = ''; save(); }])),
  },
};
