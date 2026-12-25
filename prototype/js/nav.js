// Screen registry and routing. Screens live at plain hashes such as #explore or #gym-iron-hall.
import { $, calm, closeSheet } from './ui.js';
export const reg = { screens: {}, acts: {}, inputs: {} };
export const add = m => { Object.assign(reg.screens, m.screens); Object.assign(reg.acts, m.acts); Object.assign(reg.inputs, m.inputs); };
export const TABS = ['home', 'explore', 'workout', 'game', 'profile'];
const PARENT = { gym: 'explore', passport: 'home', fuel: 'home', community: 'home', trainers: 'profile', trainer: 'trainers', rewards: 'profile', devices: 'profile', onboard: 'profile', prefs: 'profile' };
export const here = () => { const h = location.hash.slice(1) || 'home', i = h.indexOf('-'), n = i < 0 ? h : h.slice(0, i); return reg.screens[n] ? { n, arg: i < 0 ? '' : h.slice(i + 1) } : { n: 'home', arg: '' }; };
export const root = n => { while (PARENT[n] && !TABS.includes(n)) n = PARENT[n]; return n; };
export const go = h => { if (location.hash.slice(1) === h) redraw(); else location.hash = h; };
let last, depth = 0;
export const back = () => { if (depth > 1) { depth -= 2; history.back(); } else go(PARENT[here().n] || 'home'); };
function paint(keep) {
  const { n, arg } = here(), v = $('#view'), y = scrollY; document.body.dataset.s = n; v.className = 's-' + n;
  reg.screens[n](v, arg); const tab = root(n);
  $('#nav').innerHTML = TABS.map(t => `<a href="#${t}" ${t === tab ? 'aria-current="page"' : ''}>${t[0].toUpperCase() + t.slice(1)}</a>`).join('');
  $('#back').hidden = TABS.includes(n); scrollTo(0, keep ? y : 0);
}
export const redraw = () => paint(true);
export function route() {
  const n = here().n, was = last; last = n; depth++; closeSheet(); $('.done-screen')?.remove();
  if (!was || calm() || root(was) === root(n)) { paint(); if (was) $('#view').focus({ preventScroll: true }); return; }
  const s = $('#slash'); s.classList.remove('go'); void s.offsetWidth; s.classList.add('go'); setTimeout(() => { paint(); $('#view').focus({ preventScroll: true }); }, 150); setTimeout(() => s.classList.remove('go'), 440);
}
