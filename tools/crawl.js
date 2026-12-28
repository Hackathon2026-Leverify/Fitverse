// Paste-in crawler for the prototype: visits every screen, clicks every control once, reports errors and sideways overflow.
export async function crawl(routes) {
  const wait = ms => new Promise(r => setTimeout(r, ms)), errs = [], over = [], small = []; let clicks = 0, at = '';
  const on = e => errs.push(at + ' :: ' + (e.reason?.message || e.message)); addEventListener('error', on); addEventListener('unhandledrejection', on);
  const visible = b => b.offsetParent && !b.disabled && !b.closest('[inert]');
  for (const r of routes) {
    const open = async () => { if (location.hash.slice(1) !== r) { location.hash = r; await wait(190); } };
    await open(); if (document.documentElement.scrollWidth > innerWidth) over.push([r, document.documentElement.scrollWidth]);
    for (const b of document.querySelectorAll('#view button,#view a')) { if (!visible(b)) continue; const q = b.getBoundingClientRect(); if (q.width && (q.height < 40) && !b.closest('p,.osm')) small.push(r + ':' + (b.textContent.trim() || b.ariaLabel).slice(0, 20) + ' ' + Math.round(q.height)); }
    const seen = new Set();
    for (let i = 0; i < 60; i++) { await open(); const b = [...document.querySelectorAll('#view [data-a]')].find(x => visible(x) && !seen.has(x.dataset.a) && !/^(nav|reset|ob|wipe)/.test(x.dataset.a)); if (!b) break; seen.add(b.dataset.a); at = r + ' ' + b.dataset.a; b.click(); clicks++; await wait(6);
      const sheet = document.querySelector('#sheet'); if (!sheet.hidden) { if (sheet.scrollWidth > innerWidth) over.push(at); for (const c of [...sheet.querySelectorAll('.sin [data-a]')].filter(x => !/^(shut|nav|ob|wipe|resetok|binok|block|addexok|pickfood|finish)/.test(x.dataset.a)).slice(0, 12)) { if (!c.isConnected || c.disabled) continue; at = r + ' sheet ' + c.dataset.a; c.click(); clicks++; await wait(4); } document.querySelector('#sheet [data-a=shut]')?.click(); } document.querySelector('.done-screen [data-a=findone]')?.click(); }
  }
  removeEventListener('error', on); removeEventListener('unhandledrejection', on);
  return { clicks, errs: [...new Set(errs)], over, small: [...new Set(small)].slice(0, 25) };
}
