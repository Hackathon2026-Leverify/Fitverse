// Home, Explore, Gym profile, Gym Passport.
import { $, $$, esc, nf, hour, fmtDay, strokes, chips, toggle, range, sim, toast, sheet, sheetSet, closeSheet, plate, day, clamp, dkey } from './ui.js';
import { GYMS, EQUIP, FACIL, PLANS, CHALLENGES, FEED, TRAINERS } from './data.js';
import * as D from './store.js';
import { S, save } from './store.js';
import { CityMap, latlon, hexXY } from './map.js';
import { go, redraw } from './nav.js';
import { wordmark } from './logo.js';
import { paintZones } from './s-play.js';

const rs = n => 'Rs ' + nf(n), gymOf = id => GYMS.find(g => g.id === id);
const bars = c => c == null ? '<span class="dim sm">No data</span>' : strokes(5, Math.max(1, Math.round(c / 20)), { label: `${c}% full` });
const who = { mixed: 'Everyone', women: 'Women only', men: 'Men only' };

/* the crowd skyline: a gym's whole day in slanted strokes */
export const skyline = (g, h, big) => `<div class="sky ${big ? 'big' : ''}" ${big ? 'data-sky' : ''}>${Array.from({ length: 38 }, (_, i) => { const t = 5 + i / 2, a = g.crowd[Math.floor(t)], b = g.crowd[Math.floor(t) + 1] ?? a, v = a == null ? 0 : g.src === 'none' ? 0 : t % 1 ? (a + b) / 2 : a; return `<i data-t="${t}" class="${Math.floor(t) === h ? 'on' : ''}${v ? '' : ' no'}" style="--v:${v || 3}"></i>`; }).join('')}</div>`;

const gymRow = ({ g, m }) => { const c = D.crowdAt(g), o = D.isOpen(g); return `<a class="row gymrow" href="#gym-${g.id}"><span class="n score" aria-label="${m.score} match">${m.score}</span><span class="grow"><b class="x x4">${g.name}</b><span class="sm dim blk">${g.area}, ${D.km(g).toFixed(1)} km. ${rs(g.price)}/mo</span></span><span class="cr">${o ? bars(c) : ''}<span class="sm dim blk">${o ? D.lvl(c) || 'No data' : 'Closed'}</span></span></a>`; };

/* ---------- home ---------- */
function home(el) {
  const u = S.user, r = D.todayRoutine(), h = new Date().getHours(), top = D.findGyms(D.F0).slice(0, 3), sg = D.siege(), d = (new Date().getDay() + 6) % 7, mx = Math.max(60, ...S.week), e = D.eaten(), t = D.target(), trained = S.lastTrain === dkey(), c = CHALLENGES[1], mine = D.mine().length, live = S.session;
  const cue = trained ? ['That’s today done. Eat, sleep, and let it work.', 'fuel', 'Log a meal'] : e.p < t.p * .5 ? [`You’re ${Math.round(t.p - e.p)} g short on protein. Fix that before you lift heavy.`, 'fuel', 'Open fuel'] : ['Bench has climbed for five weeks. Hold 60 kg today and chase a ninth rep.', 'workout', 'See the plan'];
  el.innerHTML = `<div class="homegrid">
  <section class="hero"><p class="hi">${h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening'}, ${esc(u.name.split(' ')[0])}. ${trained ? 'You’ve trained today.' : 'Today is'}</p>
    <h1 class="x x1">${esc(live ? live.name : r.name)}</h1><p class="meta">${r.ex.length} exercises, ${r.ex.reduce((n, x) => n + x[1], 0)} sets, about ${r.mins} minutes</p>
    <button class="btn blk" data-a="begin:${r.id}">${live ? 'Resume session' : 'Start session'}</button>${plate(20, { id: 'h' })}</section>
  <section class="weekly"><div class="streak"><b class="n">${S.streak}</b><span>day streak</span></div>
    <div class="wk" role="img" aria-label="Minutes trained this week: ${S.week.join(', ')}">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((n, i) => `<div class="${i === d ? 'now' : ''}"><em>${S.week[i] || ''}</em><i class="${S.week[i] ? 'on' : ''}" style="--v:${Math.max(5, S.week[i] / mx * 100)}"></i><span>${n}</span></div>`).join('')}</div>
    <p class="sm dim wkcap">${nf(S.week.reduce((a, b) => a + b, 0))} minutes this week</p></section>
  <section class="cue"><span class="ci" aria-hidden="true"><i></i><i></i><i></i></span><div><p>${cue[0]}</p><a class="lnk" href="#${cue[1]}">${cue[2]}</a><button class="lnk" data-a="coach">Ask Coach</button></div></section>
  <section class="front"><canvas id="hmap" aria-hidden="true"></canvas><div class="fronttxt"><h2 class="x x2">${sg ? `${esc(D.zoneName(sg.k))} is under attack` : `You hold ${mine} zones`}</h2><p>${sg ? `Night Shift, Cantt Iron or Runners take it in ${leftFor(sg.end)} unless you reinforce it.`.replace('Night Shift, Cantt Iron or Runners take', { a: 'Mall Road Runners take', b: 'Cantt Iron take', c: 'Night Shift take' }[sg.by]) : 'All borders are quiet. Push outward while it lasts.'}</p><a class="btn" href="#game">${sg ? 'Defend it' : 'Open the map'}</a></div></section>
  <a class="stub" href="#passport"><span><b class="x x3">Gym Passport</b><span class="blk sm">${D.plan().name}, renews ${fmtDay(S.pass.renews)}</span></span><span class="stubn"><b class="n">${D.left()}</b><span class="sm">visits left</span></span>${strokes(D.plan().visits, D.left(), { cls: 'fill', label: `${D.left()} visits left` })}</a>
  <section class="sec near"><div class="sech"><h2 class="x x3">Your best matches nearby</h2><a class="lnk sm" href="#explore">Map</a></div><div class="rows">${top.map(gymRow).join('')}</div><p class="sm dim why">${top[0].g.name}: ${top[0].m.yes.slice(0, 3).join(', ')}.</p></section>
  <a class="fuelstrip" href="#fuel"><span class="x x3">Fuel</span><span class="grow">${strokes(24, Math.min(24, Math.round(e.k / t.k * 24)), { cls: 'fill', label: `${nf(e.k)} of ${nf(t.k)} kilocalories` })}</span><span><b class="n fk">${nf(Math.max(0, t.k - e.k))}</b> <span class="sm">kcal left</span></span></a>
  <section class="sec"><div class="sech"><h2 class="x x3">${c.name}</h2><a class="lnk sm" href="#community-challenges">All challenges</a></div>${lanes(c)}</section>
  <section class="sec"><div class="sech"><h2 class="x x3">Your people</h2><a class="lnk sm" href="#community">Community</a></div><div class="rows">${FEED.slice(0, 3).map(f => `<a class="row" href="#community"><span class="grow"><b class="w">${f.who}</b> ${f.what}</span><span class="sm dim">${f.when}</span></a>`).join('')}</div></section>
  </div><footer class="sec foot">${sim('Interactive prototype. Gyms, people, prices and crowd levels are samples, and nothing is sent or charged. Map © OpenStreetMap contributors. Food values: USDA FoodData Central.')}<a class="lnk sm" href="#onboard">Set it up as yourself</a></footer>`;
  const m = new CityMap($('#hmap'), { live: false, z: .3 }); m.quiet = true; if (sg) [m.x, m.y] = hexXY(...sg.k.split(',').map(Number)); paintZones(m);
  m.oy = -135; }
const leftFor = t => { const m = Math.max(1, Math.round((t - Date.now()) / 60000)); return m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
/* running-track lanes for any race between people */
export const lanes = c => { const a = [...c.lanes, ...(c.team ? [] : [['You', c.me, 1]])].sort((p, q) => q[1] - p[1]); return `<ol class="lanes">${a.map((l, i) => `<li class="${l[2] || (c.team && l[0] === 'Canal Crew') ? 'me' : ''}" style="--v:${clamp(l[1] / c.target * 100, 2, 100)}"><span class="lane"><i></i></span><b>${i + 1}. ${l[0]}</b><em class="n">${l[1]}</em></li>`).join('')}</ol><p class="sm dim">First to ${c.target} ${c.unit}. ${c.left} days left, ${c.reward} points.</p>`; };

/* ---------- explore ---------- */
let F = { ...D.F0 }, list = false, sel = null, map;
const nActive = () => ['max', 'km', 'rating', 'crowd', 'who', 'tier', 'open', 'pass', 'pt'].filter(k => F[k] !== D.F0[k]).length + F.equip.length + F.facil.length;
function explore(el) {
  el.innerHTML = `<div class="mapbox"><canvas id="emap" tabindex="0" aria-label="Map of gyms in Lahore. Use arrow keys to move, plus and minus to zoom."></canvas><div id="marks"></div>
    <div class="zoomer"><button data-a="ezoom:1.5" aria-label="Zoom in">+</button><button data-a="ezoom:.66" aria-label="Zoom out">−</button><button data-a="ehome" aria-label="Go to my area"><svg viewBox="0 0 20 20"><path d="M10 1v5M10 14v5M1 10h5M14 10h5" stroke="currentColor" stroke-width="2.5"/><circle cx="10" cy="10" r="3" fill="var(--green)"/></svg></button></div><a class="osm" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>
    <div class="find"><input class="inp" id="q" data-i="q" type="search" placeholder="Gym or area" aria-label="Search gyms or areas" value="${esc(F.q)}"><button class="btn s wht" data-a="filters" id="fbtn"></button></div>
    <section class="drawer" aria-label="Gyms"><button class="grab" data-a="elist" aria-label="Toggle list"></button><div id="dr"></div></section>`;
  map = new CityMap($('#emap'), { x: S.x, y: S.y, z: .21, move: placeMarks, over: rangeRing, tap: () => { if (sel) { sel = null; paintList(); } } });
  map.oy = innerWidth < 1000 ? -90 : 0; map.ox = innerWidth < 1000 ? 0 : 220; if (sel) { const g = gymOf(sel); map.x = g.x; map.y = g.y; }
  paintList();
}
function rangeRing(m) { const { ctx } = m; ctx.beginPath(); ctx.arc(S.x, S.y, F.km < 15 ? F.km * 250 : S.user.km * 250, 0, 7); ctx.setLineDash([10 / m.z, 12 / m.z]); ctx.lineWidth = 2 / m.z; ctx.strokeStyle = '#75B82A'; ctx.stroke(); ctx.setLineDash([]); }
function placeMarks(m) { for (const b of $$('#marks>*')) { const [x, y] = m.px(+b.dataset.x, +b.dataset.y); b.style.transform = `translate(${x}px,${y}px)`; } }
function paintList() {
  const r = D.findGyms(F), n = nActive(), box = $('#dr'); $('#fbtn').textContent = n ? `Filters ${n}` : 'Filters'; if (sel && !r.some(x => x.g.id === sel)) sel = null;
  $('#marks').innerHTML = `<span class="you" data-x="${S.x}" data-y="${S.y}"><i></i></span>` + r.map(({ g }) => { const c = D.isOpen(g) ? D.crowdAt(g) : null; return `<button class="mk ${sel === g.id ? 'on' : ''} ${g.passport ? 'pp' : ''}" data-a="pick:${g.id}" data-x="${g.x}" data-y="${g.y}" aria-label="${g.name}, ${g.area}, ${c == null ? 'no crowd data' : c + '% full'}"><span class="mb">${[1, 2, 3, 4, 5].map(k => `<i class="${c != null && c / 20 >= k - .5 ? 'on' : ''}" style="height:${28 + k * 14}%"></i>`).join('')}<b>${sel === g.id ? g.name : (g.price / 1000).toFixed(1).replace('.0', '') + 'k'}</b></span></button>`; }).join('');
  placeMarks(map); const open = list || F.q; $('.drawer').classList.toggle('up', !!open && !sel);
  if (sel) { const x = r.find(x => x.g.id === sel), g = x.g, c = D.crowdAt(g); box.innerHTML = `<div class="peek"><div class="peekh"><div><h2 class="x x2">${g.name}</h2><p class="sm dim">${g.area}, ${D.km(g).toFixed(1)} km away. Rated ${g.rating}</p></div><span class="n ps" aria-label="${x.m.score} match">${x.m.score}<small>match</small></span></div>${skyline(g, D.nowH())}<p class="sm">${D.isOpen(g) ? c == null ? 'This gym doesn’t share crowd data.' : `<b class="w">${c}% full now.</b> ${D.SRC[g.src]}.` : 'Closed right now.'} ${x.m.yes.length ? 'Fits because it’s ' + x.m.yes.slice(0, 2).join(' and ') + '.' : ''}</p><div class="btns"><a class="btn s" href="#gym-${g.id}">Open ${g.name}</a><span class="w price">${rs(g.price)}<small class="dim"> a month</small></span></div></div>`; return; }
  box.innerHTML = `<div class="sech"><h2 class="x x3">${r.length ? `${r.length} ${r.length === 1 ? 'gym' : 'gyms'}` : 'Nothing fits'}</h2><span class="sm dim">${F.sort}</span></div>${chips('sort', ['Best match', 'Nearest', 'Cheapest', 'Top rated', 'Quietest'], F.sort, { label: 'Sort' })}<div class="rows">${r.map(gymRow).join('') || `<div class="empty"><p>No gym matches ${F.q ? `“${esc(F.q)}” with ` : ''}these filters. Loosen the budget or distance first; they cut the most.</p><button class="btn s" data-a="clearf">Clear filters</button></div>`}</div>${sim((D.lateNight() ? 'Most gyms are shut now, so this shows 6 pm. ' : '') + 'Sample gyms. Match scores come from your real preferences in Profile.')}`;
}
const filterBody = () => { const n = D.findGyms(F).length; return `<h2 class="x x2">Filters</h2>
  <div class="frow"><span>Up to</span><b class="n" id="omax">${F.max >= 20000 ? 'Any price' : rs(F.max)}</b></div>${range('fmax', 2500, 20000, 500, F.max, 'Monthly budget')}
  <div class="frow"><span>Within</span><b class="n" id="okm">${F.km >= 15 ? 'Any distance' : F.km + ' km'}</b></div>${range('fkm', 1, 15, 1, F.km, 'Distance in kilometres')}
  <h3>Crowd right now</h3>${chips('fset:crowd', ['Any', 'Quiet', 'Steady', 'Packed'], F.crowd)}
  <h3>Access</h3>${chips('fset:who', ['Any', 'Women-only hours', 'Men-only hours'], F.who)}
  <h3>Category</h3>${chips('fset:tier', ['Any', 'Budget', 'Premium'], F.tier)}
  <h3>Rating</h3>${chips('fset:rating', [[0, 'Any'], [4, '4 and up'], [4.5, '4.5 and up']], F.rating)}
  <h3>Equipment</h3>${chips('fmul:equip', EQUIP.map((e, i) => [i, e]), F.equip, { multi: true, row: false })}
  <h3>Facilities</h3>${chips('fmul:facil', FACIL.map((e, i) => [i, e]), F.facil, { multi: true, row: false })}
  <div class="rows">${toggle('ftog:open', 'Open now', F.open)}${toggle('ftog:pass', 'On Gym Passport', F.pass)}${toggle('ftog:pt', 'Has personal trainers', F.pt)}</div>
  <div class="btns stick"><button class="btn grow" data-a="shut" id="fgo">Show ${n} ${n === 1 ? 'gym' : 'gyms'}</button><button class="lnk" data-a="clearf">Clear</button></div>`; };
const refilter = () => { const b = $('#sheet .body'), y = b?.scrollTop; sheetSet(filterBody()); if (b) b.scrollTop = y; paintList(); };

/* ---------- gym ---------- */
let gh;
function gymView(el, id) {
  const g = gymOf(id); if (!g) { el.innerHTML = '<div class="sec"><h1 class="x x2">Gym not found</h1><a class="lnk" href="#explore">Back to the map</a></div>'; return; }
  const m = D.match(g), now = D.nowH(), [la, lo] = latlon(g.x, g.y), saved = S.saved.includes(id), rev = [...(S.reviews[id] || []), ...g.notes], p = g.passport, need = p && p > D.plan().tier; gh = now;
  el.innerHTML = `<div class="two"><div><section class="gtop"><p class="sm">${g.area}, Lahore. ${D.km(g).toFixed(1)} km away. ${g.verified ? 'Verified by FITVERSE' : '<b class="w">Unverified listing</b>'}</p><h1 class="x x1 gn">${g.name}</h1><p class="lead">${g.about}</p></section>
  <section class="skysec"><div class="skyh"><p id="skyt"></p><b class="n" id="skyn"></b></div>${skyline(g, now, 1)}<div class="axis"><span>5 am</span><span>noon</span><span>6 pm</span><span>11 pm</span></div><p class="sm dim">${g.src === 'none' ? 'This gym hasn’t switched on check-ins, so there’s nothing honest to show.' : `Drag across to read any hour. Now: ${D.SRC[g.src].toLowerCase()}. Other hours: typical ${new Date().toLocaleDateString('en', { weekday: 'long' })}.`}</p></section>
  <section class="sec"><h2 class="x x3">Who can train when</h2><div class="hrs">${g.hours.map(s => `<div class="${s[2]}" style="left:${(s[0] - 5) / 19 * 100}%;width:${(s[1] - s[0]) / 19 * 100}%"></div>`).join('')}<i style="left:${clamp((now + new Date().getMinutes() / 60 - 5) / 19 * 100, 0, 100)}%"></i></div><ul class="hrl">${g.hours.map(s => `<li class="${s[2]}"><i></i><b class="w">${who[s[2]]}</b><span>${hour(s[0])} to ${s[1] === 24 ? 'midnight' : hour(s[1])}</span></li>`).join('')}</ul></section>
  </div><div>
  <section class="fit"><b class="n">${m.score}</b><div><h2 class="x x3">${m.score >= 75 ? 'A strong match' : m.score >= 50 ? 'A fair match' : 'Not a natural fit'}</h2><ul>${m.yes.slice(0, 4).map(r => `<li class="y">${r}</li>`).join('')}${m.no.slice(0, 3).map(r => `<li class="no">${r}</li>`).join('')}</ul></div></section>
  <section class="sec"><h2 class="x x3">What it costs</h2><div class="prices"><div><b class="n">${nf(g.dayPass)}</b><span>day pass</span></div><div><b class="n">${nf(g.week)}</b><span>week</span></div><div class="hot"><b class="n">${nf(g.price)}</b><span>month, in rupees</span></div></div>
   <div class="ppline">${p ? `<p><b class="w">On Gym Passport.</b> ${need ? `Needs the ${PLANS[p - 1].name} plan. You’re on ${D.plan().name}.` : `Included in your ${D.plan().name} plan. ${D.left()} visits left.`}</p><a class="btn s" href="#passport${need ? '-plans' : '-' + g.id}">${need ? 'Compare plans' : 'Check in with Passport'}</a>` : '<p>This gym isn’t on Gym Passport. You’d join it directly at the front desk.</p>'}</div></section>
  <section class="sec"><h2 class="x x3">On the floor</h2><ul class="kit">${EQUIP.map((e, i) => `<li class="${g.equip.includes(i) ? 'y' : ''}">${e}${g.equip.includes(i) ? '' : '<span class="vh"> not available</span>'}</li>`).join('')}</ul><h2 class="x x3 mt">Beyond it</h2><ul class="kit">${FACIL.map((e, i) => `<li class="${g.facil.includes(i) ? 'y' : ''}">${e}${g.facil.includes(i) ? '' : '<span class="vh"> not available</span>'}</li>`).join('')}</ul><p class="sm dim">Holds ${g.cap} people. ${g.trainers ? `${g.trainers} personal trainers.` : 'No personal trainers.'} Phone ${g.phone}.</p></section>
  ${TRAINERS.some(t => t.at.includes(id)) ? `<section class="sec"><h2 class="x x3">Trainers here</h2><div class="rows">${TRAINERS.filter(t => t.at.includes(id)).map(t => `<a class="row" href="#trainer-${t.id}"><span class="grow"><b class="x x4">${t.name}</b><span class="blk sm dim">${t.spec.join(', ')}</span></span><span>${rs(t.price)}</span></a>`).join('')}</div></section>` : ''}
  <section class="sec"><div class="sech"><h2 class="x x3">${g.rating} from ${g.reviews + (S.reviews[id]?.length || 0)} reviews</h2><button class="lnk sm" data-a="review:${id}">Write one</button></div><div class="rows">${rev.map(r => `<div class="rev"><div class="row0"><b class="w">${esc(r.by)}</b>${strokes(5, r.stars, { label: `${r.stars} out of 5` })}</div><p>${esc(r.text)}</p></div>`).join('')}</div></section></div></div>
  <div class="dock"><button class="btn s ${saved ? 'wht' : 'alt'}" data-a="savegym:${id}" aria-pressed="${saved}">${saved ? 'Saved' : 'Save'}</button><a class="btn s grow" target="_blank" rel="noopener" href="https://www.openstreetmap.org/directions?to=${la.toFixed(5)}%2C${lo.toFixed(5)}">Get directions</a></div>`;
  readSky(g, now); const s = $('[data-sky]', el), pick = e => { const b = s.getBoundingClientRect(), t = 5 + clamp((e.clientX - b.left) / b.width, 0, .999) * 19; gh = Math.floor(t); readSky(g, gh); }; s.onpointermove = pick; s.onpointerdown = pick; s.onpointerleave = () => readSky(g, D.nowH());
}
function readSky(g, h) { const c = D.crowdAt(g, h), now = h === D.nowH(); $('#skyn').textContent = c == null ? '–' : c + '%'; $('#skyt').innerHTML = `${now ? 'Right now' : hour(h)}<b class="x x2">${!D.isOpen(g, h) ? 'Closed' : D.lvl(c) || 'No data'}</b>`; $$('[data-sky] i').forEach(i => i.classList.toggle('on', Math.floor(i.dataset.t) === h)); }

/* ---------- passport ---------- */
let qrT, turned = false, at = 'iron-hall';
const token = () => `FITVERSE-DEMO.${S.user.name.length}${S.pass.used}.${Math.floor(Date.now() / 30000).toString(36)}.${(Math.floor(Date.now() / 30000) * 7919 % 99991).toString(36)}`;
function qrSvg(t) { try { const q = qrcode(0, 'M'); q.addData(t); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`; return `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" role="img" aria-label="Demo check-in code"><path fill="#fff" d="M-3-3h${n + 6}v${n + 6}h-${n + 6}z"/><path fill="#080A08" d="${d}" shape-rendering="crispEdges"/></svg>`; } catch { return '<p>The code library didn’t load. Reload to try again.</p>'; } }
const engrave = () => { let s = ''; for (let r = 0; r < 26; r++) for (let c = 0; c < 22; c++) { const v = Math.sin(c * .55 + r * .32) + Math.cos(r * .5 - c * .18), h = 4 + (v + 2) * 3.4; s += `M${c * 17 - (r % 2) * 8} ${r * 22}l${-h * .26} ${h}`; } return `<svg class="eng" viewBox="0 0 340 540" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path d="${s}" stroke="#2B312B" stroke-width="2.6"/></svg>`; };
function passport(el, arg) {
  if (gymOf(arg)) { at = arg; turned = true; } const p = D.plan(), l = D.left(), partners = GYMS.filter(g => g.passport).sort((a, b) => a.passport - b.passport || D.km(a) - D.km(b));
  el.innerHTML = `<div class="two"><div class="passwrap"><div class="pass ${turned ? 'turned' : ''}" id="pass"><div class="face obverse">${engrave()}<div class="phead">${wordmark()}<span>${p.name}</span></div><h1 class="x">Gym<br>Pass&shy;port</h1><p class="holder">${esc(S.user.name)}<span>${S.pass.auto ? 'Renews' : 'Ends'} ${fmtDay(S.pass.renews)}</span></p><div class="tear"></div><div class="visits"><b class="n" id="pleft">${l}</b><div><p>${l === 1 ? 'visit' : 'visits'} left</p>${strokes(p.visits, l, { cls: 'fill', label: `${l} of ${p.visits} visits left` })}</div></div><button class="btn full" data-a="turn">Show my code</button></div>
   <div class="face rear"><p>Checking in at</p><label class="vh" for="patgym">Gym</label><select class="inp" id="patgym" data-i="patgym">${partners.filter(g => g.passport <= p.tier).map(g => `<option value="${g.id}" ${g.id === at ? 'selected' : ''}>${g.name}, ${g.area}</option>`).join('')}</select><div class="qr" id="qr"></div><div class="tick"><span class="st fill" id="qrt">${'<i></i>'.repeat(30)}</span><p class="sm">New code in <b class="w" id="qrs"></b> s</p></div><button class="btn full" data-a="scan">Simulate the desk scan</button><button class="lnk" data-a="turn">Turn over</button></div></div>${sim('Demo code. It won’t open a real door. The live version signs each code on the server and burns it after one use.')}</div>
  <div><section class="sec" id="visits"><h2 class="x x3">Visits this month</h2><ul class="stamps">${S.pass.log.slice(0, 8).map((v, i) => { const g = gymOf(v[0]); return `<li><a href="#gym-${g.id}"><b>${g.name}</b><span class="sm">${fmtDay(v[1])}</span></a></li>`; }).join('')}</ul></section>
  <section class="sec" id="plans"><h2 class="x x3">Change your plan</h2><div class="plans">${PLANS.map(q => `<button class="${q.id === p.id ? 'on' : ''}" data-a="plan:${q.id}" aria-pressed="${q.id === p.id}"><b class="x">${q.name}</b><span class="n">${nf(q.price)}</span><span class="sm">rupees a month</span>${strokes(31, q.visits, { cls: 'fill', label: `${q.visits} visits` })}<span class="sm">${q.text}</span><em>${q.id === p.id ? 'Your plan' : q.price > p.price ? 'Upgrade' : 'Switch down'}</em></button>`).join('')}</div>${sim('Sample prices. Plans, limits and payouts are set in the admin dashboard.')}</section>
  <section class="sec"><h2 class="x x3">Where it works</h2><div class="rows">${partners.map(g => `<a class="row" href="#gym-${g.id}"><span class="grow"><b class="x x4">${g.name}</b><span class="blk sm dim">${g.area}, ${D.km(g).toFixed(1)} km</span></span><span class="sm ${g.passport > p.tier ? 'dim' : 'w'}">${g.passport > p.tier ? `${PLANS[g.passport - 1].name} only` : 'Included'}</span></a>`).join('')}</div></section>
  <section class="sec"><h2 class="x x3">Billing</h2><div class="rows">${toggle('autorenew', S.pass.auto ? 'Renews automatically' : `Ends ${fmtDay(S.pass.renews)}`, S.pass.auto)}${S.pass.pay.map(x => `<div class="row"><span class="grow">${esc(x[2])}<span class="blk sm dim">${fmtDay(x[0])}</span></span><b class="w">${rs(x[1])}</b></div>`).join('')}</div></section></div></div>`;
  clearInterval(qrT); let lastTok; const tick = () => { if (!$('#qr')) return clearInterval(qrT); const t = token(); if (t !== lastTok) { lastTok = t; $('#qr').innerHTML = qrSvg(t); } const r = 30 - Math.floor(Date.now() / 1000) % 30; $('#qrs').textContent = r; $$('#qrt i').forEach((i, k) => i.classList.toggle('on', k < r)); }; tick(); qrT = setInterval(tick, 1000);
  face(); if (arg === 'plans') $('#plans').scrollIntoView();
}
const face = () => { const p = $('#pass'); p.classList.toggle('turned', turned); $('.obverse', p).inert = turned; $('.rear', p).inert = !turned; };

export default {
  screens: { home, explore, gym: gymView, passport },
  acts: {
    pick: id => { sel = sel === id ? null : id; paintList(); if (sel) { const g = gymOf(id); map.fly(g.x, g.y, Math.max(map.z, .3)); } },
    ezoom: f => map.zoom(+f), ehome: () => map.fly(S.x, S.y, .21), elist: () => { if (sel) sel = null; else list = !list; paintList(); }, sort: v => { F.sort = v; paintList(); },
    filters: () => sheet(filterBody(), { label: 'Filters' }), clearf: () => { F = { ...D.F0, sort: F.sort, equip: [], facil: [] }; $('#q').value = ''; if ($('#sheet').hidden) paintList(); else refilter(); },
    fset: (k, v) => { F[k] = k === 'rating' ? +v : v; refilter(); }, fmul: (k, v) => { v = +v; F[k] = F[k].includes(v) ? F[k].filter(x => x !== v) : [...F[k], v]; refilter(); }, ftog: k => { F[k] = !F[k]; refilter(); },
    savegym: id => { const has = S.saved.includes(id); S.saved = has ? S.saved.filter(x => x !== id) : [...S.saved, id]; save(); redraw(); toast(has ? 'Removed from saved gyms' : 'Saved. Find it under Profile.'); },
    review: id => sheet(`<h2 class="x x2">Rate ${gymOf(id).name}</h2><form data-f="review:${id}"><fieldset class="stars"><legend>Your rating</legend>${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="stars" value="${n}" ${n === 4 ? 'checked' : ''}><i></i><span>${n}</span></label>`).join('')}</fieldset><label for="rtext">What should people know?</label><textarea class="inp" id="rtext" name="text" required minlength="8" maxlength="400"></textarea><button class="btn full">Post review</button></form>`, { label: 'Write a review' }),
    turn: () => { turned = !turned; face(); },
    scan: () => { const g = gymOf(at), r = D.checkIn(g); if (!r.ok) return toast(r.why); sheet(`<div class="hit"><div class="hitst">${'<i></i>'.repeat(5)}</div><h2 class="x x1">You’re in</h2><p class="lead">${g.name}. ${D.left()} visits left. 60 points and 60 charge earned.</p><div class="btns"><button class="btn" data-a="shut">Done</button><a class="btn alt" href="#workout">Start training</a></div></div>`, { label: 'Checked in', cls: 'greenb', shut: () => { turned = false; if (location.hash.startsWith('#passport')) redraw(); } }); },
    plan: id => { const p = PLANS.find(x => x.id === id), c = D.plan(); if (p === c) return toast(`You’re already on ${p.name}.`); sheet(`<h2 class="x x2">Switch to ${p.name}?</h2><p class="lead">${rs(p.price)} a month instead of ${rs(c.price)}. ${p.text} ${p.price > c.price ? 'It starts now.' : 'In the live app a downgrade would wait for your renewal date.'}</p>${sim('No payment is taken in this prototype.')}<div class="btns"><button class="btn" data-a="planok:${id}">Switch plan</button><button class="btn alt" data-a="shut">Keep ${c.name}</button></div>`, { label: 'Confirm plan' }); },
    planok: id => { S.pass.plan = id; S.pass.pay.unshift([new Date().toISOString(), D.plan().price, `${D.plan().name}, simulated`]); save(); closeSheet(); redraw(); toast(`You’re on ${D.plan().name}.`); },
    autorenew: () => { S.pass.auto = !S.pass.auto; save(); redraw(); toast(S.pass.auto ? 'Renewal is back on.' : `Cancelled. Your pass works until ${fmtDay(S.pass.renews)}.`); },
  },
  inputs: {
    q: e => { F.q = e.value; sel = null; paintList(); }, fmax: e => { F.max = +e.value; $('#omax').textContent = F.max >= 20000 ? 'Any price' : rs(F.max); recount(); }, fkm: e => { F.km = +e.value; $('#okm').textContent = F.km >= 15 ? 'Any distance' : F.km + ' km'; recount(); map.draw(); }, patgym: e => { at = e.value; },
  },
  forms: { review: (id, d) => { (S.reviews[id] ??= []).unshift({ by: S.user.name, stars: +d.get('stars'), text: d.get('text').trim() }); save(); closeSheet(); redraw(); toast('Review posted'); } },
};
const recount = () => { const n = D.findGyms(F).length; $('#fgo').textContent = `Show ${n} ${n === 1 ? 'gym' : 'gyms'}`; paintList(); };
