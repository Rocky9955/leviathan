import * as THREE from 'three';
import { SUN_DIR, U, SWIM_GLSL, bodyRadius, bodyCenterY, backY, swimPoint, swimSlope } from './shared.js';
export const attach = 'body';

const CARS = 6, N = 512, PITCH = 0.61, SPEED = 1.25, PUFFS = 40, V3 = THREE.Vector3;
const C = (h) => new THREE.Color(h), END = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const LIGHT = /* glsl */`
uniform vec3 uSun; uniform float uTime, uSong;
vec3 lit(vec3 c, vec3 n, vec3 w){ vec3 V=normalize(cameraPosition-w); float d=dot(n,uSun);
  float rim=pow(1.0-abs(dot(n,V)),3.0)*smoothstep(-0.4,0.6,d);
  vec3 o=c*(vec3(0.16,0.12,0.26)*(1.7+0.8*n.y)+vec3(1.0,0.66,0.42)*smoothstep(-0.25,1.0,d)*0.95)+vec3(1.0,0.55,0.35)*rim*0.25;
  return mix(min(o,vec3(0.88)),vec3(0.62,0.36,0.44),smoothstep(28.0,95.0,distance(cameraPosition,w))*0.6); }
`;

// uniform arc-length closed path in whale rest space (y smoothed so the viaduct ramps gently over the ends)
function buildPath() {
  const raw = [], M = 6000;
  for (let i = 0; i <= M; i++) {
    const a = i / M * Math.PI * 2, x = -0.25 + 9.25 * Math.cos(a), s = Math.sin(a);
    raw.push(new V3(x, 0, 0.78 * bodyRadius(x).rz * Math.sign(s) * Math.pow(Math.abs(s), 0.55)));
  }
  const L = [0]; for (let i = 1; i <= M; i++) L.push(L[i - 1] + raw[i].distanceTo(raw[i - 1]));
  let P = []; for (let i = 0, j = 0; i < N; i++) {
    const d = i / N * L[M]; while (L[j + 1] < d) j++;
    P.push(raw[j].clone().lerp(raw[j + 1], (d - L[j]) / Math.max(1e-6, L[j + 1] - L[j])));
  }
  const blur = (arr, r) => arr.map((_, i) => { let s = 0; for (let k = -r; k <= r; k++) s += arr[(i + k + N) % N]; return s / (2 * r + 1); });
  const X = blur(blur(P.map(p => p.x), 4), 4), Z = blur(blur(P.map(p => p.z), 4), 4);
  const ground = X.map((x, i) => backY(x, Z[i]) ?? bodyCenterY(x));
  let Y = blur(blur(ground, 14), 14).map((y, i) => Math.max(y, ground[i]) + 0.35); Y = blur(blur(Y, 6), 6);
  P = X.map((x, i) => new V3(x, Math.max(Y[i], ground[i] + 0.24), Z[i]));
  let len = 0; for (let i = 0; i < N; i++) len += P[i].distanceTo(P[(i + 1) % N]);
  return { P, ground, len };
}
// merge [geometry, colour, glow, paint] parts
function merge(parts) {
  const p = [], n = [], c = [], m = [];
  for (const [g0, col, glow = 0, paint = 0] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0; p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) { c.push(col.r, col.g, col.b); m.push(glow, paint); }
  }
  const g = new THREE.BufferGeometry(), set = (k, a, s) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, s));
  set('position', p, 3); set('normal', n, 3); set('aCol', c, 3); set('aMat', m, 2); return g;
}
const box = (w, h, d, x, y, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cylX = (r, l, x, y) => new THREE.CylinderGeometry(r, r, l, 14).rotateZ(Math.PI / 2).translate(x, y, 0);

export function create() {
  const group = new THREE.Group(), { P, ground, len } = buildPath(), show = (o) => { o.frustumCulled = false; group.add(o); return o; };
  const sun = { value: SUN_DIR }, uHead = { value: 0 }, base = { uSun: sun, uTime: U.uTime, uSong: U.uSong, uSwim: U.uSwim };
  const side = (i, o = new V3()) => { const a = P[(i + N - 1) % N], b = P[(i + 1) % N]; return o.set(-(b.z - a.z), 0, b.x - a.x).normalize(); };

  // --- deck ribbon (top, bottom, two sides) ---
  const pos = [], nor = [], uv = [], idx = [], W = 0.1, H = 0.055, s = new V3();
  for (const [z0, y0, z1, y1, kind] of [[-W, 0, W, 0, 0], [W, -H, -W, -H, 1], [W, 0, W, -H, 1], [-W, -H, -W, 0, 1]]) {
    const o = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const p = P[i % N]; side(i % N, s); const ny = z0 === z1 ? 0 : (kind ? -1 : 1), nz = z0 === z1 ? Math.sign(z0) : 0;
      pos.push(p.x + s.x * z0, p.y + y0, p.z + s.z * z0, p.x + s.x * z1, p.y + y1, p.z + s.z * z1);
      nor.push(s.x * nz, ny, s.z * nz, s.x * nz, ny, s.z * nz); uv.push(i / N * len, kind ? 9 : -1, i / N * len, kind ? 9 : 1);
      if (i < N) { const a = o + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  const deck = new THREE.BufferGeometry(); deck.setIndex(idx);
  deck.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); deck.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); deck.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const stone = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...base, uHead, uLen: { value: len } },
    vertexShader: `uniform float uSwim; varying vec3 vN,vW; varying vec2 vU; ${SWIM_GLSL}
      void main(){ vec3 p=position,n=normal; vU=uv;
      #ifdef USE_INSTANCING
        p=(instanceMatrix*vec4(p,1.0)).xyz; n=normalize(mat3(instanceMatrix)*n); vU=vec2(-50.0,9.0);
      #endif
        vN=normalize(mat3(modelMatrix)*swimNormal(n,p.x)); vec4 w=modelMatrix*vec4(swim(p),1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${LIGHT} uniform float uHead,uLen; varying vec3 vN,vW; varying vec2 vU;
      void main(){ vec3 c=vec3(0.66,0.50,0.47); float e=abs(abs(vU.y)-0.52), w=fwidth(vU.y)+0.05;
        if(vU.y<2.0) c=mix(vec3(0.34,0.25,0.31),vec3(0.95,0.72,0.55),1.0-smoothstep(0.05,0.05+w,e));
        vec3 o=lit(c,normalize(vN),vW);
        if(vU.x>-1.0){ float a=mod(vU.x-uHead+uLen*0.5,uLen)-uLen*0.5; // headlamp pool ahead, window spill beneath
          o+=c*vec3(1.0,0.62,0.30)*(smoothstep(-0.1,0.15,a)*exp(-max(a,0.0)*1.3)*0.9+smoothstep(-4.2,-3.6,a)*(1.0-smoothstep(-0.3,0.1,a))*0.35); }
        gl_FragColor=vec4(min(o,vec3(0.9)),1.0); ${END} }` });
  show(new THREE.Mesh(deck, stone));

  // --- arch pillars: flared columns whose tops meet to form arches ---
  const sh = new THREE.Shape(); sh.moveTo(-0.08, 0); sh.lineTo(0.08, 0); sh.lineTo(0.08, 0.5); sh.quadraticCurveTo(0.1, 0.9, 0.5, 0.94); sh.lineTo(0.5, 1); sh.lineTo(-0.5, 1); sh.lineTo(-0.5, 0.94); sh.quadraticCurveTo(-0.1, 0.9, -0.08, 0.5);
  const NP = Math.round(len / 0.56), arches = show(new THREE.InstancedMesh(new THREE.ExtrudeGeometry(sh, { depth: 0.11, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -0.055), stone, NP));
  const m = new THREE.Matrix4(), X = new V3(), Y = new V3(), Z = new V3(), A = new V3(), B = new V3(), O = new V3();
  for (let k = 0; k < NP; k++) {
    const i = Math.round(k / NP * N) % N, h = P[i].y - 0.05 - ground[i] + 0.16; side(i, Z);
    X.subVectors(P[(i + 3) % N], P[(i + N - 3) % N]).normalize().multiplyScalar(len / NP); Y.set(0, h, 0);
    arches.setMatrixAt(k, m.makeBasis(X, Y, Z).setPosition(P[i].x, P[i].y - 0.05 - h, P[i].z));
  }

  // --- rolling stock (forward = +X, wheels at y = 0) ---
  const white = C('#ffffff'), cream = C('#f3dfc0'), dark = C('#33263a'), gold = C('#e0a050'), lamp = C('#ffb45a'), teal = C('#2f8f93'), coral = C('#e8694f');
  const car = [[box(0.52, 0.13, 0.15, 0, 0.115), white, 0, 1], [box(0.525, 0.018, 0.154, 0, 0.082), cream], [box(0.44, 0.045, 0.11, 0, 0.03), dark],
    [new THREE.CylinderGeometry(0.084, 0.084, 0.54, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.62, 1).translate(0, 0.18, 0), cream]];
  for (let i = 0; i < 5; i++) car.push([box(0.068, 0.05, 0.157, -0.188 + i * 0.094, 0.14), lamp, 1]);
  const eng = [[cylX(0.066, 0.34, 0.1, 0.13), teal], [cylX(0.07, 0.016, 0.02, 0.13), gold], [cylX(0.07, 0.016, 0.17, 0.13), gold], [cylX(0.058, 0.02, 0.275, 0.13), dark],
    [box(0.18, 0.19, 0.155, -0.18, 0.135), coral], [box(0.22, 0.02, 0.18, -0.18, 0.238), cream], [box(0.08, 0.06, 0.16, -0.18, 0.17), lamp, 1], [box(0.54, 0.035, 0.11, 0, 0.05), dark], [box(0.05, 0.045, 0.14, 0.29, 0.035), coral],
    [new THREE.CylinderGeometry(0.034, 0.022, 0.1, 12).translate(0.2, 0.235, 0), dark], [new THREE.SphereGeometry(0.032, 10, 8).translate(0.08, 0.196, 0), gold], [new THREE.SphereGeometry(0.026, 10, 8).translate(0.292, 0.15, 0), lamp, 1]];
  for (const x of [-0.18, 0.02, 0.12, 0.22]) eng.push([new THREE.CylinderGeometry(x < 0 ? 0.052 : 0.04, x < 0 ? 0.052 : 0.04, 0.15, 12).rotateX(Math.PI / 2).translate(x, x < 0 ? 0.052 : 0.04, 0), C('#8c3b3f')]);
  const paint = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: base,
    vertexShader: `attribute vec3 aCol,aTint; attribute vec2 aMat; varying vec3 vC,vN,vW; varying float vG;
      void main(){ vC=aCol*mix(vec3(1.0),aTint,aMat.y); vG=aMat.x; mat4 M=modelMatrix*instanceMatrix; vN=normalize(mat3(M)*normal); vec4 w=M*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${LIGHT} varying vec3 vC,vN,vW; varying float vG;
      void main(){ vec3 g=vec3(1.0,0.60,0.26)*(1.5+0.6*uSong+0.06*sin(uTime*5.0+vW.x*3.0)); gl_FragColor=vec4(mix(lit(vC,normalize(vN),vW),g,vG),1.0); ${END} }` });
  const stock = (parts, n, tints) => { const g = merge(parts); g.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(tints.flatMap(c => [c.r, c.g, c.b])), 3)); return show(new THREE.InstancedMesh(g, paint, n)); };
  const engine = stock(eng, 1, [white]), cars = stock(car, CARS, Array.from({ length: CARS }, (_, i) => [coral, teal, C('#e9b872')][i % 3]));

  // --- headlamp halo + steam: camera-facing quads ---
  const quad = (n, uniforms, size, body, frag, blending) => {
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2); g.index = q.index; g.setAttribute('position', q.attributes.position); g.instanceCount = n;
    const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(-100), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aP', a);
    const o = show(new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending, uniforms,
      vertexShader: `attribute vec4 aP; uniform float uTime; varying vec2 vQ; varying float vA; void main(){ vQ=position.xy; vec3 c=aP.xyz; float r=${size}; vA=0.0; ${body} vec4 v=modelViewMatrix*vec4(c,1.0); v.xy+=position.xy*r; gl_Position=projectionMatrix*v; }`,
      fragmentShader: `varying vec2 vQ; varying float vA; void main(){ float d=1.0-min(1.0,length(vQ)); ${frag} ${END} }` }))); o.renderOrder = 5; return a;
  };
  const halo = quad(1, { uTime: U.uTime }, '0.34', 'vA=1.0;', 'gl_FragColor=vec4(vec3(1.0,0.66,0.32)*(pow(d,4.0)*1.3+d*d*0.12),1.0);', THREE.AdditiveBlending);
  const steam = quad(PUFFS, { uTime: U.uTime }, '0.0', `float a=(uTime-aP.w)/4.5; if(a>=0.0&&a<1.0){ float e=1.0-pow(1.0-a,2.0); r=0.05+0.27*e;
      c+=vec3(-1.5*a,0.75*e,0.12*sin(aP.w*7.0)*a); vA=smoothstep(0.0,0.06,a)*pow(1.0-a,1.6)*0.5; }`,
    'gl_FragColor=vec4(mix(vec3(0.60,0.42,0.56),vec3(0.88,0.70,0.62),vQ.y*0.5+0.5),smoothstep(0.0,0.75,d)*vA);', THREE.NormalBlending);

  const at = (d, o) => { const f = ((d / len) % 1 + 1) % 1 * N, i = Math.floor(f) % N; o.copy(P[i]).lerp(P[(i + 1) % N], f - Math.floor(f)); return swimPoint(o, o); };
  const place = (mesh, k, d) => { // sits on two bogies, so heading and pitch follow the bent track
    const x = at(d + 0.19, A).x; at(d - 0.19, B); X.subVectors(A, B).normalize(); const t = Math.atan(swimSlope(x));
    Y.set(-Math.sin(t), Math.cos(t), 0); Z.crossVectors(X, Y).normalize(); Y.crossVectors(Z, X); O.addVectors(A, B).multiplyScalar(0.5);
    mesh.setMatrixAt(k, m.makeBasis(X, Y, Z).setPosition(O)); mesh.instanceMatrix.needsUpdate = true;
  };
  let head = len * 0.3, next = 0, slot = 0, whistle = 0;
  return { group,
    update(t, dt) {
      dt = Math.min(dt || 0, 0.1); head = (head + SPEED * dt) % len; whistle = Math.max(0, whistle - dt); uHead.value = head + 0.3;
      for (let i = 0; i < CARS; i++) place(cars, i, head - (i + 1) * PITCH);
      place(engine, 0, head); // last, so m holds the engine transform
      O.set(0.33, 0.15, 0).applyMatrix4(m); halo.setXYZW(0, O.x, O.y, O.z, 0); halo.needsUpdate = true;
      if ((next -= dt) <= 0) { next = whistle > 0 ? 0.12 : 0.24; O.set(0.2, 0.3, 0).applyMatrix4(m); steam.setXYZW(slot, O.x, O.y, O.z, U.uTime.value); steam.needsUpdate = true; slot = (slot + 1) % PUFFS; }
    },
    sing() { whistle = 1.2; },
  };
}
