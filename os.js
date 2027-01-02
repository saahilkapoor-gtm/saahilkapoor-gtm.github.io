// os.js: boot, wallpaper, menu bar, Dock, windows, Spotlight, Control Center, phone home screen.
// Motion rule: only transform and opacity move. Pointer work is batched into one frame, with no layout reads inside it.
import { APPS, DOCK, FOLDERS, ICONS, buildModel, folderItems, folderThumb, el, esc, sym } from './apps.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement, body = document.body, wm = $('#windows'), layer = $('#layer');
const phone = matchMedia('(max-width:759px)'), calmMQ = matchMedia('(prefers-reduced-motion:reduce)'), darkMQ = matchMedia('(prefers-color-scheme:dark)');
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform), ALT = IS_MAC ? '⌥' : 'Alt+', CMD = IS_MAC ? '⌘' : 'Ctrl+';
const MENU_H = 30;

/* ---------- preferences ---------- */
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem('sk.' + k); v === null ? localStorage.removeItem('sk.' + k) : localStorage.setItem('sk.' + k, v); } catch { } return null; };
const session = (k, v) => { try { return v === undefined ? sessionStorage.getItem('sk.' + k) : sessionStorage.setItem('sk.' + k, v); } catch { return null; } };
const mobile = () => phone.matches;
const calm = () => calmMQ.matches || pref('calm') === 'on';

/* ---------- motion ---------- */
const LINEAR = CSS.supports('transition-timing-function', 'linear(0,1)');
const SPRING = LINEAR ? 'linear(0,.048,.158,.295,.436,.565,.678,.77,.843,.899,.94,.968,.988,1,1.007,1.01,1.011,1.011,1.01,1.008,1.007,1.005,1.004,1.003,1.002,1.001,1.001,1)' : 'cubic-bezier(.22,1.12,.36,1)';
const OUT = 'cubic-bezier(.32,.72,0,1)';
const wait = ms => new Promise(r => setTimeout(r, ms));
function anim(node, frames, ms = 300, ease, opts) {
  if (calm() || !node.animate) return Promise.resolve();
  const a = node.animate(frames, { duration: ms, easing: ease === 'spring' ? SPRING : ease || OUT, ...opts });
  return Promise.race([a.finished.catch(() => { }), wait(ms + 250)]);
}
// One pointer gesture, painted at most once per frame.
function gesture(node, { start, move, end, slop = 3 }) {
  node.addEventListener('pointerdown', e => {
    if (e.button || !e.isPrimary) return;
    const s = start(e); if (!s) return;
    const x0 = e.clientX, y0 = e.clientY; let dx = 0, dy = 0, raf = 0, on = false;
    const paint = () => { raf = 0; move(s, dx, dy); };
    const mv = ev => {
      if (ev.pointerId !== e.pointerId) return;
      dx = ev.clientX - x0; dy = ev.clientY - y0;
      if (!on) { if (Math.hypot(dx, dy) < slop) return; on = true; body.classList.add('dragging'); s.begin?.(); }
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (raf) { cancelAnimationFrame(raf); paint(); }
      body.classList.remove('dragging'); end?.(s, dx, dy, on);
    };
    addEventListener('pointermove', mv, { passive: true }); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
}

/* ---------- appearance ---------- */
const WALLS = [{ id: 'dark', name: 'Dark Waves' }, { id: '16', name: 'Mountain Course' }, { id: '22', name: 'Ocean Cliffs' }, { id: '18', name: 'Links at Sunset' }];
const dark = () => root.dataset.theme === 'dark';
function setTheme(t, save = true) { root.dataset.theme = t; if (save) pref('theme', t); $('meta[name=theme-color]').content = t === 'dark' ? '#101114' : '#f4f5f7'; ccSync(); }
let wallId = null;
function setWall(id, save = true) {
  if (!WALLS.some(w => w.id === id)) id = 'dark';
  if (id === wallId) return; wallId = id; if (save) pref('wall', id); root.dataset.wall = id;
  const im = new Image(); im.alt = ''; im.decoding = 'async'; im.draggable = false; im.src = `./wp/${id}.jpg`;
  im.onload = async () => { if (wallId !== id) return; const wall = $('#wall'), old = [...wall.children]; wall.append(im); await anim(im, [{ opacity: 0 }, { opacity: 1 }], old.length ? 700 : 450, 'ease'); old.forEach(o => o.remove()); };
  ccSync();
}
const setGlass = v => { root.style.setProperty('--tint', v / 100); pref('glass', v); };

/* ------------------------------------------------------------------ *
 *  WINDOWS
 * ------------------------------------------------------------------ */
const wins = new Map(); let order = [], spawn = 0, model = null, vw = innerWidth, vh = innerHeight;
const top = () => order.filter(w => !w.min).at(-1) || null;
const family = id => order.filter(w => (w.app.parent || w.app.id) === id);
const area = () => ({ x: 0, y: MENU_H, w: vw, h: vh - MENU_H - dock.h - 10 });

const place = w => { w.el.style.transform = `translate3d(${w.x}px,${w.y}px,0)`; w.el.style.width = w.w + 'px'; w.el.style.height = w.h + 'px'; };
const r0 = Math.round;

function open(id, args = {}, from) {
  const app = APPS[id]; if (!app) return null;
  closeMenus(); spot.close();
  const key = id + (app.key ? ':' + app.key(args) : ''), had = wins.get(key);
  if (had) { had.min ? restore(had) : focus(had); if (Object.keys(args).length) app.reopen?.(had, args); return had; }

  const node = el(`<section class="win" role="dialog" tabindex="-1" aria-label="${esc(app.name)}"><div class="win-in"><div class="win-body"><header class="mnav" data-pull><button class="mback">${sym('left')}<span>Home</span></button><strong></strong><i></i></header></div>
    <div class="lights" role="group" aria-label="Window controls"><button class="l-close" aria-label="Close"><svg viewBox="0 0 12 12"><path d="M3.500 3.500l5 5M8.500 3.500l-5 5"/></svg></button><button class="l-min" aria-label="Minimize"><svg viewBox="0 0 12 12"><path d="M2.800 6h6.400"/></svg></button><button class="l-zoom" aria-label="Zoom"><svg viewBox="0 0 12 12"><path d="M4 3h5v5zM8 9H3V4z"/></svg></button></div></div>${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(d => `<i class="rz rz-${d}" data-rz="${d}"></i>`).join('')}</section>`);
  const A = area(), w = {
    key, app, os, el: node, inn: $('.win-in', node), body: $('.win-body', node), min: false, max: null, hash: '', title: app.name, icon: app.parent || app.id,
    setTitle(t) { w.title = t; node.setAttribute('aria-label', t); $('.mnav strong', node).textContent = t; if (w === top()) body.dataset.title = t; },
    setHash(h) { w.hash = h; syncHash(); },
    setBack(fn, label) { w.back = fn; $('.mback span', node).textContent = fn ? label || 'Back' : homeLabel(w); },
    close: () => close(w)
  };
  w.w = Math.min(app.w, vw - 24); w.h = Math.min(app.h, A.h - 12);
  const step = (spawn++ % 6) * 26 - 39;
  w.x = r0(Math.max(8, Math.min(vw - w.w - 8, (vw - w.w) / 2 + step))); w.y = r0(Math.max(A.y + 6, Math.min(A.y + A.h - w.h, A.y + (A.h - w.h) * .42 + step * .6)));
  wins.set(key, w); order.push(w); place(w); wm.append(node);
  w.setBack(null);
  if (app.mount(w, args) === false) { wins.delete(key); order = order.filter(o => o !== w); node.remove(); focusTop(); return null; }
  chrome(w); focus(w, true); dock.sync();
  if (mobile()) { const r = from || iconRect(w.icon); r ? morph(w, r, full(), false) : 0; }
  else { dock.bounce(w.icon); const d = fromDelta(w, launchRect(w)); anim(w.inn, [{ transform: `translate3d(${d.x}px,${d.y}px,0) scale(${d.s},${d.sy})`, opacity: 0 }, { opacity: 1, offset: .3 }, { transform: 'none', opacity: 1 }], 500, 'cubic-bezier(.16,.9,.24,1)'); }
  return w;
}
const homeLabel = w => { const i = order.indexOf(w); return i > 0 ? order[i - 1].title : 'Home'; };

async function close(w) {
  if (w.closing) return; w.closing = true;
  wins.delete(w.key); order = order.filter(o => o !== w); focusTop(); dock.sync();
  w.el.style.pointerEvents = 'none';
  if (mobile()) { const r = order.length ? null : iconRect(w.icon); r ? await morph(w, w.pull || full(), r, true) : await anim(w.inn, [{ transform: w.inn.style.transform || 'none', opacity: 1 }, { transform: 'translate3d(100%,0,0)', opacity: 1 }], 300); }
  else if (w.min) { } else await anim(w.inn, [{ transform: 'none', opacity: 1 }, { opacity: .85, offset: .35 }, { transform: 'translate3d(0,18px,0) scale(.86)', opacity: 0 }], 260, 'cubic-bezier(.4,0,.7,.2)');
  w.onClose?.(); w.el.remove();
}
/* the icon a window grows out of: a desktop icon that was just clicked, otherwise its Dock icon */
let pressed = null;
addEventListener('pointerdown', e => { const n = e.target.closest?.('.dicon'); pressed = n ? { r: n.getBoundingClientRect(), t: performance.now() } : null; }, true);
const launchRect = w => pressed && performance.now() - pressed.t < 1500 ? pressed.r : dock.rect(w.icon);
const fromDelta = (w, r) => ({ x: r.left + r.width / 2 - (w.x + w.w / 2), y: r.top + r.height / 2 - (w.y + w.h / 2), s: r.width / w.w, sy: r.height / w.h });
/* genie: the window's sides bend into a funnel that ends at the Dock icon, then the window pours down it */
function genie(w) {
  const r = dock.rect(w.icon), tx = r.left + r.width / 2 - w.x, ty = Math.max(w.h + 1, r.top + r.height / 2 - w.y), tw = r.width * .8, W = w.w, H = w.h, N = 22, F = 34;
  const ease = t => t * t * (3 - 2 * t), clamp = t => Math.max(0, Math.min(1, t)), frames = [];
  for (let f = 0; f <= F; f++) {
    const t = f / F, bend = ease(clamp(t / .45)), pour = clamp((t - .25) / .75) ** 1.7;
    const top = ty * pour, bottom = H + (ty - H) * ease(clamp(t / .6)), span = Math.max(2, bottom - top), L = [], R = [];
    for (let i = 0; i <= N; i++) {
      const y = top + span * i / N, k = bend * ease(clamp(y / ty)), p = (i / N * 100).toFixed(2) + '%';
      L.push(((tx - tw / 2) * k).toFixed(1) + 'px ' + p);
      R.unshift((W + (tx + tw / 2 - W) * k).toFixed(1) + 'px ' + p);
    }
    frames.push({ transform: `translate3d(0,${top.toFixed(1)}px,0) scale(1,${(span / H).toFixed(4)})`, clipPath: `polygon(${L.join(',')},${R.join(',')})`, opacity: t > .92 ? (1 - t) / .08 : 1, transformOrigin: '0 0' });
  }
  return frames;
}
async function minimize(w) {
  if (w.min || mobile()) return; w.min = true; focusTop(); dock.sync();
  if (!calm()) { w.el.classList.add('genie'); await anim(w.inn, genie(w), 560, 'linear'); w.el.classList.remove('genie'); }
  if (w.min) w.el.hidden = true;
}
async function restore(w) {
  w.min = false; w.el.hidden = false; focus(w); dock.sync();
  if (!calm()) { w.el.classList.add('genie'); await anim(w.inn, genie(w).reverse(), 520, 'linear'); w.el.classList.remove('genie'); }
}
function setRect(w, r, animate = true) { // size lands once, then a transform carries the eye there
  const o = { x: w.x, y: w.y, w: w.w, h: w.h }; Object.assign(w, { x: r0(r.x), y: r0(r.y), w: r0(r.w), h: r0(r.h) }); place(w);
  if (animate) anim(w.inn, [{ transformOrigin: '0 0', transform: `translate3d(${o.x - w.x}px,${o.y - w.y}px,0) scale(${o.w / w.w},${o.h / w.h})` }, { transformOrigin: '0 0', transform: 'none' }], 420, 'spring');
}
function zoom(w) { if (mobile()) return; if (w.max) { const p = w.max; w.max = null; setRect(w, p); } else { const A = area(); w.max = { x: w.x, y: w.y, w: w.w, h: w.h }; setRect(w, { x: A.x + 6, y: A.y + 6, w: A.w - 12, h: A.h - 6 }); } }
function tile(w, side) { const A = area(), g = 6, half = (A.w - g * 3) / 2; if (!w.max) w.max = { x: w.x, y: w.y, w: w.w, h: w.h }; if (side === 'center') { const p = w.max; w.max = null; return setRect(w, { ...p, x: (vw - p.w) / 2, y: A.y + (A.h - p.h) / 2 }); } setRect(w, { x: side === 'left' ? g : g * 2 + half, y: A.y + g, w: half, h: A.h - g }); }

function focus(w, fresh) {
  if (!fresh && order.at(-1) === w && w.el.classList.contains('focus')) return;
  order = order.filter(o => o !== w); order.push(w);
  order.forEach((o, i) => { o.el.style.zIndex = i + 1; o.el.classList.toggle('focus', o === w); });
  body.classList.toggle('has-win', true);
  if (!w.el.contains(document.activeElement)) w.el.focus({ preventScroll: true });
  bar.sync(); syncHash();
}
function focusTop() { const t = top(); if (t) focus(t); else { order.forEach(o => o.el.classList.remove('focus')); body.classList.remove('has-win'); bar.sync(); syncHash(); } }
let routing = false;
function syncHash() { if (routing) return; const t = top(), h = t?.hash ? '#' + t.hash : ''; if (location.hash !== h) history.replaceState(null, '', h || location.pathname + location.search); }

function chrome(w) {
  w.el.addEventListener('pointerdown', () => focus(w), true);
  $('.l-close', w.el).onclick = () => close(w); $('.l-min', w.el).onclick = () => minimize(w); $('.l-zoom', w.el).onclick = () => zoom(w);
  const control = e => e.target.closest('button,a,input,label,textarea,select,.url');
  gesture(w.el, {
    start: e => !mobile() && !e.target.closest('[data-rz]') && e.target.closest('[data-drag]') && !control(e) && {
      x: w.x, y: w.y, ex: e.clientX, begin() { if (w.max) { const p = w.max; w.max = null; this.x = r0(this.ex - p.w * (this.ex - w.x) / w.w); w.w = p.w; w.h = p.h; place(w); } }
    },
    move: (s, dx, dy) => { w.x = r0(Math.max(80 - w.w, Math.min(vw - 80, s.x + dx))); w.y = r0(Math.max(MENU_H, Math.min(vh - 60, s.y + dy))); w.el.style.transform = `translate3d(${w.x}px,${w.y}px,0)`; }
  });
  w.el.addEventListener('dblclick', e => { if (e.target.closest('[data-drag]') && !control(e)) zoom(w); });
  gesture(w.el, {
    slop: 1,
    start: e => { const d = !mobile() && e.target.closest('[data-rz]')?.dataset.rz; return d && { d, x: w.x, y: w.y, w: w.w, h: w.h, begin: () => w.max = null }; },
    move: (s, dx, dy) => {
      const mw = w.app.minW || 320, mh = w.app.minH || 220;
      if (s.d.includes('e')) w.w = Math.max(mw, r0(s.w + dx));
      if (s.d.includes('s')) w.h = Math.max(mh, r0(s.h + dy));
      if (s.d.includes('w')) { w.w = Math.max(mw, r0(s.w - dx)); w.x = s.x + s.w - w.w; }
      if (s.d.includes('n')) { const dd = Math.max(dy, MENU_H - s.y); w.h = Math.max(mh, r0(s.h - dd)); w.y = s.y + s.h - w.h; }
      place(w);
    }
  });
  $('.mback', w.el).onclick = () => w.back ? w.back() : close(w);
  pullToClose(w);
}

/* ------------------------------------------------------------------ *
 *  PHONE: zoom from icon, swipe down to close
 * ------------------------------------------------------------------ */
const full = () => ({ x: 0, y: 0, w: vw, h: vh });
const iconRect = id => { const n = $(`#home [data-app="${id}"] .ic`); if (!n || !mobile()) return null; const h = $('#home'), t = h.style.transition; h.style.transition = 'none'; h.classList.add('flat'); const r = n.getBoundingClientRect(); h.classList.remove('flat'); void h.offsetWidth; h.style.transition = t; return { x: r.left, y: r.top, w: r.width, h: r.height }; };
async function morph(w, a, b, closing) { // the window grows uniformly inside a growing crop, like a lens opening
  if (calm()) return;
  const N = 36, outer = [], inner = [], lerp = (p, q, e) => p + (q - p) * e, k = closing ? 9 : 8.500, raw = t => 1 - (1 + k * t) * Math.exp(-k * t), end = raw(1);
  for (let i = 0; i <= N; i++) { const e = raw(i / N) / end, W = lerp(a.w, b.w, e), H = lerp(a.h, b.h, e), sx = W / vw, sy = H / vh; outer.push({ transform: `translate3d(${lerp(a.x, b.x, e)}px,${lerp(a.y, b.y, e)}px,0) scale(${sx},${sy})` }); inner.push({ transform: `scale(1,${sx / sy})` }); }
  const ic = el(`<div class="zic">${ICONS[w.icon]()}</div>`); w.inn.append(ic); w.el.classList.add('morph'); w.inn.style.transform = '';
  const ms = closing ? 430 : 520, lin = { easing: 'linear', fill: 'both' };
  const runs = [[w.inn, outer], [w.body, inner], [ic, inner], [ic, closing ? [{ opacity: 0 }, { opacity: 0, offset: .1 }, { opacity: 1, offset: .32 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 1, offset: .06 }, { opacity: 0, offset: .24 }, { opacity: 0 }]], [w.body, closing ? [{ opacity: 1 }, { opacity: 1, offset: .32 }, { opacity: 0, offset: .46 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1, offset: .07 }, { opacity: 1 }]]].map(([n, f]) => n.animate(f, { duration: ms, ...lin }));
  await Promise.race([Promise.all(runs.map(r => r.finished.catch(() => { }))), wait(ms + 250)]);
  if (!closing) { runs.forEach(r => r.cancel()); w.el.classList.remove('morph'); ic.remove(); }
}
function pullToClose(w) {
  let s = null, raf = 0;
  const paint = () => { raf = 0; if (!s?.on) return; const d = Math.max(0, s.dy), k = Math.max(.72, 1 - d / vh * .55), x = (vw - vw * k) / 2 + s.dx * .5, y = d * .62; w.pull = { x, y, w: vw * k, h: vh * k }; w.inn.style.transform = `translate3d(${x}px,${y}px,0) scale(${k})`; };
  const begin = () => { s.on = true; w.el.classList.add('morph', 'pulling'); };
  const track = (x, y) => { s.dx = x - s.x; s.dy = y - s.y; const t = performance.now(); if (t - s.t > 30) { s.v = (y - s.ly) / (t - s.t); s.t = t; s.ly = y; } if (s.on && !raf) raf = requestAnimationFrame(paint); };
  const done = () => {
    if (!s) return; const g = s; s = null; cancelAnimationFrame(raf); raf = 0; w.el.classList.remove('pulling'); if (!g.on) return;
    if (g.dy > 120 || (g.dy > 30 && g.v > .55)) return close(w);
    const t = w.inn.style.transform; w.inn.style.transform = ''; w.pull = null; anim(w.inn, [{ transform: t }, { transform: 'translate3d(0,0,0) scale(1)' }], 380, 'spring').then(() => !w.closing && !s && w.el.classList.remove('morph'));
  };
  const fresh = (x, y) => s = { x, y, dx: 0, dy: 0, ly: y, t: performance.now(), v: 0, on: false };
  const nav = $('[data-pull]', w.el);
  nav.addEventListener('touchstart', e => { if (e.touches.length === 1) fresh(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  nav.addEventListener('touchmove', e => { if (!s) return; const t = e.touches[0]; track(t.clientX, t.clientY); if (!s.on && s.dy > 8) begin(); if (s.on) e.preventDefault(); }, { passive: false });
  // from the content too, when it is already scrolled to the top
  let mv = null;
  w.body.addEventListener('touchstart', e => {
    if (!mobile() || e.touches.length !== 1 || e.target.closest('.mnav,.map,.viewer,input,textarea,.tabs')) return;
    for (let n = e.target; n && n !== w.body; n = n.parentElement) if (n.scrollTop > 0) return;
    fresh(e.touches[0].clientX, e.touches[0].clientY); let decided = false;
    mv = ev => { if (!s) return; const t = ev.touches[0]; track(t.clientX, t.clientY); if (!decided) { if (Math.hypot(s.dx, s.dy) < 8) return; decided = true; if (s.dy > Math.abs(s.dx) * 1.600) begin(); else { s = null; drop(); return; } } if (s?.on && ev.cancelable) ev.preventDefault(); };
    w.body.addEventListener('touchmove', mv, { passive: false });
  }, { passive: true });
  const drop = () => { if (mv) { w.body.removeEventListener('touchmove', mv); mv = null; } };
  for (const t of ['touchend', 'touchcancel']) w.body.addEventListener(t, () => { drop(); done(); });
}

/* ------------------------------------------------------------------ *
 *  MENUS
 * ------------------------------------------------------------------ */
let menu = null;
function closeMenus() { if (!menu) return; const m = menu; menu = null; m.src?.setAttribute('aria-expanded', 'false'); anim(m.node, [{ opacity: 1 }, { opacity: 0 }], 110).then(() => m.node.remove()); }
function openMenu(items, x, y, src) {
  if (menu) { const m = menu; menu = null; m.src?.setAttribute('aria-expanded', 'false'); m.node.remove(); }
  const list = items.filter(Boolean).filter((it, i, a) => !(it.sep && (i === 0 || i === a.length - 1 || a[i - 1].sep)));
  const n = el(`<div class="menu glass" role="menu" tabindex="-1">${list.map((it, i) => it.sep ? '<hr>' : it.head ? `<h4>${esc(it.head)}</h4>` : `<button role="menuitem${it.check !== undefined ? 'checkbox' : ''}" ${it.check !== undefined ? `aria-checked="${!!it.check}"` : ''} data-i="${i}" tabindex="-1" ${it.disabled ? 'disabled' : ''}><i>${it.check ? '<svg viewBox="0 0 12 12"><path d="M2.500 6.500l2.500 2.700 4.500-6"/></svg>' : ''}</i><span>${esc(it.label)}</span>${it.key ? `<kbd>${esc(it.key)}</kbd>` : ''}</button>`).join('')}</div>`);
  n.classList.toggle('checks', list.some(i => i.check !== undefined));
  layer.append(n);
  const w = n.offsetWidth, h = n.offsetHeight; x = r0(Math.min(x, vw - w - 8)); y = r0(y + h > vh - 8 ? Math.max(MENU_H + 4, src ? vh - h - 8 : y - h) : y);
  n.style.transform = `translate3d(${x}px,${y}px,0)`; n.style.maxHeight = vh - y - 8 + 'px';
  n.onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; const it = list[b.dataset.i]; closeMenus(); it.act?.(); };
  n.onpointermove = e => { const b = e.target.closest('button'); if (b && b !== document.activeElement) b.focus({ preventScroll: true }); };
  n.onpointerleave = () => n.focus({ preventScroll: true });
  menu = { node: n, src }; src?.setAttribute('aria-expanded', 'true'); n.focus({ preventScroll: true });
}
const moveMenu = d => { const b = $$('button:not(:disabled)', menu.node), i = b.indexOf(document.activeElement); b[(i + d + b.length + (i < 0 && d < 0 ? 1 : 0)) % b.length]?.focus(); };

const bar = {
  sync() {
    const t = mobile() ? null : top(), app = t ? APPS[t.icon] : APPS.finder;
    $('#mb-app').textContent = app.name;
    const extra = Object.keys(t?.app.menus?.(t) || {}).filter(k => !['File', 'View'].includes(k));
    const names = ['File', 'View', ...extra, 'Window', 'Help'], box = $('#mb-menus'), key = names.join();
    if (box.dataset.k !== key) { box.dataset.k = key; box.innerHTML = names.map(n => `<button class="mb" data-menu="${n}" aria-haspopup="menu" aria-expanded="false">${n}</button>`).join(''); }
  },
  items(name) {
    const t = top(), own = t?.app.menus?.(t) || {}, app = t ? APPS[t.icon] : APPS.finder;
    const sys = { label: 'Dark Mode', check: dark(), act: () => setTheme(dark() ? 'light' : 'dark') };
    if (name === 'sk') return [{ label: 'About Me', act: () => open('about') }, { sep: 1 }, { label: 'Wallpaper and Appearance', act: () => cc.open() }, sys, { sep: 1 }, { label: 'LinkedIn', act: () => link('linkedin') }, { label: 'GitHub', act: () => link('github') }, { label: 'Email', act: () => open('mail') }, { sep: 1 }, { label: 'Restart', act: restart }];
    if (name === 'app') return t ? [{ label: `Hide ${app.name}`, act: () => family(t.icon).filter(w => !w.min).forEach(minimize) }, { label: 'Hide Others', disabled: !order.some(w => w.icon !== t.icon && !w.min), act: () => order.filter(w => w.icon !== t.icon && !w.min).forEach(minimize) }, { sep: 1 }, { label: `Quit ${app.name}`, act: () => family(t.icon).forEach(close) }] : [{ label: 'New Finder Window', act: () => open('finder') }];
    if (name === 'File') return [...(own.File || (t ? [] : Object.entries(FOLDERS).map(([id, x]) => ({ label: x.name, act: () => open('finder', { folder: id }) })))), { sep: 1 }, t && { label: 'Close Window', key: ALT + 'W', act: () => close(t) }];
    if (name === 'View') return [...(own.View || []), { sep: 1 }, sys, document.fullscreenEnabled && { label: document.fullscreenElement ? 'Exit Full Screen' : 'Enter Full Screen', act: fullscreen }];
    if (name === 'Window') return [{ label: 'Minimize', key: ALT + 'M', disabled: !t, act: () => minimize(t) }, { label: 'Zoom', key: ALT + 'Z', disabled: !t, act: () => zoom(t) }, { sep: 1 }, { label: 'Left Half', disabled: !t, act: () => tile(t, 'left') }, { label: 'Right Half', disabled: !t, act: () => tile(t, 'right') }, { label: 'Center', disabled: !t, act: () => tile(t, 'center') }, { sep: 1 }, ...[...order].sort((a, b) => a.title.localeCompare(b.title)).map(w => ({ label: w.title, check: w === t, act: () => w.min ? restore(w) : focus(w) })), { sep: 1 }, order.length > 1 && { label: 'Close All', act: () => [...order].forEach(close) }];
    if (name === 'Help') return [{ label: 'Search', key: CMD + 'K', act: () => spot.open() }, { label: 'Terminal Commands', act: () => open('terminal') }];
    return own[name] || [];
  },
  open(b) { const r = b.getBoundingClientRect(); cc.close(); openMenu(this.items(b.dataset.menu), r.left, MENU_H + 2, b); }
};
$('#menubar').addEventListener('pointerdown', e => { const b = e.target.closest('[data-menu]'); if (!b) return; e.preventDefault(); menu?.src === b ? closeMenus() : bar.open(b); });
$('#menubar').addEventListener('pointerover', e => { const b = e.target.closest('[data-menu]'); if (b && menu?.src && menu.src !== b) bar.open(b); });
$('#menubar').addEventListener('click', e => { const b = e.target.closest('[data-menu]'); if (b && e.detail === 0) bar.open(b); });
addEventListener('pointerdown', e => { if (menu && !menu.node.contains(e.target) && !e.target.closest('[data-menu]')) closeMenus(); if (cc.on && !e.target.closest('#cc,[data-cc]')) cc.close(); }, true);
addEventListener('blur', () => setTimeout(() => { const f = document.activeElement; if (f?.tagName === 'IFRAME') { closeMenus(); cc.close(); const w = order.find(o => o.el.contains(f)); if (w) focus(w); } }));

function link(k) { const u = model.data.links[k]; if (u) window.open(u, '_blank', 'noopener'); }
function fullscreen() { document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen?.().catch(() => { }); }
function restart() { try { sessionStorage.removeItem('sk.boot'); } catch { } history.replaceState(null, '', location.pathname + location.search); location.reload(); }

/* ------------------------------------------------------------------ *
 *  CONTROL CENTER
 * ------------------------------------------------------------------ */
const ccSync = () => { const n = $('#cc'); if (!n) return; $('[data-t=dark]', n).setAttribute('aria-pressed', dark()); $('[data-t=calm]', n).setAttribute('aria-pressed', calm()); $$('[data-wall]', n).forEach(b => b.setAttribute('aria-pressed', b.dataset.wall === wallId)); };
const cc = {
  on: false,
  open() {
    if (this.on) return this.close(); closeMenus(); spot.close(); this.on = true;
    const n = el(`<div id="cc" class="glass" role="dialog" aria-label="Control Center"><div class="cc-tiles"><button data-t="dark">${sym('moon')}<span>Dark Mode</span></button><button data-t="calm">${sym('motion')}<span>Reduce Motion</span></button>${document.fullscreenEnabled ? `<button data-t="full">${sym('full')}<span>Full Screen</span></button>` : ''}</div>
      <label class="cc-row"><span>Glass</span><small>Clear</small><input type="range" min="0" max="100" value="${pref('glass') || 45}" aria-label="Glass tint"><small>Tinted</small></label>
      <div class="cc-row walls"><span>Wallpaper</span><div>${WALLS.map(w => `<button data-wall="${w.id}" aria-label="${w.name}"><img src="./wp/${w.id}.jpg" alt="" decoding="async"><em>${w.name}</em></button>`).join('')}</div></div></div>`);
    layer.append(n); ccSync();
    n.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.wall) return setWall(b.dataset.wall); if (b.dataset.t === 'dark') setTheme(dark() ? 'light' : 'dark'); if (b.dataset.t === 'calm') { pref('calm', pref('calm') === 'on' ? null : 'on'); root.classList.toggle('calm', calm()); ccSync(); } if (b.dataset.t === 'full') { this.close(); fullscreen(); } };
    $('input', n).oninput = e => setGlass(e.target.value);
    anim(n, [{ transform: 'translate3d(0,-10px,0) scale(.97)', opacity: 0 }, { transform: 'none', opacity: 1 }], 360, 'spring'); $('button', n).focus({ preventScroll: true });
  },
  close() { if (!this.on) return; this.on = false; const n = $('#cc'); n.id = ''; n.classList.add('cc-out'); n.style.pointerEvents = 'none'; anim(n, [{ opacity: 1 }, { opacity: 0 }], 130).then(() => n.remove()); }
};

/* ------------------------------------------------------------------ *
 *  SPOTLIGHT
 * ------------------------------------------------------------------ */
const spot = {
  node: null, idx: null, hits: [], at: 0,
  index() {
    if (this.idx) return this.idx; const m = model, I = [], add = (kind, title, sub, icon, run, more = '') => I.push({ kind, title, sub, icon, run, hay: (title + ' ' + sub + ' ' + more).toLowerCase() });
    DOCK.forEach(id => add('Apps', APPS[id].name, '', id, () => open(id)));
    Object.entries(FOLDERS).forEach(([id, f]) => add('Folders', f.name, 'Folder', 'finder', () => open('finder', { folder: id })));
    Object.keys(FOLDERS).forEach(id => folderItems(os, id).forEach(i => add(FOLDERS[id].name, i.name, i.a, { work: 'finder', projects: 'safari', 'case-studies': 'keynote' }[id] || 'finder', i.open, (i.b || '') + ' ' + (i.text || ''))));
    m.chapters.forEach(c => add('About Me', c.title, c.round, 'about', () => open('about', { id: c.id }), c.html.replace(/<[^>]+>/g, ' ')));
    m.photos.forEach((p, i) => add('Photos', p.caption, 'Photo', 'photos', () => open('photos', { i })));
    m.map.places.forEach(p => add('Maps', p, m.map.title, 'maps', () => open('maps', { id: p })));
    m.sports.forEach(t => t.moments.forEach(x => add('Sports', x.title, x.when, 'sports', () => open('sports', { id: t.id }), x.tell + ' ' + t.name)));
    m.notes.forEach(n => add('Notes', n.title, 'Note', 'notes', () => open('notes', { id: n.id }), n.text));
    add('Links', 'LinkedIn', '', 'linkedin', () => link('linkedin')); add('Links', 'GitHub', '', 'github', () => link('github')); add('Links', 'Email', m.data.links.email, 'mail', () => open('mail'), 'contact');
    return this.idx = I;
  },
  open() {
    if (this.node) return this.close(); closeMenus(); cc.close(); this.last = document.activeElement;
    const n = this.node = el(`<div class="spot-wrap"><div class="spot glass" role="dialog" aria-label="Search"><label>${sym('search')}<input type="text" role="combobox" aria-expanded="true" aria-controls="spot-l" placeholder="Search" aria-label="Search" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"></label><div id="spot-l" class="scroll" role="listbox"></div></div></div>`);
    layer.append(n); const inp = $('input', n);
    inp.oninput = () => this.draw(inp.value); n.onpointerdown = e => { if (e.target === n) this.close(); };
    inp.onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); this.mark((this.at + d + this.hits.length) % (this.hits.length || 1)); } else if (e.key === 'Enter') { e.preventDefault(); this.run(this.at); } else if (e.key === 'Tab') e.preventDefault(); };
    $('#spot-l', n).onclick = e => { const b = e.target.closest('[role=option]'); if (b) this.run(+b.dataset.i); };
    $('#spot-l', n).onpointermove = e => { const b = e.target.closest('[role=option]'); if (b && +b.dataset.i !== this.at) this.mark(+b.dataset.i, true); };
    this.draw(''); inp.focus(); anim($('.spot', n), [{ transform: 'scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], 320, 'spring');
  },
  close() { const n = this.node; if (!n) return; this.node = null; n.style.pointerEvents = 'none'; if (this.last?.isConnected) this.last.focus({ preventScroll: true }); anim(n, [{ opacity: 1 }, { opacity: 0 }], 130).then(() => n.remove()); },
  run(i) { const h = this.hits[i]; if (!h) return; this.close(); h.run(); },
  mark(i, hover) { this.at = i; $$('[role=option]', this.node).forEach((n, k) => { n.setAttribute('aria-selected', k === i); if (k === i && !hover) n.scrollIntoView({ block: 'nearest' }); }); },
  draw(q) {
    q = q.trim().toLowerCase(); const I = this.index();
    if (!q) this.hits = I.filter(x => x.kind === 'Apps' || x.kind === 'Folders');
    else { const sc = x => { const t = x.title.toLowerCase(); return t === q ? 5 : t.startsWith(q) ? 4 : t.includes(' ' + q) ? 3 : t.includes(q) ? 2 : q.split(/\s+/).every(w => x.hay.includes(w)) ? 1 : 0; }; this.hits = I.map((x, i) => [sc(x), i, x]).filter(a => a[0]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 24).map(a => a[2]); }
    const l = $('#spot-l', this.node); l.scrollTop = 0;
    l.innerHTML = this.hits.length ? this.hits.map((h, i) => `<div role="option" data-i="${i}" aria-selected="${!i}">${ICONS[h.icon]()}<span>${esc(h.title)}</span><small>${esc(h.sub || h.kind)}</small></div>`).join('') : `<p class="none">No results for “${esc(q)}”</p>`;
    this.at = 0;
  }
};

/* ------------------------------------------------------------------ *
 *  DOCK
 *  Icons are drawn large and scaled down, so magnifying stays sharp.
 *  Each icon is pushed along a sine curve; its scale is that curve's slope,
 *  which keeps the icon under the pointer exactly where it is.
 * ------------------------------------------------------------------ */
const dock = {
  h: 80, items: [], raf: 0, amp: 0, want: 0, px: 0, tx: 0, t: 0,
  build() {
    const n = $('#dock'); n.innerHTML = `<div class="dk-bg glass"></div><div class="dk-row">${[...DOCK, '|', 'linkedin', 'github'].map(id => id === '|' ? '<i class="dk-sep"></i>' : `<button class="di" data-app="${id}" aria-label="${esc(APPS[id]?.name || { linkedin: 'LinkedIn', github: 'GitHub' }[id])}"><span class="di-b"><span class="di-i">${ICONS[id]()}</span></span><span class="tip">${esc(APPS[id]?.name || { linkedin: 'LinkedIn', github: 'GitHub' }[id])}</span><i class="dot"></i></button>`).join('')}</div>`;
    this.n = n; this.bg = $('.dk-bg', n); this.row = $('.dk-row', n);
    this.items = [...this.row.children].map(e => ({ e, i: $('.di-i', e), t: $('.tip', e), b: $('.di-b', e), c: 0 }));
    n.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || mobile() || calm()) return; this.tx = e.clientX - this.left; this.heat(this.items.find(i => i.i && Math.abs(i.c - this.tx) <= (this.B + 6) / 2)); if (!this.want) { this.want = 1; if (this.amp < .02) this.px = this.tx; } this.kick(); }, { passive: true });
    n.addEventListener('pointerleave', () => { this.want = 0; this.heat(null); this.kick(); });
    n.addEventListener('click', e => { const b = e.detail && this.hot?.e || e.target.closest('.di'); if (b) this.hit(b.dataset.app); });
    n.addEventListener('contextmenu', e => { const b = e.target.closest('.di'); e.preventDefault(); if (!b || !APPS[b.dataset.app]) return; const id = b.dataset.app, f = family(id), r = b.getBoundingClientRect(); openMenu([...f.map(w => ({ label: w.title, check: w === top(), act: () => w.min ? restore(w) : focus(w) })), { sep: 1 }, f.length ? { label: 'Quit', act: () => f.forEach(close) } : { label: 'Open', act: () => this.hit(id) }], r.left, r.top - 8); });
    this.measure(); this.paint();
  },
  measure() {
    const n = this.items.length - 1, B = Math.max(34, Math.min(54, Math.floor((vw - 60) / (n + .6) - 6))), gap = 6, pad = 8; this.B = B; this.h = B + 24;
    this.n.style.setProperty('--b', B + 'px'); let x = pad;
    this.items.forEach(it => { const w = it.i ? B + gap : 17; it.c = x + w / 2; x += w; }); this.w = x + pad; this.n.style.width = this.w + 'px'; this.left = (vw - this.w) / 2;
  },
  kick() { if (!this.raf) { this.t = performance.now(); this.raf = requestAnimationFrame(t => this.tick(t)); } },
  tick(t) {
    const dt = Math.min(48, Math.max(1, t - this.t)); this.t = t;
    this.amp += (this.want - this.amp) * (1 - Math.exp(-dt / (this.want ? 70 : 85))); this.px += (this.tx - this.px) * (1 - Math.exp(-dt / 28));
    const done = Math.abs(this.want - this.amp) < .002 && Math.abs(this.tx - this.px) < .1; if (done) { this.amp = this.want; this.px = this.tx; }
    this.paint(); this.raf = done ? 0 : requestAnimationFrame(q => this.tick(q));
  },
  paint() {
    const R = this.B * 2.800, A = .62 * this.amp, M = 2 * R * A / Math.PI, d = u => u <= -R ? -M : u >= R ? M : M * Math.sin(Math.PI * u / 2 / R), s = u => Math.abs(u) >= R ? 0 : A * Math.cos(Math.PI * u / 2 / R), q = v => Math.round(v * 100) / 100;
    for (const it of this.items) { const u = it.c - this.px, k = s(u); it.e.style.transform = `translate3d(${this.amp ? q(d(u)) : 0}px,0,0)`; if (it.i) { it.i.style.transform = `scale(${(.5 * (1 + k)).toFixed(4)})`; it.t.style.transform = `translate3d(-50%,${-q(this.B * k)}px,0)`; } }
    const l = d(-this.px), r = this.w + d(this.w - this.px); this.bg.style.transform = this.amp ? `translate3d(${q(l)}px,0,0) scale(${((r - l) / this.w).toFixed(4)},1)` : 'none';
  },
  // magnifying never moves the point under the cursor, so the resting layout says which icon is meant
  heat(it) { if (it === this.hot) return; this.hot?.e.classList.remove('hot'); this.hot = it || null; this.hot?.e.classList.add('hot'); },
  item(id) { return this.items.find(i => i.e.dataset.app === id); },
  rect(id) { return this.item(id).b.getBoundingClientRect(); },
  bounce(id) { const it = this.item(id); if (it) anim(it.b, [{ transform: 'none', easing: 'cubic-bezier(.2,.7,.4,1)' }, { transform: 'translate3d(0,-26px,0)', offset: .28, easing: 'cubic-bezier(.6,0,.8,.4)' }, { transform: 'none', offset: .56, easing: 'cubic-bezier(.2,.7,.4,1)' }, { transform: 'translate3d(0,-9px,0)', offset: .76, easing: 'cubic-bezier(.6,0,.8,.4)' }, { transform: 'none' }], 760, 'linear'); },
  sync() { for (const it of this.items) if (it.i) { const on = family(it.e.dataset.app).length > 0; it.e.classList.toggle('run', on); } $$('#home [data-app]').forEach(b => b.classList.toggle('run', family(b.dataset.app).length > 0)); },
  hit(id) { if (!APPS[id]) return link(id); const f = family(id); if (!f.length) return open(id); const vis = f.filter(w => !w.min); vis.length ? focus(vis.at(-1)) : restore(f.at(-1)); }
};

/* ------------------------------------------------------------------ *
 *  DESKTOP ICONS
 * ------------------------------------------------------------------ */
function desktop() {
  const n = $('#desk');
  n.innerHTML = Object.entries(FOLDERS).map(([id, f]) => `<button class="dicon" data-folder="${id}">${folderThumb(f.glyph)}<span>${esc(f.name)}</span></button>`).join('') ;
  const run = b => b.dataset.folder ? open('finder', { folder: b.dataset.folder }) : open('photos', { i: 0 }), pick = b => $$('.dicon', n).forEach(o => o.classList.toggle('on', o === b));
  $$('.dicon', n).forEach(b => {
    b.x = b.y = 0;
    b.onclick = e => { if (b.moved) return void (b.moved = false); if (e.detail === 0 || e.pointerType === 'touch') return run(b); pick(b); };
    b.ondblclick = () => run(b);
    gesture(b, { slop: 4, start: e => { b.moved = false; if (e.pointerType === 'touch') return null; pick(b); return { x: b.x, y: b.y }; }, move: (s, dx, dy) => { b.x = s.x + dx; b.y = s.y + dy; b.style.transform = `translate3d(${b.x}px,${b.y}px,0)`; }, end: (s, dx, dy, on) => { b.moved = on; if (on) setTimeout(() => b.moved = false); } });
  });
  n.cleanup = () => $$('.dicon', n).forEach(b => { const t = b.style.transform; b.x = b.y = 0; b.style.transform = ''; if (t) anim(b, [{ transform: t }, { transform: 'none' }], 460, 'spring'); });
  $('#desktop').addEventListener('pointerdown', e => { if (!e.target.closest('.dicon')) { pick(null); document.activeElement?.blur?.(); } });
  $('#desktop').addEventListener('contextmenu', e => {
    if (mobile()) return; e.preventDefault(); const b = e.target.closest('.dicon'); cc.close(); if (b) { pick(b); return openMenu([{ label: 'Open', act: () => run(b) }], e.clientX, e.clientY); }
    openMenu([{ label: 'New Finder Window', act: () => open('finder') }, { label: 'Open Terminal', act: () => open('terminal') }, { sep: 1 }, { label: 'Clean Up', act: n.cleanup }, { label: 'Dark Mode', check: dark(), act: () => setTheme(dark() ? 'light' : 'dark') }, { sep: 1 }, { head: 'Wallpaper' }, ...WALLS.map(w => ({ label: w.name, check: w.id === wallId, act: () => setWall(w.id) }))], e.clientX, e.clientY);
  });
}

/* ------------------------------------------------------------------ *
 *  PHONE HOME SCREEN
 * ------------------------------------------------------------------ */
function homeScreen() {
  const d = model.data, name = id => APPS[id]?.name || { linkedin: 'LinkedIn', github: 'GitHub' }[id], ic = id => `<button class="app-ic" data-app="${id}">${ICONS[id]()}<span>${esc(name(id))}</span></button>`, tray = ['finder', 'safari', 'mail', 'photos'];
  $('#home').innerHTML = `<div class="h-main"><button class="widget" data-app="about"><span><b>${esc(d.name)}</b>${d.facts.map(f => `<i>${esc(f)}</i>`).join('')}</span></button><div class="h-grid">${[...DOCK, 'linkedin', 'github'].filter(i => !tray.includes(i)).map(ic).join('')}</div></div><button class="h-search">${sym('search')}Search</button><div class="h-dock glass">${tray.map(ic).join('')}</div>`;
  $('#home').addEventListener('click', e => { const b = e.target.closest('[data-app]'); if (b) { const id = b.dataset.app; if (!APPS[id]) return link(id); const r = b.classList.contains('widget') ? b.getBoundingClientRect() : null; open(id, {}, r && { x: r.left, y: r.top, w: r.width, h: r.height }); } else if (e.target.closest('.h-search')) spot.open(); });
  $('#mhome').onclick = goHome;
  let y = null; $('#mhome').addEventListener('touchstart', e => y = e.touches[0].clientY, { passive: true }); $('#mhome').addEventListener('touchmove', e => { if (y !== null && y - e.touches[0].clientY > 24) { y = null; goHome(); } }, { passive: true });
}
function goHome() { const t = top(); if (!t) return; order.filter(w => w !== t).forEach(w => { wins.delete(w.key); w.onClose?.(); w.el.remove(); }); order = [t]; close(t); }

/* ---------- clock ---------- */
function clock() {
  const d = new Date(), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  $('#clock').textContent = `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')}  ${t}`; $('#clock').dateTime = d.toISOString(); $('#mclock').textContent = t.replace(/\s?[AP]M/i, '');
  setTimeout(clock, 60050 - d % 60000);
}

/* ---------- links: #photos, #work, #keynote/clay ... ---------- */
function route(h) {
  h = decodeURIComponent(h || '').replace(/^#\/?/, '').toLowerCase(); if (!h) return false;
  const [a, ...rest] = h.split('/'), b = rest.join('/').trim(), has = (l, id) => l.some(x => x.id === id);
  if (a === 'work' && has(model.work, b)) return !!open('doc', { id: b });
  if (a === 'projects' && has(model.projects, b)) return !!open('safari', { id: b });
  if (a === 'case-studies' && has(model.decks, b)) return !!open('keynote', { id: b });
  if (FOLDERS[a]) return !!open('finder', { folder: a });
  const id = { contact: 'mail', email: 'mail', home: '', 'off-the-clock': 'sports', map: 'maps', seahawks: 'sports', mariners: 'sports', chpr: 'notes' }[a] ?? a;
  if (!id || !APPS[id] || id === 'doc') return false;
  if (id === 'photos') return !!open('photos', +b > 0 ? { i: +b - 1 } : {});
  const arg = a === 'seahawks' || a === 'mariners' || a === 'chpr' ? a : b;
  return !!open(id, arg ? { id: arg } : {});
}
addEventListener('hashchange', () => { if (top()?.hash !== location.hash.slice(1)) route(location.hash); });

/* ------------------------------------------------------------------ *
 *  KEYBOARD
 * ------------------------------------------------------------------ */
addEventListener('keydown', e => {
  if (boot.on) { if (!['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) { e.preventDefault(); boot.skip(); } return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return spot.open(); }
  if (menu) {
    if (e.key === 'Escape') { const s = menu.src; closeMenus(); s?.focus(); } else if (e.key === 'ArrowDown') moveMenu(1); else if (e.key === 'ArrowUp') moveMenu(-1);
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && menu.src) { const b = $$('#menubar [data-menu]'), i = b.indexOf(menu.src); bar.open(b[(i + (e.key === 'ArrowRight' ? 1 : -1) + b.length) % b.length]); moveMenu(1); }
    else return; return e.preventDefault();
  }
  if (e.key === 'Escape') { if (spot.node) return spot.close(); if (cc.on) return cc.close(); }
  if (spot.node || cc.on) return;
  const t = top();
  if (e.altKey && !e.metaKey && !e.ctrlKey && t && !mobile()) { const f = { KeyW: close, KeyM: minimize, KeyZ: zoom }[e.code]; if (f) { e.preventDefault(); return f(t); } }
  if (t && !e.metaKey && !e.ctrlKey && !e.altKey && (t.el.contains(document.activeElement) || document.activeElement === body)) t.onKey?.(e);
});

/* ---------- resizing the browser ---------- */
let rz = 0, wasPhone = mobile();
addEventListener('resize', () => { if (!rz) rz = requestAnimationFrame(() => {
  rz = 0; vw = innerWidth; vh = innerHeight; if (dock.n) { dock.measure(); dock.amp = dock.want = 0; dock.paint(); }
  if (wasPhone !== mobile()) { wasPhone = mobile(); const h = top()?.hash; [...order].forEach(w => { wins.delete(w.key); w.onClose?.(); w.el.remove(); }); order = []; focusTop(); dock.sync(); closeMenus(); cc.close(); spot.close(); if (h) route(h); return; }
  if (!mobile()) order.forEach(w => { if (w.max) { const A = area(); if (w.w > A.w / 2 + 20) Object.assign(w, { x: 6, y: A.y + 6, w: A.w - 12, h: A.h - 6 }); } w.x = Math.max(80 - w.w, Math.min(vw - 80, w.x)); w.y = Math.max(MENU_H, Math.min(vh - 60, w.y)); place(w); });
}); });

/* ------------------------------------------------------------------ *
 *  SIGNATURE + BOOT
 *  Drop a signature.svg next to index.html to replace the drawn one.
 * ------------------------------------------------------------------ */
const SIG = { box: '-22 -136 930 214', d: ['M0.0 0 C14.0 -20 30.8 -44 38.2 -56 C37.0 -40 48.6 -28 44.6 -13 C40.6 2 19.8 6 12.0 -5 C19.4 3 42.8 6 62.4 -12 C76.8 -34 100.8 -54 116.8 -44 C105.6 -58 77.2 -46 70.8 -19 C65.2 4 90.8 6 119.2 -46 C109.8 -24 100.8 1 114.8 1 C123.8 1 131.2 -6 138.4 -12 C152.8 -34 176.8 -54 192.8 -44 C181.6 -58 153.2 -46 146.8 -19 C141.2 4 166.8 6 195.2 -46 C185.8 -24 176.8 1 190.8 1 C199.8 1 207.2 -6 214.4 -12 C236.8 -34 273.6 -88 272.8 -114 C270.0 -130 245.6 -98 234.6 -58 C228.2 -36 223.2 -16 216.8 1 C228.2 -26 250.8 -54 262.6 -48 C274.4 -42 249.6 -8 258.0 0 C264.2 4 274.8 -4 284.4 -12 C294.8 -24 304.6 -38 310.0 -50 C303.0 -30 290.2 -1 302.8 1 C311.6 2 321.2 -6 327.4 -12 C349.8 -34 384.6 -88 383.8 -114 C381.0 -130 358.6 -98 346.8 -54 C337.6 -18 334.6 2 347.8 1 C359.0 0 368.6 -8 378.2 -16', 'M317.6 -78l3 -3', 'M409.4 -2 C433.8 -34 470.6 -88 469.8 -114 C467.0 -130 442.6 -98 431.6 -58 C425.2 -36 420.2 -16 413.8 1 C424.4 -22 450.2 -56 463.6 -48 C473.0 -40 449.8 -24 430.8 -24 C448.2 -26 443.4 -2 456.8 1 C466.6 2 476.2 -6 483.4 -12 C497.8 -34 521.8 -54 537.8 -44 C526.6 -58 498.2 -46 491.8 -19 C486.2 4 511.8 6 540.2 -46 C530.8 -24 521.8 1 535.8 1 C544.8 1 552.2 -6 559.4 -12 C569.8 -24 580.0 -40 586.4 -52 C576.0 -20 561.6 22 549.4 58 C559.4 28 574.2 -16 585.8 -34 C600.2 -56 625.4 -52 617.2 -26 C609.0 0 583.4 8 576.2 -6 C583.4 8 612.2 4 629.4 -12 C641.8 -34 661.4 -52 674.6 -48 C655.4 -52 636.6 -28 638.0 -10 C640.4 8 668.6 2 677.8 -24 C683.8 -44 673.4 -52 666.8 -44 C661.4 -32 685.0 -30 701.0 -40 C713.8 -44 727.4 -52 740.6 -48 C721.4 -52 702.6 -28 704.0 -10 C706.4 8 734.6 2 743.8 -24 C749.8 -44 739.4 -52 732.8 -44 C727.4 -32 751.0 -30 767.0 -40 C773.8 -44 783.8 -54 789.0 -60 C788.6 -48 800.2 -46 810.6 -48 C803.0 -30 789.0 0 804.8 1 C824.4 3 855.0 -20 885.8 -44'] };
async function signature() {
  let svg = null;
  try { const c = new AbortController(), t = setTimeout(() => c.abort(), 1200), r = await fetch('./signature.svg', { signal: c.signal }); clearTimeout(t); if (r.ok) { const x = new DOMParser().parseFromString(await r.text(), 'image/svg+xml').documentElement; if (x.nodeName === 'svg' && x.querySelector('path')) { $$('script,foreignObject,style,image', x).forEach(n => n.remove()); $$('*', x).forEach(n => [...n.attributes].forEach(a => /^on|href$/i.test(a.name) && n.removeAttribute(a.name))); if (!x.getAttribute('viewBox')) x.setAttribute('viewBox', `0 0 ${parseFloat(x.getAttribute('width')) || 600} ${parseFloat(x.getAttribute('height')) || 200}`); x.removeAttribute('width'); x.removeAttribute('height'); svg = document.importNode(x, true); svg.classList.add('filled'); svg.style.setProperty('--pen', (svg.viewBox.baseVal.width || 600) / 480); } } } catch { }
  svg ||= el(`<svg viewBox="${SIG.box}" class="pen">${SIG.d.map(d => `<path d="${d}"/>`).join('')}</svg>`);
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', model.data.name); $('#sig-art').replaceChildren(svg); return svg;
}
const boot = {
  on: true, runs: [], skipped: false,
  skip() { this.skipped = true; this.runs.forEach(a => { try { a.finish(); } catch { } }); this.wake?.(); },
  async play(svg) {
    const paths = $$('path', svg), len = paths.map(p => p.getTotalLength()), sum = len.reduce((a, b) => a + b, 0) || 1, total = 2300; let t = 250;
    this.runs = paths.flatMap((p, i) => { const ms = Math.max(90, total * len[i] / sum), L = len[i] + 2, a = [p.animate([{ strokeDasharray: `${L} ${L}`, strokeDashoffset: L, strokeOpacity: 0 }, { strokeDasharray: `${L} ${L}`, strokeDashoffset: L * .999, strokeOpacity: 1, offset: .001 }, { strokeDasharray: `${L} ${L}`, strokeDashoffset: 0, strokeOpacity: 1 }], { duration: ms, delay: t, fill: 'backwards', easing: paths.length > 6 ? 'linear' : 'cubic-bezier(.42,.05,.45,1)' })]; if (svg.classList.contains('filled')) a.push(p.animate([{ fillOpacity: 0 }, { fillOpacity: 1 }], { duration: 500, delay: t + ms, fill: 'backwards', easing: 'ease' })); t += ms; return a; });
    if (this.skipped) return this.skip();
    await Promise.race([Promise.all(this.runs.map(a => a.finished.catch(() => { }))), new Promise(r => this.wake = r), wait(t + 1500)]);
    if (!this.skipped) await Promise.race([wait(260), new Promise(r => this.wake = r)]);
  }
};
const skipClick = e => { e.stopPropagation(); e.preventDefault(); boot.skip(); };

/* ---------- start ---------- */
const os = { open, link, route, anim, pref, mobile, calm, dark, setTheme, apps: () => Object.values(APPS).filter(a => !a.parent), get model() { return model; } };
async function start() {
  root.classList.toggle('calm', calm()); if (pref('glass')) root.style.setProperty('--tint', pref('glass') / 100);
  setTheme(pref('theme') || (darkMQ.matches ? 'dark' : 'light'), false); setWall(pref('wall') || 'dark', false);
  darkMQ.addEventListener('change', () => { if (!pref('theme')) setTheme(darkMQ.matches ? 'dark' : 'light', false); });
  calmMQ.addEventListener('change', () => root.classList.toggle('calm', calm()));
  try { const r = await fetch('./content.json', { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); model = buildModel(await r.json()); }
  catch (e) { console.error(e); boot.on = false; body.classList.remove('boot'); $('#sig').innerHTML = '<p class="fail">content.json could not be loaded. Check that it sits next to index.html and that the page is served over http.</p>'; return; }
  document.title = model.data.name; $('meta[name=description]').content = model.data.tagline;
  $$('[data-sym]').forEach(n => n.innerHTML = sym(n.dataset.sym));
  $('#mb-search').onclick = () => spot.open(); $$('[data-cc]').forEach(b => b.onclick = () => cc.open());
  dock.build(); desktop(); homeScreen(); bar.sync(); clock();
  const first = !session('boot') && !calm(); if (first) addEventListener('pointerdown', skipClick, true);
  const svg = await signature();
  if (first) { $('#sig').classList.add('ink'); await boot.play(svg); } else body.classList.add('instant');
  if (first) await $('#sig').animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-50%) scale(1.04)' }], { duration: boot.skipped ? 160 : 420, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => { });
  $('#sig').classList.remove('ink'); session('boot', '1'); boot.on = false; removeEventListener('pointerdown', skipClick, true);
  body.classList.remove('boot'); route(location.hash);
  setTimeout(() => body.classList.remove('instant'), 100);
}
start();
