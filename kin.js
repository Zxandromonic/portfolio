// Arm geometry and the six-joint inverse kinematics. Pivots and axes are measured from the CAD (meters, Z up).
import * as THREE from 'three';
import { clash } from './clash.js';

export const V = (x, y, z) => new THREE.Vector3(x, y, z), rad = Math.PI / 180;
export const Z = V(0, 0, 1);
export const AX = V(.4226, .9063, 0).normalize();     // shoulder, elbow and wrist axis, and the way the jaws slide
export const SH = V(.0143, .0309, .2696), EL = V(.0625, .0128, .4105), WR = V(-.1276, .0220, .5339);
export const FR = V(-.0448, .0208, .4812), FA = V(-.7424, .3462, .5736).normalize();    // forearm roll
export const HR = V(-.2255, .0258, .4581), HA = V(-.6943, .3237, -.6428).normalize();   // hand roll, also where the hand points
export const TIP = V(-.3236, .0753, .3669);
// Limits checked against the CAD. Past about -90 degrees the wrist would swing the hand into the forearm.
export const LIM = { yaw: [-170, 170], sh: [-60, 75], el: [-70, 80], fr: [-170, 170], wr: [-80, 110], hr: [-170, 170], grip: [0, 100] };
export const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));

const F = V(-.9063, .4226, 0), flat = (a, b) => { const d = b.clone().sub(a); return [d.dot(F), d.z]; };
const [u1, w1] = flat(SH, EL), [u2, w2] = flat(EL, WR), [u3, w3] = flat(WR, TIP);
const L1 = Math.hypot(u1, w1), L2 = Math.hypot(u2, w2), A1 = Math.atan2(w1, u1), A2 = Math.atan2(w2, u2);
const L3 = Math.hypot(u3, w3), A3 = Math.atan2(w3, u3), SIDE = TIP.dot(AX), SPIN = Math.sign(F.x * AX.y - F.y * AX.x);
export const REACH = L1 + L2 + L3;
// Base zero faces the front of the scene, so the end stop is at the back.
export const FRONT = 93;
const HOME = Math.atan2(F.y, F.x) + FRONT * rad, norm = v => ((v / rad + 540) % 360 + 360) % 360 - 180;
const KEYS = ['yaw', 'sh', 'el', 'fr', 'wr', 'hr'], POINT = [V(0, 0, 0), SH, EL, FR, WR, HR], AXIS = [Z, AX, AX, FA, AX, HA];

// True when a pose would put the arm through itself or the floor. The base turn doesn't matter, so leave it out.
const MM = POINT.map(p => p.clone().multiplyScalar(1000));
export const hits = q => clash('d', MM, AXIS, KEYS.map((k, i) => (i ? q[k] : 0) * rad));

// Where the hand ends up for a set of joint angles, plus each joint's axis and position in the room.
export function forward(q) {
  const R = new THREE.Quaternion(), t = V(0, 0, 0), axes = [], pts = [];
  KEYS.forEach((k, i) => {
    const a = AXIS[i].clone().applyQuaternion(R), p = POINT[i].clone().applyQuaternion(R).add(t);
    axes.push(a); pts.push(p);
    const r = new THREE.Quaternion().setFromAxisAngle(a, (q[k] + (i ? 0 : FRONT)) * rad);
    t.sub(p).applyQuaternion(r).add(p); R.premultiply(r);
  });
  return { R, axes, pts, tip: TIP.clone().applyQuaternion(R).add(t) };
}

// The hand would like to point down near the floor and level out as it goes up.
const lean = h => (-70 + 75 * Math.min(1, h / .6)) * rad;

// First guess: keep the arm in one flat plane, using only base, shoulder, elbow and wrist.
// If the hand can't hold the angle it wants there, use the closest one that works.
function planar(p) {
  const r = Math.max(.12, Math.hypot(p.x, p.y)), u = Math.sqrt(r * r - SIDE * SIDE), want = lean(p.z);
  const at = tilt => {
    const x = u - Math.cos(tilt) * L3, z = p.z - Math.sin(tilt) * L3 - SH.z, D = Math.hypot(x, z);
    const d = Math.min(L1 + L2 - .004, Math.max(.12, D)), a = Math.atan2(z, x);
    const c = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
    const t1 = a + c, t2 = Math.atan2(Math.sin(a) * d - Math.sin(t1) * L1, Math.cos(a) * d - Math.cos(t1) * L1);
    const raw = { sh: norm(t1 - A1), el: norm(t2 - A2 - (t1 - A1)), fr: 0, hr: 0 }, q = { ...raw };
    raw.wr = norm(tilt - A3 - (raw.sh + raw.el) * rad);
    let miss = Math.abs(D - d) * 1000;
    for (const k of ['sh', 'el', 'wr']) { q[k] = clamp(raw[k], LIM[k]); miss += Math.abs(raw[k] - q[k]); }
    q.yaw = clamp(norm(Math.atan2(p.y, p.x) - HOME - Math.atan2(SIDE * SPIN, u)), LIM.yaw);
    return { q, tilt, miss };
  };
  let best = null;
  for (let o = 0; o <= 100; o += 2) for (const g of o ? [1, -1] : [1]) {
    const t = at(want + g * o * rad); if (!best || t.miss < best.miss - .5) best = t;
    if (best.miss < .5) return best;
  }
  return best;
}

function solve6(A, b) {
  for (let i = 0; i < 6; i++) {
    let m = i; for (let r = i + 1; r < 6; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = i + 1; r < 6; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < 6; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  for (let i = 5; i >= 0; i--) { for (let c = i + 1; c < 6; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; }
  return b;
}

// Put the fingertips at p with the hand turned toward `face` (a heading in radians) and the jaws level.
// Start from the flat pose and turn the hand a little at a time, solving all six joints at each step.
// The rolls make up the difference between where the arm swings and where the hand looks.
// Stop at the last step that still reaches the point inside the joint limits.
function toward(p, face) {
  const target = V(p.x, p.y, Math.max(.03, p.z)), base = V(0, 0, SH.z), far = target.clone().sub(base);
  if (far.length() > REACH * .95) target.copy(far.setLength(REACH * .95).add(base));
  const { q: start, tilt } = planar(target), looks = HA.clone().applyQuaternion(forward(start).R), out = Math.atan2(looks.y, looks.x), full = norm(face - out) * rad;
  const STEPS = 48, W = .12, c = Math.cos(tilt);     // W weighs a radian of hand angle against a meter of position
  let good = start; const steps = [start];
  for (let s = 0; s <= STEPS; s++) {
    const yaw = out + full * s / STEPS, q = { ...good }; let off = 1;
    const a = V(Math.cos(yaw) * c, Math.sin(yaw) * c, Math.sin(tilt)), j = V(-Math.sin(yaw), Math.cos(yaw), 0).multiplyScalar(SPIN);
    for (let n = 0; n < 8; n++) {
      const f = forward(q), dp = target.clone().sub(f.tip), ha = HA.clone().applyQuaternion(f.R), hj = AX.clone().applyQuaternion(f.R);
      const dw = ha.clone().cross(a).add(hj.clone().cross(j)).multiplyScalar(.5 * W);
      off = dp.length() + dw.length(); if (off < .002) break;
      const e = [dp.x, dp.y, dp.z, dw.x, dw.y, dw.z];
      const J = f.axes.map((x, i) => { const l = x.clone().cross(f.tip.clone().sub(f.pts[i])); return [l.x, l.y, l.z, x.x * W, x.y * W, x.z * W]; });
      const M = e.map((_, r) => e.map((_, k) => J.reduce((t, col) => t + col[r] * col[k], r === k ? 1e-5 : 0)));
      const y = solve6(M, e);
      KEYS.forEach((k, i) => { const d = J[i].reduce((t, v, r) => t + v * y[r], 0) / rad; q[k] = clamp(q[k] + Math.max(-10, Math.min(10, d)), LIM[k]); });
    }
    if (off > .006 || KEYS.some(k => Math.abs(q[k] - good[k]) > 25)) { if (s) break; } else steps.push(good = q);
  }
  // If turning the hand that far would hit something, turn it less.
  for (let i = steps.length - 1; i >= 0; i -= 6) if (!hits(steps[i])) return steps[i];
  return start;
}

// The closest pose to p that keeps the arm clear of itself: if p is too close to the body, back the hand off, outward and up.
export function reach(p, face) {
  const out = V(p.x, p.y, 0); if (out.length() < .01) out.set(Math.cos(face), Math.sin(face), 0); out.normalize();
  let q;
  for (let k = 0; k <= 9; k++) { q = toward(p.clone().addScaledVector(out, k * .035).add(V(0, 0, k > 4 ? (k - 4) * .035 : 0)), face); if (!hits(q)) return q; }
  return null;
}

// Is the straight move from one pose to another clear the whole way?
const MOVE = ['sh', 'el', 'fr', 'wr', 'hr'];
export function clear(a, b) {
  const n = Math.max(2, Math.ceil(Math.max(...MOVE.map(k => Math.abs(a[k] - b[k]))) / 7)), q = {};
  for (let i = 1; i <= n; i++) { for (const k of MOVE) q[k] = a[k] + (b[k] - a[k]) * i / n; if (hits(q)) return false; }
  return true;
}
