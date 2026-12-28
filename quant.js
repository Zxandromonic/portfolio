// quantbot in the browser: one made-up stock at a time, or 500 of them.
import { STRATS, WARM, run, market } from './quantcore.js';

const $ = id => document.getElementById(id), NAME = { sma: 'Moving averages', momentum: 'Momentum', meanrev: 'Buy the dip' };
const RULE = { sma: 'In the market while the 50-day average is above the 200-day average.', momentum: 'In the market while the price is higher than it was six months ago.', meanrev: 'Buys when the price drops well below its 20-day average, sells when it gets back.' };
const svg = $('q-chart'), tip = $('q-tip'), NS = 'http://www.w3.org/2000/svg', pct = v => (v < 0 ? '−' : '+') + Math.abs(v * 100).toFixed(0) + '%';
let seed = 7, strat = 'momentum', trend = false, shown = null;
// Phones get a narrower drawing with the names on top, so the text stays readable.
const narrow = matchMedia('(max-width: 820px)'); let W, H, L, R, T, B;
const size = () => { [W, H, L, R, T, B] = narrow.matches ? [390, 330, 48, 4, 52, 30] : [900, 380, 54, 148, 16, 34]; svg.setAttribute('viewBox', `0 0 ${W} ${H}`); };
const el = (n, a, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; return e; };

function chart() {
  size();
  const p = market(seed, trend), s = run(p, strat), h = run(p, 'buyhold'), n = s.eq.length;
  let lo = Math.min(...s.eq, ...h.eq), hi = Math.max(...s.eq, ...h.eq); const pad = (hi - lo) * .06; lo -= pad; hi += pad;
  const x = i => L + (W - L - R) * i / (n - 1), y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo)); svg.replaceChildren();
  for (let i = 0, from = -1; i <= n; i++) { const out = i < n && !s.pos[i]; if (out && from < 0) from = i; if (!out && from >= 0) { svg.append(el('rect', { x: x(from), y: T, width: Math.max(1, x(Math.min(i, n - 1)) - x(from)), height: H - T - B, fill: '#eceef0' })); from = -1; } }
  const step = [.1, .2, .25, .5, 1, 2, 5, 10].find(q => (hi - lo) / q <= 5) || 20;
  for (let v = Math.ceil(lo / step) * step; v < hi; v += step) { svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: Math.abs(v - 1) < 1e-6 ? '#8b8f97' : '#d9dbdf' }), el('text', { x: L - 8, y: y(v) + 5, 'text-anchor': 'end' }, '$' + v.toFixed(step < 1 ? 2 : 0))); }
  for (let q = 0; q <= 5; q++) svg.append(el('text', { x: x((n - 1) * q / 5), y: H - 10, 'text-anchor': q ? q === 5 ? 'end' : 'middle' : 'start' }, q ? (narrow.matches ? q + ' yr' : 'Year ' + q) : 'Start'));
  const line = (e, c, w) => svg.append(el('path', { d: 'M' + e.map((v, i) => x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('L'), fill: 'none', stroke: c, 'stroke-width': w, 'stroke-linejoin': 'round' }));
  line(h.eq, '#5b5f67', 2); line(s.eq, '#e8421a', 2.5);
  if (narrow.matches) [[NAME[strat], s, '#e8421a'], ['Buy and hold', h, '#5b5f67']].forEach(([t, v, c], i) => svg.append(el('circle', { cx: 6 + i * 200, cy: 9, r: 5, fill: c }), el('text', { x: 18 + i * 200, y: 14, class: 'k' }, t), el('text', { x: 18 + i * 200, y: 33 }, pct(v.total))));
  let ys = y(s.eq[n - 1]), yh = y(h.eq[n - 1]); if (Math.abs(ys - yh) < 40) { const m = (ys + yh) / 2, up = ys <= yh ? -1 : 1; ys = m + 20 * up; yh = m - 20 * up; } const fit = v => Math.min(H - B - 22, Math.max(T + 12, v)); ys = fit(ys); yh = fit(yh); if (Math.abs(ys - yh) < 38) { if (ys < yh) yh = ys + 40; else ys = yh + 40; }
  if (!narrow.matches) for (const [t, v, q, c] of [[NAME[strat], s, ys, '#e8421a'], ['Buy and hold', h, yh, '#5b5f67']]) svg.append(el('circle', { cx: W - R + 12, cy: q - 5, r: 5, fill: c }), el('text', { x: W - R + 23, y: q, class: 'k' }, t), el('text', { x: W - R + 23, y: q + 18 }, pct(v.total)));
  const cross = el('g', { visibility: 'hidden' }), bar = el('line', { y1: T, y2: H - B, stroke: '#17181b' }), d1 = el('circle', { r: 5, fill: '#e8421a', stroke: '#fff', 'stroke-width': 2 }), d2 = el('circle', { r: 5, fill: '#5b5f67', stroke: '#fff', 'stroke-width': 2 }); cross.append(bar, d2, d1); svg.append(cross);
  shown = { at(px) { const i = Math.round(Math.min(1, Math.max(0, (px - L) / (W - L - R))) * (n - 1)); bar.setAttribute('x1', x(i)); bar.setAttribute('x2', x(i)); d1.setAttribute('cx', x(i)); d2.setAttribute('cx', x(i)); d1.setAttribute('cy', y(s.eq[i])); d2.setAttribute('cy', y(h.eq[i])); cross.setAttribute('visibility', 'visible'); return { i, x: x(i), s: s.eq[i], h: h.eq[i], on: s.pos[i] }; }, off() { cross.setAttribute('visibility', 'hidden'); } };
  svg.setAttribute('aria-label', `$1 put into ${NAME[strat].toLowerCase()} ends ${pct(s.total)}. Buying and holding ends ${pct(h.total)}.`);
  const row = (n, r) => `<tr><th scope="row">${n}</th><td>${pct(r.total)}</td><td>${pct(r.maxdd)}</td><td>${r.trades}</td><td>${Math.round(r.inMarket * 100)}%</td></tr>`;
  $('q-rows').innerHTML = row(NAME[strat], s) + row('Buy and hold', h); $('q-rule').textContent = RULE[strat];
}

// 500 fresh markets. How often does the strategy end up ahead?
function many() {
  const N = 500, bins = new Array(24).fill(0), edge = v => Math.min(23, Math.max(0, Math.floor((v + 3) / .25))); let win = 0;
  for (let i = 0; i < N; i++) { const p = market(1000 + i, trend), d = run(p, strat).total - run(p, 'buyhold').total; if (d > 0) win++; bins[edge(d)]++; }
  const g = $('q-many'), w = narrow.matches ? 390 : 900, h = 190, top = Math.max(...bins), bw = w / 24, small = narrow.matches; g.setAttribute('viewBox', `0 0 ${w} ${h}`); g.replaceChildren();
  bins.forEach((c, i) => { if (!c) return; const hh = Math.max(2, c / top * (h - 44)); const r = el('rect', { x: i * bw + 1, y: h - 30 - hh, width: bw - 2, height: hh, rx: 2, fill: i >= 12 ? '#e8421a' : '#a3a7ae' }); r.append(el('title', {}, `${c} markets`)); g.append(r); });
  g.append(el('line', { x1: w / 2, x2: w / 2, y1: 0, y2: h - 26, stroke: '#17181b' }), el('text', { x: w / 2 - 10, y: 14, 'text-anchor': 'end' }, small ? 'Did worse' : 'Did worse than holding'), el('text', { x: w / 2 + 10, y: 14 }, 'Did better'), el('text', { x: 0, y: h - 8 }, small ? '300 points worse' : '300 points worse or more'), el('text', { x: w, y: h - 8, 'text-anchor': 'end' }, small ? '300 points better' : '300 points better or more'));
  $('q-win').textContent = `${NAME[strat]} beat buying and holding in ${win} of 500 markets.`;
  $('q-why').textContent = trend ? (win > 250 ? 'These markets have a real pattern hidden in them, and this strategy finds it. That shows the test can spot an edge when there is one.' : 'These markets have a real pattern hidden in them, but this strategy bets the wrong way on it.') : 'These markets are random, so there is nothing to find. The strategy usually falls behind because it sits in cash while the market drifts up.';
}
const all = () => { chart(); many(); };
for (const b of document.querySelectorAll('#q-strat button')) b.addEventListener('click', () => { strat = b.dataset.s; document.querySelectorAll('#q-strat button').forEach(o => o.setAttribute('aria-pressed', o === b)); all(); });
for (const b of document.querySelectorAll('#q-market button')) b.addEventListener('click', () => { trend = b.dataset.m === 'trend'; document.querySelectorAll('#q-market button').forEach(o => o.setAttribute('aria-pressed', o === b)); all(); });
$('q-new').addEventListener('click', () => { seed = Math.floor(Math.random() * 1e6) + 5000; chart(); });
svg.addEventListener('pointermove', e => {
  const b = svg.getBoundingClientRect(), k = shown.at((e.clientX - b.left) / b.width * W);
  tip.hidden = false; tip.innerHTML = `<b>Day ${k.i}</b><br>${NAME[strat]} $${k.s.toFixed(2)}<br>Buy and hold $${k.h.toFixed(2)}<br>${k.on ? 'In the market' : 'In cash'}`; const left = k.x / W * b.width; tip.style.left = (left > b.width * .6 ? left - tip.offsetWidth - 14 : left + 14) + 'px';
});
svg.addEventListener('pointerleave', () => { tip.hidden = true; shown.off(); });
narrow.addEventListener('change', () => { if (shown) all(); });
let done = false; new IntersectionObserver(es => { if (!done && es.some(e => e.isIntersecting)) { done = true; all(); } }, { rootMargin: '300px' }).observe(svg);
