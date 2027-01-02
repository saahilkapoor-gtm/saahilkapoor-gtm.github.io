const STEP = 4500;
const DATA = new WeakMap();
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';

// Strings become text nodes, so content is never parsed as HTML.
function h(tag, cls, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids.flat()) if (k != null && k !== false && k !== '') e.append(k);
  return e;
}

/* Color helpers */
function lum(hex) {
  let s = String(hex || '').replace('#', '');
  if (s.length === 3) s = [...s].map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => {
    const v = parseInt(s.slice(i, i + 2), 16) / 255 || 0;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const isDark = c => lum(c) < 0.3;

/* Shared parts */
function fit(el, text, sizes, cuts) {
  const n = String(text || '').length;
  el.style.setProperty('--fs', n < cuts[0] ? sizes[0] : n < cuts[1] ? sizes[1] : sizes[2]);
  return el;
}
const title = t => fit(h('h2', 's-title', t), t, [4.4, 3.6, 3], [34, 64]);
const point = (p, cls = '') => h('div', 's-point ' + cls, h('h3', '', p.h), h('p', '', p.p));
const points = list => (list || []).map(p => point(p));
const note = t => t && h('p', 's-note', t);

function cols(n, kids) {
  const e = h('div', 's-cols', kids);
  e.style.setProperty('--n', Math.max(1, n > 4 ? 3 : n));
  return e;
}

function logo(co, cover) {
  const img = h('img');
  img.src = co.logo;
  img.alt = co.name;
  img.onerror = () => img.replaceWith(h('strong', '', co.name));
  const box = h('div', 's-logo', img);
  // Keep the mark on a background it is known to work on.
  const chip = co.logoOnCover === 'chip';
  let tile = '';
  if (chip) tile = cover || isDark(co.paper) ? '#ffffff' : '';
  else if (!cover && isDark(co.bg) !== isDark(co.paper)) tile = co.bg;
  if (tile) {
    box.classList.add('s-tile');
    box.style.background = tile;
  }
  return box;
}

/* Explainer visuals */
function A(el, ms, kind = 's-an') {
  el.classList.add(kind);
  el.style.animationDelay = ms + 150 + 'ms';
  return el;
}
function typed(text, start, total, live, byWord) {
  const s = String(text ?? '');
  if (!live) return [s];
  const bits = byWord ? s.match(/\S+\s*/g) || [] : [...s];
  const gap = Math.min(byWord ? 70 : 28, total / (bits.length || 1));
  return bits.map((b, i) => A(h('span', '', b), start + i * gap, 's-pop'));
}

const VISUALS = {
  chat: (v, co, live) => [
    A(h('div', 's-msg', h('span', 's-who', v.from),
      h('p', 's-bub', typed(v.text, 300, 1000, live))), 0),
    h('div', 's-msg s-reply', A(h('span', 's-who', co.name), 1350),
      h('div', 's-wrap', h('div', 's-dots', h('i'), h('i'), h('i')),
        A(h('p', 's-bub', typed(v.reply, 2200, 1000, live, true)), 2050))),
  ],
  flow: v => (v.nodes || []).flatMap((name, i) => {
    const all = !(v.active >= 0);
    const node = A(h('div', 's-node', h('span', '', name)), i * 380);
    if (all || v.active === i) {
      const lit = h('span', 's-lit', name);
      lit.setAttribute('aria-hidden', 'true');
      node.append(A(lit, all ? i * 380 + 420 : v.nodes.length * 380 + 250, 's-pop'));
    }
    return i ? [A(h('div', 's-link'), i * 380 - 130, 's-draw'), node] : [node];
  }),
  list: v => [A(h('div', 's-card', h('h3', '', v.title),
    (v.rows || []).map((r, i) => A(h('div', 's-row', h('span', '', r.t),
      A(h('span', 's-stat s-' + (r.tone || 'ok'), h('i'), r.s), 700 + i * 380, 's-pop')),
    300 + i * 380))), 0)],
  terminal: v => [A(h('div', 's-term',
    (v.lines || []).map((l, i) => A(h('div', 's-line', l), 350 + i * 480))), 0)],
  stat: v => [
    A(fit(h('div', 's-big', v.value), v.value, [13, 9, 6], [6, 11]), 0, 's-grow'),
    A(h('p', 's-biglabel', v.label), 450),
  ],
};
function build(v = {}, co, live) {
  const make = VISUALS[v.kind];
  return h('div', `s-vis s-v-${v.kind}${live ? ' s-go' : ''}`, make ? make(v, co, live) : []);
}

function explainer(co, slide, root) {
  const steps = slide.steps || [];
  const stage = h('div', 's-stage', steps[0] && build(steps[0].visual, co, false));
  const cap = h('p', 's-cap', h('span', '', steps[0]?.caption));
  const bar = h('div', 's-bar');
  const play = h('button', 's-play');
  play.innerHTML = PLAY;
  play.setAttribute('aria-label', 'Play');
  const tabs = steps.map((s, i) => {
    const b = h('button', 's-tab', s.label);
    if (!i) b.setAttribute('aria-current', 'step');
    return b;
  });
  for (const b of [play, ...tabs]) { b.type = 'button'; b.tabIndex = -1; }
  bar.style.transform = `scaleX(${1 / (steps.length || 1)})`;
  const row = h('div', 's-tabs', tabs);
  row.style.setProperty('--n', steps.length || 1);
  const ex = h('div', 's-ex', stage, cap,
    h('div', 's-ctl', play, h('div', 's-rail', h('div', 's-track', bar), row)));
  DATA.set(root, { co, steps, ex, stage, cap, bar, play, tabs });
  return ex;
}

/* Slides: each returns the body's children */
const SLIDES = {
  cover: (co, s) => [
    fit(h('h2', 's-hook', s.hook), s.hook, [6.6, 5.4, 4.3], [38, 75]),
    h('p', 's-sub', s.sub),
  ],
  problem: (co, s) => [h('div', 's-split',
    h('div', '', title(s.title), h('p', 's-lead', s.lead)),
    h('div', 's-stack', points(s.points)))],
  what: (co, s) => [title(s.title), h('p', 's-panel s-one', s.oneLiner),
    cols((s.points || []).length, points(s.points)),
    s.who && h('p', 's-buyer', h('strong', '', 'Who buys it'), h('span', '', s.who))],
  explainer: (co, s, root) => [title(s.title), explainer(co, s, root)],
  numbers: (co, s) => {
    const st = s.stats || [];
    const max = Math.max(3, ...st.map(x => String(x.v).length));
    const c = cols(st.length, st.map(x =>
      h('div', 's-num', h('div', 's-v', x.v), h('p', '', x.l))));
    c.style.setProperty('--vs', Math.min(9, (84 / (st.length || 1) - 4) / (max * 0.72)).toFixed(2));
    return [title(s.title), c, note(s.note)];
  },
  customers: (co, s) => {
    const names = h('div', 's-names', (s.names || []).map(n => h('span', '', n)));
    return [title(s.title), s.story
      ? h('div', 's-split', names, point(s.story, 's-panel')) : names];
  },
  money: (co, s) => [title(s.title), cols((s.rounds || []).length, (s.rounds || []).map(r =>
    h('div', 's-num', h('div', 's-v s-amt', r.amt), h('h3', '', r.name),
      h('p', 's-date', r.date), h('p', '', r.who)))), note(s.note)],
  people: (co, s) => [title(s.title), cols((s.people || []).length, (s.people || []).map(p =>
    h('div', 's-person', h('h3', '', p.name), h('p', 's-role', p.role), h('p', '', p.p))))],
  sell: (co, s) => [title(s.title), s.quote
    ? h('div', 's-split s-even', h('div', 's-stack', points(s.points)),
      h('blockquote', 's-panel', h('p', '', `\u201C${s.quote.q}\u201D`), h('cite', '', s.quote.by)))
    : cols((s.points || []).length, points(s.points))],
  take: (co, s) => [h('div', 's-split', title(s.title),
    h('div', 's-paras', (s.paras || []).map(p => h('p', '', p))))],
};

export function renderSlide(co, slide) {
  const cover = slide.type === 'cover';
  const root = h('div', `slide story s-t-${slide.type}${co.dark ? ' s-dark' : ''}`);
  const ground = cover ? co.bg : co.paper, fore = cover ? co.ink : co.text;
  const vars = {
    brand: co.brand, bg: co.bg, ink: co.ink, paper: co.paper, text: co.text,
    ground, fore,
    accent: ratio(co.brand, co.paper) >= 3 ? co.brand : co.text,
    'on-brand': ratio(co.brand, '#ffffff') >= 3 ? '#ffffff' : '#111111',
    band: ratio(co.brand, ground) < 1.2 ? fore : co.brand,
  };
  for (const k in vars) root.style.setProperty('--' + k, vars[k]);

  const inner = h('div', 's-in', logo(co, cover),
    h('div', 's-body', SLIDES[slide.type]?.(co, slide, root) || []),
    cover && note(slide.note));
  if (slide.src && /^https?:\/\//i.test(slide.src.url)) {
    const a = h('a', 's-src', slide.src.label || 'Source');
    a.href = slide.src.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.addEventListener('click', e => e.stopPropagation());
    inner.append(a);
  }
  root.append(h('div', 's-box', inner, h('div', 's-band')));
  return root;
}

export function mountExplainer(el) {
  const root = el?.matches?.('.story') ? el : el?.querySelector?.('.story');
  const d = root && DATA.get(root);
  if (!d || !d.steps.length) return () => {};
  const { co, steps, ex, stage, cap, bar, play, tabs } = d;
  const n = steps.length;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ac = new AbortController();
  const timers = new Set();
  let i = 0, t = 0, last = 0, raf = 0, playing = false;

  const paint = () => {
    bar.style.transform = `scaleX(${(i + (calm ? 1 : Math.min(1, t / STEP))) / n})`;
  };
  function show(k, first) {
    i = (k + n) % n;
    const next = build(steps[i].visual, co, !calm);
    if (first || calm) stage.replaceChildren(next);
    else {
      const old = [...stage.children];
      old.forEach(o => o.classList.add('s-out'));
      const id = setTimeout(() => {
        timers.delete(id);
        old.forEach(o => o.remove());
      }, 320);
      timers.add(id);
      stage.append(next);
    }
    cap.replaceChildren(h('span', calm ? '' : 's-capin', steps[i].caption));
    tabs.forEach((b, j) => j === i
      ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'));
  }
  function tick(now) {
    if (last) t += Math.min(now - last, 100);
    last = now;
    if (t >= STEP) { t = 0; show(i + 1); }
    paint();
    raf = requestAnimationFrame(tick);
  }
  function setPlay(on) {
    playing = on;
    cancelAnimationFrame(raf);
    play.innerHTML = on ? PAUSE : PLAY;
    play.setAttribute('aria-label', on ? 'Pause' : 'Play');
    cap.setAttribute('aria-live', on ? 'off' : 'polite');
    if (!on) return;
    if (t >= STEP) t = 0;
    last = 0;
    raf = requestAnimationFrame(tick);
  }
  function go(k) {
    t = playing ? 0 : STEP;
    show(k);
    paint();
  }

  ex.addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('button');
    if (b === play) setPlay(!playing);
    else if (tabs.includes(b)) { setPlay(false); go(tabs.indexOf(b)); }
    else if (stage.contains(e.target)) {
      const r = stage.getBoundingClientRect();
      go(i + (e.clientX < r.left + r.width / 2 ? -1 : 1));
    }
  }, { signal: ac.signal });
  // Space and Enter press these buttons; do not let the host also turn the slide.
  ex.addEventListener('keydown', e => {
    if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
  }, { signal: ac.signal });

  const buttons = [play, ...tabs];
  buttons.forEach(b => { b.tabIndex = 0; });
  show(0, true);
  if (calm) t = STEP;
  paint();
  setPlay(!calm);

  return () => {
    ac.abort();
    setPlay(false);
    timers.forEach(clearTimeout);
    timers.clear();
    stage.querySelectorAll('.s-out').forEach(o => o.remove());
    buttons.forEach(b => { b.tabIndex = -1; });
  };
}
