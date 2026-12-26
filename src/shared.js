// LEVIATHAN shared contract. READ-ONLY for module authors.
import * as THREE from 'three';

// World: whale swims toward +X, up is +Y. Body spans x in [-15 (tail stock end), +13 (snout)], centred at origin.
// Cloud sea surface sits around y = -9. Camera orbits at radius ~ 30-45 looking at (0,2,0).
// Mood: dusk. Deep indigo zenith -> violet -> rose -> molten peach horizon. City windows are warm amber. Whale is deep teal/ink with cyan bioluminescent spots.
export const PAL = {
  zenith: new THREE.Color('#0b1030'), upper: new THREE.Color('#2a2560'), mid: new THREE.Color('#8a3f7c'),
  horizon: new THREE.Color('#ff9a62'), sun: new THREE.Color('#ffd9a0'),
  cloudLit: new THREE.Color('#ffb98f'), cloudShade: new THREE.Color('#3a2a66'),
  whale: new THREE.Color('#16324a'), whaleBelly: new THREE.Color('#b9cdd6'), glow: new THREE.Color('#5ff2ff'),
  window: new THREE.Color('#ffb45a'),
};
export const SUN_DIR = new THREE.Vector3(0.75, 0.13, -0.65).normalize(); // low sun, ahead & behind the whale (backlight)

// Uniforms shared BY REFERENCE. Put these same objects into your material.uniforms. main.js updates them each frame.
export const U = {
  uTime: { value: 0 },    // seconds
  uSwim: { value: 0 },    // swim phase (radians), use through the swim() function only
  uSong: { value: 0 },    // 0..1 pulse when the whale sings (click / space) -> glow brighter, city lights ripple
  uNight: { value: 0.35 },// 0 = golden dusk, 1 = deep night with stars & aurora
};

// ---- whale body profile (rest pose) ----
export const X0 = -15, X1 = 13;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// half-width (z) and half-height (y) of the body at x
export function bodyRadius(x) {
  const u = Math.min(1, Math.max(0, (x - X0) / (X1 - X0)));       // 0 tail .. 1 snout
  const front = Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, (u - 0.62) / 0.38), 2.6)), 0.5);
  const back = 0.09 + 0.91 * smooth(0, 0.62, u);
  const r = 4.3 * back * front;
  return { ry: r * 0.86, rz: r };
}
// centreline height at x (gentle arch)
export function bodyCenterY(x) { return -0.012 * x * x * 0.35 + 0.02 * x; }
// Point on the back surface (rest pose) at (x,z): returns y, or null if outside of the body
export function backY(x, z) {
  const { ry, rz } = bodyRadius(x); if (Math.abs(z) >= rz) return null;
  return bodyCenterY(x) + ry * Math.sqrt(1 - (z * z) / (rz * rz));
}
// Swim deformation: vertical undulation, strong at the tail, ~zero at the head. EVERYTHING attached to the whale must use it.
export function swimOffset(x, phase = U.uSwim.value) {
  const k = Math.min(1.8, Math.max(0, (8 - x) / 23));
  return Math.sin(phase + x * 0.16) * 2.6 * k * k + Math.sin(phase * 0.5) * 0.35;
}
export function swimSlope(x, phase = U.uSwim.value) { const e = 0.05; return (swimOffset(x + e, phase) - swimOffset(x - e, phase)) / (2 * e); }
// GLSL twin. Needs `uniform float uSwim;` declared by you. swim(p) takes WHALE-LOCAL rest position and returns deformed whale-local position.
export const SWIM_GLSL = /* glsl */`
float swimOff(float x){ float k = clamp((8.0 - x)/23.0, 0.0, 1.8); return sin(uSwim + x*0.16)*2.6*k*k + sin(uSwim*0.5)*0.35; }
float swimSlope(float x){ return (swimOff(x+0.05)-swimOff(x-0.05))/0.1; }
// rigid-ish bend: shifts the slice and tilts it around the centreline
vec3 swim(vec3 p){ float s = swimSlope(p.x); float a = atan(s); float c = cos(a), sn = sin(a);
  return vec3(p.x - p.y*sn, p.y*c + swimOff(p.x), p.z); }
vec3 swimNormal(vec3 n, float x){ float a = atan(swimSlope(x)); float c = cos(a), s = sin(a); return vec3(n.x*c - n.y*s, n.x*s + n.y*c, n.z); }
`;
// JS twin of swim()
export function swimPoint(p, out = new THREE.Vector3(), phase = U.uSwim.value) {
  const a = Math.atan(swimSlope(p.x, phase)); const y = p.y, x = p.x;
  return out.set(x - y * Math.sin(a), y * Math.cos(a) + swimOffset(x, phase), p.z);
}
export const NOISE_GLSL = /* glsl */`
float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float hash31(vec3 p){ p=fract(p*0.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
 return mix(mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x),mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x),mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=0.5; } return s; }
`;
export function rng(seed = 1) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
