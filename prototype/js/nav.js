// Screen registry and routing. Screens live at plain hashes such as #explore or #gym-iron-hall.
import { $, calm, closeSheet } from './ui.js';
import { S } from './store.js';
import { rollover } from './nutri.js';
export const reg = { screens: {}, acts: {}, inputs: {} };
export const add = m => { Object.assign(reg.screens, m.screens); Object.assign(reg.acts, m.acts); Object.assign(reg.inputs, m.inputs); };
export const TABS = ['home', 'explore', 'workout', 'fuel', 'community', 'profile'];
const NAME = { home: 'Home', explore: 'Discover', workout: 'Workout', fuel: 'FUEL', community: 'Community', profile: 'Profile' };
// Every icon is cut from the same slanted strokes. FUEL is a fork whose tines are three tally marks.
const ICON = {
  home: 'M3 11 12 3l9 8v2.6L12 5.8 3 13.6zM6 14l3-2.6V21H6zM15 11.4l3 2.6v7h-3z', explore: 'M12 2a7.5 7.5 0 0 1 7.5 7.5c0 5-5 9-7.5 12.5C9.5 18.5 4.5 14.5 4.5 9.5A7.5 7.5 0 0 1 12 2zm0 4.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  workout: 'M1 9h2.5v6H1zM4.5 6H8v12H4.5zM9 10.7h6v2.6H9zM16 6h3.5v12H16zM20.5 9H23v6h-2.5z', fuel: 'M7.8 2h2.8L9.3 9H6.5zM12.3 2h2.8l-1.3 7H11zM16.8 2h2.8l-1.3 7h-2.8zM6.2 10.5h11.9l-.4 2.2c-.4 1.7-1.7 2.8-3.5 2.8h-.6L12.5 22H9.3l1.1-6.5h-.8c-2.2 0-3.7-1.4-3.5-3.5z',
  community: 'M5.5 5h3L6.2 19h-3zM10.3 5h3L11 19H8zM15.1 5h3l-2.3 14h-3zM19.9 5h3l-2.3 14h-3zM1 13.5 23 8v2.6L1 16.1z', profile: 'M12 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM5.5 13.5h15L18.8 21.5h-15z',
};
const PARENT = { gym: 'explore', passport: 'home', game: 'community', plan: 'profile', trainers: 'profile', trainer: 'trainers', rewards: 'profile', devices: 'profile', onboard: 'profile', prefs: 'profile' };
export const here = () => { const h = location.hash.slice(1) || 'home', i = h.indexOf('-'), n = i < 0 ? h : h.slice(0, i); return reg.screens[n] ? { n, arg: i < 0 ? '' : h.slice(i + 1) } : { n: 'home', arg: '' }; };
export const root = n => { while (PARENT[n] && !TABS.includes(n)) n = PARENT[n]; return n; };
export const go = h => { if (location.hash.slice(1) === h) redraw(); else location.hash = h; };
let last, depth = 0;
export const back = () => { if (depth > 1) { depth -= 2; history.back(); } else go(PARENT[here().n] || 'home'); };
function paint(keep) {
  rollover(); if (!S.ob.done && here().n !== 'onboard') { history.replaceState(null, '', '#onboard'); }
  const { n, arg } = here(), v = $('#view'), y = scrollY; document.body.dataset.s = n; v.className = 's-' + n;
  reg.screens[n](v, arg); const tab = root(n);
  $('#nav').innerHTML = TABS.map(t => `<a href="#${t}" class="t-${t}" ${t === tab ? 'aria-current="page"' : ''}><span class="ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${ICON[t]}"/></svg></span><span class="tl2">${NAME[t]}</span></a>`).join('');
  $('#back').hidden = TABS.includes(n) || n === 'onboard'; scrollTo(0, keep ? y : 0);
}
export const redraw = () => paint(true);
export function route() {
  const n = here().n, was = last; last = n; depth++; closeSheet(); $('.done-screen')?.remove();
  if (!was || calm() || root(was) === root(n)) { paint(); if (was) $('#view').focus({ preventScroll: true }); return; }
  const s = $('#slash'); s.classList.remove('go'); void s.offsetWidth; s.classList.add('go'); setTimeout(() => { paint(); $('#view').focus({ preventScroll: true }); }, 150); setTimeout(() => s.classList.remove('go'), 440);
}
