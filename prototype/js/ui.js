// Shared rendering helpers. All text that a person typed goes through esc().
import { arc } from './logo.js';
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const nf = n => Math.round(n).toLocaleString('en');
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
export const hour = h => { h = ((h % 24) + 24) % 24; const m = Math.round((h % 1) * 60); return `${Math.floor(h) % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`; };
export const day = (offset = 0) => { const d = new Date(); d.setDate(d.getDate() + offset); return d; };
export const fmtDay = d => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export const dkey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const strokes = (total, on, { cls = '', label = `${on} of ${total}`, fresh = -1 } = {}) =>
  `<span class="st ${cls}" role="img" aria-label="${esc(label)}">${Array.from({ length: total }, (_, i) => `<i class="${i < on ? 'on' : ''}${i === fresh ? ' new' : ''}"></i>`).join('')}</span>`;

export const chips = (name, items, val, { row = true, multi = false, label = '' } = {}) =>
  `<div class="chips ${row ? 'slide' : ''}" role="group" aria-label="${esc(label || name)}">${items.map(i => {
    const [v, t] = Array.isArray(i) ? i : [i, i];
    const on = multi ? val.includes(v) : v === val;
    return `<button class="chip" data-a="${name}:${esc(v)}" aria-pressed="${on}">${esc(t)}</button>`;
  }).join('')}</div>`;

export const toggle = (a, label, on) => `<button class="tog" role="switch" aria-checked="${!!on}" data-a="${a}"><b>${label}</b><span class="sw"><i></i><i></i><i></i></span></button>`;
export const range = (id, min, max, step, v, label) => `<input type="range" id="${id}" data-i="${id}" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="${esc(label)}" style="--p:${(v - min) / (max - min) * 100}%">`;
export const sim = t => `<p class="sim">${t}</p>`;

let toastT;
export function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3200); }

let opener, onShut;
export function sheet(html, { label = 'Panel', cls = '', shut } = {}) {
  const el = $('#sheet'); if (el.hidden) opener = document.activeElement; onShut = shut;
  el.innerHTML = `<button class="veil" data-a="shut" tabindex="-1" aria-label="Close"></button><div class="body ${cls}" role="dialog" aria-modal="true" aria-label="${esc(label)}" tabindex="-1"><button class="shut" data-a="shut" aria-label="Close"><svg viewBox="0 0 20 20"><path d="M3 3l14 14M17 3L3 17"/></svg></button><div class="sin">${html}</div></div>`;
  el.hidden = false; $('.body', el).focus({ preventScroll: true });
}
export const sheetSet = html => { const s = $('#sheet .sin'); if (s) s.innerHTML = html; };
export function closeSheet() { const el = $('#sheet'); if (el.hidden) return; el.hidden = true; el.innerHTML = ''; const f = onShut; onShut = null; f?.(); opener?.isConnected && opener.focus({ preventScroll: true }); }
addEventListener('keydown', e => {
  const el = $('#sheet'); if (el.hidden) return;
  if (e.key === 'Escape') return closeSheet();
  if (e.key !== 'Tab') return;
  const f = $$('button:not([tabindex="-1"]),a[href],input,select,textarea', el).filter(x => !x.disabled && x.offsetParent);
  if (!f.length) return;
  if (e.shiftKey && (document.activeElement === f[0] || !el.contains(document.activeElement))) { e.preventDefault(); f.at(-1).focus(); }
  else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
});

// Weight plate, face on. The brand's one illustrated object.
export const plate = (kg = 20, { ink = 'var(--black)', cut = 'var(--green)', id = 'p' } = {}) => `<svg class="plate" viewBox="-200 -200 400 400" aria-hidden="true">
<defs><path id="${id}b" d="M-154 0A154 154 0 0 0 154 0"/></defs>
<circle r="198" fill="${ink}"/><circle r="186" fill="none" stroke="${cut}" stroke-width="2.5"/><circle r="104" fill="none" stroke="${cut}" stroke-width="2.5"/>
<path d="M-150 -112A187 187 0 0 1 -112 -150L-64 -84A105 105 0 0 0 -84 -64Z" fill="${cut}" opacity=".16"/><path d="M150 112A187 187 0 0 1 112 150L64 84A105 105 0 0 0 84 64Z" fill="${cut}" opacity=".16"/>
<g fill="${cut}" font-family="Archivo,Arial" font-weight="900" font-size="41" style="font-stretch:125%" text-anchor="middle"><text letter-spacing="5"><textPath href="#${id}b" startOffset="50%">${kg} KG</textPath></text></g>
${arc(145, .39)}<circle r="62" fill="none" stroke="${cut}" stroke-width="10"/><circle r="30" fill="${cut}"/><circle r="21" fill="${ink}"/>
${[0, 60, 120, 180, 240, 300].map(a => `<path d="M-4 -96h12l-6 22h-12z" transform="rotate(${a})" fill="${cut}"/>`).join('')}</svg>`;

// Badge glyphs are generated from strokes so every achievement is unique but related.
export const glyph = (n, on = true) => { const arms = 3 + n % 6, c = on ? 'var(--green)' : 'var(--line)'; let s = '';
  for (let a = 0; a < arms; a++) for (let k = 0; k < 2 + (n % 3); k++) s += `<path d="M${-3 + k * 9} ${-44 + k * 6}h6l-5 ${24 - k * 4}h-6z" transform="rotate(${a * 360 / arms})" fill="${k % 2 && on ? 'var(--white)' : c}"/>`;
  return `<svg class="glyph" viewBox="-50 -50 100 100" aria-hidden="true">${s}</svg>`; };
