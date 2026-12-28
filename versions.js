// The five arm designs side by side. Pivots are the joint centers measured from each CAD assembly (mm, Z up).
import * as THREE from 'three';
import { makeStage, toggle, still, V, $ } from './viewer.js';
import { clash } from './clash.js';

const rad = Math.PI / 180, GAP = 520, FOV = 11, Z = V(0, 0, 1);
// bend: shoulder, elbow and wrist axis. at: shoulder, elbow, forearm roll, wrist, hand roll. roll, hand: the two roll axes.
const BEND = V(.4226, .9063, 0).normalize(), ROLL = V(-.7424, .3462, .5736).normalize(), HAND = V(-.6943, .3237, -.6428).normalize();
const ARMS = {
  a: { bend: V(.342, .9397, 0).normalize(), roll: V(-.6641, .2417, .7075).normalize(), hand: V(-.8516, .3099, -.4228).normalize(),
    at: [V(11.4, 31.5, 165), V(60.5, 17.9, 273.7), V(-5.4, 2, 330.4), V(-74.1, -8.7, 391.2), V(-175.5, -10.5, 344.3)] },
  b: { at: [V(14.3, 30.9, 213.6), V(62.6, 12.7, 354.5), V(-37.4, 17.4, 419.4), V(-120.1, 18.5, 472.2), V(-200.7, 14.2, 412.4)] },
  c: { at: [V(14.3, 30.9, 247.6), V(62.5, 12.8, 388.5), V(-44.8, 20.8, 459.2), V(-127.6, 22, 511.9), V(-225.5, 25.8, 436.1)] },
  d: { at: [V(14.3, 30.9, 269.6), V(62.5, 12.8, 410.5), V(-44.8, 20.8, 481.2), V(-127.6, 22, 533.9), V(-225.5, 25.8, 458.1)] },
  e: { at: [V(14.3, 30.9, 269.6), V(62.5, 12.8, 410.5)] },
};
const el = $('arms'), names = [...document.querySelectorAll('#v-list button')], small = matchMedia('(max-width:820px)');
const JOINTS = ['ba', 'sh', 'el', 'fr', 'wr', 'hr'], sliders = {}, now = { turn: 0 };
for (const k of JOINTS) { sliders[k] = $('v-' + k); now[k] = 0; }
let turn = 0, pick = -1, inside = false, fresh = false, wakeUp = () => {};

makeStage(el, {
  model: 'assets/arms.glb', radius: 1600, fov: FOV, dist: 1, at: V(0, 0, 300), yaw: -Math.PI / 2, pitch: .1, minPitch: .02, maxPitch: .9,
  ambient: 1.3, sun: 2.5, sunFrom: V(-.6, -1.2, 1.5), env: .4, panel: $('arms-panel'),
  turn: d => { turn += d; },
  setup({ scene, G, goal, cam, wake }) {
    wakeUp = wake;
    const rigs = Object.entries(ARMS).map(([k, p], i) => {
      const at = (parent, v) => { const g = new THREE.Group(); g.position.copy(v); parent.add(g); g.updateWorldMatrix(true, false); return g; };
      const root = at(scene, V(0, 0, 0)), pts = [V(0, 0, 0), ...p.at], bend = p.bend || BEND, axes = [Z, bend, bend, p.roll || ROLL, bend, p.hand || HAND];
      const links = []; let parent = root;
      pts.forEach((c, n) => { parent = links[n] = at(parent, n ? c.clone().sub(pts[n - 1]) : c); });
      [root, ...links].forEach((to, n) => { if (G[k + n]) to.attach(G[k + n]); });
      root.position.x = (i - 2) * GAP;
      const mesh = [];
      root.traverse(m => { if (m.isMesh) { const n = (/__/.test(m.name) ? m.name : m.parent.name).split('__')[1]; m.material = m.material.clone(); mesh.push([m, n[0] === 's', n[1] === 'n', m.material.color.clone(), i]); } });
      return { root, links, axes, mesh };
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.ShadowMaterial({ color: 0x1a1c20, opacity: .16 })); floor.position.z = -4; floor.receiveShadow = true; scene.add(floor);
    const hot = new THREE.Color(0xe8421a);

    const paint = () => {
      for (const r of rigs) for (const [m, shell, isNew, color, i] of r.mesh) {
        const mark = fresh && isNew, clear = fresh ? (i ? !mark : shell) : inside && shell;     // nothing is new on the first arm, so show its insides to compare against
        m.material.color.copy(mark ? hot : color);
        Object.assign(m.material, { transparent: clear, opacity: clear ? (fresh ? .13 : .16) : 1, depthWrite: !clear, needsUpdate: true });
        m.castShadow = !clear;
      }
      wake();
    };
    const frame = snap => {
      const one = pick >= 0, wide = one ? (small.matches ? 760 : 1150) : GAP * 5.3, a = el.clientWidth / el.clientHeight, t = 2 * Math.tan(FOV / 2 * rad);
      // Fit the width, but never crop the tallest arm.
      goal.dist = Math.max(wide / a, one ? 690 : 700) / t / Math.max(1, 1.5 / a);
      goal.at.set(one ? (pick - 2) * GAP - 85 : -95, 0, one ? 315 : 300);
      if (snap) { cam.dist = goal.dist; cam.at.copy(goal.at); }
      wake();
    };
    const choose = i => { pick = i; names.forEach((b, n) => b.setAttribute('aria-pressed', n === i)); frame(); };
    names.forEach((b, i) => b.addEventListener('click', () => choose(pick === i && !small.matches ? -1 : i)));
    // Sliders always go where you put them. Each arm follows on its own, and stops by itself just before it would touch its own body.
    const pivots = Object.values(ARMS).map(p => [V(0, 0, 0), ...p.at]), keys = Object.keys(ARMS), TITLES = names.map(b => b.textContent.trim()), note = $('v-note'), UP = { sh: 5, el: 0, fr: 0, wr: 25 };
    const hits = (i, q) => clash(keys[i], pivots[i], rigs[i].axes, JOINTS.map(j => j === 'ba' ? 0 : q[j] * rad));
    rigs.forEach(r => { r.q = Object.fromEntries(JOINTS.map(j => [j, now[j]])); r.wait = 0; r.up = 0; });
    for (const k of JOINTS) sliders[k].addEventListener('input', () => { rigs.forEach(r => { r.wait = 0; }); wake(); });
    const follow = (r, i, want, k) => {
      const has = JOINTS.slice(0, r.links.length), to = r.up > 0 ? { ...want, ...UP, hr: r.q.hr } : want, step = { ...r.q };
      for (const j of has) step[j] += (to[j] - r.q[j]) * k;
      let moved = 0;
      if (!hits(i, step) || hits(i, r.q)) { for (const j of has) moved = Math.max(moved, Math.abs(step[j] - r.q[j])); r.q = step; }
      else for (const j of has) { const one = { ...r.q, [j]: step[j] }; if (j === 'ba' || !hits(i, one)) { moved = Math.max(moved, Math.abs(step[j] - r.q[j])); r.q = one; } }
      const off = Math.max(...has.map(j => Math.abs(want[j] - r.q[j])));
      // Stopped short of a pose it could hold? Unfold for a moment, then try again.
      if (r.up > 0) r.up--; else if (moved < .02 && off > 1 && r.wait < 2 && !hits(i, want)) { r.wait++; r.up = 45; }
      r.off = off; return r.up > 0 || moved > .02;
    };
    const bi = $('v-in'), bn = $('v-new');
    toggle(bi, 'See inside', 'Put the covers back', v => { inside = v; if (v && fresh) bn.click(); paint(); });
    toggle(bn, 'Show what changed', 'Back to normal colors', v => { fresh = v; if (v && inside) bi.click(); paint(); });
    if (small.matches) choose(0);
    frame(true); new ResizeObserver(() => frame(true)).observe(el);

    return dt => {
      const k = still ? 1 : 1 - Math.exp(-dt * 9), want = {}; let busy = false;
      for (const j of JOINTS) want[j] = +sliders[j].value;
      now.turn += (turn / rad - now.turn) * k; if (Math.abs(turn / rad - now.turn) > .05) busy = true;
      rigs.forEach((r, i) => {
        if (follow(r, i, want, k)) busy = true;
        r.root.rotation.z = now.turn * rad + .43;
        r.links.forEach((l, n) => l.quaternion.setFromAxisAngle(r.axes[n], r.q[JOINTS[n]] * rad));
      });
      if (!busy) {
        const held = rigs.map((r, i) => r.off > 3 && (pick < 0 || pick === i) ? TITLES[i].toLowerCase() : '').filter(Boolean), all = held.length === 5;
        note.textContent = !held.length ? '' : (all ? 'All five arms' : 'The ' + held.join(', the ').replace(/, the ([^,]*)$/, ' and the $1')) + ' stopped early to avoid hitting ' + (held.length > 1 ? 'themselves.' : 'itself.');
      }
      return busy;
    };
  },
});
