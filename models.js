import * as THREE from 'three';
import { makeStage, toggle, ghost, still, V, $ } from './viewer.js';

const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), rad = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const flip = v => V(-v.x, v.y, v.z);

/* ---------- RC car ----------
   Millimeters, x right, y forward. Joint positions come from the mates in the CAD assembly. */
{
  const c = (x, y, z) => V(x - 18.5, y + 130.5, z + 64.6);
  const king = [c(96.7, 4.7, -47.5), c(98.5, -1.2, -12)], tieOut = c(85.4, -31.2, -25.8), tieIn = c(50.6, -21.2, -29.9);
  const wheelF = c(105.6, 1.9, -30.2), axF = V(1, .01, -.05).normalize(), wheelR = c(97.8, -262.4, -30.6), axR = V(1, .07, -.06).normalize();
  const mPiv = c(3.9, -45.7, -33.3), sPiv = c(33.9, -45.7, -33.3), linkPin = c(3, -28.7, -36.4);
  const servo = c(-3.7, -81.1, -32.7), hornBall = c(-11.3, -70.2, -15.3), bellBall = c(-12.3, -46.3, -30.8);
  const diff = c(17.45, -261.15, -10.9), base = 263, track = 228, wheelRad = 32.9;
  const shaftMid = c(69.9, -262.05, -20.6), shaftAx = V(44.2, -1.7, -19.4).normalize();
  const pivots = {
    hubR: king[0], hubL: flip(king[0]), wFR: wheelF, wFL: flip(wheelF), wRR: wheelR, wRL: flip(wheelR), rodR: tieIn, rodL: flip(tieIn),
    master: mPiv, slave: sPiv, horn: servo, hlink: hornBall, pinion: c(16.4, -211.2, -11.4), idler: c(16, -227.2, -11.3),
    carrier: diff, sideR: diff, sideL: diff, shaftR: shaftMid, shaftL: flip(shaftMid), sp0: diff, sp1: diff, sp2: diff, sp3: diff
  };
  const turnAbout = (p, piv, ax, a) => p.clone().sub(piv).applyAxisAngle(ax, a).add(piv);
  // Find the angle that keeps a rigid link the same length.
  const solve = (fn, start) => { let a = start; for (let i = 0; i < 12; i++) { const f = fn(a), d = (fn(a + 1e-4) - f) / 1e-4; if (!d) break; a = clamp(a - f / d, start - .25, start + .25); } return a; };

  const steer = $('c-steer'), speed = $('c-speed'), auto = $('c-auto'), dots = [...document.querySelectorAll('#c-eyes i')];
  makeStage($('car'), {
    model: 'assets/car.glb', pivots, radius: 330, fov: 26, dist: 880, fit: 1.75, yaw: -.62, pitch: .52, at: V(0, -8, 26), minPitch: .08, shift: .19, drop: .05,
    ambient: 1.9, sun: 2.8, sunFrom: V(-.9, .5, 1.7), bounce: 0x8d9097, panel: $('car-panel'),
    setup({ scene, G, goal, wake }) {
      // The running track: ground, lane lines and grit that slide past in the car's frame.
      const track3 = new THREE.Group(); scene.add(track3);
      const shade = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.ShadowMaterial({ color: 0x0c0d0f, opacity: .5 })); shade.receiveShadow = true; scene.add(shade);
      const N = 90, ribbon = off => {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3));
        const ix = []; for (let i = 0; i < N - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(ix);
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })); m.frustumCulled = false; m.position.z = -.6; scene.add(m); return { m, off };
      };
      const lines = [ribbon(0), ribbon(-620), ribbon(620)];
      const grit = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0x5a5e66, size: 7 })); grit.frustumCulled = false;
      const seeds = Array.from({ length: 900 }, () => [Math.random() * 2600 - 1300, Math.random() * 2600]);
      grit.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(900 * 3), 3)); scene.add(grit); grit.position.z = -1;

      const G2 = { hub: [G.hubR, G.hubL], front: [G.wFR, G.wFL] };
      G.hubR.attach(G.wFR); G.hubL.attach(G.wFL);
      const q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
      const kingAx = [king[1].clone().sub(king[0]).normalize(), flip(king[1]).sub(flip(king[0])).normalize()];
      const lenH = hornBall.distanceTo(bellBall), lenT = tieIn.distanceTo(tieOut), rodDir = [tieOut.clone().sub(tieIn).normalize(), flip(tieOut).sub(flip(tieIn)).normalize()];
      const spinAx = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)].map((_, i) => [Y.clone().negate(), Z.clone().negate(), Y.clone(), Z.clone()][i]);

      let s = 0, lat = 0, head = 0, phi = 0, bell = 0, dl = [0, 0], a = { fr: 0, fl: 0, rr: 0, rl: 0, car: 0, sp: 0 }, slow = false;
      const path = d => 210 * Math.sin(d / 900) + 95 * Math.sin(d / 390 + 1), slope = d => (path(d + 5) - path(d - 5)) / 10;
      lat = path(0); head = Math.atan(slope(0));

      const linkage = f => {
        // Servo horn, push link, bellcrank, center link, tie rods, hubs. Each step keeps the real link length.
        const hb = turnAbout(hornBall, servo, X, f);
        bell = solve(t => turnAbout(bellBall, mPiv, Z, t).distanceTo(hb) - lenH, bell);
        G.horn.quaternion.setFromAxisAngle(X, f);
        G.hlink.position.copy(hb); G.hlink.quaternion.setFromUnitVectors(bellBall.clone().sub(hornBall).normalize(), turnAbout(bellBall, mPiv, Z, bell).sub(hb).normalize());
        G.master.quaternion.setFromAxisAngle(Z, bell); G.slave.quaternion.setFromAxisAngle(Z, bell);
        const move = turnAbout(linkPin, mPiv, Z, bell).sub(linkPin); G.link.position.copy(move);
        [0, 1].forEach(i => {
          const m = i ? flip : v => v.clone(), inn = m(tieIn).add(move), out = m(tieOut), k = m(king[0]);
          dl[i] = solve(t => turnAbout(out, k, kingAx[i], t).distanceTo(inn) - lenT, dl[i]);
          G2.hub[i].quaternion.setFromAxisAngle(kingAx[i], dl[i]);
          const rod = i ? G.rodL : G.rodR; rod.position.copy(inn); rod.quaternion.setFromUnitVectors(rodDir[i], turnAbout(out, k, kingAx[i], dl[i]).sub(inn).normalize());
        });
      };
      toggle($('c-diff'), 'Look inside the diff', 'Back to the car', v => {
        slow = v; G.cap.visible = !v; ghost(G.body, v, .07); ghost(G.wRR, v, .1); ghost(G.wRL, v, .1);
        [G.hubR, G.hubL, G.rodR, G.rodL, G.link, G.master, G.slave, G.horn, G.hlink].forEach(g => { g.visible = !v; });
        G.carrier.traverse(m => { if (m.isMesh && m.userData.clear) m.material = v ? m.userData.clear : m.userData.was; });
        for (const { m } of lines) m.visible = !v;
        grit.visible = !v; hold.hidden = !v; if (!v && hold.getAttribute('aria-pressed') === 'true') hold.click();
        if (v) { goal.at.copy(diff); goal.dist = 300; goal.yaw = -1.02; goal.pitch = .42; } else { goal.at.set(0, -8, 26); goal.dist = 880; goal.yaw = -.62; goal.pitch = .52; }
        wake();
      });
      const hold = $('c-hold'); toggle(hold, 'Hold the left wheel', 'Let the left wheel go', () => wake());
      // Clear ring gear, plus a painted stripe on each gear so you can follow it around.
      const stripe = (m, ax, wide, hex) => {
        const mat = m.material = m.material.clone(), M = m.matrix.clone(), c = new THREE.Color(hex), e1 = Math.abs(ax.x) > .5 ? Z : X, e2 = ax.clone().cross(e1);
        mat.onBeforeCompile = s => {
          Object.assign(s.uniforms, { sM: { value: M }, s1: { value: e1 }, s2: { value: e2 }, sW: { value: Math.cos(wide * rad) }, sC: { value: c } });
          s.vertexShader = 'uniform mat4 sM; uniform vec3 s1, s2; varying vec2 vS;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 sp_ = (sM * vec4(position, 1.)).xyz; vS = vec2(dot(sp_, s1), dot(sp_, s2));');
          s.fragmentShader = 'uniform float sW; uniform vec3 sC; varying vec2 vS;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (normalize(vS).x > sW) { diffuseColor.rgb = sC; diffuseColor.a = max(diffuseColor.a, .8); }');
        };
        mat.customProgramCacheKey = () => 'stripe';
        return mat;
      };
      const each = (g, fn) => g.traverse(m => { if (m.isMesh) fn(m); });
      const glass = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: .3, roughness: .25, depthWrite: false, side: THREE.DoubleSide });
      each(G.carrier, m => { const was = m.material; m.material = glass; const clear = stripe(m, X, 5, 0xe8421a); m.userData.was = was; m.userData.clear = clear; m.material = was; });
      [G.sp0, G.sp1, G.sp2, G.sp3].forEach((g, i) => each(g, m => stripe(m, spinAx[i], 13, 0xffffff)));
      for (const g of [G.sideR, G.sideL]) each(g, m => stripe(m, X, 13, 0xffffff));
      each(G.idler, m => stripe(m, X, 9, 0x2a2c31));
      for (const el of [steer, speed]) el.addEventListener('input', () => { if (el === steer && auto.getAttribute('aria-pressed') === 'true') auto.click(); wake(); });
      // Steering loop at 50 Hz, like the Arduino. Each sensor gives an analog reading from 0 (track) to 1 (line).
      // Weights of -2 to +2 turn the five readings into one line position, and a PID loop steers to bring it to zero.
      // No sensor on the line: full lock toward the side that saw it last, at a crawl. Still nothing after a full circle: stop.
      const KP = 10, KI = 19, KD = 2.4, I_MAX = 2.9, SMOOTH = .08, SERVO = 230;   // degrees per unit of position; seconds; degrees per second
      const NOSE = 170, PITCH = 21, LOCK = 24, CRAWL = 380, LANES = [0, -620, 620], CIRCLE = 2 * Math.PI * base / Math.tan(LOCK * rad);
      let last = 1, arc = 0, state = '', on5 = [], where = 0, sumI = 0, fresh = true;
      const sense = () => {
        const S = Math.sin(head), C = Math.cos(head);
        return [-2, -1, 0, 1, 2].map(i => { const o = i * PITCH, x = lat + NOSE * S + o * C, y = s + NOSE * C - o * S, e = (x - path(y)) / Math.hypot(1, slope(y)); return clamp((29 - Math.min(...LANES.map(w => Math.abs(e - w)))) / 14, 0, 1); });
      };
      const say = t => { if (t !== state) { state = t; $('c-state').textContent = t; } };
      toggle(auto, 'Follow the line', 'Steer it yourself', () => { arc = 0; fresh = true; wake(); });
      // Walk the servo out both ways once and note where the wheels really point, stopping where the push link can't reach any more.
      const table = [], walk = dir => {
        bell = 0; dl = [0, 0];
        for (let i = 0; i <= 50; i++) {
          const f = dir * i * rad, hb = turnAbout(hornBall, servo, X, f); linkage(f);
          if (Math.abs(turnAbout(bellBall, mPiv, Z, bell).distanceTo(hb) - lenH) > .01) break;
          const row = { f, bell, dl: [...dl], turn: -(dl[0] + dl[1]) / 2 / rad };
          if (dir > 0) table.push(row); else if (i) table.unshift(row);
          if (Math.abs(row.turn) > 25) break;
        }
      };
      walk(1); walk(-1);
      const steerTo = deg => {
        let i = 1; while (i < table.length - 1 && table[i].turn < deg) i++;
        const p = table[i - 1], n = table[i], k = clamp((deg - p.turn) / (n.turn - p.turn), 0, 1), mix = (x, y) => x + (y - x) * k;
        bell = mix(p.bell, n.bell); dl = [mix(p.dl[0], n.dl[0]), mix(p.dl[1], n.dl[1])]; linkage(mix(p.f, n.f));
      };
      steerTo(0);
      if (still) speed.value = 0;

      return dt => {
        const on = auto.getAttribute('aria-pressed') === 'true', v = speed.value * 9 * (slow ? .06 : 1), held = $('c-hold').getAttribute('aria-pressed') === 'true';
        const steps = Math.max(1, Math.ceil(dt / .02)), h = dt / steps; let ds = 0, vL = 0, vR = 0, car = 0, want = +steer.value;
        for (let k = 0; k < steps; k++) {
          on5 = sense(); const sum = on5.reduce((t, x) => t + x, 0), n = sum > .05, pos = n ? on5.reduce((t, x, i) => t + x * (i - 2), 0) / sum : 0;
          if (Math.abs(pos) > .2) last = Math.sign(pos);
          let go = v;
          if (!on) say('You\'re driving');
          else if (n) {
            arc = 0; if (fresh) { where = pos; sumI = 0; fresh = false; }
            const was = where; where += (pos - where) * Math.min(1, h / SMOOTH); sumI = clamp(sumI + where * h * v / 405, -I_MAX, I_MAX);
            want = on5.every(x => x > .5) ? 0 : clamp(KP * where + KI * sumI + (h ? KD * (where - was) / h * 405 / Math.max(150, v) : 0), -LOCK, LOCK); say('On the line');
          }
          else if (arc > CIRCLE * 1.1) { want = 0; go = 0; say('Line lost, stopped. Drive it closer and try again'); }
          else { fresh = true; want = LOCK * last; go = Math.min(v, slow ? CRAWL * .06 : CRAWL); arc += go * h; say(last > 0 ? 'Lost the line, searching right' : 'Lost the line, searching left'); }
          phi += clamp((want - phi) * Math.min(1, h * 22), -SERVO * h, SERVO * h);
          const kap = Math.tan(phi * rad) / base, d = go * h, l = held ? 0 : d * (1 + kap * track / 2);
          head += kap * d; lat += Math.sin(head) * d; s += Math.cos(head) * d;
          ds += d; car += d; vL += l; vR += 2 * d - l;
        }
        dots.forEach((d, i) => { d.style.opacity = .28 + .72 * on5[i]; });
        if (on) steer.value = phi;
        $('c-steer-o').value = Math.abs(phi) < 1 ? 'straight' : Math.abs(phi).toFixed(0) + '° ' + (phi > 0 ? 'right' : 'left');
        steerTo(phi);
        a.fr -= vR / wheelRad; a.fl -= vL / wheelRad; a.rr -= vR / wheelRad; a.rl -= vL / wheelRad; a.car -= car / wheelRad; a.sp += (vR - vL) / 2 / wheelRad * 1.2;
        const spin = (g, ax, t) => g.quaternion.setFromAxisAngle(ax, t);
        spin(G.wFR, axF, a.fr); spin(G.wFL, flip(axF).negate(), a.fl); spin(G.wRR, axR, a.rr); spin(G.wRL, flip(axR).negate(), a.rl);
        spin(G.sideR, X, a.rr); spin(G.sideL, X, a.rl); spin(G.shaftR, shaftAx, a.rr); spin(G.shaftL, flip(shaftAx).negate(), a.rl);
        spin(G.carrier, X, a.car); spin(G.cap, X, 0); spin(G.idler, X, -a.car * 48 / 20); spin(G.pinion, X, a.car * 4);
        q.setFromAxisAngle(X, a.car);
        [G.sp0, G.sp1, G.sp2, G.sp3].forEach((g, i) => { q2.setFromAxisAngle(spinAx[i], a.sp); g.quaternion.copy(q).multiply(q2); });
        $('c-l').value = (vL / (car || 1) * 100).toFixed(0) + '%'; $('c-r').value = (vR / (car || 1) * 100).toFixed(0) + '%';

        const ch = Math.cos(head), sh = Math.sin(head);
        for (const { m, off: o } of lines) {
          const p = m.geometry.attributes.position;
          for (let i = 0; i < N; i++) {
            const d = s - 1100 + i * 26, k = slope(d), n = Math.hypot(1, k), px = path(d);
            for (const e of [0, 1]) { const w = o + (e ? 19 : -19), wx = px + w / n - lat, wy = d - s - w * k / n; p.setXYZ(i * 2 + e, wx * ch - wy * sh, wx * sh + wy * ch, 0); }
          }
          p.needsUpdate = true;
        }
        const gp = grit.geometry.attributes.position;
        seeds.forEach(([x, y], i) => { const wy = ((y - s) % 2600 + 2600) % 2600 - 1300, wx = ((x - lat) % 2600 + 3900) % 2600 - 1300; gp.setXYZ(i, wx * ch - wy * sh, wx * sh + wy * ch, 0); });
        gp.needsUpdate = true;
        return v > 0 || Math.abs(want - phi) > .05;
      };
    }
  });
}

/* ---------- Lamp iris ----------
   Twelve wedge leaves slide 36 mm along their own slots while the ring turns to drive them. */
{
  const up = V(-.261, 0, -.965), open = $('l-open');
  // Two ways to look at it: the lamp clamped to a desk, or up into the iris from underneath.
  const E = V(.965, 0, -.261), DESK = -175.4, below = $('l-up'), VIEW = { desk: { at: E.clone().multiplyScalar(165).addScaledVector(up, -62), yaw: 1.12, pitch: .4, dist: 1150, lo: .06, hi: 1.3 }, iris: { at: V(35, 0, 45), yaw: .95, pitch: -.62, dist: 560, lo: -1.2, hi: -.15 } };
  const cfg = {
    model: 'assets/lamp.glb', radius: 420, fov: 30, dist: VIEW.desk.dist, fit: 1.45, up, at: VIEW.desk.at, yaw: VIEW.desk.yaw, pitch: VIEW.desk.pitch, minPitch: VIEW.desk.lo, maxPitch: VIEW.desk.hi, shift: .13, drop: .09,
    ambient: .5, sun: .75, env: .16, sunFrom: V(.5, -.7, -1.1), bounce: 0x50545c, panel: $('lamp-panel'),
    setup({ scene, G, goal, wake }) {
      const leaf = G.leaf.children[0], leaves = [];
      const ring = new THREE.Group(); scene.add(ring);
      for (let i = 0; i < 12; i++) { const h = new THREE.Group(); h.rotation.z = i * 30 * rad; const g = new THREE.Group(); g.add(leaf.clone()); h.add(g); ring.add(h); leaves.push(g); }
      G.leaf.visible = false;
      const glow = new THREE.Mesh(new THREE.CircleGeometry(47, 64), new THREE.MeshBasicMaterial({ color: 0xfff6e6, side: THREE.DoubleSide, toneMapped: false })); glow.position.z = -3; scene.add(glow);
      // The desk, where the clamp grips it, with a sheet of paper, a pencil and a 20 cm ruler under the lamp.
      const desk = new THREE.Group(); desk.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(E, V(0, -1, 0), up.clone().normalize())); desk.position.copy(up).normalize().multiplyScalar(DESK); scene.add(desk);
      const put = (w, d, h, x, y, turn, hex, z = 0, rough = .8) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), new THREE.MeshStandardMaterial({ color: hex, roughness: rough })); o.position.set(x, y, z + h / 2); o.rotation.z = turn; o.castShadow = o.receiveShadow = true; desk.add(o); return o; };
      put(840, 520, 24, 51, 0, 0, 0x8b8f97, -24, .7); put(148, 210, .8, -52, 14, .12, 0xf6f5f2);
      for (let i = 0; i < 15; i++) { const o = put(118, .7, .1, -52, 14, .12, 0xaeb2ba, .8); o.translateY(-82 + i * 12); o.castShadow = false; }
      const pencil = new THREE.Group(); pencil.position.set(8, -18, 4.3); pencil.rotation.z = .95; desk.add(pencil);
      for (const [r0, r1, l, x, hex] of [[3.6, 3.6, 120, 0, 0xe8421a], [.4, 3.6, 14, 67, 0xe8d3b0], [3.6, 3.6, 9, -64.5, 0xc4c8cf]]) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, l, 6), new THREE.MeshStandardMaterial({ color: hex, roughness: .6 })); o.rotation.z = -Math.PI / 2; o.position.x = x; o.castShadow = o.receiveShadow = true; pencil.add(o); }
      put(210, 24, 2, -48, 128, 0, 0xc9cdd4, 0, .45); for (let i = 0; i <= 40; i++) put(.6, i % 2 ? 5 : 9, .1, -148 + i * 5, i % 2 ? 118.7 : 120.7, 0, 0x22242a, 2).castShadow = false;
      const BULB = 80, FAR = 182, beam = new THREE.SpotLight(0xfff0dc, 0, 0, .7, .3, 0); beam.position.set(0, 0, 4 - BULB); beam.target.position.set(0, 0, 400); scene.add(beam, beam.target);
      beam.castShadow = true; beam.shadow.mapSize.set(1024, 1024); beam.shadow.camera.near = BULB + 12; beam.shadow.camera.far = 420; beam.shadow.bias = -.0008; beam.shadow.radius = 3;
      const glowBack = new THREE.PointLight(0xffe9cf, 0, 620, 0); glowBack.position.set(0, 0, FAR - 60); scene.add(glowBack);
      // Clear radius between the leaves for every 4 mm they slide, measured from the leaf in the CAD. They never quite meet.
      const GAP = [4, 4.9, 8, 11.6, 15.5, 19.3, 23.2, 27, 30.9, 34.8], gap = x => { const i = Math.min(8, Math.floor(x / 4)); return GAP[i] + (GAP[i + 1] - GAP[i]) * (x / 4 - i); };
      // The visible beam: starts at the edge of the opening and spreads as if from a bulb BULB mm behind it.
      const LONG = 222, light = new THREE.ShaderMaterial({
        uniforms: { r0: { value: 4 }, r1: { value: 10 }, len: { value: LONG } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        vertexShader: `uniform float r0, r1, len; varying float t; varying vec3 n, e;
          void main() { t = position.y + .5; vec2 d = normalize(position.xz); vec4 p = modelViewMatrix * vec4(d * mix(r0, r1, t), 4.2 + t * len, 1.);
            n = normalMatrix * normalize(vec3(d, -(r1 - r0) / len)); e = -p.xyz; gl_Position = projectionMatrix * p; }`,
        fragmentShader: `varying float t; varying vec3 n, e;
          void main() { float edge = pow(abs(dot(normalize(n), normalize(e))), 1.3); gl_FragColor = vec4(1., .96, .88, .34 * edge * (1. - .72 * t)); }` });
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 24, true), light); cone.frustumCulled = false; cone.renderOrder = 5; scene.add(cone);
      G.head.traverse(m => { if (m.isMesh) m.castShadow = false; });
      open.addEventListener('input', wake);
      toggle(below, 'Look up into the iris', 'Back to the desk', v => { const w = v ? VIEW.iris : VIEW.desk; goal.at.copy(w.at); Object.assign(goal, { yaw: w.yaw, pitch: w.pitch, dist: w.dist }); cfg.minPitch = w.lo; cfg.maxPitch = w.hi; desk.visible = !v; wake(); });
      let s = still ? 26 : 0;
      return dt => {
        const want = open.value / 100 * 36; s += (want - s) * (still ? 1 : Math.min(1, dt * 7));
        leaves.forEach(g => { g.position.x = -s; });
        const r = Math.hypot(42.5, s), slot = Math.atan2(-Math.sqrt(Math.max(0, r * r - 38 * 38)), 38), pin = Math.atan2(-42.5, -s) + Math.PI * 2;
        ring.rotation.z = -(pin - slot - (Math.PI * 1.5 + Math.atan2(Math.sqrt(42.5 ** 2 - 38 ** 2), 38)));
        const g = gap(clamp(s, 0, 36)); light.uniforms.r0.value = g; light.uniforms.r1.value = g * (BULB + LONG) / BULB;
        beam.intensity = 5.6 * g * g / (g * g + 150); beam.angle = Math.atan(g / BULB); glowBack.intensity = .5 * (g / 34.8) ** 2;
        const wide = gap(open.value / 100 * 36) * 2; $('l-open-o').value = Math.round(wide) + ' mm open, ' + Math.round(wide * (BULB + FAR - 4) / BULB / 10) + ' cm of light';
        return Math.abs(want - s) > .02;
      };
    }
  };
  makeStage($('lamp'), cfg);
}

/* ---------- Watch movement ----------
   Tooth counts are the ones in the design: 80/10, 64/8, 60/8, 70/7, and a 15-tooth escape wheel at 18,000 beats an hour. */
{
  const P = { barrel: V(27.51, 26.57, 0), ratchet: V(27.51, 26.57, 0), centre: V(0, 0, 0), third: V(-29.41, 8.43, 0), fourth: V(0, 0, 0), escape: V(-9.22, -28.38, 0), fork: V(-3.98, -41.36, 0), balance: V(1.27, -54.34, 0), spring: V(1.27, -54.34, 0) };
  const pace = $('w-pace'), FRONT = { at: V(0, 14, -8), yaw: -1.4, pitch: -1.0, dist: 930 }, INSIDE = { at: V(0, -3, 27), yaw: 2.2 - Math.PI * 2, pitch: 1.0, dist: 365 };
  makeStage($('watch'), {
    model: 'assets/watch.glb', pivots: P, radius: 190, fov: 28, dist: FRONT.dist, fit: 1.12, up: V(0, 0, -1), at: FRONT.at, yaw: FRONT.yaw, pitch: FRONT.pitch, shift: .17, drop: .06, minPitch: -1.5, maxPitch: 1.5,
    ambient: .35, sun: 2.3, sunFrom: V(.8, .5, -1.4), bounce: 0x6d7078, env: .85, envTurn: [-Math.PI / 2, 0, 0], panel: $('watch-panel'),
    setup({ scene, G, goal, cam, wake }) {
      // Light for the dial side, with shadows under the hands.
      const lamp = new THREE.DirectionalLight(0xffffff, 1.7); lamp.position.set(-160, 260, 420); lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.bias = -.0006; lamp.shadow.normalBias = .4; Object.assign(lamp.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 100, far: 900 }); scene.add(lamp);
      for (const n of ['glass', 'bglass']) G[n].traverse(o => { if (o.isMesh) { o.material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .07, roughness: .03, depthWrite: false }); o.castShadow = o.receiveShadow = false; } });
      // Opening it: turn it over, lift the back and rotor aside, drop the case away behind, then move in. Closing runs the same steps backwards.
      const OFF = { hs: [0, 560], hm: [0, 560], hh: [0, 560], glass: [0, 560], case: [0, 560], strap: [0, 560], dial: [0, 520], rotor: [-420, -40], bglass: [-420, -90], back: [-420, -90] }, inside = $('w-open'); let open = 0;
      toggle(inside, 'Look inside', 'Close it up', v => { if (v) Object.assign(goal, { yaw: INSIDE.yaw, pitch: INSIDE.pitch }); else goal.dist = FRONT.dist; $('w-bridge').hidden = !v; wake(); });
      const now = new Date(), start = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();     // starts at the visitor's own time
      const sp = G.spring.children.find(o => o.isMesh) || G.spring.children[0], pos = sp.geometry.attributes.position, m = sp.matrix.clone(), inv = m.clone().invert();
      // Hairspring: copy into plain floats so the coil can wind and unwind.
      const src = []; for (let i = 0; i < pos.count; i++) src.push(V(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m));
      sp.geometry = sp.geometry.clone(); sp.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3)); sp.position.set(0, 0, 0); sp.quaternion.identity(); sp.scale.set(1, 1, 1);
      const sPos = sp.geometry.attributes.position, rMax = Math.max(...src.map(v => Math.hypot(v.x, v.y))), out = src.reduce((a, v) => Math.hypot(v.x, v.y) > Math.hypot(a.x, a.y) ? v : a), rIn = 2.6;
      let t = 0;
      toggle($('w-bridge'), 'Hide the bridges', 'Show the bridges', v => { G.bridge.visible = !v; wake(); });
      pace.addEventListener('input', wake);
      return dt => {
        const p = [0, .1, 1, 20, 60][pace.value], label = ['stopped', 'slow motion, 1/10 speed', 'real time', '20 times faster', 'one hour a minute'];
        $('w-pace-o').value = label[pace.value];
        t += dt * p;
        const to = inside.getAttribute('aria-pressed') === 'true' ? 1 : 0; const was = open; open = still ? to : open + clamp(to - open, -dt / 2.2, dt / 2.2);
        if (to && was < .5 && open >= .5) { goal.at.copy(INSIDE.at); goal.dist = INSIDE.dist; }
        if (!to && was > .4 && open <= .4) { goal.at.copy(FRONT.at); Object.assign(goal, { yaw: FRONT.yaw, pitch: FRONT.pitch, dist: FRONT.dist }); }
        const e = clamp((open - .4) / .45, 0, 1), k = e * e * (3 - 2 * e); for (const n in OFF) { G[n].position.x = OFF[n][0] * k; G[n].position.z = OFF[n][1] * k; G[n].visible = e < .92; }
        const T = start + (p > 1 ? t : Math.floor(t * 5) / 5), turn = 2 * Math.PI; G.hh.rotation.z = -T / 43200 * turn; G.hm.rotation.z = -T / 3600 * turn; G.hs.rotation.z = -T / 60 * turn; G.rotor.rotation.z = (cam.yaw - FRONT.yaw) * .9;
        // Five beats a second. Each beat frees half an escape tooth: 12 degrees.
        const beats = t * 5, n = Math.floor(beats), f = beats - n, blur = p > 5;
        const swing = Math.sin(beats * Math.PI) * 3.3, half = clamp((f < .5 ? f : f - 1) / .07, -1, 1);
        const esc = (blur ? beats : n + clamp(f / .07, 0, 1)) * 12 * rad, dir = 1;
        G.escape.rotation.z = dir * esc;
        const four = esc * 7 / 70, third = four * 8 / 60, cen = third * 8 / 64, bar = cen * 10 / 80;
        G.fourth.rotation.z = -dir * four; G.third.rotation.z = dir * third; G.centre.rotation.z = -dir * cen; G.barrel.rotation.z = dir * bar;
        const side = n % 2 ? -1 : 1;
        G.fork.rotation.z = (blur ? 0 : (f < .5 ? side * half : -side * half)) * 5.5 * rad;
        const th = blur ? Math.sin(t * 9) * 3 : swing; G.balance.rotation.z = th;
        for (let i = 0; i < src.length; i++) { const v = src[i], r = Math.hypot(v.x, v.y), k = th * clamp(1 - (r - rIn) / (rMax - rIn), 0, 1) * .5, c = Math.cos(k), s = Math.sin(k); sPos.setXYZ(i, v.x * c - v.y * s, v.x * s + v.y * c, v.z); }
        sPos.needsUpdate = true;
        return p > 0 || open !== to;
      };
    }
  });
}
