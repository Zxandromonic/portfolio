// The Paigh solver demo. Saved answers show right away; Python only loads when you change something and press Solve.
const $ = id => document.getElementById(id), sheet = $('s-sheet'), state = $('s-state'), go = $('s-go');
let jobs = [], cur = null, worker = null, n = 0, tex = null;
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const math = () => tex ??= new Promise((ok, no) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/katex/katex.min.css'; const s = document.createElement('script'); s.src = 'vendor/katex/katex.min.js'; s.onload = ok; s.onerror = no; document.head.append(l, s); });

async function show(out) {
  if (out.error) {
    const m = String(out.error).replace(/^bad arguments for \w+: /, ''), dim = m.match(/Cannot convert from '([^']+)' .*? to '([^']+)'/s);
    sheet.innerHTML = `<p class="no"><b>${dim ? 'The units don\'t work.' : 'It could not solve that.'}</b> ${dim ? `It ended up with ${esc(dim[1])} where it needed ${esc(dim[2])}, so it stopped instead of giving a wrong answer. Check the units you typed.` : esc(m.split('\n')[0])}</p>`; return;
  }
  await math(); const box = document.createElement('div'), put = t => { const d = document.createElement('div'); d.className = 'line'; window.katex.render(t, d, { displayMode: true, throwOnError: false }); box.append(d); };
  for (const l of out.solution_sheet.split('\n')) {
    const m = l.match(/^\$\$(.*)\$\$$/);
    if (m) { const q = m[1].startsWith('\\left\\{') ? [m[1]] : m[1].split(' = '); put(q.length > 2 ? `\\begin{aligned} ${q[0]} &= ${q.slice(1).join(' \\\\[6pt] &= ')} \\end{aligned}` : m[1]); }
    else if (l.startsWith('**')) { const h = document.createElement('p'); h.className = 'sol'; h.textContent = l.replace(/\*\*/g, ''); const s = out.solutions[+l.match(/\d+/)[0] - 1]; if (Object.values(s.answers).some(a => a.note)) h.textContent += ': negative, so check it makes sense'; box.append(h); }
  }
  sheet.replaceChildren(box);
}
function ask(job) {
  worker ??= new Worker('solver-worker.js', { type: 'module' });
  const id = ++n; return new Promise((ok, no) => { const on = e => { if (e.data.id !== id) return; worker.removeEventListener('message', on); e.data.fail ? no(new Error(e.data.fail)) : ok(e.data.out); }; worker.addEventListener('message', on); worker.addEventListener('error', no, { once: true }); worker.postMessage({ id, job }); });
}
function pick(j) {
  cur = j; document.querySelectorAll('#s-list button').forEach(b => b.setAttribute('aria-pressed', b.dataset.i === j.id));
  $('s-title').textContent = j.title; $('s-text').textContent = j.text; $('s-eq').value = j.equations.join('\n'); $('s-eq').rows = j.equations.length; $('s-un').value = j.unknowns.join(', ');
  $('s-in').innerHTML = Object.entries(j.knowns).map(([k, v]) => `<label>${esc(k)}<input data-k="${esc(k)}" value="${esc(v)}" spellcheck="false" autocomplete="off"></label>`).join('');
  state.textContent = 'Change any number or unit, then press Solve.'; show(j.out);
}
$('s-form').addEventListener('submit', async e => {
  e.preventDefault(); if (go.disabled) return; const first = !worker, was = cur;
  const job = { title: '', equations: $('s-eq').value.split('\n').map(s => s.trim()).filter(Boolean), unknowns: $('s-un').value.split(',').map(s => s.trim()).filter(Boolean), knowns: Object.fromEntries([...document.querySelectorAll('#s-in input')].map(i => [i.dataset.k, i.value.trim()])) };
  // Say which unit each answer should come out in, so a wrong unit anywhere gets caught.
  if (cur.result_units && job.equations.join() === cur.equations.join()) job.result_units = cur.result_units;
  go.disabled = true; state.textContent = first ? 'Loading Python and my solver, about 20 MB the first time…' : 'Solving…';
  try { const t = performance.now(), out = await ask(job); if (cur === was) { await show(out); state.textContent = first ? 'Solved by my Python code, running in your browser.' : `Solved in ${Math.max(.01, (performance.now() - t) / 1000).toFixed(2)} seconds.`; } }
  catch (x) { console.warn(x); worker?.terminate(); worker = null; state.textContent = 'Python could not load here. The saved answers still work.'; }
  go.disabled = false;
});
new IntersectionObserver(async (es, o) => {
  if (!es.some(e => e.isIntersecting)) return; o.disconnect();
  jobs = await fetch('solver/problems.json').then(r => r.json());
  $('s-list').replaceChildren(...jobs.map(j => { const b = document.createElement('button'); b.type = 'button'; b.dataset.i = j.id; b.textContent = j.name; b.addEventListener('click', () => pick(j)); return b; })); pick(jobs[0]);
}, { rootMargin: '400px' }).observe($('solver'));
