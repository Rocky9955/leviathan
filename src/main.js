import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { U } from './shared.js';
import { createWhale } from './whale.js';
import { createCity } from './city.js';
import { createSky } from './sky.js';
import { createLife } from './life.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); }
catch (e) { $('err').style.display = 'grid'; throw e; }
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 2000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.045;
controls.enablePan = false; controls.minDistance = 9; controls.maxDistance = 75;
controls.minPolarAngle = 0.5; controls.maxPolarAngle = 1.72;

const whale = createWhale(), city = createCity(), sky = createSky(), life = createLife(), audio = createAudio();
const body = new THREE.Group();           // whale and city roll together
body.add(whale.group, city.group);
scene.add(sky.group, body, life.group);

// ---------- extras: each is optional, a broken one is skipped ----------
const EXTRAS = ['waterfalls', 'train', 'jellies', 'pod', 'fireworks'];
const extras = [];
await Promise.all(EXTRAS.map(async (n) => {
  try { const m = await import(`./${n}.js`), x = m.create(); (m.attach === 'body' ? body : scene).add(x.group); x.name = n; extras.push(x); }
  catch (e) { console.warn('skipped', n, e.message); }
}));

// ---------- post ----------
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.6, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: U.uTime, uSong: U.uSong },
  vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uSong; varying vec2 v;
  float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime) * 43758.5453); }
  void main(){ vec2 d = v - .5; float r = dot(d,d); vec2 o = d * r * (.012 + .02*uSong);
    vec3 c = vec3(texture2D(tDiffuse, v+o).r, texture2D(tDiffuse, v).g, texture2D(tDiffuse, v-o).b);
    c = mix(c, c*c*(3.-2.*c), .22); c *= 1. - r*.75; c += (h(gl_FragCoord.xy)-.5)*.022;
    gl_FragColor = vec4(c, 1.); }`,
});
composer.addPass(grade);

let dpr = Math.min(devicePixelRatio || 1, 2);
function resize() {
  const w = innerWidth, h = innerHeight;
  const pr = Math.min(dpr, Math.sqrt(4.2e6 / (w * h))); // keep very large screens smooth
  renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
  renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; camera.fov = w < h ? 58 : 38; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---------- cinematic camera: drifts through shots until the viewer grabs it, then resumes ----------
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SHOTS = [ // position from -> to, target from -> to, seconds
  { a: V(25, 6, 33), b: V(36, 10, 20), ta: V(0, 1.5, 0), tb: V(0, 2, 0), s: 13 },
  { a: V(14, 7.5, 9), b: V(-4, 8.5, 12), ta: V(3, 4.5, 0), tb: V(0, 4.5, 0), s: 11 },
  { a: V(-33, 9, 17), b: V(-25, 4, 27), ta: V(-2, 2, 0), tb: V(2, 1, 0), s: 11 },
  { a: V(24, -4, 13), b: V(20, 0, 19), ta: V(5, 1, 0), tb: V(3, 2, 0), s: 10 },
  { a: V(-6, 30, 28), b: V(14, 24, 32), ta: V(0, 0, 0), tb: V(0, 1, 0), s: 11 },
];
let shot = 0, shotT = 0, idle = 1e9;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
controls.target.copy(SHOTS[0].ta); camera.position.copy(SHOTS[0].a);
const ease = (x) => x * x * (3 - 2 * x);
const p0 = V(), t0 = V(); let blend = 1; const pFrom = V(), tFrom = V();
function cinema(dt) {
  shotT += dt; let S = SHOTS[shot];
  if (shotT > S.s) { shotT = 0; shot = (shot + 1) % SHOTS.length; S = SHOTS[shot]; pFrom.copy(camera.position); tFrom.copy(controls.target); blend = 0; }
  const k = shotT / S.s; p0.lerpVectors(S.a, S.b, k); t0.lerpVectors(S.ta, S.tb, k);
  if (innerWidth < innerHeight) p0.multiplyScalar(1.25);
  if (blend < 1) { // glide between shots along an arc that never crosses the whale
    blend = Math.min(1, blend + dt / 4); const e = ease(blend), len = THREE.MathUtils.lerp(pFrom.length(), p0.length(), e);
    camera.position.lerpVectors(pFrom, p0, e).setLength(len + Math.sin(e * Math.PI) * 5); controls.target.lerpVectors(tFrom, t0, e);
  } else { camera.position.copy(p0); controls.target.copy(t0); }
}

// ---------- interaction ----------
let song = 0, down = null;
function sing() {
  const first = !audio.started; audio.start(); if (first) audio.setNight(night); audio.sing(1); soundLabel(); life.sing(1); for (const x of extras) x.sing?.(); song = 1;
  $('title').style.opacity = 0.0;
}
canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; idle = 0; });
canvas.addEventListener('wheel', () => { idle = 0; }, { passive: true });
canvas.addEventListener('pointerup', (e) => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) sing(); down = null; });
controls.addEventListener('change', () => { if (down) idle = 0; });
$('sing').onclick = sing;
const soundLabel = () => { $('mute').textContent = !audio.started ? 'Play sound' : audio.muted ? 'Sound off' : 'Sound on'; };
$('mute').onclick = () => { if (audio.started) audio.toggleMute(); else { audio.start(); audio.setNight(night); } soundLabel(); };
$('night').oninput = (e) => { night = +e.target.value; audio.setNight(night); };
const clean = () => document.body.classList.toggle('clean');
$('hide').onclick = () => { clean(); canvas.focus(); };
addEventListener('keydown', (e) => {
  if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); sing(); }
  if (e.key === 'h' || e.key === 'Escape') clean();
});
canvas.addEventListener('dblclick', () => { if (document.body.classList.contains('clean')) clean(); });
let night = 0.3; U.uNight.value = night;

// ---------- loop ----------
const ships = []; life.group.traverse((o) => { if (o.userData.prop) ships.push(o); });
const away = V(); let last = performance.now(), T = 0, slow = 0, frames = 0;
function step(dt) {
  T += dt; U.uTime.value = T;
  U.uSwim.value += dt * (0.85 + song * 0.7);
  song = Math.max(0, song - dt / 3.6); U.uSong.value = song > 0 ? Math.sin(Math.min(1, (1 - song) * 5) * Math.PI / 2) * song : 0;
  U.uNight.value += (night - U.uNight.value) * Math.min(1, dt * 2.2);
  body.rotation.x = Math.sin(T * 0.23) * 0.05; body.rotation.z = Math.sin(T * 0.31) * 0.025; body.position.y = Math.sin(T * 0.27) * 0.5;
  whale.update(T, dt); city.update(T, dt); life.update(T, dt);
  for (const x of extras) x.update?.(T, dt);
  for (const s of ships) { // airships steer around the lens instead of through it
    away.subVectors(s.position, camera.position); const d = away.length();
    if (d < 9) { s.position.addScaledVector(away.normalize(), 9 - d); s.position.y += (9 - d) * 0.35; }
  }
  idle += dt;
  if (idle > 7 && !down) { if (idle < 1e8) { idle = 1e9; pFrom.copy(camera.position); tFrom.copy(controls.target); blend = 0; } cinema(still ? 0 : dt); camera.lookAt(controls.target); }
  else controls.update();
  sky.update(T, dt, camera);
  // close-ups fill the frame with lit windows, so ease the bloom off as the camera comes in
  const near = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target) / 28, 0.35, 1);
  bloom.strength = (0.4 + U.uSong.value * 0.18) * near;
}
function frame() {
  const now = performance.now(), raw = (now - last) / 1000; last = now;
  const dt = Math.min(raw, 0.05);
  // drop resolution if the device can't keep up
  if (++frames > 40 && raw < 0.5) { slow = slow * 0.96 + raw * 0.04; if (slow > 0.027 && dpr > 0.8) { dpr = Math.max(0.8, dpr * 0.82); slow = 0.016; frames = 0; resize(); } }
  step(dt); composer.render();
}
window.__lev = { extras, step, sing, U, camera, controls, SHOTS, composer, renderer, setNight: (v) => { night = v; U.uNight.value = v; }, setShot: (i, k = 0) => { shot = i; shotT = SHOTS[i].s * k; blend = 1; idle = 1e9; } };
if (!location.hash.includes('manual')) renderer.setAnimationLoop(frame);
