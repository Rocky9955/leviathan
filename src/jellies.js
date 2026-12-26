// Sky jellyfish: one instanced draw call, everything (drift, pulse, tentacles) animated in the vertex shader.
import * as THREE from 'three';
import { U, rng } from './shared.js';

export const attach = 'world';

const COUNT = 14, RIM = 10, ARMS = 4;

// position = (u, v, kind): kind 0 bell (u angle, v apex->rim), 1 rim tentacle, 2 frilly inner arm (u angle, v root->tip). uv.x = ribbon side.
function buildGeometry() {
  const pos = [], uv = [], idx = [];
  const NU = 36, NV = 14;
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) { pos.push(i / NU, j / NV, 0); uv.push(0, j / NV); }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const a = j * (NU + 1) + i, b = a + NU + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const ribbon = (u, kind, seg) => {
    const base = pos.length / 3;
    for (let s = 0; s <= seg; s++) for (const side of [-1, 1]) { pos.push(u, s / seg, kind); uv.push(side, s / seg); }
    for (let s = 0; s < seg; s++) { const a = base + s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  };
  for (let i = 0; i < RIM; i++) ribbon(i / RIM, 1, 22);
  for (let i = 0; i < ARMS; i++) ribbon((i + 0.5) / ARMS, 2, 18);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const r = rng(77), A = new Float32Array(COUNT * 4), B = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    const back = i % 3 !== 0, z = (back ? -1 : 1) * (12 + 18 * r());         // most of them float behind the whale
    A.set([-18 + 46 * ((i * 0.618) % 1), z, 0.5 + 1.1 * Math.pow(r(), 1.6), (i + 0.6 * r()) / COUNT], i * 4); // x0, z, size, life offset
    B.set([1 / (75 + 45 * r()), r() * 6.283, (i * 0.381 + 0.1 * r()) % 1, 9 + 7 * r()], i * 4);               // life speed, phase, hue, top y
  }
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4));
  g.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 4));
  g.instanceCount = COUNT;
  return g;
}

const VERT = /* glsl */`
uniform float uTime, uSong;
attribute vec4 aA, aB;
varying vec3 vN, vV, vCol; varying vec2 vUv; varying float vKind, vAng, vFade, vFlash, vPulse, vDist;
// bell surface in unit space; c = contraction 0..1
vec3 bell(float ang, float v, float c){
  float a = v * 1.72, r = sin(a) * (1.0 - 0.26 * c * v * v) * (1.0 + 0.045 * cos(ang * 8.0) * v * v * v);
  return vec3(cos(ang) * r, cos(a) * (0.78 + 0.16 * c) - 0.05 * v * v * v * cos(ang * 8.0), sin(ang) * r);
}
vec3 strand(float ang, float s, float kind, float c, float t){
  float inner = step(1.5, kind);
  vec3 root = mix(bell(ang, 1.0, c), vec3(cos(ang) * 0.2, 0.3, sin(ang) * 0.2), inner);
  float len = mix(3.6 + 1.1 * sin(ang * 3.0 + aB.y), 2.7, inner);
  vec3 p = root; p.xz *= mix(1.0, 0.55, s);
  p.y -= s * len * (1.0 + 0.07 * c);
  p.x += s * (0.34 * sin(s * 5.5 - t * 1.5 + ang * 2.0) + 0.5 * s);          // trails behind the -X drift
  p.z += s * 0.32 * cos(s * 4.7 - t * 1.2 + ang * 3.0);
  return p;
}
void main(){
  float life = fract(uTime * aB.x + aA.w), t = uTime + aB.y * 3.0, ph = t * (1.75 - 0.5 * aA.z);
  float c = pow(0.5 + 0.5 * sin(ph), 2.0), kind = position.z, ang = position.x * 6.2831853, s = position.y;
  vec3 ctr = vec3(aA.x - 26.0 * life, mix(-12.5, aB.w, life) - 0.22 * aA.z * cos(ph - 0.6), aA.y + 1.4 * sin(t * 0.13));
  float tilt = 0.2 + 0.12 * sin(t * 0.21), ct = cos(tilt), st = sin(tilt);
  mat3 R = mat3(ct, st, 0.0, -st, ct, 0.0, 0.0, 0.0, 1.0);
  vec4 mv; vN = vec3(0.0, 0.0, 1.0);
  if (kind < 0.5) {
    vec3 p = bell(ang, s, c);
    vN = normalize(normalMatrix * (R * normalize(vec3(p.x, p.y * 1.5 + 0.02, p.z))));
    mv = modelViewMatrix * vec4(ctr + R * p * aA.z, 1.0);
  } else {                                                                    // camera-facing ribbon
    mv = modelViewMatrix * vec4(ctr + R * strand(ang, s, kind, c, t) * aA.z, 1.0);
    vec3 q = (modelViewMatrix * vec4(ctr + R * strand(ang, s + 0.03, kind, c, t) * aA.z, 1.0)).xyz;
    vec2 d = q.xy - mv.xy; d = vec2(-d.y, d.x) / max(length(d), 0.0001);
    float frill = 0.17 * (0.7 + 0.3 * sin(s * 26.0 - t * 2.0 + ang));
    mv.xy += d * uv.x * aA.z * (kind < 1.5 ? 0.034 : frill) * (1.0 - 0.8 * s);
  }
  vV = normalize(-mv.xyz); vUv = uv; vKind = kind; vAng = ang; vPulse = c; vDist = -mv.z;
  vec3 rose = vec3(1.0, 0.42, 0.66), cyan = vec3(0.34, 0.86, 1.0), vio = vec3(0.66, 0.46, 1.0);
  vCol = aB.z < 0.34 ? rose : (aB.z < 0.67 ? cyan : vio);
  vFade = smoothstep(0.03, 0.2, life) * (1.0 - smoothstep(0.82, 1.0, life)) * smoothstep(5.0, 12.0, -mv.z);
  vFlash = uSong * pow(0.5 + 0.5 * sin(length(ctr) * 0.35 - uTime * 3.0), 2.0); // song ripples outward from the whale
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */`
uniform float uNight;
varying vec3 vN, vV, vCol; varying vec2 vUv; varying float vKind, vAng, vFade, vFlash, vPulse, vDist;
void main(){
  vec3 col; float a;
  if (vKind < 0.5) {
    float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
    float ribs = pow(0.5 + 0.5 * cos(vAng * 16.0), 8.0) * smoothstep(0.15, 0.9, vUv.y);
    float rim = smoothstep(0.86, 1.0, vUv.y);
    float core = exp(-vUv.y * vUv.y * 9.0);
    col = mix(vCol, vec3(1.0, 0.8, 0.72), 0.35 * core) * (0.75 + 0.5 * f);
    a = 0.07 + 0.62 * f + 0.13 * ribs + 0.34 * rim + 0.16 * core * (0.6 + 0.6 * vPulse);
  } else {
    float soft = 1.0 - vUv.x * vUv.x, tip = pow(1.0 - vUv.y, 1.3);
    float bead = 0.75 + 0.25 * sin(vUv.y * 30.0 - vPulse * 3.0 + vAng);
    col = mix(vCol, vec3(0.85, 0.75, 1.0), 0.3 * vUv.y);
    a = soft * tip * (vKind < 1.5 ? 0.5 * bead : 0.26) * smoothstep(0.0, 0.05, vUv.y);
  }
  float haze = smoothstep(28.0, 75.0, vDist);
  col = mix(col, vec3(0.62, 0.36, 0.44), 0.55 * haze);
  col *= mix(0.62, 1.3, uNight) * (1.0 + 1.1 * vFlash);
  gl_FragColor = vec4(min(col, vec3(2.4)), clamp(a, 0.0, 1.0) * vFade * (1.0 - 0.45 * haze));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function create() {
  const group = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uSong: U.uSong, uNight: U.uNight },
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(buildGeometry(), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  group.add(mesh);
  return { group, update() {} };
}
