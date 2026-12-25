// Boot: register screens, then route every click, input and form through one place.
import { $, closeSheet } from './ui.js';
import { reg, add, route, back } from './nav.js';
import { loadCity } from './map.js';
import { wordmark } from './logo.js';
import main from './s-main.js';
import train from './s-train.js';
import play from './s-play.js';

const forms = {};
for (const m of [main, train, play]) { add(m); Object.assign(forms, m.forms); }
Object.assign(reg.acts, { shut: closeSheet, back });

document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const [n, ...a] = b.dataset.a.split(':'); reg.acts[n]?.(...a); });
document.addEventListener('input', e => { const t = e.target; if (t.type === 'range') t.style.setProperty('--p', (t.value - t.min) / (t.max - t.min) * 100 + '%'); reg.inputs[t.dataset?.i]?.(t); });
document.addEventListener('submit', e => { e.preventDefault(); const [n, ...a] = (e.target.dataset.f || '').split(':'); forms[n]?.(a.join(':'), new FormData(e.target)); });
addEventListener('hashchange', route);
$('#top .mark').innerHTML = wordmark();
// Zone names come from the map file, so wait for it. If it fails the app still opens.
await loadCity().catch(() => {});
$('#view').innerHTML = '';
route();
