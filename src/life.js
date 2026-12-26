import * as THREE from 'three';
import { PAL, SUN_DIR, U, SWIM_GLSL, NOISE_GLSL, bodyRadius, bodyCenterY, X0, X1, rng } from './shared.js';

const TAU = Math.PI * 2;
const END = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
const sun = { value: SUN_DIR };
const setAttr = (g, name, arr, n) => g.setAttribute(name, new THREE.Float32BufferAttribute(arr, n));
const show = (o) => { o.frustumCulled = false; return o; };

// ---------- airships ----------
const LIT_VERT = `
attribute vec3 aCol; attribute float aGlow; varying vec3 vC, vN, vW; varying float vG;
void main(){ vC=aCol; vG=aGlow; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const LIT_FRAG = `
uniform vec3 uSun; uniform float uTime, uNight; varying vec3 vC, vN, vW; varying float vG;
void main(){ vec3 N=normalize(vN), V=normalize(cameraPosition-vW); float d=dot(N,uSun);
 float key=smoothstep(-0.35,1.0,d); float rim=pow(1.0-abs(dot(N,V)),2.5)*smoothstep(-0.5,0.6,d);
 vec3 amb=mix(vec3(0.30,0.20,0.42),vec3(0.52,0.38,0.66),N.y*0.5+0.5)*mix(1.0,0.6,uNight);
 vec3 c=vC*(amb+vec3(1.0,0.66,0.40)*key*0.95)+vec3(1.0,0.55,0.32)*rim*0.45;
 c+=vC*vec3(1.0,0.6,0.25)*smoothstep(-0.1,-1.0,N.y)*0.45; // lantern spill on undersides
 c=min(c,vec3(0.95)); c=mix(c,vec3(2.6,1.45,0.55)*(0.9+0.12*sin(uTime*7.0+vW.x)),vG);
 gl_FragColor=vec4(c,1.0); ${END} }`;
const litMat = () => new THREE.ShaderMaterial({ vertexShader: LIT_VERT, fragmentShader: LIT_FRAG, side: THREE.DoubleSide,
  uniforms: { uSun: sun, uTime: U.uTime, uNight: U.uNight } });

// merge [geometry, color | (faceCentroid)=>color, glow] parts into one flat geometry
function merge(parts) {
  const P = [], N = [], C = [], G = [];
  for (const [g0, col, glow = 0] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i += 3) {
      const cy = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
      const c = typeof col === 'function' ? col(cy, cz) : col;
      for (let k = i; k < i + 3; k++) { P.push(p.getX(k), p.getY(k), p.getZ(k)); N.push(n.getX(k), n.getY(k), n.getZ(k)); C.push(c.r, c.g, c.b); G.push(glow); }
    }
  }
  const g = new THREE.BufferGeometry(); setAttr(g, 'position', P, 3); setAttr(g, 'normal', N, 3); setAttr(g, 'aCol', C, 3); setAttr(g, 'aGlow', G, 1); return g;
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function makeAirship(a, b, mat) {
  const A = new THREE.Color(a), B = new THREE.Color(b), wood = new THREE.Color('#7a4526'), dark = new THREE.Color('#3c2230'), lamp = new THREE.Color('#ffb45a');
  const balloon = new THREE.SphereGeometry(1, 24, 14).rotateZ(-Math.PI / 2).scale(0.65, 0.3, 0.3);
  const stripe = (y, z) => (Math.floor(((Math.atan2(z, y) + TAU) % TAU) / TAU * 12 + 1e-4) % 2 ? A : B);
  const hull = new THREE.SphereGeometry(1, 12, 8, 0, TAU, Math.PI / 2, Math.PI / 2).scale(0.27, 0.13, 0.1).translate(0, -0.4, 0);
  const parts = [[balloon, stripe], [hull, wood], [box(0.5, 0.025, 0.19, 0, -0.4, 0), dark],
    [box(0.24, 0.3, 0.015, -0.6, 0.16, 0), A], [box(0.24, 0.26, 0.015, -0.6, -0.15, 0), A], [box(0.24, 0.015, 0.62, -0.6, 0, 0), A],
    [new THREE.SphereGeometry(0.05, 10, 8).translate(0.3, -0.42, 0), lamp, 1], [box(0.1, 0.07, 0.12, -0.06, -0.35, 0), lamp, 1]];
  for (const x of [-0.18, 0.18]) for (const z of [-0.08, 0.08]) parts.push([box(0.012, 0.2, 0.012, x, -0.31, z), dark]);
  const ship = new THREE.Group(); ship.add(show(new THREE.Mesh(merge(parts), mat)));
  const prop = show(new THREE.Mesh(merge([[box(0.015, 0.3, 0.045, 0, 0, 0), wood], [box(0.015, 0.045, 0.3, 0, 0, 0), wood]]), mat));
  prop.position.set(-0.31, -0.42, 0); ship.add(prop); ship.rotation.order = 'YZX'; ship.userData.prop = prop; return ship;
}

// ---------- birds ----------
function makeBirds(n = 140) {
  const g = new THREE.InstancedBufferGeometry(), R = rng(77), v = [];
  for (const s of [-1, 1]) v.push(0.13, 0, 0, -0.1, 0, 0, 0.1, 0, s * 0.3, -0.1, 0, 0, -0.06, 0, s * 0.3, 0.1, 0, s * 0.3, 0.1, 0, s * 0.3, -0.06, 0, s * 0.3, -0.13, 0, s * 0.72);
  v.push(0.27, 0, 0, -0.05, 0, 0.045, -0.05, 0, -0.045, -0.05, 0, 0.03, -0.27, 0, 0.07, -0.27, 0, -0.07);
  setAttr(g, 'position', v, 3); const seed = [];
  for (let i = 0; i < n; i++) seed.push(i / n + (R() - 0.5) * 0.02, (R() + R() - 1) * 1.7, (R() + R() - 1) * 1.1, R());
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seed), 4)); g.instanceCount = n;
  return show(new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uTime: U.uTime, uSun: sun },
    vertexShader: `uniform float uTime; attribute vec4 aSeed; varying vec3 vW; varying float vT;
vec3 path(float s){ float w=smoothstep(0.2,1.0,sin(s-0.5)); return vec3(cos(s)*(23.0+4.0*sin(s*2.0)), 4.5+4.5*sin(s*2.0+0.6)+1.5*sin(s*3.0), sin(s)*(15.0+17.0*w)); }
void main(){ float s=uTime*0.17-aSeed.x*2.1; vec3 c=path(s), f=normalize(path(s+0.02)-c);
 vec3 bank=normalize(path(s+0.06)+path(s-0.06)-2.0*c+vec3(0.0,0.09,0.0));
 vec3 r=normalize(cross(f,normalize(vec3(0.0,1.0,0.0)+bank*0.45))), u=cross(r,f);
 c+=r*(aSeed.y*(1.0+0.5*sin(s*3.0))+0.4*sin(uTime*0.9+aSeed.w*40.0))+u*(aSeed.z+0.7*sin(uTime*1.1-aSeed.x*16.0));
 float a=abs(position.z), ph=uTime*(8.0+aSeed.w*4.0)+aSeed.w*60.0, glide=0.35+0.65*smoothstep(-0.4,0.4,sin(uTime*0.6+aSeed.w*20.0));
 float y=(min(a,0.3)*sin(ph)*1.1+max(a-0.3,0.0)*sin(ph-0.9)*1.4)*glide+a*0.12;
 float k=0.85+aSeed.w*0.4; vT=a/0.72; vec3 w=c+(f*position.x+u*y+r*position.z)*k;
 vW=(modelMatrix*vec4(w,1.0)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.0); }`,
    fragmentShader: `uniform vec3 uSun; varying vec3 vW; varying float vT;
void main(){ vec3 N=normalize(cross(dFdx(vW),dFdy(vW))), V=normalize(vW-cameraPosition);
 float back=pow(max(dot(V,uSun),0.0),2.0), lit=pow(abs(dot(N,uSun)),1.5);
 vec3 c=vec3(0.075,0.04,0.14)+vec3(1.0,0.48,0.26)*(lit*0.35+vT*vT*(0.18+0.5*back)); gl_FragColor=vec4(min(c,vec3(0.95)),1.0); ${END} }` })));
}

// ---------- calf ----------
function makeCalf(uSwim) {
  const P = [], N = [], A = [], I = [], NX = 56, NR = 20; // aFin: x = fin span (0 = body), y = is pectoral
  for (let i = 0; i <= NX; i++) {
    const x = X0 + (X1 - X0) * (1 - Math.pow(1 - i / NX, 1.6)), { ry, rz } = bodyRadius(x), cy = bodyCenterY(x);
    const dr = (bodyRadius(Math.min(X1, x + 0.1)).rz - bodyRadius(x - 0.1).rz) / 0.2;
    for (let j = 0; j <= NR; j++) { const q = j / NR * TAU, c = Math.cos(q), s = Math.sin(q), l = Math.hypot(1, dr); P.push(x, cy + ry * c, rz * s); N.push(-dr / l, c / l, s / l); A.push(0, 0); }
  }
  const grid = (nu, nv, base) => { for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = base + i * (nv + 1) + j, b = a + nv + 1; I.push(a, b, a + 1, b, b + 1, a + 1); } };
  grid(NX, NR, 0);
  for (const s of [-1, 1]) for (const pect of [0, 1]) {
    const base = P.length / 3, nu = 10, nv = 4;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv, chord = (pect ? 2.6 : 3.4) * Math.pow(1 - u, 0.6) + 0.05, th = Math.sin(v * Math.PI) * 0.15 * (1 - u);
      if (pect) P.push(6 - 4.2 * Math.pow(u, 1.4) - v * chord, -1.7 - u * 2.0 + th, s * (3.1 + u * 5.6));
      else P.push(-13.2 - 3.4 * Math.pow(u, 1.3) - v * chord, bodyCenterY(-14) + th, s * u * 5.6);
      N.push(0, 1, s * 0.15); A.push(u + 0.001, pect);
    }
    grid(nu, nv, base);
  }
  const g = new THREE.BufferGeometry(); setAttr(g, 'position', P, 3); setAttr(g, 'normal', N, 3); setAttr(g, 'aFin', A, 2); g.setIndex(I);
  return show(new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide,
    uniforms: { uSwim, uSun: sun, uSong: U.uSong, uTime: U.uTime, uTop: { value: PAL.whale }, uBelly: { value: PAL.whaleBelly }, uGlow: { value: PAL.glow } },
    vertexShader: `uniform float uSwim; attribute vec2 aFin; varying vec3 vR,vN,vW,vL; varying float vF; ${SWIM_GLSL}
void main(){ vec3 p=position; p.y+=aFin.y*aFin.x*aFin.x*2.4*sin(uSwim*0.5+0.6); vR=position; vL=normal; vF=aFin.x;
 vN=normalize(mat3(modelMatrix)*swimNormal(normal,p.x)); vec4 w=modelMatrix*vec4(swim(p),1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 uSun,uTop,uBelly,uGlow; uniform float uSong,uTime; varying vec3 vR,vN,vW,vL; varying float vF; ${NOISE_GLSL}
void main(){ vec3 N=normalize(vN), V=normalize(cameraPosition-vW); float body=step(vF,0.0005);
 float belly=smoothstep(-0.05,-0.45,vL.y+0.18*(vnoise(vR*0.8)-0.5))*smoothstep(-13.0,-4.0,vR.x)*body;
 vec3 alb=mix(uTop*(1.25+0.6*vnoise(vR*1.3)),uBelly*0.75,belly);
 alb*=1.0-0.35*belly*smoothstep(0.6,1.0,sin(vR.z*7.0))*smoothstep(-2.0,3.0,vR.x);
 float d=dot(N,uSun), rim=pow(1.0-abs(dot(N,V)),3.0);
 vec3 c=alb*(mix(vec3(0.42,0.28,0.50),vec3(0.62,0.52,0.88),N.y*0.5+0.5)+vec3(1.0,0.62,0.38)*smoothstep(-0.3,1.0,d));
 c+=vec3(1.0,0.5,0.32)*rim*(0.18+0.55*smoothstep(-0.4,0.7,d));
 vec2 q=vec2(vR.x*0.62,atan(vR.z,vR.y)*3.6), id=floor(q); float h=hash21(id+3.7);
 float dot_=smoothstep(0.24,0.06,length(fract(q)-0.5-0.2*(vec2(h,fract(h*7.3))-0.5)))*step(0.68,h)*smoothstep(-0.35,0.0,vL.y)*body;
 c=min(c,vec3(0.95))+uGlow*dot_*(0.65+0.25*sin(uTime*1.6+h*30.0)+1.4*uSong);
 float eye=1.0-smoothstep(0.2,0.34,length(vR.xy-vec2(9.6,-0.9))); c=mix(c,vec3(0.02,0.03,0.05),eye*body);
 gl_FragColor=vec4(c,1.0); ${END} }` })));
}

// ---------- golden motes ----------
function makeMotes(n = 500) {
  const R = rng(9), g = new THREE.BufferGeometry(), P = [], S = [];
  for (let i = 0; i < n; i++) { P.push(R() * 90, R() * 28, (R() - 0.5) * 64); S.push(R(), R() < 0.12 ? 1 : 0); }
  setAttr(g, 'position', P, 3); setAttr(g, 'aS', S, 2);
  return show(new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime },
    vertexShader: `uniform float uTime; attribute vec2 aS; varying float vA; varying float vL;
void main(){ vec3 p=position; float t=uTime; p.x=mod(p.x-t*(1.6+aS.x*2.2),90.0); p.y=mod(p.y+t*(0.12+aS.x*0.25),28.0);
 vA=smoothstep(0.0,10.0,p.x)*smoothstep(90.0,78.0,p.x)*smoothstep(0.0,4.0,p.y)*smoothstep(28.0,20.0,p.y); p.x-=45.0; p.y-=8.0;
 p.y+=sin(t*0.7+aS.x*40.0)*0.5; p.z+=sin(t*0.4+aS.x*70.0)*0.9; vA*=0.6+0.4*sin(t*(1.5+aS.x*2.0)+aS.x*90.0); vL=aS.y;
 vec4 m=modelViewMatrix*vec4(p,1.0); vA*=smoothstep(2.0,8.0,-m.z); gl_Position=projectionMatrix*m; gl_PointSize=clamp((90.0+aS.x*90.0+aS.y*210.0)/max(-m.z,1.0),1.5,26.0); }`,
    fragmentShader: `varying float vA; varying float vL; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=pow(max(1.0-d,0.0),2.2);
 gl_FragColor=vec4(mix(vec3(0.95,0.62,0.26),vec3(1.7,0.95,0.38),vL)*a*vA,1.0); ${END} }` })));
}

// ---------- song ----------
const additive = (u, vertexShader, fragmentShader) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: u, vertexShader, fragmentShader });
function makeRing(geo) {
  const u = { uAge: { value: 0 }, uAmp: { value: 1 } }, m = show(new THREE.Mesh(geo, additive(u, `uniform float uAge; varying vec3 vN,vV;
void main(){ float k=uAge/4.0, e=1.0-pow(1.0-k,1.7); vec2 d=normalize(position.xy); float an=atan(d.y,d.x);
 float R=0.6+10.5*e+0.22*k*sin(an*9.0+uAge*5.0); vec3 n=normal; vec3 p=vec3(d*R,0.0)+n*(0.16+0.22*k);
 p=vec3(p.z+20.0*e,p.y,-p.x); n=vec3(n.z,n.y,-n.x); vec4 m=modelViewMatrix*vec4(p,1.0); vN=normalMatrix*n; vV=-m.xyz; gl_Position=projectionMatrix*m; }`,
  `uniform float uAge,uAmp; varying vec3 vN,vV; void main(){ float f=abs(dot(normalize(vN),normalize(vV))), k=uAge/4.0;
 float a=(pow(f,7.0)*1.3+pow(f,2.0)*0.12)*smoothstep(0.0,0.06,k)*pow(1.0-k,1.6)*uAmp; gl_FragColor=vec4(mix(vec3(0.5,2.4,3.0),vec3(0.7,0.8,2.6),k)*0.7*a,1.0); ${END} }`)));
  m.position.set(11, 0.5, 0); m.visible = false; return { m, u, age: 99, life: 4 };
}
function makeBurst(seed, n = 200) {
  const R = rng(seed), g = new THREE.BufferGeometry(), V = [], S = [];
  for (let i = 0; i < n; i++) { const q = R() * TAU, r = Math.pow(R(), 0.7) * 2.3; V.push(Math.cos(q) * r - 1.2, 5.5 + R() * 5.5, Math.sin(q) * r); S.push(R()); }
  setAttr(g, 'position', V, 3); setAttr(g, 'aS', S, 1);
  const u = { uAge: { value: 0 }, uAmp: { value: 1 } }, m = show(new THREE.Points(g, additive(u, `uniform float uAge; attribute float aS; varying float vA;
void main(){ float t=max(uAge-aS*0.55,0.0), life=1.7+aS*1.4, k=clamp(t/life,0.0,1.0); vec3 p=position*t*(1.0-0.12*t)+vec3(-0.35*t*t,-2.3*t*t,0.0);
 p.xz+=0.25*t*vec2(sin(t*4.0+aS*50.0),cos(t*3.0+aS*80.0)); vA=step(0.001,t)*pow(1.0-k,1.4); vec4 m=modelViewMatrix*vec4(p,1.0);
 gl_Position=projectionMatrix*m; gl_PointSize=clamp((130.0+aS*150.0)*(1.0-0.5*k)/max(-m.z,1.0),1.5,22.0); }`,
  `uniform float uAmp; varying float vA; void main(){ float a=pow(max(1.0-length(gl_PointCoord-0.5)*2.0,0.0),1.8)*vA*uAmp; gl_FragColor=vec4(vec3(0.7,2.4,3.0)*a,1.0); ${END} }`)));
  m.position.set(7, 4, 0); m.visible = false; return { m, u, age: 99, life: 3.7 };
}

export function createLife() {
  const group = new THREE.Group(), mat = litMat(), calfSwim = { value: 0 };
  const cfg = [['#f0705a', '#fff0d8', 9, 6.4, 0.16, 0.3], ['#2f9c98', '#fff0d8', 11.5, 8.6, -0.12, 1.9], ['#fff0d8', '#f0705a', 13.5, 5.4, 0.1, 3.4],
    ['#f2a34e', '#2f9c98', 8.2, 9.7, 0.14, 4.4], ['#2f9c98', '#f0705a', 15, 7.4, -0.085, 5.5]];
  const ships = cfg.map(([a, b, r, y, w, ph]) => { const s = makeAirship(a, b, mat); Object.assign(s.userData, { r, y, w, ph }); group.add(s); return s; });
  const calf = new THREE.Group(); calf.scale.setScalar(1 / 6); calf.rotation.order = 'YZX'; calf.add(makeCalf(calfSwim));
  group.add(calf, makeBirds(), makeMotes());
  const ringGeo = new THREE.TorusGeometry(1, 0.03, 10, 128);
  const rings = Array.from({ length: 6 }, () => makeRing(ringGeo)), bursts = [makeBurst(5), makeBurst(6)], fx = [...rings, ...bursts];
  fx.forEach((f) => group.add(f.m)); let ri = 0, bi = 0;

  function update(t, dt = 0.016) {
    for (const s of ships) {
      const { r, y, w, ph, prop } = s.userData, a = ph + t * w, sg = Math.sign(w), rz = r * 0.85;
      s.position.set(Math.cos(a) * r + 1, y + Math.sin(t * 0.8 + ph * 3) * 0.35 + Math.sin(a * 2 + ph) * 0.6, Math.sin(a) * rz);
      s.rotation.set(sg * 0.2 + Math.sin(t * 0.9 + ph) * 0.06, Math.atan2(-Math.cos(a) * rz * sg, -Math.sin(a) * r * sg), Math.cos(t * 0.8 + ph * 3) * 0.08);
      prop.rotation.x = t * 14 + ph;
    }
    calfSwim.value = t * 2.3;
    calf.position.set(2 + Math.sin(t * 0.21) * 2.2, -2.5 + Math.sin(t * 0.47) * 0.8, 11 + Math.sin(t * 0.16 + 1) * 1.1);
    calf.rotation.set(Math.sin(t * 0.33) * 0.22, Math.sin(t * 0.16 + 2.4) * 0.12, Math.cos(t * 0.47) * 0.12);
    for (const f of fx) { if (f.age >= f.life) { f.m.visible = false; continue; } f.age += dt; f.m.visible = f.age > 0 && f.age < f.life; f.u.uAge.value = Math.min(f.life, Math.max(0, f.age)); }
  }
  function sing(strength = 1) {
    for (let i = 0; i < 3; i++) { const r = rings[ri++ % rings.length]; r.age = -i * 0.42; r.u.uAmp.value = strength * (1 - i * 0.2); r.m.visible = false; }
    const b = bursts[bi++ % bursts.length]; b.age = 0; b.u.uAmp.value = strength;
  }
  return { group, update, sing };
}
