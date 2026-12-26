// Four slender waterfalls: from the city's edge, down the flanks, then falling free into mist.
import * as THREE from 'three';
import { U, SWIM_GLSL, NOISE_GLSL, bodyRadius, bodyCenterY, rng } from './shared.js';
export const attach = 'body';

const FALLS = [ // x, flank side, half width, wind drift
  { x: -5, s: 1, w: 0.17, d: 3.4 }, { x: 3, s: 1, w: 0.24, d: 4.2 },
  { x: -1, s: -1, w: 0.22, d: 3.8 }, { x: 5.5, s: -1, w: 0.16, d: 4.6 },
];
const EDGE = 0.62, SKIN = 0.06, SEA = -9, NF = 26, ND = 44; // EDGE: city edge as a fraction of the half-width

// Point on the flank at angle th (0 = spine, PI/2 = widest point), pushed SKIN outwards along the ellipse normal.
function flank(x, th, s, out) {
  const { ry, rz } = bodyRadius(x), c = Math.cos(th), n = Math.sin(th);
  const ny = c / ry, nz = n / rz, l = Math.hypot(ny, nz);
  return out.set(x, bodyCenterY(x) + ry * c + SKIN * ny / l, s * (rz * n + SKIN * nz / l));
}
const freeFall = (f, lip, q, out) => out.set(
  lip.x - f.d * Math.pow(q, 1.7), lip.y + (SEA - lip.y) * q, lip.z + f.s * 0.55 * (1 - Math.exp(-3 * q)));

export function create() {
  const group = new THREE.Group(), R = rng(77);
  const A = { position: [], aAnchor: [], aEdge: [], aFlow: [], aInfo: [], uv: [] }, idx = [];
  const M = { position: [], aAnchor: [], aSeed: [] };
  const th0 = Math.asin(EDGE), a = new THREE.Vector3(), b = new THREE.Vector3(), e = new THREE.Vector3(), lip = new THREE.Vector3();
  FALLS.forEach((f, fi) => {
    flank(f.x, Math.PI / 2, f.s, lip);
    const at = (i, out) => i <= NF ? flank(f.x, th0 + (Math.PI / 2 - th0) * i / NF, f.s, out)
      : freeFall(f, lip, Math.pow((i - NF) / ND, 1.25), out);
    const base = A.position.length / 3, n = NF + ND; let v = 0, dist = 0;
    for (let i = 0; i <= n; i++) {
      at(i, a); at(Math.min(n, i + 1), b); if (i === n) { b.copy(a); at(i - 1, e); b.sub(e); } else b.sub(a);
      const len = b.length(); b.normalize();
      const q = i <= NF ? 0 : Math.pow((i - NF) / ND, 1.25), w = f.w * (1 + 2.6 * Math.pow(q, 1.4));
      const th = th0 + (Math.PI / 2 - th0) * Math.min(1, i / NF);
      for (const k of [-1, 1]) {
        flank(f.x + k * f.w, th, f.s, e); // true surface under each ribbon edge, so it never sinks into the skin
        flank(f.x, th, f.s, lip); e.sub(lip);
        flank(f.x, Math.PI / 2, f.s, lip);
        A.position.push(a.x, a.y, a.z);
        const o = i <= NF ? a : lip; A.aAnchor.push(o.x, o.y, o.z);
        A.aEdge.push(e.x, e.y, e.z); A.aFlow.push(b.x, b.y, b.z);
        A.aInfo.push(q, w * k, i / NF, fi * 17.3 + 3.1);
        A.uv.push(k, i <= NF ? v : v + 2 * (Math.sqrt(dist + 1) - 1)); // streaks stretch as the water accelerates
      }
      if (i < NF) v += len; else dist += len;
      if (i < n) { const j = base + i * 2; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
    }
    for (let i = 0; i < 12; i++) {
      freeFall(f, lip, 0.72 + 0.28 * R(), a);
      M.position.push(a.x + (R() - 0.5) * 1.2, a.y, a.z + (R() - 0.5) * 1.4);
      M.aAnchor.push(lip.x, lip.y, lip.z); M.aSeed.push(R(), 0.9 + R() * 1.3);
    }
  });
  const attrs = (src, sizes) => { const g = new THREE.BufferGeometry();
    for (const k in src) g.setAttribute(k, new THREE.Float32BufferAttribute(src[k], sizes[k] || 3)); return g; };
  const uniforms = { uTime: U.uTime, uSwim: U.uSwim, uSong: U.uSong, uNight: U.uNight };
  const common = { uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide };

  const geo = attrs(A, { aInfo: 4, uv: 2 }); geo.setIndex(idx);
  const ribbon = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...common,
    vertexShader: /* glsl */`
      attribute vec3 aAnchor, aEdge, aFlow; attribute vec4 aInfo;
      uniform float uSwim, uTime; varying vec2 vUv; varying vec3 vInfo;
      ${SWIM_GLSL}
      void main(){
        float q = aInfo.x; vUv = uv; vInfo = vec3(q, aInfo.z, aInfo.w);
        vec3 fall = position - aAnchor;                       // zero on the flank: there the ribbon simply swims
        fall.x += sin(uTime*0.7 + aInfo.w - q*5.0)*0.45*q*q;
        fall.z += sin(uTime*0.53 + aInfo.w*1.7 - q*4.0)*0.35*q*q;
        vec4 c = modelViewMatrix*vec4(swim(aAnchor) + fall, 1.0);
        vec4 onSkin = modelViewMatrix*vec4(swim(aAnchor + aEdge) + fall, 1.0);
        vec3 s = cross(mat3(modelViewMatrix)*aFlow, normalize(c.xyz));
        s /= max(length(s), 0.001);
        s *= dot(s, mat3(modelViewMatrix)*vec3(1.0,0.0,0.0)) < 0.0 ? -1.0 : 1.0;
        vec3 facing = c.xyz + s*aInfo.y;                      // free fall turns to face the camera
        gl_Position = projectionMatrix*vec4(mix(onSkin.xyz, facing, smoothstep(0.0, 0.18, q)), 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uSong, uNight; varying vec2 vUv; varying vec3 vInfo;
      ${NOISE_GLSL}
      void main(){
        float q = vInfo.x, x = vUv.x, y = vUv.y, sd = vInfo.z;
        float n1 = vnoise(vec3(x*3.2 + sd, y*0.9 - uTime*2.1, sd));
        float n2 = vnoise(vec3(x*7.5 - sd, y*2.1 - uTime*3.6, sd + 9.0));
        float streak = smoothstep(0.18, 0.85, n1*0.6 + n2*0.4);
        float edge = 1.0 - smoothstep(0.15, 1.0, abs(x) + (n1 - 0.5)*0.35*(0.4 + q));
        edge *= 1.0 - smoothstep(0.8, 1.0, abs(x));
        float body = mix(0.45 + 0.55*streak, streak, smoothstep(0.0, 0.7, q));
        float fade = smoothstep(0.0, 0.22, vInfo.y)*pow(1.0 - q, 1.15);
        vec3 col = mix(vec3(0.84,0.72,0.64), vec3(0.74,0.54,0.58), smoothstep(0.1, 1.0, q));
        col = mix(col, vec3(0.56,0.60,0.76), uNight*0.4)*(0.82 + 0.18*streak + 0.08*uSong);
        gl_FragColor = vec4(min(col, vec3(0.88)), clamp(edge*body*fade*0.8, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));

  const mist = new THREE.Points(attrs(M, { aSeed: 2 }), new THREE.ShaderMaterial({ ...common,
    vertexShader: /* glsl */`
      attribute vec3 aAnchor; attribute vec2 aSeed; uniform float uSwim, uTime; varying float vA;
      ${SWIM_GLSL}
      void main(){
        float l = fract(uTime*0.07 + aSeed.x); vA = sin(l*3.14159); vA *= vA;
        vec3 p = swim(aAnchor) + position - aAnchor + vec3(-2.6*l, 0.5*l - 0.3, sin(aSeed.x*40.0 + l*3.0)*0.4);
        vec4 mv = modelViewMatrix*vec4(p, 1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = min(aSeed.y*(0.7 + l)*1100.0/max(1.0, -mv.z), 220.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uNight; varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5)*2.0, a = max(0.0, 1.0 - d);
        gl_FragColor = vec4(mix(vec3(0.78,0.58,0.58), vec3(0.50,0.52,0.70), uNight*0.4), a*a*vA*0.16);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  ribbon.frustumCulled = mist.frustumCulled = false; ribbon.renderOrder = 4; mist.renderOrder = 5;
  group.add(ribbon, mist);
  return { group, update() {} }; // all motion is driven by the shared uniforms
}
