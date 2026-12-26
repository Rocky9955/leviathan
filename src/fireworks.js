// The city answers the whale's song: a few slow, fine-grained chrysanthemum and willow shells.
import * as THREE from 'three';
import { U, rng } from './shared.js';

export const attach = 'world';

const SHELLS = 10, STARS = 160, TRAIL = 40, SPREAD = 2.5, MAX_LIFE = 4.2;
const COLORS = [[1.0, 0.70, 0.34], [1.0, 0.47, 0.37], [0.46, 0.88, 1.0]]; // gold, coral, soft cyan

const VERT = /* glsl */`
uniform float uTime, uPR;
uniform vec4 uA[${SHELLS}];   // launch x, launch z, start time, rise duration
uniform vec4 uB[${SHELLS}];   // burst xyz, willow (0/1)
uniform vec3 uC[${SHELLS}];
attribute vec4 aSeed;         // shell index, isTrail, random, random
varying vec3 vCol;
varying float vA;
vec3 path(vec4 a, vec4 b, float k){           // eased climb with a slight curve
  float e = 1.0 - (1.0 - k) * (1.0 - k);
  vec3 p = mix(vec3(a.x, 5.0, a.y), b.xyz, e);
  p.x += sin(k * 3.14159) * 0.35 * sign(b.x - a.x + 0.001);
  return p;
}
void main(){
  int s = int(aSeed.x + 0.5);
  vec4 a = uA[s], b = uB[s];
  float age = uTime - a.z, r1 = aSeed.z, r2 = aSeed.w, bright = 0.0, px = 2.0;
  vec3 p = b.xyz, col = uC[s];
  if (aSeed.y > 0.5) {                        // rising trail: sparks shed along the climb
    float t0 = r1 * a.w, l = age - t0, life = 0.35 + 0.45 * r2;
    if (age > 0.0 && l > 0.0 && l < life) {
      p = path(a, b, r1) + position * 0.10 * l;
      p.y -= 0.7 * l * l;
      float f = 1.0 - l / life;
      bright = 0.75 * f * f * smoothstep(0.0, 0.15, r1);
      px = 1.5 + 0.6 * f;
      col = mix(vec3(1.0, 0.72, 0.42), col, 0.25);
    }
  } else {                                    // shell: closed-form linear drag + gravity
    float l = age - a.w, w = b.w, life = mix(2.3, 3.5, w) * (0.78 + 0.32 * r1);
    if (l > 0.0 && l < life) {
      float k = mix(1.9, 1.25, w), g = mix(1.5, 2.6, w), sp = mix(7.4, 5.0, w) * (0.86 + 0.16 * r2);
      float e = (1.0 - exp(-k * l)) / k;
      p += position * sp * e;
      p.y -= g * (l - e) / k;
      float u = l / life, fade = 1.0 - smoothstep(0.35, 1.0, u);
      float tw = 0.5 + 0.5 * sin(uTime * (13.0 + 12.0 * r2) + r1 * 43.0);
      fade *= mix(1.0, 0.25 + 0.75 * tw * tw, smoothstep(0.3, 0.7, u));
      bright = fade * mix(0.06, 1.0, smoothstep(0.0, 0.28, l)) * mix(1.75, 1.45, w); // dim while bunched together
      px = mix(4.4, 2.2, u);
      col = mix(mix(vec3(1.0, 0.90, 0.74), col, smoothstep(0.0, 0.12, u)), col * vec3(1.0, 0.72, 0.62), smoothstep(0.6, 1.0, u));
    }
  }
  vCol = min(pow(col, vec3(2.0)) * bright * 1.9, vec3(2.8)); // saturated, so the colour survives a bright sky
  if (bright < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = px * clamp(32.0 / max(-mv.z, 1.0), 0.75, 1.8) * uPR;
  gl_PointSize = max(size, 1.5);
  vA = min(size / 1.5, 1.0);
}`;

const FRAG = /* glsl */`
varying vec3 vCol;
varying float vA;
void main(){
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.25, 1.0, d)) * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function create() {
  const group = new THREE.Group(), R = rng(4711);
  const per = STARS + TRAIL, n = SHELLS * per, pos = new Float32Array(n * 3), seed = new Float32Array(n * 4);
  for (let s = 0, i = 0; s < SHELLS; s++) {
    const spin = R() * 6.283;
    for (let j = 0; j < per; j++, i++) {
      const trail = j >= STARS, q = trail ? R() * STARS : j;           // fibonacci sphere, lightly jittered
      const y = 1 - 2 * (q + 0.5) / STARS, h = Math.sqrt(Math.max(0, 1 - y * y)), an = q * 2.39996 + spin;
      pos[i * 3] = Math.cos(an) * h + (R() - 0.5) * 0.09;
      pos[i * 3 + 1] = y + (R() - 0.5) * 0.09;
      pos[i * 3 + 2] = Math.sin(an) * h + (R() - 0.5) * 0.09;
      seed[i * 4] = s; seed[i * 4 + 1] = trail ? 1 : 0;
      seed[i * 4 + 2] = trail ? (j - STARS + R()) / TRAIL : R(); seed[i * 4 + 3] = R();
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));

  const A = [], B = [], C = [];
  for (let s = 0; s < SHELLS; s++) { A.push(new THREE.Vector4(0, 0, -1e3, 1)); B.push(new THREE.Vector4(0, 15, 0, 0)); C.push(new THREE.Vector3(1, 1, 1)); }
  const uPR = { value: 1 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uPR, uA: { value: A }, uB: { value: B }, uC: { value: C } },
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 6;
  pts.onBeforeRender = (renderer) => { uPR.value = renderer.getPixelRatio(); };
  group.add(pts); group.visible = false;

  const busy = (s, t) => t < A[s].z + A[s].w + MAX_LIFE;
  return {
    group,
    update() {
      const t = U.uTime.value; let live = false;
      for (let s = 0; s < SHELLS; s++) if (busy(s, t)) { live = true; break; }
      group.visible = live;
    },
    sing() {
      const t = U.uTime.value, want = 5 + Math.floor(R() * 3), hue = Math.floor(R() * 3), step = want === 6 ? 5 : R() < 0.5 ? 2 : 3; // step coprime with want
      let k = 0;
      for (let s = 0; s < SHELLS && k < want; s++) {
        if (busy(s, t)) continue;                                       // never steal a shell still in the air
        const lane = (((k * step) % want) + 0.5) / want * 2 - 1;        // hop between lanes so bursts do not stack
        const x0 = lane * 4.4 + (R() - 0.5) * 1.2, willow = k % 3 === 2 ? 1 : 0;
        A[s].set(x0, (R() - 0.5) * 1.6, t + (k + R() * 0.6) / want * SPREAD, 1.15 + R() * 0.4);
        B[s].set(lane * 11 + (R() - 0.5) * 2, 10.5 + R() * 4, (R() - 0.5) * 17, willow);
        C[s].fromArray(COLORS[willow ? 0 : (hue + k) % 3]);
        k++;
      }
      if (k) group.visible = true;
    },
  };
}
