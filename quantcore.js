// quantbot's backtester, moved from Python to JavaScript line for line. Checked against the Python version on the same prices.
export const COST = .0005, CASH = .04, WARM = 200, DAYS = 252 * 5;     // 5 bps a trade, 4% on idle cash, 200 days to warm up, 5 years

const mean = (p, n) => { const o = new Float64Array(p.length).fill(NaN); let s = 0; for (let i = 0; i < p.length; i++) { s += p[i]; if (i >= n) s -= p[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };

// Each strategy answers one question a day: in the market (1) or in cash (0)?
export const STRATS = {
  sma(p) { const f = mean(p, 50), s = mean(p, 200); return p.map((_, i) => f[i] > s[i] ? 1 : 0); },
  momentum(p) { return p.map((v, i) => i >= 126 && v / p[i - 126] - 1 > 0 ? 1 : 0); },
  meanrev(p) {
    const n = 20, m = mean(p, n); let on = 0;
    return p.map((v, i) => {
      if (i < n - 1) return 0;
      let q = 0; for (let k = i - n + 1; k <= i; k++) q += (p[k] - m[i]) ** 2;
      const z = (v - m[i]) / Math.sqrt(q / (n - 1)); if (z < -1.5) on = 1; if (z > 0) on = 0; return on;
    });
  },
  buyhold(p) { return p.map(() => 1); },
};

// Trades happen the day after the signal, so a strategy never sees the future.
export function run(p, name, start = WARM) {
  const sig = STRATS[name](p), eq = [1], pos = [], net = []; let v = 1;
  for (let i = start; i < p.length; i++) {
    const w = sig[i - 1] || 0, r = i === start ? 0 : p[i] / p[i - 1] - 1, turn = Math.abs(w - (pos.length ? pos[pos.length - 1] : 0));
    const n = w * r + (1 - w) * CASH / 252 - turn * COST; v *= 1 + n; pos.push(w); net.push(n); eq.push(v);
  }
  eq.shift(); let top = 0, dd = 0, trades = 0; const N = net.length, avg = net.reduce((a, b) => a + b, 0) / N;
  eq.forEach((e, i) => { top = Math.max(top, e); dd = Math.min(dd, e / top - 1); if (pos[i] !== (i ? pos[i - 1] : 0)) trades++; });
  const vol = Math.sqrt(net.reduce((a, b) => a + (b - avg) ** 2, 0) / (N - 1)) * Math.sqrt(252);
  return { eq, pos, total: v - 1, sharpe: vol > 0 ? (avg - CASH / 252) * 252 / vol : 0, maxdd: dd, trades, inMarket: pos.reduce((a, b) => a + b, 0) / N };
}

// A made-up stock: the same drift and daily wobble as quantbot's --synthetic flag.
// With `trend`, the drift itself wanders between good and bad stretches, which is a real pattern a strategy could find.
export function market(seed, trend = false) {
  let a = seed >>> 0; const u = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  const p = []; let x = 0, m = 0; for (let i = 0; i < 400; i++) m = m * .994 + g() * .0002;
  for (let i = 0; i < WARM + DAYS; i++) { if (trend) m = m * .994 + g() * .0002; x += .0004 + .015 * g() + (trend ? m : 0); p.push(100 * Math.exp(x)); }
  return p;
}
