// Vector map engine. Draws real OpenStreetMap geometry for Lahore on a canvas.
// World unit = 4 metres, x east, y south, origin 31.51 N 74.34 E.
import { clamp, calm } from './ui.js';
let city, loading;
export const loadCity = () => loading ??= fetch('data/lahore.json').then(r => { if (!r.ok) throw Error('map ' + r.status); return r.json(); }).then(d => {
  const path = lines => { const p = new Path2D(); for (const l of lines) { let x = l[0], y = l[1]; p.moveTo(x, y); for (let i = 2; i < l.length; i += 2) p.lineTo(x += l[i], y += l[i + 1]); } return p; };
  return city = { ...d, p: Object.fromEntries(['major', 'mid', 'minor', 'water', 'canal', 'park', 'runway'].map(k => [k, path(d[k])])) };
}).catch(e => { loading = null; throw e; });
export const places = () => city?.places ?? [];
export const latlon = (x, y) => [31.51 - y * 4 / 110900, 74.34 + x * 4 / 94912];

/* hex grid (pointy top) */
export const R = 118;
export const hexXY = (q, r) => [R * Math.sqrt(3) * (q + r / 2), R * 1.5 * r];
export const xyHex = (x, y) => { let q = (Math.sqrt(3) / 3 * x - y / 3) / R, r = 2 / 3 * y / R, s = -q - r, a = Math.round(q), b = Math.round(r), c = Math.round(s); const dq = Math.abs(a - q), dr = Math.abs(b - r), ds = Math.abs(c - s); if (dq > dr && dq > ds) a = -b - c; else if (dr > ds) b = -a - c; return [a, b]; };
export const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
export const corner = (x, y, i, k = 1) => { const a = Math.PI / 180 * (60 * i - 30); return [x + R * k * Math.cos(a), y + R * k * Math.sin(a)]; };
export const hexPath = (ctx, x, y, k = 1) => { for (let i = 0; i < 6; i++) { const [a, b] = corner(x, y, i, k); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); } ctx.closePath(); };

export class CityMap {
  constructor(canvas, { x = 97, y = 0, z = .3, live = true, under, over, move, tap, min = .09, max = 1.4 } = {}) {
    Object.assign(this, { canvas, x, y, z, under, over, move, tap, min, max, live }); this.ctx = canvas.getContext('2d');
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(canvas); if (live) this.bind();
    loadCity().then(() => this.draw(), () => { this.failed = true; this.draw(); });
  }
  size() { const c = this.canvas, d = Math.min(devicePixelRatio || 1, 2); this.w = c.clientWidth; this.h = c.clientHeight; if (!this.w) return; c.width = this.w * d; c.height = this.h * d; this.d = d; this.draw(); }
  px(x, y) { return [(x - this.x) * this.z + this.w / 2 + (this.ox || 0), (y - this.y) * this.z + this.h / 2 + (this.oy || 0)]; }
  world(px, py) { return [(px - this.w / 2 - (this.ox || 0)) / this.z + this.x, (py - this.h / 2 - (this.oy || 0)) / this.z + this.y]; }
  later() { this.q ??= requestAnimationFrame(() => { this.q = null; this.draw(); }); }
  world2d() { const { ctx, d, z } = this; ctx.setTransform(d * z, 0, 0, d * z, d * (this.w / 2 + (this.ox || 0) - this.x * z), d * (this.h / 2 + (this.oy || 0) - this.y * z)); }
  screen2d() { this.ctx.setTransform(this.d, 0, 0, this.d, 0, 0); }
  roads(c1, c2, c3) { const { ctx, z } = this, p = city.p; ctx.lineCap = ctx.lineJoin = 'round';
    if (z > .2) { ctx.strokeStyle = c3; ctx.lineWidth = 1 / z; ctx.stroke(p.minor); }
    ctx.strokeStyle = c2; ctx.lineWidth = clamp(z * 5, 1, 4) / z; ctx.stroke(p.mid);
    ctx.strokeStyle = c1; ctx.lineWidth = clamp(z * 9, 1.6, 8) / z; ctx.stroke(p.major); }
  draw() {
    const { ctx, z } = this; if (!this.w) return; if (!this.canvas.isConnected) return this.stop();
    this.screen2d(); ctx.fillStyle = '#080A08'; ctx.fillRect(0, 0, this.w, this.h);
    if (this.failed) { ctx.fillStyle = '#9CA59A'; ctx.font = '500 15px Archivo,Arial'; ctx.fillText('The map could not load. Reload to try again.', 20, this.h / 2); }
    if (city) {
      const p = city.p; this.world2d();
      ctx.fillStyle = '#10150F'; ctx.fill(p.park); ctx.strokeStyle = '#1E231E'; ctx.lineWidth = 1 / z; ctx.stroke(p.park);
      ctx.strokeStyle = '#1B211C'; ctx.lineCap = 'round'; ctx.lineWidth = 70; ctx.stroke(p.water); ctx.lineWidth = clamp(z * 14, 2, 12) / z; ctx.stroke(p.canal);
      ctx.strokeStyle = '#232923'; ctx.lineWidth = 14; ctx.stroke(p.runway);
      this.under?.(this); this.world2d(); this.roads('#4B544B', '#333A33', '#222822'); this.over?.(this); this.labels();
    }
    this.move?.(this);
  }
  labels() {
    const { ctx, z } = this; this.screen2d(); const used = []; const hit = (x, y, w, h) => { if (used.some(u => Math.abs(u[0] - x) < (u[2] + w) / 2 && Math.abs(u[1] - y) < (u[3] + h) / 2)) return true; used.push([x, y, w, h]); };
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (this.quiet) return;
    ctx.font = '600 13px Archivo,Arial'; try { ctx.fontStretch = 'expanded'; } catch { }
    for (const [n, x, y, k] of city.places) { if (k !== 'suburb' || z < .16) continue; const [a, b] = this.px(x, y); if (a < -40 || b < -20 || a > this.w + 40 || b > this.h + 20) continue; const w = ctx.measureText(n).width; if (hit(a, b, w + 26, 30)) continue; ctx.strokeStyle = '#080A08'; ctx.lineWidth = 4; ctx.strokeText(n, a, b); ctx.fillStyle = '#C3CBC1'; ctx.fillText(n, a, b); }
    ctx.font = '500 12px Archivo,Arial'; try { ctx.fontStretch = 'semi-condensed'; } catch { }
    for (const [n, x, y, r, len] of city.names) { const [a, b] = this.px(x, y); if (a < 0 || b < 0 || a > this.w || b > this.h) continue; const w = ctx.measureText(n).width; const c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r)); if (len * z < w * 1.4 || hit(a, b, w * c + 24 * s, w * s + 24 * c)) continue; ctx.save(); ctx.translate(a, b); ctx.rotate(Math.abs(r) > Math.PI / 2 ? r + Math.PI : r); ctx.strokeStyle = '#080A08'; ctx.lineWidth = 4; ctx.strokeText(n, 0, 0); ctx.fillStyle = '#8D968B'; ctx.fillText(n, 0, 0); ctx.restore(); }
    try { ctx.fontStretch = 'normal'; } catch { }
  }
  limit() { this.z = clamp(this.z, this.min, this.max); this.x = clamp(this.x, -2800, 2800); this.y = clamp(this.y, -2450, 2450); }
  zoom(f, px = this.w / 2, py = this.h / 2) { const [a, b] = this.world(px, py); this.z = clamp(this.z * f, this.min, this.max); const [c, d] = this.world(px, py); this.x += a - c; this.y += b - d; this.limit(); this.later(); }
  fly(x, y, z = this.z) { cancelAnimationFrame(this.f); const s = [this.x, this.y, this.z], t0 = performance.now(), D = calm() ? 1 : 480; const go = t => { const k = clamp((t - t0) / D, 0, 1), e = 1 - (1 - k) ** 3; this.x = s[0] + (x - s[0]) * e; this.y = s[1] + (y - s[1]) * e; this.z = s[2] + (z - s[2]) * e; this.limit(); this.draw(); if (k < 1 && this.canvas.isConnected) this.f = requestAnimationFrame(go); }; this.f = requestAnimationFrame(go); }
  bind() {
    const c = this.canvas, P = new Map(); let moved, pinch; c.style.touchAction = 'none'; const at = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    c.onpointerdown = e => { cancelAnimationFrame(this.f); c.setPointerCapture(e.pointerId); P.set(e.pointerId, at(e)); if (P.size === 1) moved = 0; pinch = null; };
    c.onpointermove = e => { if (!P.has(e.pointerId)) return; const a = at(e), o = P.get(e.pointerId); P.set(e.pointerId, a);
      if (P.size === 1) { moved += Math.hypot(a[0] - o[0], a[1] - o[1]); this.x -= (a[0] - o[0]) / this.z; this.y -= (a[1] - o[1]) / this.z; this.limit(); this.later(); }
      else { const [m, n] = [...P.values()], D = Math.hypot(m[0] - n[0], m[1] - n[1]); if (pinch) this.zoom(D / pinch, (m[0] + n[0]) / 2, (m[1] + n[1]) / 2); pinch = D; moved = 99; } };
    c.onpointerup = c.onpointercancel = e => { const a = P.get(e.pointerId); P.delete(e.pointerId); pinch = null; if (a && e.type === 'pointerup' && moved < 8 && !P.size) this.tap?.(...this.world(...a)); };
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * .0016), ...at(e)); }, { passive: false });
    c.onkeydown = e => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (k) { this.x += k[0] * 70 / this.z; this.y += k[1] * 70 / this.z; this.limit(); this.later(); } else if (e.key === '+' || e.key === '=') this.zoom(1.3); else if (e.key === '-') this.zoom(.77); else if (e.key === 'Enter') this.tap?.(this.x, this.y); else return; e.preventDefault(); };
  }
  stop() { this.ro.disconnect(); cancelAnimationFrame(this.f); }
}
