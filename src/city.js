import * as THREE from 'three';
import { PAL, SUN_DIR, U, SWIM_GLSL, NOISE_GLSL, backY, bodyRadius, rng } from './shared.js';

const VERT = /* glsl */`
uniform float uSwim;
varying vec3 vN, vRest, vCol, vWorld; varying vec2 vWin; varying float vSeed, vH;
${SWIM_GLSL}
void main(){
  mat3 m = mat3(instanceMatrix);
  vec3 s2 = vec3(dot(m[0],m[0]), dot(m[1],m[1]), dot(m[2],m[2])), s = sqrt(s2);
  vec3 n = normalize(m * (normal / s2));
  vec4 rest = instanceMatrix * vec4(position, 1.0);
  vRest = rest.xyz; vSeed = fract(instanceMatrix[3].x*7.13 + instanceMatrix[3].z*3.71);
  vH = position.y * s.y;
  #if WIN == 2
    vWin = vec2(uv.x * floor(6.2832*s.x*0.5/0.115 + 0.5)*0.115, vH);
  #else
    vWin = vec2(abs(normal.x) > 0.5 ? position.z*s.z + 3.0 : position.x*s.x + 9.0, vH);
  #endif
  vCol = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    vCol = instanceColor;
  #endif
  vN = mat3(modelMatrix) * swimNormal(n, rest.x);
  vec4 w = modelMatrix * vec4(swim(rest.xyz), 1.0); vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG = /* glsl */`
uniform float uTime, uSong, uNight; uniform vec3 uSun, uWinCol, uPeach;
varying vec3 vN, vRest, vCol, vWorld; varying vec2 vWin; varying float vSeed, vH;
${NOISE_GLSL}
void main(){
  vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld);
  float dl = max(0.0, dot(N, uSun)*0.8 + 0.2);
  float rim = pow(1.0 - max(0.0, dot(N, V)), 3.0) * max(0.0, dot(-V, uSun)*0.5 + 0.5);
  float ao = mix(0.5, 1.0, smoothstep(0.1, 0.75, vH));
  #ifdef FREE
    ao = 1.0;
  #endif
  vec3 amb = mix(vec3(0.20,0.15,0.34), vec3(0.42,0.36,0.72), N.y*0.5 + 0.5) * mix(1.0, 0.5, uNight);
  vec3 sun = uPeach * mix(1.35, 0.3, uNight);
  vec3 col = min(vCol * (amb + sun*dl) * ao + uPeach*rim*0.28*(1.0 - 0.6*uNight), vec3(0.85));
  float ring = abs(vRest.x - 2.0) - fract(uTime*0.35)*13.0;
  float song = uSong * exp(-ring*ring*0.9);
  #if WIN > 0
    if (abs(N.y) < 0.6) {
      vec2 g = vWin / vec2(0.115, 0.135), id = floor(g), f = abs(fract(g) - 0.5), fw = fwidth(g)*0.6 + 0.02;
      float r = hash31(vec3(id, floor(vSeed*97.0)) * 3.17 + 1.3);
      float r2 = hash31(vec3(id.yx, floor(vSeed*61.0)) * 5.31 + 7.7);
      float on = step(r, 0.42 + 0.34*uNight + 0.5*song);
      float fl = 1.0 - 0.35*step(0.86, r2)*(0.5 + 0.5*sin(uTime*(2.0 + r2*5.0) + r*40.0));
      float mask = (1.0 - smoothstep(0.29 - fw.x, 0.29 + fw.x, f.x)) * (1.0 - smoothstep(0.31 - fw.y, 0.31 + fw.y, f.y));
      vec3 wc = mix(uWinCol, vec3(1.0,0.82,0.55), r2*0.5) * (1.35 + 0.35*uNight + 0.9*song) * fl * (0.7 + 0.5*r2);
      col = mix(col, mix(col*0.4, wc, on), mask);
    }
  #endif
  #ifdef EMIT
    col = uWinCol * (1.8 + 0.7*uSong);
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const shared = {
  uTime: U.uTime, uSwim: U.uSwim, uSong: U.uSong, uNight: U.uNight,
  uSun: { value: SUN_DIR }, uWinCol: { value: PAL.window }, uPeach: { value: PAL.horizon.clone().lerp(PAL.sun, 0.4) },
};
const mat = (win = 0, defs = {}) => new THREE.ShaderMaterial({ uniforms: shared, vertexShader: VERT, fragmentShader: FRAG, defines: { WIN: win, ...defs }, side: THREE.DoubleSide });

const WALLS = ['#6a4a6e', '#4c4f73', '#a35f55', '#7d5a78', '#57486c', '#b57a68', '#5b6488', '#8d5166'].map(c => new THREE.Color(c));
const ROOFS = ['#e2654f', '#2f8f92', '#26304f', '#d9785a', '#246f7d', '#3a3560'].map(c => new THREE.Color(c));
const LEAF = ['#2f6b62', '#3f7f63', '#5a8a5c', '#b8625f', '#2a5a66'].map(c => new THREE.Color(c));

export function createCity() {
  const group = new THREE.Group(), R = rng(77);
  const L = { box: [], gable: [], pyr: [], cyl: [], cone: [], dome: [], tree: [], arch: [], lamp: [] };
  const pick = a => a[Math.floor(R() * a.length)], q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const add = (k, x, y, z, sx, sy, sz, yaw, c) => L[k].push({
    m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(UP, yaw), new THREE.Vector3(sx, sy, sz)),
    c: c.clone().offsetHSL((R() - 0.5) * 0.03, 0, (R() - 0.5) * 0.07),
  });
  // ---- occupancy ----
  const spots = [], cells = new Map(), key = (a, b) => a + ',' + b;
  const free = (x, z, r) => {
    const i = Math.floor(x), j = Math.floor(z);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
      for (const s of cells.get(key(i + a, j + b)) || []) if (Math.hypot(s.x - x, s.z - z) < s.r + r) return false;
    return true;
  };
  const claim = (x, z, r, top) => {
    const s = { x, z, r, top }, k = key(Math.floor(x), Math.floor(z));
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(s); spots.push(s);
  };
  const lowest = (x, z, w) => {
    let y = backY(x, z);
    for (const a of [-w, w]) for (const b of [-w, w]) { const v = backY(x + a, z + b); if (v !== null) y = Math.min(y, v); }
    return y - 0.15;
  };
  const tall = (x, z) => Math.exp(-(((x - 1.5) / 2.9) ** 2)) * Math.exp(-((z / 1.5) ** 2));
  const spot = (x0, x1, f) => { const x = x0 + R() * (x1 - x0); return [x, (R() * 2 - 1) * f * bodyRadius(x).rz]; };

  // ---- lighthouse ----
  const lx = 6.2, lz = 0, ly = lowest(lx, lz, 0.25), white = new THREE.Color('#cdb6b4'), coral = ROOFS[0];
  claim(lx, lz, 0.42, ly + 2.4);
  add('cyl', lx, ly, lz, 0.4, 2.2, 0.4, 0, white); add('cyl', lx, ly + 2.18, lz, 0.5, 0.06, 0.5, 0, ROOFS[2]);
  add('lamp', lx, ly + 2.36, lz, 0.2, 0.24, 0.2, 0, white); add('cone', lx, ly + 2.48, lz, 0.4, 0.34, 0.4, 0, coral);

  // ---- spired towers ----
  const towers = [];
  for (let i = 0; i < 1500 && towers.length < 46; i++) {
    const [x, z] = towers.length < 26 ? spot(-1.5, 4.5, 0.4) : spot(-7, 7.6, 0.6), t = tall(x, z), d = 0.26 + R() * 0.16 + t * 0.14;
    if (!free(x, z, d * 0.62)) continue;
    const y = lowest(x, z, d / 2), h = 0.65 + t * (1.5 + R() * 1.3) + R() * 0.3, c = pick(WALLS), rc = pick(ROOFS);
    add('cyl', x, y, z, d, h, d, R() * 6, c);
    add('cyl', x, y + h - 0.03, z, d * 1.25, 0.07, d * 1.25, 0, rc);
    if (R() < 0.24) add('dome', x, y + h + 0.03, z, d * 1.12, d * 1.2, d * 1.12, 0, rc);
    else add('cone', x, y + h + 0.03, z, d * 1.2, d * (1.5 + R() * 1.2), d * 1.2, 0, rc);
    claim(x, z, d * 0.62, y + h); towers.push({ x, z, y: y + h, d });
  }
  // ---- arched sky bridges between neighbouring towers ----
  let arches = 0;
  for (let i = 0; i < towers.length; i++) for (let j = i + 1; j < towers.length && arches < 16; j++) {
    const a = towers[i], b = towers[j], dx = b.x - a.x, dz = b.z - a.z, D = Math.hypot(dx, dz);
    if (D < 0.6 || D > 1.35) continue;
    add('arch', (a.x + b.x) / 2, Math.min(a.y, b.y) - 0.42, (a.z + b.z) / 2, D, 0.42, 0.9, -Math.atan2(dz, dx), pick(WALLS)); arches++;
  }
  // ---- houses, big to small ----
  let houses = 0;
  for (let i = 0; i < 16000 && houses < 680; i++) {
    const big = 1 - i / 16000, [x, z] = spot(-8, 8, 0.7), t = tall(x, z), w = 0.2 + R() * 0.12 + big * 0.1 * R() + t * 0.08, dp = w * (0.8 + R() * 0.45);
    const r = Math.max(w, dp) * 0.56;
    if (!free(x, z, r)) continue;
    const y = lowest(x, z, w / 2), g = backY(x, z) - y, h = g + 0.2 + R() * 0.24 + t * (0.5 + R() * 1.7), yaw = (R() - 0.5) * 0.7 + (R() < 0.5 ? Math.PI / 2 : 0);
    const c = pick(WALLS), rc = pick(ROOFS), k = R();
    add('box', x, y, z, w, h, dp, yaw, c); houses++;
    let top = y + h;
    if (h > 1.3 && R() < 0.6) { const h2 = 0.25 + R() * 0.5; add('box', x, top - 0.01, z, w * 0.68, h2, dp * 0.68, yaw, c); add('pyr', x, top + h2, z, w * 0.8, w * (0.7 + R()), dp * 0.8, yaw, rc); top += h2; }
    else if (k < 0.58) add('gable', x, top, z, w * 1.16, w * (0.5 + R() * 0.35), dp * 1.12, yaw, rc);
    else if (k < 0.92) add('pyr', x, top, z, w * 1.16, w * (0.55 + R() * 0.7), dp * 1.16, yaw, rc);
    else add('dome', x, top - 0.01, z, w * 0.9, w * 0.9, dp * 0.9, 0, rc);
    claim(x, z, r, top);
  }
  // ---- puffy trees ----
  for (let i = 0; i < 9000 && L.tree.length < 260; i++) {
    const [x, z] = spot(-9, 8.6, 0.76), s = 0.13 + R() * 0.13;
    if (!free(x, z, s * 0.45)) continue;
    add('tree', x, backY(x, z) + s * 0.35, z, s, s * (1 + R() * 0.5), s, R() * 6, pick(LEAF)); claim(x, z, s * 0.45, 0);
  }

  // ---- meshes ----
  const base = g => g.translate(0, 0.5, 0);
  const pyr = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4).toNonIndexed(); pyr.computeVertexNormals();
  const tri = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
  const geo = {
    box: base(new THREE.BoxGeometry(1, 1, 1)), pyr: base(pyr),
    gable: new THREE.ExtrudeGeometry(tri, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5),
    cyl: base(new THREE.CylinderGeometry(0.42, 0.5, 1, 14)), cone: base(new THREE.ConeGeometry(0.5, 1, 14)),
    dome: new THREE.SphereGeometry(0.5, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), tree: new THREE.IcosahedronGeometry(0.5, 1),
    arch: new THREE.TorusGeometry(0.5, 0.045, 5, 16, Math.PI), lamp: new THREE.SphereGeometry(0.5, 12, 8),
  };
  const free3 = mat(0, { FREE: 1 }), mats = { box: mat(1), cyl: mat(2), lamp: mat(0, { EMIT: 1 }) };
  for (const k in L) {
    const mesh = new THREE.InstancedMesh(geo[k], mats[k] || free3, L[k].length);
    L[k].forEach((o, i) => { mesh.setMatrixAt(i, o.m); mesh.setColorAt(i, o.c); });
    mesh.frustumCulled = false; group.add(mesh);
  }

  // ---- string lanterns + chimney smoke (one Points) ----
  const P = [], A = [], built = spots.filter(s => s.top > 0);
  for (let n = 0, i = 0; n < 17 && i < 4000; i++) {
    const a = pick(built), b = pick(built), D = Math.hypot(a.x - b.x, a.z - b.z);
    if (D < 0.7 || D > 2 || Math.abs(a.top - b.top) > 0.9) continue;
    for (let j = 0; j < 7; j++) { const f = (j + 0.5) / 7; P.push(a.x + (b.x - a.x) * f, a.top + (b.top - a.top) * f + 0.08 - Math.sin(f * Math.PI) * 0.16, a.z + (b.z - a.z) * f); A.push(-1, R()); }
    n++;
  }
  for (let i = 0; i < 14; i++) { const s = pick(built); for (let j = 0; j < 6; j++) { P.push(s.x, s.top + 0.15, s.z); A.push(j / 6, R()); } }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); pg.setAttribute('aL', new THREE.Float32BufferAttribute(A, 2));
  const uPx = { value: 1080 };
  const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const pts = new THREE.Points(pg, new THREE.ShaderMaterial({ ...glow, uniforms: { ...shared, uPx },
    vertexShader: /* glsl */`uniform float uSwim, uTime, uPx, uSong, uNight; uniform vec3 uWinCol; attribute vec2 aL; varying vec4 vC; ${SWIM_GLSL}
    void main(){ vec3 p = position; float size = 0.2;
      vC = vec4(uWinCol*(1.3 + 0.7*uNight + uSong), 0.75 + 0.25*sin(uTime*(1.0 + aL.y*2.0) + aL.y*50.0));
      if (aL.x >= 0.0) { float f = fract(aL.x + uTime*0.11); p += vec3(-f*0.9, f*0.85, sin(f*5.0 + aL.y*9.0)*0.1); size = 0.15 + f*0.5; vC = vec4(0.62,0.42,0.55, 0.13*smoothstep(0.0,0.15,f)*(1.0 - f)); }
      vec4 mv = modelViewMatrix * vec4(swim(p), 1.0);
      gl_Position = projectionMatrix * mv; gl_PointSize = max(2.0, size*projectionMatrix[1][1]*0.5*uPx / -mv.z); }`,
    fragmentShader: /* glsl */`varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5)*2.0; float g = max(0.0, 1.0 - d); g = g*g*(1.0 + 1.5*g);
      gl_FragColor = vec4(vC.rgb, vC.a*g);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` }));
  pts.frustumCulled = false; pts.renderOrder = 5; group.add(pts);

  // ---- lighthouse beam (two opposed soft cones, apex at the lamp) ----
  const uRot = { value: 0 }, lamp = { value: new THREE.Vector3(lx, ly + 2.36, lz) };
  const cone = new THREE.CylinderGeometry(0.05, 0.85, 9, 32, 1, true).translate(0, -4.5, 0).rotateZ(Math.PI / 2);
  for (const off of [0, Math.PI]) {
    const beam = new THREE.Mesh(cone, new THREE.ShaderMaterial({ ...glow, side: THREE.DoubleSide, uniforms: { ...shared, uRot, uLamp: lamp, uOff: { value: off } },
      vertexShader: /* glsl */`uniform float uSwim, uRot, uOff; uniform vec3 uLamp; varying float vA; varying vec3 vN, vV; ${SWIM_GLSL}
      void main(){ float a = uRot + uOff, c = cos(a), s = sin(a); mat3 r = mat3(c,0.,-s, 0.,1.,0., s,0.,c); vA = abs(position.x)/9.0;
        vec4 mv = modelViewMatrix * vec4(swim(uLamp) + r*position, 1.0); vN = normalMatrix*(r*normal); vV = -mv.xyz; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`uniform vec3 uWinCol; uniform float uNight, uSong; varying float vA; varying vec3 vN, vV;
      void main(){ float e = pow(abs(dot(normalize(vN), normalize(vV))), 2.2), f = pow(1.0 - clamp(vA, 0.0, 1.0), 2.0);
        gl_FragColor = vec4(mix(uWinCol, vec3(1.0,0.9,0.75), 0.5), e*f*(0.10 + 0.12*uNight + 0.12*uSong));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
    beam.frustumCulled = false; beam.renderOrder = 6; group.add(beam);
  }
  return { group, update(t) {
    uRot.value = t * 0.45;
    if (typeof window !== 'undefined') uPx.value = window.innerHeight * Math.min(window.devicePixelRatio || 1, 2);
  } };
}
