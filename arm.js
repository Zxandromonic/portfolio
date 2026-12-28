// Interactive robot arm. The model is split at its six joints; kin.js has the pivots and the motion math.
import * as THREE from 'three';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';

import { V, Z, AX, SH, EL, WR, FR, FA, HR, HA, REACH, FRONT, rad, reach as solve, hits, clear } from './kin.js';

const CAM = V(-.35, -.88, .42), FACE = Math.atan2(CAM.y, CAM.x);     // where the viewer stands
const stage = document.getElementById('stage'), canvas = document.getElementById('arm'), panel = document.getElementById('panel');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const goal = { grip: 0, ...solve(V(-.39, -.17, .3), FACE) }, now = { yaw: -20, sh: 40, el: -45, fr: -20, wr: 40, hr: 60, grip: 0 };
async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, .1, 20);
  camera.up.copy(Z);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8b9099, 1.45));
  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.position.set(-.9, -1.1, 1.9); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -.0004; sun.shadow.normalBias = .002;
  Object.assign(sun.shadow.camera, { left: -.7, right: .7, top: .7, bottom: -.7, near: .5, far: 4 });
  scene.add(sun);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ color: 0x1a1c20, opacity: .3 }));
  floor.receiveShadow = true; floor.position.z = -.0035; scene.add(floor);

  // Scribed layout: full reach, a tick every 10 degrees, and centerlines.
  const pts = [], add = (a, b) => pts.push(a, b), P = (r, d) => V(Math.cos(d * rad) * r, Math.sin(d * rad) * r, -.002);
  const R = REACH;
  for (let d = 0; d < 360; d += 3) { add(P(R, d), P(R, d + 3)); add(P(.14, d), P(.14, d + 3)); }
  for (let d = 0; d < 360; d += 10) add(P(R, d), P(R - (d % 90 ? d % 30 ? .012 : .022 : .05), d));
  for (let d = 0; d < 360; d += 90) add(P(.12, d), P(.2, d));
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x747a84, transparent: true, opacity: .8 })));

  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('assets/arm.glb');
  const pivot = (parent, at) => { const g = new THREE.Group(); g.position.copy(at); parent.add(g); g.updateWorldMatrix(true, false); return g; };
  const l0 = pivot(scene, V(0, 0, 0)), l1 = pivot(l0, V(0, 0, 0)), l2 = pivot(l1, SH), l3 = pivot(l2, EL.clone().sub(SH));
  const l4 = pivot(l3, FR.clone().sub(EL)), l5 = pivot(l4, WR.clone().sub(FR)), l6 = pivot(l5, HR.clone().sub(WR));
  const fa = pivot(l6, V(0, 0, 0)), fb = pivot(l6, V(0, 0, 0)), G = { l0, l1, l2, l3, l4, l5, l6, fa, fb };
  const shells = [], meshes = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) {
    const n = (/__/.test(m.name) ? m.name : m.parent.name).split('__');
    m.castShadow = m.receiveShadow = true;
    m.material = m.material.clone(); m.material.side = THREE.DoubleSide;
    if (n[1] === 'shell') shells.push(m);
    G[n[0]].attach(m);
  }

  const pose = () => {
    l1.quaternion.setFromAxisAngle(Z, (now.yaw + FRONT) * rad);
    l2.quaternion.setFromAxisAngle(AX, now.sh * rad);
    l3.quaternion.setFromAxisAngle(AX, now.el * rad);
    l4.quaternion.setFromAxisAngle(FA, now.fr * rad);
    l5.quaternion.setFromAxisAngle(AX, now.wr * rad);
    l6.quaternion.setFromAxisAngle(HA, now.hr * rad);
    const t = now.grip / 100 * .0145;
    fa.position.copy(AX).multiplyScalar(-t); fb.position.copy(AX).multiplyScalar(t);
  };

  function size() {
    const w = stage.clientWidth, h = stage.clientHeight, wide = innerWidth > 820;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const d = wide ? 2.2 : Math.max(1.9, 1.95 / Math.min(1, camera.aspect));
    camera.position.set(CAM.x * d, CAM.y * d, CAM.z * d + .22);
    camera.lookAt(0, 0, wide ? .27 : .3);
    // On wide screens the arm sits right of the name.
    if (wide) camera.setViewOffset(w, h, -w * .245, h * .06, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix(); wake();
  }

  const UP = { sh: 5, el: 0, fr: 0, wr: 25 };
  let running = false, last = 0, spot = null, via = null, tries = 0;
  function wake() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  function frame(t) {
    const k = still ? 1 : 1 - Math.exp(-Math.max(0, Math.min(.05, (t - last) / 1000)) * 9); last = t;
    // However many times the pointer moved since the last picture, only the latest spot counts.
    if (spot) { const q = solve(spot, FACE); if (q) Object.assign(goal, q); spot = null; }
    const step = to => { const q = { ...now }; for (const a in goal) q[a] += (to[a] - now[a]) * k; return q; };
    let next = step(via || goal);
    if (via && (++tries > 40 || clear(now, goal))) { via = null; next = step(goal); }
    if (hits(next) && !hits(now)) {
      // Something is in the way: fold up the part that's blocked, then carry on.
      tries = 0; next = { ...now, yaw: next.yaw, grip: next.grip }; via = null;
      for (const v of [{ ...goal, ...UP, hr: now.hr }, { ...now, ...UP }, { ...now, wr: UP.wr }, { ...now, sh: UP.sh }, { ...now, el: UP.el }]) { v.yaw = goal.yaw; v.grip = goal.grip; const q = step(v); if (!hits(q)) { via = v; next = q; break; } }
    }
    let far = 0; for (const a in goal) { far = Math.max(far, Math.abs(next[a] - now[a]) / k); now[a] = next[a]; }
    pose(); renderer.render(scene, camera);
    if (far > .05) requestAnimationFrame(frame); else running = false;
  }

  const ray = new THREE.Raycaster(), hit = V(0, 0, 0), plane = new THREE.Plane();
  function aim(e) {
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), camera);
    const n = V(camera.position.x, camera.position.y, 0).normalize();
    plane.setFromNormalAndCoplanarPoint(n, n.clone().multiplyScalar(.3));
    if (ray.ray.intersectPlane(plane, hit)) { spot = hit.clone(); wake(); }
  }
  let down = null;
  stage.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || down) aim(e); });
  stage.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  addEventListener('pointerup', e => {
    if (down && e.target === canvas && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) { goal.grip = goal.grip > 50 ? 0 : 100; wake(); }
    down = null;
  });
  addEventListener('pointercancel', () => { down = null; });
  xray.addEventListener('click', () => {
    const on = xray.getAttribute('aria-pressed') !== 'true';
    xray.setAttribute('aria-pressed', on); xray.textContent = on ? 'Hide the drives' : 'Show the drives';
    for (const m of shells) Object.assign(m.material, { transparent: on, opacity: on ? .16 : 1, depthWrite: !on, needsUpdate: true });
    wake();
  });
  if (matchMedia('(pointer: coarse)').matches) how.textContent = 'Drag sideways on the arm to steer it. Tap to close the gripper.';

  if (still) Object.assign(now, goal);
  panel.hidden = false; size();
  new ResizeObserver(size).observe(stage);
  stage.classList.add('on');
}

// If WebGL or the model isn't available, the still picture stays up.
start().catch(e => console.warn('Arm viewer not available:', e));
