// Hand tracker, browser version: a webcam (or the recorded sample) drives the tendon hand, joint by joint.
import * as THREE from 'three';
import { makeStage, ghost, still, V, $ } from './viewer.js';
import { RIG } from './rig.js';
import { chain, place } from './fingers.js';
import { pointer } from './pointer.js';

const rad = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17, 0], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const tray = $('t-tray'), again = $('t-try'), cam = $('t-cam'), ctx = cam.getContext('2d'), say = $('t-say'), go = $('t-go'), keys = Object.fromEntries([...document.querySelectorAll('#t-keys i')].map(e => [e.dataset.k, e]));

// What the hand should do: spread and three bends for each finger, in degrees, then the thumb's swing and three bends.
const want = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], now = want.map(f => [...f]);
let wake = () => {}, flip = false, fist = false, pinch = false, maybe = '', since = 0, opened = -1e3;

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
// How far the finger bends at point j on its way from i to k.
const bend = (p, i, j, k) => a.subVectors(p[j], p[i]).angleTo(b.subVectors(p[k], p[j])) / rad;

function read(p, flat) {
  const palm = p[0].distanceTo(p[9]), side = c.subVectors(p[5], p[17]).normalize().clone();
  for (let f = 0; f < 4; f++) {
    const m = 5 + f * 4, k = clamp(bend(p, 0, m, m + 1) - 14, 0, 88), open = 1 - clamp(k / 50, 0, 1);
    // Sideways lean of the finger, measured across the palm.
    const lean = Math.asin(clamp(a.subVectors(p[m + 1], p[m]).normalize().dot(side), -1, 1)) / rad;
    const rest = [6, 1, -4, -10][f];
    want[f] = [clamp((lean - rest) * .7 + [5, 1, -3, -7][f], -14, 14) * open, k, clamp(bend(p, m, m + 1, m + 2) - 4, 0, 105), clamp(bend(p, m + 1, m + 2, m + 3) - 3, 0, 75)];
  }
  want[4] = [clamp(1.25 - p[4].distanceTo(p[17]) / palm, 0, 1) * 95, clamp(bend(p, 0, 1, 2) - 18, 0, 45), clamp(bend(p, 1, 2, 3) - 6, 0, 60), clamp(bend(p, 2, 3, 4) - 4, 0, 65)];
  // Closed fist, or thumb touching the index finger. The gap to let go is wider than the gap to grab, so it doesn't flicker.
  const size = Math.hypot(flat[0].x - flat[9].x, flat[0].y - flat[9].y), shut = [8, 12, 16, 20].every(t => p[t].distanceTo(p[0]) < p[t - 2].distanceTo(p[0]) * 1.02), gap = p[4].distanceTo(p[8]) / palm;
  // A gesture has to last a moment before it counts, and a pinch can't start while a fist is opening.
  const t = performance.now(), pose = shut ? 'fist' : gap < (pinch ? .46 : .32) && t - opened > 300 ? 'pinch' : '';
  if (pose !== maybe) { maybe = pose; since = t; }
  if (t - since > 70) { if (fist && pose !== 'fist') opened = t; fist = pose === 'fist'; pinch = pose === 'pinch' && t - opened > 300; }
  // Mirror the robot when needed, so its thumb is on the same side as the hand in the picture.
  const across = (flat[5].x - flat[17].x) / size; if (Math.abs(across) > .25) flip = across > 0;
  wake();
}
const show = k => { for (const n in keys) keys[n].classList.toggle('on', n === k); };

function draw(flat, w, h, ox = 0, oy = 0) {
  ctx.lineWidth = cam.width / 110; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff';
  for (const l of BONES) { ctx.beginPath(); l.forEach((i, n) => ctx[n ? 'lineTo' : 'moveTo'](ox + flat[i].x * w, oy + flat[i].y * h)); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(ox + flat[8].x * w, oy + flat[8].y * h, cam.width / 34, 0, 7); ctx.stroke();
  ctx.fillStyle = '#e8421a'; for (const q of flat) { ctx.beginPath(); ctx.arc(ox + q.x * w, oy + q.y * h, cam.width / 75, 0, 7); ctx.fill(); }
}

makeStage($('track'), {
  model: 'assets/tendon.glb', radius: 170, fov: 26, up: V(1, 0, 0), at: V(-70, -5, -6), dist: innerWidth > 820 ? 1000 : 840, fit: .95, yaw: .32, pitch: .1, minPitch: -.9, maxPitch: 1.2, shift: .13, drop: .04, ambient: .85, sun: 2.4, sunFrom: V(1.2, 1.3, .6), bounce: 0x8d9097, env: .55, envTurn: [0, 0, 0],
  setup({ G, wake: w, el }) {
    wake = w; ghost(G.fshell, true, .13);
    const fingers = chain(G, RIG.tendon, (i, k) => 't' + i + '_' + ['base', 'prox', 'mid', 'dist'][k]), canvas = el.querySelector('canvas');
    return dt => {
      const k = still ? 1 : 1 - Math.exp(-dt * 16); let far = 0;
      want.forEach((f, i) => f.forEach((v, j) => { far = Math.max(far, Math.abs(v - now[i][j])); now[i][j] += (v - now[i][j]) * k; }));
      fingers.forEach((f, i) => {
        const [s, x, y, z] = now[i];
        place(f, i === 4 ? [s * rad, (x - 8) * rad, (y - 14) * rad, (z - 14) * rad] : [s * rad, (x - 8) * rad, (y - 16) * rad, (z - 16) * rad]);
        [s / 14, x / 88, y / 100, z / 75].forEach((v, j) => { const n = G['n' + (i * 4 + j)]; if (n) n.position.x = 6 - 14 * clamp(j ? v : i === 4 ? s / 95 : .5 - v / 2, 0, 1); });
      });
      canvas.style.transformOrigin = (innerWidth > 820 ? 63 : 50) + '% 50%'; canvas.style.transform = flip ? 'scaleX(-1)' : ''; el.dataset.flip = flip ? 1 : '';
      return far > .1;
    };
  },
});

/* ---------- The recorded sample ---------- */
let sample = null, live = false, visible = false, clock = 0, lastT = 0;
const P3 = Array.from({ length: 21 }, () => new THREE.Vector3()), P2 = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
function play(t) {
  if (!visible || live) return;
  requestAnimationFrame(play); if (!sample) return;
  clock += Math.max(0, Math.min(.1, (t - lastT) / 1000)); lastT = t;
  const at = clock * 12.5, n = sample.length, i = Math.floor(at) % n, f = at % 1, A = sample[i], B = sample[(i + 1) % n], mix = j => A[j] + (B[j] - A[j]) * f;
  for (let q = 0; q < 21; q++) { P2[q].x = mix(q * 5) / 1000; P2[q].y = mix(q * 5 + 1) / 1000; P3[q].set(mix(q * 5 + 2), mix(q * 5 + 3), mix(q * 5 + 4)); }
  ctx.fillStyle = '#26282d'; ctx.fillRect(0, 0, cam.width, cam.height);
  const h = cam.height * 2.1, w = h * 620 / 1080; draw(P2, w, h, (cam.width - w) / 2, -cam.height * .52);
  read(P3, P2); show(fist ? 'scroll' : pinch ? 'click' : 'move');
}

/* ---------- Your hand as the mouse ---------- */
// Same idea as the Python app: the index fingertip moves the pointer, and a pinch holds the button until you let go.
// The middle of the camera picture covers the whole window, so you don't have to reach for the corners.
const across = v => clamp((v - .14) / .72, 0, 1), downward = v => clamp((v - .14) / .56, 0, 1);
let px = null, py = 0, grab = null, stuck = null;
function steer(flat) {
  if (fist) {
    // A fist grabs the page. Move it up or down to scroll.
    pointer.up(true); stuck = null; const at = flat[9].y;
    if (grab != null) { grab.v += ((at - grab.y) - grab.v) * .5; pointer.scroll(-grab.v * innerHeight * 3.2); grab.y = at; } else grab = { y: at, v: 0 };
    return show('scroll');
  }
  grab = null;
  const tx = across(flat[8].x) * innerWidth, ty = downward(flat[8].y) * innerHeight;
  if (px == null) { px = tx; py = ty; }
  // Steady when the hand is slow, quick when it moves far.
  const k = clamp(.22 + Math.hypot(tx - px, ty - py) / innerWidth * 2.2, .22, .75); px += (tx - px) * k; py += (ty - py) * k;
  if (pinch && !stuck) { stuck = { x: px, y: py, free: false }; pointer.down(); }
  // Pinching nudges the fingertip, so hold still until the hand clearly moves.
  if (stuck && !stuck.free && Math.hypot(px - stuck.x, py - stuck.y) > 26) { stuck.free = true; stuck.dx = stuck.x - px; stuck.dy = stuck.y - py; }
  if (!stuck) pointer.move(px, py); else if (stuck.free) pointer.move(px + stuck.dx, py + stuck.dy);
  if (!pinch && stuck) { pointer.up(); stuck = null; }
  show(stuck ? stuck.free ? 'drag' : 'click' : 'move');
}
function letGo() { pointer.hide(); px = grab = stuck = null; pinch = fist = false; show(''); }

/* ---------- The webcam ---------- */
const video = document.createElement('video'); video.playsInline = true; video.muted = true;
let hands = null, stream = null, busy = false, miss = 0;
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('load')); document.head.append(s); });
function result(r) {
  if (!live) return;
  const w = cam.width, h = cam.height; ctx.drawImage(r.image, 0, 0, w, h);
  const flat = r.multiHandLandmarks?.[0], real = r.multiHandWorldLandmarks?.[0];
  if (!flat || !real) { if (performance.now() - miss > 300) { say.textContent = 'Hold one hand up, palm to the camera.'; letGo(); } return; }
  miss = performance.now(); say.textContent = 'Point to move. Pinch to click or drag. Close your fist and move it to scroll.';
  ctx.fillStyle = 'rgba(20,21,24,.35)'; ctx.fillRect(0, 0, w, h); draw(flat, w, h);
  real.forEach((q, i) => P3[i].set(q.x, q.y, q.z).multiplyScalar(1000)); read(P3, flat); pointer.show(); steer(flat);
}
async function look() {
  if (!live) return;
  requestAnimationFrame(look);
  if (busy || video.readyState < 2) return;
  busy = true; try { await hands.send({ image: video }); } catch (e) { stop('Hand tracking stopped working. Reload the page to try again.'); } busy = false;
}
function stop(why) {
  live = false; stream?.getTracks().forEach(t => t.stop()); stream = null; go.textContent = 'Use my camera'; go.setAttribute('aria-pressed', false); go.disabled = false;
  say.textContent = why || 'This is a recorded hand. Turn on your camera to use yours.'; letGo(); tray.classList.remove('away'); again.hidden = true; lastT = performance.now(); requestAnimationFrame(play);
}
go.addEventListener('click', async () => {
  if (live) return stop();
  go.disabled = true; say.textContent = 'Asking for your camera…';
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } }); }
  catch (e) { return stop(e && e.name === 'NotFoundError' ? 'No camera found, so the recorded hand is still playing.' : 'The camera is blocked here, so the recorded hand is still playing.'); }
  try {
    video.srcObject = stream; await video.play(); say.textContent = 'Loading the hand model, about 16 MB…';
    if (!hands) {
      if (!window.Hands) await script('vendor/hands/hands.js');
      hands = new window.Hands({ locateFile: f => new URL('vendor/hands/' + f, document.baseURI).href });
      hands.setOptions({ selfieMode: true, maxNumHands: 1, modelComplexity: 1, minDetectionConfidence: .6, minTrackingConfidence: .5 });
      hands.onResults(result); await hands.initialize();
    }
    cam.height = Math.round(cam.width * video.videoHeight / video.videoWidth);
    live = true; again.hidden = false; go.disabled = false; go.textContent = 'Stop the camera'; go.setAttribute('aria-pressed', true); say.textContent = 'Hold one hand up, palm to the camera.'; look();
  } catch (e) { console.warn(e); hands = null; stop('The hand model could not load here, so the recorded hand is still playing.'); }
});

again.addEventListener('click', () => scrollTo({ top: 0, behavior: 'instant' }));
$('t-stop').addEventListener('click', () => stop());
addEventListener('keydown', e => { if (live && e.key === 'Escape') stop(); });
new IntersectionObserver(async es => {
  const was = visible; visible = es[es.length - 1].isIntersecting; tray.classList.toggle('away', live && !visible);
  if (visible && !was) { if (!sample) sample = await fetch('assets/sample-hand.json').then(r => r.json()).catch(() => null); lastT = performance.now(); if (!live) requestAnimationFrame(play); }
}).observe($('track'));
