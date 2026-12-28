// Small shared 3D stage: loads a model, lets you drag to turn it, and only draws while it's on screen.
import * as THREE from 'three';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';
import { RoomEnvironment } from './vendor/environments/RoomEnvironment.js';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const $ = id => document.getElementById(id);

export function makeStage(el, opt) {
  const canvas = el.querySelector('canvas');
  let api = null, visible = false, running = false, last = 0;

  async function load() {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.NeutralToneMapping;
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = opt.env ?? .35;
    scene.environmentRotation.set(...(opt.envTurn || [Math.PI / 2, 0, 0]));
    const camera = new THREE.PerspectiveCamera(opt.fov || 28, 1, 1, 6000);
    const up = (opt.up || V(0, 0, 1)).clone().normalize();
    camera.up.copy(up);
    const sky = new THREE.HemisphereLight(0xffffff, opt.bounce || 0x8a90b8, opt.ambient ?? 2.1); sky.position.copy(up);
    const sun = new THREE.DirectionalLight(0xffffff, opt.sun ?? 2.4), r = opt.radius;
    sun.position.copy(opt.sunFrom || V(-1, -.7, 2)).multiplyScalar(r * 2); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -.0006; sun.shadow.normalBias = r * .004;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r * .1, far: r * 8 });
    scene.add(sky, sun);

    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(opt.model), G = {}, meshes = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
    // Every node is named group__part. Each group gets a pivot so it can move on its own.
    for (const m of meshes) {
      const name = (/__/.test(m.name) ? m.name : m.parent.name).split('__')[0];
      if (!G[name]) {
        const g = G[name] = new THREE.Group(), at = (opt.pivots && opt.pivots[name]) || V(0, 0, 0);
        g.position.copy(at); g.userData.home = at.clone(); scene.add(g); g.updateMatrixWorld(true);
      }
      m.castShadow = m.receiveShadow = true; m.material.side = THREE.DoubleSide;
      G[name].attach(m);
    }

    const cam = { yaw: opt.yaw, pitch: opt.pitch, dist: opt.dist, at: opt.at.clone() }, goal = { ...cam, at: cam.at.clone() };
    const e1 = V(0, 0, 0), e2 = V(0, 0, 0);
    e1.copy(Math.abs(up.x) < .8 ? V(1, 0, 0) : V(0, 1, 0)); e1.addScaledVector(up, -e1.dot(up)).normalize(); e2.crossVectors(up, e1);
    const place = k => {
      for (const n of ['yaw', 'pitch', 'dist']) cam[n] += (goal[n] - cam[n]) * k;
      cam.at.lerp(goal.at, k);
      const c = Math.cos(cam.pitch), d = cam.dist * Math.max(1, (opt.fit || 1.5) / camera.aspect);
      camera.position.copy(cam.at).addScaledVector(e1, Math.cos(cam.yaw) * c * d).addScaledVector(e2, Math.sin(cam.yaw) * c * d).addScaledVector(up, Math.sin(cam.pitch) * d);
      camera.lookAt(cam.at);
    };
    const size = () => {
      const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // On wide screens, leave the left side free for the text.
      if (opt.shift && innerWidth > 820) camera.setViewOffset(w, h, -w * opt.shift, h * (opt.drop || 0), w, h); else camera.clearViewOffset();
      camera.updateProjectionMatrix(); wake();
    };

    let from = null;
    el.addEventListener('pointerdown', e => { if (e.button) return; from = [e.clientX, e.clientY, goal.yaw, goal.pitch]; el.classList.add('held'); try { canvas.setPointerCapture(e.pointerId); } catch {} });
    el.addEventListener('pointermove', e => {
      if (!from) return;
      if (opt.turn) opt.turn((e.clientX - from[0]) * .008 - (from[4] || 0)), from[4] = (e.clientX - from[0]) * .008;
      else goal.yaw = from[2] - (e.clientX - from[0]) * .008 * (el.dataset.flip ? -1 : 1);
      if (e.pointerType === 'mouse') goal.pitch = Math.min(opt.maxPitch ?? 1.35, Math.max(opt.minPitch ?? .05, from[3] + (e.clientY - from[1]) * .006));
      wake();
    });
    const drop = () => { from = null; el.classList.remove('held'); };
    addEventListener('pointerup', drop); addEventListener('pointercancel', drop);

    api = { THREE, scene, camera, renderer, G, goal, cam, wake, el };
    const tick = opt.setup(api);
    api.frame = t => {
      const dt = Math.max(0, Math.min(.05, (t - last) / 1000)); last = t;
      place(still ? 1 : 1 - Math.exp(-dt * 8));
      const busy = tick(dt);
      renderer.render(scene, camera);
      const moving = Math.abs(goal.yaw - cam.yaw) + Math.abs(goal.pitch - cam.pitch) + Math.abs(goal.dist - cam.dist) / 100 + goal.at.distanceTo(cam.at) / 100 > .001;
      if (visible && (busy || moving)) requestAnimationFrame(api.frame); else running = false;
    };
    place(1); size(); new ResizeObserver(size).observe(el);
    el.classList.add('on');
    if (opt.panel) opt.panel.hidden = false;
  }
  function wake() { if (api && api.frame && visible && !running) { running = true; last = performance.now(); requestAnimationFrame(api.frame); } }

  let started = false;
  new IntersectionObserver(es => {
    visible = es[es.length - 1].isIntersecting;
    if (visible && !started) { started = true; load().then(wake).catch(e => console.warn('3D view not available:', e)); }
    wake();
  }, { rootMargin: '200px' }).observe(el);
}

export function toggle(btn, on, off, fn) {
  btn.addEventListener('click', () => {
    const v = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', v); btn.textContent = v ? off : on; fn(v);
  });
}
export function ghost(group, on, opacity = .14) {
  group.traverse(m => {
    if (!m.isMesh) return;
    if (!m.userData.own) { m.material = m.material.clone(); m.userData.own = true; }
    Object.assign(m.material, { transparent: on, opacity: on ? opacity : 1, depthWrite: !on, needsUpdate: true });
    m.castShadow = !on;
  });
}
