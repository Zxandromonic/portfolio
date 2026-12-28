// Runs Paigh's physics solver, the same Python files as on my computer, inside the browser.
const BASE = new URL('.', self.location.href).href, PKG = ['mpmath', 'sympy', 'numpy', 'typing_extensions', 'platformdirs', 'flexcache', 'flexparser', 'pint'];
let py = null;
const boot = async () => {
  const { loadPyodide } = await import(BASE + 'vendor/python/pyodide.mjs');
  const wheels = await fetch(BASE + 'vendor/python/wheels.json').then(r => r.json());
  const files = Promise.all(PKG.map(n => fetch(BASE + 'vendor/python/' + wheels[n]).then(r => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); })));
  const p = await loadPyodide({ indexURL: BASE + 'vendor/python/' });
  for (const f of await files) p.unpackArchive(f, 'wheel');
  p.FS.mkdirTree('/home/pyodide/paigh/skills/physics');
  for (const f of ['skills/registry.py', 'skills/physics/symbolic.py', 'skills/physics/units.py']) p.FS.writeFile('/home/pyodide/paigh/' + f, await fetch(BASE + 'solver/paigh/' + f).then(r => r.text()));
  for (const f of ['', 'skills/', 'skills/physics/']) p.FS.writeFile('/home/pyodide/paigh/' + f + '__init__.py', '');
  p.runPython('import sys\nsys.path.insert(0, "/home/pyodide")\nfrom paigh.skills.physics import symbolic\nfrom paigh.skills.registry import REGISTRY');
  return p;
};
self.onmessage = async e => {
  const { id, job } = e.data;
  try { py ??= boot(); const p = await py; p.globals.set('job', JSON.stringify(job)); self.postMessage({ id, out: JSON.parse(p.runPython("REGISTRY['solve_equations'].call(job)")) }); }
  catch (x) { py = null; self.postMessage({ id, fail: String(x).slice(-300) }); }
};
