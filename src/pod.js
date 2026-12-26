// Distant pod: three hazy whales that take turns breaching out of the cloud sea.
import * as THREE from 'three';
import { U, SUN_DIR, X0, X1, bodyRadius, bodyCenterY, rng } from './shared.js';

export const attach = 'world';
const SEA = -9, DUR = 9, EVERY = 16, BUSY = 14, SPAN = 70, DEPTH = 22, HEIGHT = 36;
const U_EXIT = 0.07, U_ENTRY = 0.69, NOSE = 23.6; // arc fractions / local x where the snout crosses the surface
const HOMES = [
  { x: 14, z: -88, s: 0.9, yaw: 0.12 },
  { x: -18, z: 84, s: 0.75, yaw: -0.15 },
  { x: -42, z: -122, s: 1.1, yaw: -0.1 },
];

function whaleGeometry() {
  const pos = [], idx = [], R = 26, S = 14;
  for (let i = 0; i <= R; i++) {
    const x = X0 + (X1 - X0) * Math.sin((i / R) * Math.PI / 2), { ry, rz } = bodyRadius(x), cy = bodyCenterY(x);
    for (let j = 0; j < S; j++) { const a = (j / S) * Math.PI * 2; pos.push(x, cy + ry * Math.cos(a), rz * Math.sin(a)); }
  }
  for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) {
    const a = i * S + j, d = i * S + (j + 1) % S; idx.push(a, d, a + S, a + S, d, d + S);
  }
  // thin swept blade: root (x,y,z), chord, span vector, sweep curve
  const blade = (x, y, z, chord, dx, dy, dz) => {
    const base = pos.length / 3, N = 7, M = 3;
    for (let i = 0; i <= N; i++) {
      const v = i / N, c = chord * Math.sqrt(Math.max(0, 1 - v * v)) * (0.75 + 0.25 * (1 - v));
      for (let k = 0; k <= M; k++) pos.push(x + dx * v * (0.45 + 0.55 * v) + (0.5 - k / M) * c, y + dy * v * v, z + dz * v);
    }
    for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) {
      const a = base + i * (M + 1) + k, d = a + M + 1; idx.push(a, a + 1, d, d, a + 1, d + 1);
    }
  };
  const ty = bodyCenterY(X0);
  for (const s of [-1, 1]) {
    blade(X0 - 0.4, ty, 0, 3.4, -3.2, 0.5, 5.6 * s);
    blade(5.2, bodyCenterY(5) - 1.9, 3.1 * s, 3.0, -4.6, -2.4, 6.4 * s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function create() {
  const group = new THREE.Group(), r = rng(77), sun = { value: SUN_DIR };
  const whaleMat = new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide, uniforms: { uTime: U.uTime, uSong: U.uSong, uSun: sun },
    vertexShader: /* glsl */`
      uniform float uTime; varying vec3 vN, vW; varying float vUp;
      void main(){
        vec3 p = position; float k = clamp((8.0 - p.x)/23.0, 0.0, 1.4);
        p.y += sin(uTime*1.15 + p.x*0.16 + modelMatrix[3].z)*1.9*k*k - 0.010*p.x*p.x;
        vec4 w = modelMatrix*vec4(p,1.0); vW = w.xyz; vUp = normal.y;
        vN = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSun; uniform float uSong; varying vec3 vN, vW; varying float vUp;
      void main(){
        vec3 V = normalize(cameraPosition - vW), N = normalize(vN); if (dot(N,V) < 0.0) N = -N;
        float dif = max(dot(N,uSun),0.0), rim = pow(1.0 - max(dot(N,V),0.0), 2.5);
        vec3 base = mix(vec3(0.34,0.36,0.44), vec3(0.06,0.11,0.19), smoothstep(-0.7,0.1,vUp));
        vec3 col = base*(vec3(0.16,0.12,0.26)*2.2 + vec3(1.0,0.62,0.42)*dif*1.2);
        col += vec3(0.95,0.52,0.34)*rim*(0.14 + 0.42*max(dot(-V,uSun),0.0)) + vec3(0.05,0.16,0.18)*uSong*rim;
        float haze = 0.30 + 0.38*smoothstep(50.0,150.0,distance(cameraPosition,vW));
        col = mix(col, vec3(0.62,0.36,0.44), haze);
        float a = smoothstep(-10.5,-6.5,vW.y); if (a < 0.01) discard;       // melts into the cloud tops
        gl_FragColor = vec4(min(col,vec3(0.88)), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const geo = whaleGeometry();
  const whales = HOMES.map((h) => {
    const m = new THREE.Mesh(geo, whaleMat);
    m.frustumCulled = false; m.visible = false; m.scale.setScalar(h.s); m.rotation.order = 'YZX'; group.add(m); return m;
  });

  // splash puffs: 2 bursts per whale, all in a single draw call
  const PER = 46, base = [], vel = [], info = [];
  HOMES.forEach((h, w) => { for (let e = 0; e < 2; e++) for (let i = 0; i < PER; i++) {
    const along = (e ? 1 : -1) * NOSE * h.s, a = r() * Math.PI * 2, q = Math.sqrt(r());
    base.push(h.x + Math.cos(h.yaw) * along + Math.cos(a) * q * 3 * h.s, SEA - 1.5, h.z - Math.sin(h.yaw) * along + Math.sin(a) * q * 3 * h.s);
    vel.push(Math.cos(a) * (3 + 8 * q) * h.s, (4 + 11 * r() * (1.15 - q)) * h.s, Math.sin(a) * (3 + 8 * q) * h.s);
    info.push(w * 2 + e, (3.2 + 4.2 * r()) * h.s, r() * 0.9);
  } });
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(base, 3));
  pg.setAttribute('aVel', new THREE.Float32BufferAttribute(vel, 3));
  pg.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  const age = new Float32Array(6).fill(-1), uPx = { value: 500 };
  const puffs = new THREE.Points(pg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uAge: { value: age }, uPx, uSun: sun },
    vertexShader: /* glsl */`
      uniform float uAge[6]; uniform float uPx; attribute vec3 aVel, aInfo; varying float vA;
      void main(){
        float t = uAge[int(aInfo.x + 0.5)] - aInfo.z, tt = max(t,0.0), g = 1.0 - exp(-tt*0.95);
        vec3 p = position + vec3(aVel.x*g, aVel.y*g - 0.17*tt*tt, aVel.z*g);
        vA = t < 0.0 ? 0.0 : smoothstep(0.0,0.6,t)*(1.0 - smoothstep(2.2,6.4,t));
        vec4 mv = modelViewMatrix*vec4(p,1.0);
        gl_Position = vA > 0.002 ? projectionMatrix*mv : vec4(2.0,2.0,2.0,1.0);
        gl_PointSize = aInfo.y*(0.55 + 0.9*g)*projectionMatrix[1][1]*uPx/max(1.0,-mv.z);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSun; varying float vA;
      void main(){
        vec2 q = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)*2.0 - 1.0; float d = dot(q,q); if (d > 1.0) discard;
        vec3 n = vec3(q, sqrt(1.0 - d)), s = normalize((viewMatrix*vec4(uSun,0.0)).xyz + vec3(0.0,0.35,0.0));
        float l = smoothstep(-0.6,1.0,dot(n,s));
        vec3 col = mix(vec3(0.40,0.25,0.42), vec3(0.86,0.56,0.46), l);
        gl_FragColor = vec4(mix(col, vec3(0.62,0.36,0.44), 0.25), pow(1.0 - d,1.4)*vA*0.5);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  puffs.frustumCulled = false; puffs.renderOrder = 3;
  puffs.onBeforeRender = (renderer) => { uPx.value = renderer.domElement.height * 0.5; };
  group.add(puffs);

  const start = [-1e3, -1e3, -1e3]; let nextAt = -1, turn = 0;
  return {
    group,
    update(t) {
      if (nextAt < 0) nextAt = t + 2.5;
      if (t >= nextAt) for (let i = 0; i < 3; i++) {
        const w = (turn + i) % 3;
        if (t - start[w] > BUSY) { start[w] = t; turn = (w + 1) % 3; nextAt = t + EVERY; break; }
      }
      for (let w = 0; w < 3; w++) {
        const h = HOMES[w], m = whales[w], el = t - start[w], u = el / DUR;
        age[w * 2] = el - U_EXIT * DUR; age[w * 2 + 1] = el - U_ENTRY * DUR;
        m.visible = u >= 0 && u <= 1; if (!m.visible) continue;
        const along = (u - 0.5) * SPAN * h.s;
        m.position.set(h.x + Math.cos(h.yaw) * along, SEA + (HEIGHT * 4 * u * (1 - u) - DEPTH) * h.s, h.z - Math.sin(h.yaw) * along);
        m.rotation.set(Math.sin(u * Math.PI) * 0.45 * (h.z > 0 ? -1 : 1), h.yaw, Math.atan2(HEIGHT * 4 * (1 - 2 * u), SPAN));
      }
    },
    sing() { nextAt = 0; },
  };
}
