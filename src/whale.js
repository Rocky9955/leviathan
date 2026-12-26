import * as THREE from 'three';
import { PAL, SUN_DIR, U, X0, X1, bodyRadius, bodyCenterY, SWIM_GLSL, NOISE_GLSL } from './shared.js';

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Everything is merged in one indexed geometry. aInfo = (part, side, span 0..1, chord 0..1)
// part: 0 body, 1 pectoral fin, 2 fluke, 3 dorsal, 4 eye
function buildGeometry() {
  const pos = [], info = [], idx = [];
  // closed loft: rows x cols grid wrapped in cols, capped at both ends; winding is fixed by signed volume
  function loft(rows, cols, fn, capA, capB, part, side) {
    const base = pos.length / 3, tri = [];
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const p = fn(i, j); pos.push(p[0], p[1], p[2]); info.push(part, side, p[3] || 0, p[4] || 0);
    }
    const a0 = pos.length / 3; pos.push(...capA); info.push(part, side, 0, 0.5);
    const b0 = a0 + 1; pos.push(...capB); info.push(part, side, 1, 0.5);
    for (let j = 0; j < cols; j++) {
      const k = (j + 1) % cols;
      for (let i = 0; i < rows - 1; i++) {
        const a = base + i * cols + j, b = base + i * cols + k, c = a + cols, d = b + cols;
        tri.push(a, b, c, b, d, c);
      }
      tri.push(base + k, base + j, a0, base + (rows - 1) * cols + j, base + (rows - 1) * cols + k, b0);
    }
    let vol = 0; const [ox, oy, oz] = capA;
    for (let n = 0; n < tri.length; n += 3) {
      const [a, b, c] = [tri[n] * 3, tri[n + 1] * 3, tri[n + 2] * 3];
      const ax = pos[a] - ox, ay = pos[a + 1] - oy, az = pos[a + 2] - oz, bx = pos[b] - ox, by = pos[b + 1] - oy, bz = pos[b + 2] - oz;
      const cx = pos[c] - ox, cy = pos[c + 1] - oy, cz = pos[c + 2] - oz;
      vol += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    }
    for (let n = 0; n < tri.length; n += 3) vol > 0 ? idx.push(tri[n], tri[n + 1], tri[n + 2]) : idx.push(tri[n], tri[n + 2], tri[n + 1]);
  }

  // body
  const N = 180, M = 72;
  loft(N, M, (i, j) => {
    const x = X0 + (X1 - X0) * (1 - Math.pow(1 - i / N, 1.5)), a = (j / M) * Math.PI * 2;
    const { ry, rz } = bodyRadius(x), c = Math.cos(a), head = ss(-3, 7, x);
    const y = c >= 0 ? c : -Math.pow(-c, 1 - 0.28 * head) * (1 - 0.06 * head);
    return [x, bodyCenterY(x) + ry * y, rz * Math.sin(a), 0, 0];
  }, [X0 - 0.1, bodyCenterY(X0), 0], [X1, bodyCenterY(X1), 0], 0, 0);

  // wing: le/te in x, centre(s, x) -> [y, z], thickness along y (or z when up = true)
  function wing(part, side, le, te, centre, thick, rows = 64, cols = 28, up = false) {
    const P = (s, b) => {
      const c = 0.5 - 0.5 * Math.cos(b), x = le(s) + (te(s) - le(s)) * c, [y, z] = centre(s, x);
      const h = Math.sin(b) * thick(s) * (1.25 - 0.7 * c);
      return [x, y + (up ? 0 : h), z + (up ? h : 0), s, c];
    };
    const mid = (s) => { const x = (le(s) + te(s)) / 2; return [x, ...centre(s, x)]; };
    loft(rows, cols, (i, j) => P(1 - Math.pow(1 - i / (rows - 1), 1.4) * 1, (j / cols) * Math.PI * 2), mid(0), mid(1), part, side);
  }
  for (const side of [-1, 1]) {
    const finLE = (s) => 6.4 - 5.6 * Math.pow(s, 1.35) + 0.13 * Math.sin(s * 44) * ss(0.08, 0.25, s) * (1 - s * 0.7);
    wing(1, side, finLE, (s) => 6.4 - 5.6 * Math.pow(s, 1.35) - (2.5 + 0.5 * Math.sin(s * 3)) * Math.pow(1 - s, 0.55) - 0.04,
      (s) => [-1.6 - 1.7 * Math.pow(s, 1.2), side * (3.0 + 7.8 * s - 0.6 * s * s)], (s) => 0.34 * Math.pow(1 - s, 0.7) + 0.02, 110);
    wing(2, side, (s) => -13.9 - 4.9 * Math.pow(s, 1.45), (s) => -16.4 - 1.4 * ss(0, 0.32, s) - 1.1 * s * s,
      (s, x) => [bodyCenterY(x) + 0.35 * s * s, side * (5.6 * s - 0.02)], (s) => 0.32 * Math.pow(1 - s, 0.8) + 0.02, 72);
    // eye
    const ex = 8.3, ey = -0.6, { ry, rz } = bodyRadius(ex), rel = (ey - bodyCenterY(ex)) / ry, ez = side * rz * Math.sqrt(1 - rel * rel), R = 0.3;
    loft(14, 24, (i, j) => {
      const th = ((i + 1) / 15) * Math.PI, a = (j / 24) * Math.PI * 2;
      return [ex + R * Math.sin(th) * Math.cos(a), ey + R * 0.85 * Math.sin(th) * Math.sin(a), ez + side * 0.62 * R * Math.cos(th), Math.sin(th), Math.cos(th)];
    }, [ex, ey, ez + side * 0.62 * R], [ex, ey, ez - side * 0.62 * R], 4, side);
  }
  const top = (x) => bodyCenterY(x) + bodyRadius(x).ry;
  wing(3, 0, (s) => -5.4 - 2.9 * Math.pow(s, 0.85), (s) => -8.3 + 0.5 * Math.sin(s * Math.PI) - 0.5 * s,
    (s, x) => [top(x) - 0.3 + 1.7 * s, 0], (s) => 0.2 * (1 - s) + 0.02, 30, 24, true);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const vertexShader = /* glsl */`
uniform float uSwim; attribute vec4 aInfo;
varying vec3 vP, vN0, vN, vW; varying vec4 vI;
${SWIM_GLSL}
void main(){
  vec3 p = position, n = normal; vP = p; vN0 = n; vI = aInfo;
  if (aInfo.x > 0.5 && aInfo.x < 1.5) {           // pectoral flap around its shoulder
    float sd = aInfo.y, s = aInfo.z;
    float a = sd * (0.24*sin(uSwim*0.5) + s*0.30*sin(uSwim*0.5 - 1.0)); float c = cos(a), k = sin(a);
    vec2 piv = vec2(-1.6, 3.0*sd), d = p.yz - piv;
    p.yz = piv + vec2(d.x*c + d.y*k, d.y*c - d.x*k); n.yz = vec2(n.y*c + n.z*k, n.z*c - n.y*k);
  } else if (aInfo.x > 1.5 && aInfo.x < 2.5) {     // fluke tips lag behind the tail beat
    float f = 1.15*sin(uSwim + p.x*0.16 - 1.25), s = aInfo.z;
    p.y += f*s*s; n = normalize(n - vec3(0.0, 0.0, aInfo.y*f*2.0*s/5.6)*n.y);
  }
  vec4 w = modelMatrix * vec4(swim(p), 1.0); vW = w.xyz;
  vN = mat3(modelMatrix) * swimNormal(n, p.x);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const fragmentShader = /* glsl */`
uniform float uTime, uSong, uNight; uniform vec3 uSun, cWhale, cBelly, cGlow, cSun, cHor, cShade;
varying vec3 vP, vN0, vN, vW; varying vec4 vI;
${NOISE_GLSL}
// glowing dots on a jittered grid; returns intensity
float dots(vec2 q, float r, float keep){ vec2 c = floor(q), f = fract(q) - 0.5; float h = hash21(c + 3.7);
  vec2 o = (vec2(hash21(c + 11.3), hash21(c + 27.1)) - 0.5)*0.3; float rr = r*(0.45 + 0.8*h);  // the halo must fade out inside its own cell
  float d = length(f - o); return step(keep, h)*(smoothstep(rr, rr*0.35, d) + 0.25*pow(smoothstep(0.34, 0.0, d), 2.0))*(0.65 + 0.35*sin(uTime*(1.0 + h*2.0) + h*40.0)); }
void main(){
  vec3 N = normalize(vN), N0 = normalize(vN0), V = normalize(cameraPosition - vW);
  float part = vI.x, x = vP.x; bool body = part < 0.5;
  float cy = -0.0042*x*x + 0.02*x, ang = atan(abs(vP.z), vP.y - cy);   // 0 = spine, PI = belly
  float n1 = fbm(vP*0.55), n2 = fbm(vP*2.3 + 7.0);
  // --- skin
  float belly = smoothstep(0.12, -0.55, N0.y + (n1 - 0.5)*0.9);
  if (body) belly *= smoothstep(-13.0, 3.0, x)*0.75 + 0.25;
  if (part > 0.5 && part < 1.5) belly = max(belly*0.9, smoothstep(0.16, 0.0, vI.w)*0.45*n2*1.6);
  vec3 top = cWhale*(0.55 + 0.95*n1)*(0.8 + 0.45*n2);
  vec3 alb = mix(top, cBelly*(0.42 + 0.35*n2), belly*0.85);
  float groove = 0.0;
  if (body) {                                         // throat pleats
    float m = smoothstep(1.62, 1.95, ang)*smoothstep(-2.5, 2.0, x)*smoothstep(12.6, 10.5, x);
    float w = sin(ang*36.0 + 0.5*sin(x*0.5)); groove = m*smoothstep(0.15, -0.85, w);
    alb *= 1.0 - 0.68*groove; N = normalize(N + vec3(0.0, 0.0, sign(vP.z))*cos(ang*36.0)*m*0.16);
    // mouth line, long and gently smiling
    float my = -0.95 + 0.055*(x - 9.0)*(x - 9.0)*0.6; alb *= 1.0 - 0.7*smoothstep(0.07, 0.0, abs(vP.y - my))*smoothstep(6.6, 7.6, x);
    // barnacles & scars near the head
    float hd = smoothstep(4.0, 10.5, x); vec3 q = vP*4.2; vec3 ci = floor(q); float h = hash31(ci);
    float bd = length(fract(q) - 0.5 - (vec3(hash31(ci + 4.0), hash31(ci + 9.0), hash31(ci + 15.0)) - 0.5)*0.4);
    float bar = step(0.80, h)*hd*smoothstep(0.42, 0.55, n1 + 0.08)*(smoothstep(0.32, 0.22, bd) - 0.6*smoothstep(0.14, 0.06, bd));
    alb = mix(alb, vec3(0.50, 0.47, 0.45), clamp(bar, 0.0, 1.0)*0.8);
    float sc = abs(vnoise(vec3(x*0.35, vP.y*2.4 + x*0.7, vP.z*0.8)) - 0.5);
    alb += 0.06*smoothstep(0.012, 0.0, sc)*smoothstep(0.5, 0.65, n1);
  }
  // --- light
  float day = 1.0 - 0.72*uNight, nl = dot(N, uSun);
  float wrap = pow(clamp((nl + 0.45)/1.45, 0.0, 1.0), 1.5);
  vec3 amb = mix(cShade*1.5, vec3(0.62, 0.56, 0.95), N.y*0.5 + 0.5)*(0.95 - 0.35*uNight);
  vec3 bounce = cHor*0.38*clamp(-N.y*0.6 + 0.4, 0.0, 1.0)*day;     // cloud sea bounce
  vec3 col = alb*(amb + bounce + mix(cSun, cHor, 0.35)*wrap*1.7*day);
  float fr = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0), back = pow(clamp(dot(-V, uSun)*0.5 + 0.5, 0.0, 1.0), 2.0);
  col += mix(cHor, cSun, 0.35)*fr*smoothstep(-0.35, 0.6, nl)*(0.35 + 0.65*back)*0.85*day;
  col += vec3(0.20, 0.22, 0.48)*fr*0.4;
  vec3 H = normalize(V + uSun); col += cSun*pow(max(dot(N, H), 0.0), 38.0)*0.22*day*(0.5 + n2);
  if (part > 0.5 && part < 2.5) col += cHor*vec3(0.9, 0.55, 0.5)*back*0.10*day*vI.z;  // thin fins let light through
  col = min(col, vec3(0.95));
  // --- bioluminescence, pulses run head -> tail
  float wave = pow(0.5 + 0.5*sin(x*0.75 + uTime*1.7), 4.0), fast = pow(0.5 + 0.5*sin(x*0.55 + uTime*5.0), 6.0)*uSong;
  float g = 0.0;
  if (body) {
    float a = ang + 0.09*sin(x*0.55 + 0.6) + 0.04*sin(x*1.7);
    float ends = smoothstep(-15.0, -12.5, x)*smoothstep(11.8, 9.0, x);
    float band = smoothstep(0.30, 0.0, abs(a - 1.42)) + 0.55*smoothstep(0.14, 0.0, abs(a - 1.02));
    g += dots(vec2(x*2.1, a*8.5), 0.24, 0.42)*band*1.25;
    g += dots(vec2(x*4.6 + 3.0, a*19.0), 0.26, 0.62)*band*0.6;
    float flow = smoothstep(0.25, 0.9, sin(x*2.2 + uTime*2.4)*0.5 + 0.5);
    g += (smoothstep(0.022, 0.0, abs(a - 1.42)) + 0.6*smoothstep(0.015, 0.0, abs(a - 1.66 - 0.05*sin(x*0.9))))*flow*0.7;
    g += groove*smoothstep(2.0, 6.0, x)*0.10*(wave + 2.0*fast);
    g *= ends;
  } else if (part < 2.5) {
    float s = vI.z, c = vI.w, tw = pow(0.5 + 0.5*sin(s*7.0 - uTime*1.9), 3.0);
    g += dots(vec2(s*(part < 1.5 ? 20.0 : 13.0), c*6.0), 0.24, 0.55)*smoothstep(0.42, 0.0, abs(c - 0.42))*0.8;
    g += smoothstep(0.035, 0.0, abs(c - 0.3))*tw*0.45*smoothstep(1.0, 0.8, s);
    g *= smoothstep(0.12, 0.3, s); wave = tw;
  }
  float power = (0.30 + 0.95*wave)*(0.55 + 0.75*uNight) + uSong*(0.8 + 2.2*fast + wave);
  vec3 gc = mix(cGlow, vec3(0.45, 0.62, 1.0), 0.5*n1);
  col += min(gc*g*power*1.5, vec3(3.0));
  if (part > 3.5) {                                   // kind, softly lit eye
    float r = length(vP.xy - vec2(8.3, -0.6))/0.3, front = step(0.0, vI.w);
    vec3 iris = mix(vec3(1.0, 0.72, 0.36), cGlow, smoothstep(0.35, 0.75, r));
    float lid = smoothstep(0.16, 0.05, vP.y + 0.6);
    col = mix(vec3(0.012, 0.02, 0.035), iris*(1.3 + 0.9*uSong + 0.4*uNight), smoothstep(0.30, 0.38, r)*smoothstep(0.80, 0.66, r)*lid*front);
    col += vec3(1.8)*smoothstep(0.16, 0.08, length(vP.xy - vec2(8.36, -0.54))/0.3)*front;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createWhale() {
  const group = new THREE.Group(); group.name = 'whale';
  const material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: {
      uTime: U.uTime, uSwim: U.uSwim, uSong: U.uSong, uNight: U.uNight, uSun: { value: SUN_DIR },
      cWhale: { value: PAL.whale }, cBelly: { value: PAL.whaleBelly }, cGlow: { value: PAL.glow },
      cSun: { value: PAL.sun }, cHor: { value: PAL.horizon }, cShade: { value: PAL.cloudShade },
    },
  });
  const mesh = new THREE.Mesh(buildGeometry(), material);
  mesh.frustumCulled = false;
  group.add(mesh);
  return { group, update() {} }; // all motion is driven by the shared uniforms
}
