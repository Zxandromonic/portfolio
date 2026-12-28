import * as THREE from 'three';
import { makeStage, toggle, ghost, still, V, $ } from './viewer.js';
import { RIG } from './rig.js';
import { chain, place } from './fingers.js';

const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), rad = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), vec = a => V(...a);
const ease = (a, b, dt, k = 8) => a + (b - a) * (still ? 1 : 1 - Math.exp(-dt * k));

/* ---------- Lander ----------
   A drop in one plane, flown with the numbers from the design log: 2.5 N of thrust, a 0.064 N·m flip couple,
   50 ms to notice the drop, and 3 N·s of usable gas (the middle of the 2 to 4 estimate). */
{
  const CG = 77.6, tilt = $('d-tilt'), high = $('d-high'), go = $('d-go'), note = $('d-note'), gas = $('d-gas'), heavy = $('d-heavy');
  const FOOT = .1076, F = 2.5, TAU = .064, G0 = 9.81, FULL = 3;
  makeStage($('lander'), {
    model: 'assets/lander.glb', radius: 210, fov: 26, dist: 1120, fit: 1.1, up: Y, at: V(0, 80, 0), yaw: -1.15, pitch: .16, minPitch: .03, maxPitch: 1.1, shift: .17, drop: .13,
    ambient: .9, sun: 2.4, sunFrom: V(-.8, 1.5, .9), bounce: 0x9a9da4, env: .5, envTurn: [0, 0, 0], panel: $('lander-panel'),
    setup({ scene, G, goal, cam, camera, wake }) {
      const craft = new THREE.Group(), body = new THREE.Group(); scene.add(craft); craft.add(body); body.position.y = -CG; craft.position.y = CG; scene.updateMatrixWorld(true);
      for (const n of ['shell', 'in', 'leg', 'noz']) body.attach(G[n]);
      body.children.forEach(c => { c.position.set(0, 0, 0); });
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.ShadowMaterial({ color: 0x0c0d0f, opacity: .45 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -30; floor.receiveShadow = true; scene.add(floor);
      const pad = new THREE.Mesh(new THREE.RingGeometry(118, 126, 96), new THREE.MeshBasicMaterial({ color: 0xe8421a })); pad.rotation.x = -Math.PI / 2; pad.position.y = -29; scene.add(pad);
      const pad2 = new THREE.Mesh(new THREE.RingGeometry(38, 42, 64), pad.material); pad2.rotation.x = -Math.PI / 2; pad2.position.y = -29; scene.add(pad2);
      // Height ruler: a mark every 10 cm, longer every half meter.
      const marks = []; for (let i = 0; i <= 32; i++) { const y = i * 100 - 30, w = i % 5 ? 14 : 40; marks.push(V(-190, y, 0), V(-190 - w, y, 0)); } marks.push(V(-190, -30, 0), V(-190, 3170, 0));
      scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(marks), new THREE.LineBasicMaterial({ color: 0x9da1a9 })));
      // Gas plumes: four main nozzles, eight side ports.
      const puff = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85, depthWrite: false }), cone = (r, h) => { const g = new THREE.ConeGeometry(r, h, 20, 1, true); g.translate(0, -h / 2, 0); return g; };
      const mains = [0, 1, 2, 3].map(i => { const m = new THREE.Mesh(cone(10, 92), puff), a = i * Math.PI / 2; m.position.set(Math.cos(a) * 15, -5, Math.sin(a) * 15); m.quaternion.setFromUnitVectors(V(0, -1, 0), V(Math.cos(a) * .21, -1, Math.sin(a) * .21).normalize()); body.add(m); return m; });
      const side = (y, s) => { const m = new THREE.Mesh(cone(5, 42), puff); m.position.set(s * 23, y, 0); m.quaternion.setFromUnitVectors(V(0, -1, 0), V(s, 0, 0)); body.add(m); return m; };
      const cw = [side(143, -1), side(12, 1)], ccw = [side(143, 1), side(12, -1)];
      const plume = (l, k) => l.forEach(m => { m.visible = k > 0; m.scale.setScalar(k > 0 ? .7 + Math.random() * .45 : 1); });

      let st = 'ready', h = 0, v = 0, th = 0, om = 0, t = 0, left = FULL, wait = 0, burn = 0, flipDir = 1;
      const mass = () => heavy.getAttribute('aria-pressed') === 'true' ? .195 : .15, inertia = () => 3.3e-4 * mass() / .1;
      const reset = () => { st = 'ready'; h = +high.value; v = om = t = burn = 0; th = tilt.value * rad; left = FULL; flipDir = 1; go.textContent = 'Drop it'; };
      const say = () => { $('d-tilt-o').value = tilt.value < 3 ? 'upright' : tilt.value > 177 ? 'nose down' : tilt.value + '° over'; $('d-high-o').value = (+high.value).toFixed(1) + ' m'; };
      const rest = () => { reset(); note.textContent = 'Set how badly you let go of it, then drop it.'; say(); wake(); };
      for (const e of [tilt, high]) e.addEventListener('input', rest);
      go.addEventListener('click', () => { if (st === 'ready') { st = 'fall'; go.textContent = 'Reset'; note.textContent = 'Falling, shown at a quarter speed.'; } else rest(); wake(); });
      toggle(heavy, 'Try today\'s estimate (195 g)', 'Go back to the 150 g target', rest);
      toggle($('d-xray'), 'See inside', 'Close it up', on => { ghost(G.shell, on, .12); wake(); });
      rest(); h = +high.value;
      const step = dt => {
        const m = mass(), I = inertia(); t += dt; let thrust = 0, tau = 0; burn = 0;
        if (t > .05 && left > 0) {
          // Flip: push the short way round until the stopping distance equals what's left, then push back.
          if (Math.abs(th) > .012 || Math.abs(om) > .15) {
            const stop = om * Math.abs(om) * I / (2 * TAU); tau = -Math.sign(th + stop) * TAU; left -= .8 * dt;
          } else { th *= .9; om *= .9; }
          const up = Math.cos(th), a = F / m - G0, need = v < 0 ? v * v / (2 * a) : 0;
          if (up > .97 && v < -.12 && (need >= h - .006 || h < .02)) { thrust = F; left -= F * dt; burn = 1; }
        }
        om += tau / I * dt; th += om * dt; flipDir = Math.sign(tau);
        v += (thrust * Math.cos(th) / m - G0) * dt; h += v * dt;
        if (h <= 0) {
          const hit = -v; h = 0; st = 'down';
          const ok = hit < .6 && Math.abs(th) < .35;
          note.textContent = ok ? `Landed at ${hit.toFixed(1)} m/s with ${Math.max(0, left / FULL * 100).toFixed(0)}% of the gas left.`
            : left <= 0 ? `Out of gas. It hit at ${hit.toFixed(1)} m/s, which is why the next version has to lose weight.`
            : `Not enough height to flip and stop. It hit at ${hit.toFixed(1)} m/s.`;
          v = om = 0; burn = 0; flipDir = 0; if (Math.abs(th) < .35) th = 0;
        }
      };
      return dt => {
        if (st === 'fall') for (let i = 0; i < 25 && st === 'fall'; i++) step(dt / 4 / 25);
        const lying = st === 'down' && Math.abs(th) > .35;
        craft.position.y = h * 1000 + (lying ? 10 : CG); craft.rotation.z = -th;
        plume(mains, burn); plume(cw, st === 'fall' && t > .05 && flipDir < 0 ? 1 : 0); plume(ccw, st === 'fall' && t > .05 && flipDir > 0 ? 1 : 0);
        gas.style.width = Math.max(0, left / FULL * 100) + '%'; $('d-gas-o').value = Math.max(0, left / FULL * 100).toFixed(0) + '%';
        goal.at.y = h * 1000 + 80;
        // While it falls, move the camera with it exactly, so the jets never leave the picture.
        if (st === 'fall') { const dy = goal.at.y - cam.at.y; cam.at.y += dy; camera.position.y += dy; }
        return st === 'fall';
      };
    }
  });
}

/* ---------- Robotic hands ----------
   Every joint turns about the shaft or pin it has in the CAD. On the geared hand the fingertip isn't driven:
   its angle is solved each frame so the crossed link between knuckle and tip keeps its length. */
{
  // Curl for index, middle, ring, little, thumb, then thumb swing across the palm and finger spread.
  const POSES = { Open: [0, 0, 0, 0, 0, 0, 1], Fist: [1, 1, 1, 1, .85, .8, 0], Point: [0, 1, 1, 1, .85, .8, 0], Peace: [0, 0, 1, 1, .85, .8, 1.3], Pinch: [.96, .1, .06, .02, .74, .86, .5], 'Rock on': [0, 1, 1, 0, .85, .8, .6] };
  // The two hands have different proportions, so the fingertips meet at different angles.
  const PINCH = { hand: [.96, .74, .86], tendon: [.76, .58, .9] }; let shown = 'hand', pose = 'Open';
  const pinch = () => { if (PINCH[shown]) [want[0], want[4], want[5]] = PINCH[shown]; };
  const want = [...POSES.Open], curl = $('h-curl'), names = ['Index', 'Middle', 'Ring', 'Little', 'Thumb'];
  const row = $('h-poses'); let seen = [];
  const press = n => row.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.textContent === n));
  for (const n in POSES) { const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.id = 'h-' + n.replace(' ', '').toLowerCase(); b.addEventListener('click', () => { POSES[n].forEach((v, i) => { want[i] = v; }); curl.value = n === 'Fist' ? 100 : n === 'Open' ? 0 : curl.value; pose = n; if (n === 'Pinch') pinch(); press(n); seen.forEach(f => f()); }); row.append(b); }
  press('Open');
  curl.addEventListener('input', () => { const k = curl.value / 100; for (let i = 0; i < 4; i++) want[i] = k; want[4] = k * .85; want[5] = k * .8; want[6] = 1 - k; pose = ''; press(''); seen.forEach(f => f()); });

  const look = { radius: 170, fov: 26, up: X, pitch: .12, minPitch: -.9, maxPitch: 1.2, shift: .17, drop: .06, ambient: .8, sun: 2.5, sunFrom: V(1.2, -1.3, -.8), bounce: 0x8d9097, env: .55, envTurn: [0, 0, 0] };

  makeStage($('hand'), {
    ...look, model: 'assets/hand.glb', at: V(-8, -8, 14), dist: 640, fit: 1, yaw: Math.PI + .42, panel: $('hand-panel'),
    setup({ G, goal, wake }) {
      seen.push(wake);
      const fingers = chain(G, RIG.hand, (i, k) => 'f' + i + '_' + ['yoke', 'prox', 'mid', 'dist'][k]), now = [...want], tip = [0, 0, 0, 0];
      const link = RIG.hand.map(r => r.a && { a: vec(r.a), b: vec(r.b), len: vec(r.a).distanceTo(vec(r.b)) });
      toggle($('h-cover'), 'Take the back off', 'Put the back on', v => { G.cover.visible = !v; goal.yaw = v ? -.45 : Math.PI + .42; wake(); });
      return dt => {
        let far = 0; want.forEach((w, i) => { now[i] = ease(now[i], w, dt, 7); far = Math.max(far, Math.abs(w - now[i])); });
        fingers.forEach((f, i) => {
          if (i === 4) { place(f, [now[5] * 100 * rad, (now[4] * 62 - 12) * rad, (now[4] * 70 - 14) * rad]); return; }
          const c = now[i], pip = (c * 100 - 16) * rad, L = link[i], base = [(now[6] * [7, 1, -4, -9][i]) * -rad * -1, (c * 84 - 8) * rad, pip];
          // Fingertip angle that keeps the link's length.
          const J = f[3], mid = f[2], gap = t => {
            const b = L.b.clone().sub(J.at).applyAxisAngle(J.ax, t).add(J.at).sub(mid.at).applyAxisAngle(mid.ax, pip).add(mid.at); return b.distanceTo(L.a) - L.len;
          };
          let t = tip[i]; for (let n = 0; n < 8; n++) { const e = gap(t), d = (gap(t + 1e-4) - e) / 1e-4; if (Math.abs(d) < 1e-3) break; t = clamp(t - e / d, t - .2, t + .2); } tip[i] = clamp(t, -.6, 1.6);
          const M = place(f, [...base, tip[i]]), cg = G['f' + i + '_coup'];
          const a0 = L.a, a1 = a0.clone().applyMatrix4(M[1]), b1 = L.b.clone().applyMatrix4(M[3]), q = new THREE.Quaternion().setFromRotationMatrix(M[1]);
          const d0 = L.b.clone().sub(a0).normalize().applyQuaternion(q), d1 = b1.sub(a1).normalize(), qq = new THREE.Quaternion().setFromUnitVectors(d0, d1).multiply(q);
          cg.matrixAutoUpdate = false; cg.matrix.compose(a1.clone().sub(a0.clone().applyQuaternion(qq)), qq, V(1, 1, 1));
        });
        return far > .002;
      };
    }
  });

  makeStage($('tendon'), {
    ...look, model: 'assets/tendon.glb', at: V(-120, -5, -10), dist: 980, fit: .95, yaw: Math.PI + .5,
    setup({ G, wake }) {
      seen.push(wake); const now = [...want];
      const fingers = chain(G, RIG.tendon, (i, k) => 't' + i + '_' + ['base', 'prox', 'mid', 'dist'][k]);
      ghost(G.fshell, true, .13);
      return dt => {
        let far = 0; want.forEach((w, i) => { now[i] = ease(now[i], w, dt, 6); far = Math.max(far, Math.abs(w - now[i])); });
        fingers.forEach((f, i) => {
          const c = now[i];
          if (i === 4) place(f, [now[5] * 95 * rad, (c * 45 - 8) * rad, (c * 55 - 14) * rad, (c * 50 - 14) * rad]);
          else place(f, [now[6] * [7, 1, -4, -9][i] * rad, (c * 78 - 8) * rad, (c * 86 - 16) * rad, (c * 58 - 16) * rad]);
          // Four screws per finger. Each red nut pulls its tendon back as the joint bends.
          for (let k = 0; k < 4; k++) { const n = G['n' + (i * 4 + k)], pull = k ? c : i === 4 ? Math.abs(now[5]) : 1 - now[6] / 1.3; if (n) n.position.x = 6 - 14 * clamp(pull, 0, 1); }
        });
        return far > .002;
      };
    }
  });
  // One tendon motor. Two planetary stages (12-tooth sun, 9-tooth planets, fixed 30-tooth ring) turn a screw; the nut on it pulls the tendon.
  const pull = $('h-pull'), apart = $('h-apart');
  makeStage($('drive'), {
    model: 'assets/ta.glb', radius: 85, fov: 26, dist: 285, fit: 1.75, up: Z, at: V(-136, -12, -12), yaw: -1.95, pitch: .34, minPitch: -.4, maxPitch: 1.3, shift: .15, drop: .06,
    ambient: .9, sun: 2.5, sunFrom: V(-.6, -1, 1.3), bounce: 0x8d9097, env: .5,
    pivots: Object.fromEntries([['sun', 0, 0], ['c1', 0, 0], ['c2', 0, 0], ...['pa', 'pb'].flatMap(p => [[p + '0', 0, -2.1], [p + '1', 1.8187, 1.05], [p + '2', -1.8187, 1.05]])].map(([n, y, z]) => [n, V(0, -12 + y, -12 + z)])),
    setup({ G, goal, wake }) {
      const OUT = { motor: -30, ring: -20, sun: -6, pa: 0, c1: 6, pb: 11.5, b63: 15.5, c2: 24, nut: 24, ten: 24, b52: 31.5, frame: 66 }, STAGE = 1 + 30 / 12, LEAD = 1;
      let ex = still ? 1 : 0, mm = 0, clock = 0, mine = false;
      pull.addEventListener('input', () => { mine = true; wake(); }); apart.addEventListener('input', wake); seen.push(wake);
      const sun = (g, a) => { G[g].rotation.x = a; };
      const planets = (p, orbit, spin) => { for (let i = 0; i < 3; i++) { const g = G[p + i], h = g.userData.home, y = h.y + 12, z = h.z + 12, c = Math.cos(orbit), s = Math.sin(orbit); g.position.y = -12 + y * c - z * s; g.position.z = -12 + y * s + z * c; g.rotation.x = spin; } };
      return dt => {
        const auto = !mine && !still; if (auto) { clock += dt; const c = clock % 48; pull.value = (c < 24 ? c : 48 - c) / 3; }
        ex = ease(ex, apart.value / 100, dt, 5); mm += clamp(pull.value - mm, -1.2 * dt - (still ? 9 : 0), 1.2 * dt + (still ? 9 : 0));
        const screw = mm / LEAD * Math.PI * 2, first = screw * STAGE, motor = first * STAGE;
        for (const n in OUT) for (const g of n === 'pa' || n === 'pb' ? [n + 0, n + 1, n + 2] : [n]) G[g].position.x = (n === 'nut' || n === 'ten' ? -mm : 0) + OUT[n] * ex;
        sun('sun', motor); sun('c1', first); sun('c2', screw); planets('pa', first, first - (motor - first) * 12 / 9); planets('pb', screw, screw - (first - screw) * 12 / 9);
        goal.dist = 175 + 110 * ex; goal.at.x = -156 + 20 * ex; $('h-pull-o').value = mm.toFixed(1) + ' mm, ' + (mm / LEAD * STAGE * STAGE).toFixed(0) + ' motor turns';
        return auto || Math.abs(pull.value - mm) > .01 || Math.abs(apart.value / 100 - ex) > .002;
      };
    }
  });
  const pick = v => { shown = v; if (pose === 'Pinch') pinch(); for (const [b, s] of [['h-v1', 'hand'], ['h-v2', 'tendon'], ['h-v3', 'drive']]) { const on = s === v; $(b).setAttribute('aria-pressed', on); $(s).hidden = !on; } $('h-cover').hidden = v !== 'hand'; const one = v === 'drive'; $('h-poses').hidden = $('h-close').hidden = one; $('h-drive').hidden = !one; $('h-about').textContent = one ? 'One of the 25 tendon motors, pulled apart. Two sets of planet gears slow the motor down 12.25 to 1, and the screw turns that into a slow, strong pull.' : v === 'hand' ? 'Version one: 15 motors, all inside the hand. The fingertips are pulled along by a crossed link.' : 'Version two: 25 screw actuators in the forearm. Watch the red nuts pull the tendons.'; seen.forEach(f => f()); };
  $('h-v1').addEventListener('click', () => pick('hand')); $('h-v2').addEventListener('click', () => pick('tendon')); $('h-v3').addEventListener('click', () => pick('drive')); pick('hand');
}

/* ---------- Drift cart ----------
   Flat-ground model: the front wheel drives and steers, the rear casters grip or let go depending on the lever. */
{
  const steer = $('k-steer'), lever = $('k-lever'), auto = $('k-auto');
  makeStage($('cart'), {
    model: 'assets/cart.glb', pivots: { bar: V(-90, 0, 0), fork: V(686, 0, 0), fwheel: V(686, -35, 0), castR: V(-64, -37, 290), castL: V(-64, -37, -290) }, radius: 950, fov: 28, dist: 3500, fit: 1.5, up: Y, at: V(480, 130, 0), yaw: 1.05, pitch: .42, minPitch: .1, maxPitch: 1.45, shift: .15, drop: .04,
    ambient: .8, sun: 2.7, sunFrom: V(-.7, 1.6, .8), bounce: 0x70747c, env: .5, envTurn: [0, 0, 0], panel: $('cart-panel'),
    setup({ scene, G, wake }) {
      const cart = new THREE.Group(); scene.add(cart); cart.attach(G.frame); cart.attach(G.bar);
            const GY = -137;
      // The fork turns with the steering wheel and carries the hub motor. Each caster swivels under the drift bar, on an axis tipped 30 degrees.
      const fork = G.fork, fw = G.fwheel; for (const n of ['seat', 'pack', 'foot', 'fork']) cart.attach(G[n]); fork.attach(fw);
      const swivel = V(.5, Math.cos(30 * rad), 0), casters = [[1, G.castR], [-1, G.castL]].map(([s, g]) => { G.bar.attach(g); return { s, g, a: 0 }; });
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000), new THREE.ShadowMaterial({ color: 0x08090a, opacity: .5 })); floor.rotation.x = -Math.PI / 2; floor.position.y = GY; floor.receiveShadow = true; scene.add(floor);
      const world = new THREE.Group(); scene.add(world); const ln = []; const S = 3000;
      for (let i = -5; i <= 5; i++) { ln.push(V(i * 1500, 0, -9000), V(i * 1500, 0, 9000), V(-9000, 0, i * 1500), V(9000, 0, i * 1500)); }
      const grid = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ln), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .2 })); grid.position.y = GY + 1; world.add(grid);
      // Skid marks: a ring buffer of short quads.
      const MAX = 1600, sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 18), 3)); const skid = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0xe8421a, transparent: true, opacity: .8, side: THREE.DoubleSide })); skid.frustumCulled = false; skid.position.y = GY + 2; world.add(skid);
      let head = 0, last = [null, null], s = { x: 0, z: 0, psi: 0, u: 0, w: 0, r: 0 }, d = 0, lv = 0, clock = 0, slip = 0, spin = 0;
      const mark = (i, p) => { const q = last[i]; last[i] = p; if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 400) return; const dx = p.x - q.x, dz = p.z - q.z, n = Math.hypot(dx, dz) || 1, a = -dz / n * 15, b = dx / n * 15, P = sg.attributes.position, o = head * 6;
        [[q.x + a, q.z + b], [q.x - a, q.z - b], [p.x + a, p.z + b], [q.x - a, q.z - b], [p.x - a, p.z - b], [p.x + a, p.z + b]].forEach(([x, z], k) => P.setXYZ(o + k, x, 0, z)); P.needsUpdate = true; head = (head + 1) % MAX; };
      const mine = () => { if (auto.getAttribute('aria-pressed') === 'true') auto.click(); wake(); };
      steer.addEventListener('input', mine); lever.addEventListener('input', mine); toggle(auto, 'Show me', 'Let me drive', () => wake());
      const m = 100, I = 14, a = .34, b = .42, N = 480;
      return dt => {
        const on = auto.getAttribute('aria-pressed') === 'true'; clock += dt;
        if (on) { const c = clock % 9; steer.value = c < 3.5 ? 24 : c < 7 ? 62 : -40; lever.value = c > 3.5 && c < 7 ? 100 : 0; }
        d = ease(d, +steer.value, dt, 6); lv = ease(lv, lever.value / 100, dt, 9);
        const D = d * rad, grip = 1 - .94 * lv;
        for (let i = 0; i < 12; i++) {
          const h = dt / 12, vf = s.w + a * s.r, along = s.u * Math.cos(D) + vf * Math.sin(D), across = -s.u * Math.sin(D) + vf * Math.cos(D), back = s.w - b * s.r;
          const drive = clamp((2.2 - along) * 320, -200, 260), lat = -Math.tanh(across / .12) * N * .85, rear = -Math.tanh(back / .15) * N * .75 * grip;
          const fx = drive * Math.cos(D) - lat * Math.sin(D), fz = drive * Math.sin(D) + lat * Math.cos(D);
          const du = fx / m + s.w * s.r - s.u * .15, dw = (fz + rear) / m - s.u * s.r, dr = (a * fz - b * rear) / I - s.r * 1.2;
          s.u += du * h; s.w += dw * h; s.r += dr * h; s.psi += s.r * h;
          s.x += (s.u * Math.cos(s.psi) - s.w * Math.sin(s.psi)) * h; s.z += (s.u * Math.sin(s.psi) + s.w * Math.cos(s.psi)) * h; slip = back; spin += along * h / .102;
        }
        const wx = s.x * 1000, wz = s.z * 1000, cs = Math.cos(s.psi), sn = Math.sin(s.psi);
        // The camera stays with the cart: move the ground instead. The cart's center of mass sits 350 mm ahead of the rear tube.
        cart.rotation.y = -s.psi; cart.position.set(480 - 350 * cs, 0, -350 * sn);
        world.position.set(480 - wx, 0, -wz); grid.position.x = Math.round((wx) / 1500) * 1500; grid.position.z = Math.round(wz / 1500) * 1500;
        fork.rotation.y = -D; fw.rotation.z = -spin; G.bar.rotation.z = lv * 30 * rad;
        casters.forEach((c, i) => { const ang = lv > .15 ? Math.atan2(s.w - b * s.r, Math.max(.05, s.u - c.s * .29 * s.r)) * clamp(lv * 1.6, 0, 1) : 0; c.a = ease(c.a, -ang, dt, 12); c.g.quaternion.setFromAxisAngle(swivel, c.a);
          const lx = -.414 * 1000, lz = c.s * 290, p = { x: wx + lx * cs - lz * sn, z: wz + lx * sn + lz * cs }; if (Math.abs(slip) > .22) mark(i, p); else last[i] = null; });
        $('k-steer-o').value = Math.abs(d) < 2 ? 'straight' : Math.abs(d).toFixed(0) + '° ' + (d > 0 ? 'right' : 'left');
        $('k-lever-o').value = lv < .05 ? 'down' : lv > .9 ? 'up' : 'partway';
        const ang = Math.atan2(slip, Math.max(.2, s.u)) / rad; $('k-slip').value = Math.abs(ang).toFixed(0) + '°';
        return !still || !on;
      };
    }
  });
}
