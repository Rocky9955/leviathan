import * as THREE from 'three';
import { PAL, SUN_DIR, U, NOISE_GLSL, rng } from './shared.js';

const uniforms = () => ({
  uTime: U.uTime, uSong: U.uSong, uNight: U.uNight, uSun: { value: SUN_DIR },
  cZen: { value: PAL.zenith }, cUp: { value: PAL.upper }, cMid: { value: PAL.mid }, cHor: { value: PAL.horizon },
  cSun: { value: PAL.sun }, cLit: { value: PAL.cloudLit }, cShade: { value: PAL.cloudShade }, cGlow: { value: PAL.glow },
});

// Shared by dome, sea and puffs, so fog and horizon always match exactly.
const SKY = /* glsl */`
uniform float uTime, uSong, uNight; uniform vec3 uSun, cZen, cUp, cMid, cHor, cSun, cLit, cShade, cGlow;
${NOISE_GLSL}
float nightAmt(){ return smoothstep(0.25, 1.0, uNight); }
vec3 skyCol(vec3 d){
  float e = d.y, l = length(d.xz);
  float az = 0.5 + 0.5*dot(d.xz/max(l,1e-3), normalize(uSun.xz))*smoothstep(0.0,0.4,l);
  vec3 hor = mix(mix(cMid, cHor, 0.42), cHor*0.98, az*az);
  vec3 c = mix(hor, mix(cMid, cHor, 0.12*az), smoothstep(0.0, 0.2, e));
  c = mix(c, cUp, smoothstep(0.1, 0.46, e));
  c = mix(c, cZen, smoothstep(0.36, 0.95, e));
  float g = max(dot(d, uSun), 0.0);
  vec3 glow = cHor*pow(g,5.0)*0.16 + cSun*pow(g,60.0)*0.34;
  float n = nightAmt();
  vec3 nc = mix(vec3(0.022,0.030,0.085), vec3(0.003,0.005,0.022), smoothstep(0.0,0.6,e));
  nc += cHor*exp(-abs(e)*20.0)*(0.08 + 0.5*az*az);
  return mix(c + glow, nc + glow*0.16, n);
}
`;
const END = /* glsl */`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

function makeDome() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: uniforms(),
    vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */`varying vec3 vD; ${SKY}
    float stars(vec3 d, float s, float th){
      vec3 p = d*s, i = floor(p), f = fract(p)-0.5; float h = hash31(i+7.0);
      if(h < th) return 0.0;
      float r = hash31(i+91.0), tw = 0.6 + 0.4*sin(uTime*(1.0+r*4.0) + r*80.0);
      return smoothstep(0.30, 0.0, length(f - (vec3(r,fract(r*17.0),fract(r*53.0))-0.5)*0.4))*tw*(0.35+r);
    }
    void main(){
      vec3 d = normalize(vD); float e = d.y, n = nightAmt();
      vec3 c = skyCol(d);
      // ringed planet
      vec3 P = normalize(vec3(-0.80,0.36,-0.42)), R = normalize(cross(P, vec3(0,1,0))), Up = cross(R, P);
      float cover = 0.0;
      if(dot(d,P) > 0.7){
        vec2 q = vec2(dot(d,R), dot(d,Up))/0.15; float r = length(q);
        float body = smoothstep(1.0, 0.985, r);
        vec3 N = vec3(q, sqrt(max(0.0, 1.0-r*r)));
        vec3 L = normalize(vec3(dot(uSun,R), dot(uSun,Up)+0.2, 0.35));
        float a = 0.42; vec2 k = mat2(cos(a),-sin(a),sin(a),cos(a))*q;
        float bands = 0.75 + 0.35*vnoise(vec3(k.x*0.6, k.y*7.0 + vnoise(vec3(k*3.0,1.0)), 3.0));
        vec3 pc = mix(vec3(0.95,0.72,0.78), vec3(0.62,0.72,1.0), n)*bands*(0.18 + 0.82*smoothstep(-0.15,0.9,dot(N,L)));
        float rr = length(vec2(k.x, k.y/0.24));
        float ring = smoothstep(1.32,1.4,rr)*smoothstep(2.15,2.05,rr)*(0.35+0.65*vnoise(vec3(rr*16.0,2.0,5.0)));
        ring *= 1.0 - 0.85*smoothstep(1.72,1.75,rr)*smoothstep(1.82,1.79,rr);
        ring *= (k.y > 0.0) ? 1.0-body : 1.0;
        cover = max(body, ring*0.6);
        c += (pc*body*(1.0-ring*0.5) + vec3(1.0,0.82,0.75)*ring*0.55)*mix(0.30, 0.42, n);
      }
      // stars
      float st = stars(d, 95.0, 0.955) + stars(d.zxy, 170.0, 0.965)*0.6;
      c += mix(vec3(1.0,0.86,0.75), vec3(0.75,0.88,1.0), hash31(floor(d*95.0)))*st*(1.0-cover)
           * smoothstep(0.04,0.55,e + n*0.3)*mix(0.35, 2.2, smoothstep(0.1,0.9,uNight));
      // aurora ribbons
      float au = smoothstep(0.35, 0.95, uNight)*smoothstep(0.05,0.28,e)*(1.0-smoothstep(0.72,0.98,e));
      if(au > 0.001){
        vec2 a = d.xz/(e+0.35);
        for(int i=0;i<2;i++){
          float fi = float(i);
          float w = vnoise(vec3(a*(1.15+fi*0.5) + fi*7.3, uTime*0.045 + fi*3.0)) + 0.16*vnoise(vec3(a*4.0, uTime*0.12));
          float rib = 1.0 - abs(2.0*w - 1.15); rib = pow(clamp(rib,0.0,1.0), 9.0);
          float ray = 0.45 + 0.75*vnoise(vec3(atan(a.y,abs(a.x)+0.01)*22.0, fi*9.0, uTime*0.35));
          c += mix(vec3(0.08,0.95,0.72), vec3(0.50,0.18,1.0), clamp(smoothstep(0.15,0.65,e)+fi*0.35,0.0,1.0))*rib*ray*au*(0.62-fi*0.2)*(1.0+uSong*0.8);
        }
      }
      // sun
      float g = dot(d, uSun);
      c += cSun*(smoothstep(0.9962,0.9972,g)*2.3 + smoothstep(0.985,0.9972,g)*0.22)*(1.0-0.9*n);
      // cirrus streaks
      vec2 s = d.xz/(max(e,0.0)+0.14);
      s = mat2(0.9,-0.43,0.43,0.9)*s;
      float ci = fbm(vec3(s.x*0.55 + uTime*0.012, s.y*2.7 + vnoise(vec3(s*0.8,4.0))*1.4, uTime*0.008));
      ci = smoothstep(0.46,0.78,ci)*smoothstep(0.015,0.14,e)*(1.0-smoothstep(0.45,0.85,e));
      vec3 cc = mix(cMid*1.25, cLit*1.15 + cSun*pow(max(g,0.0),8.0)*0.7, 0.35+0.65*smoothstep(-0.3,0.9,g));
      c = mix(c, mix(cc, vec3(0.045,0.055,0.13), n), ci*0.55);
      c += (hash21(gl_FragCoord.xy)-0.5)/300.0;
      gl_FragColor = vec4(max(c,0.0), 1.0); ${END} }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), m);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return mesh;
}

const SEA = /* glsl */`
// abs(noise) billows: round crowns with creased valleys, like cumulus tops
float puff(vec3 p){ float b = 1.0-abs(2.0*vnoise(p)-1.0)*1.0; b = 1.0-b; return 1.0-(1.0-b)*(1.0-b); }
float wake(vec2 p){ // + = carved out, - = pushed-up shoulders
  float back = max(0.0, 12.0-p.x), w = 4.5 + back*0.24;
  float on = smoothstep(19.0, 4.0, p.x)*exp(-back*0.013);
  float z = abs(p.y);
  return on*(exp(-z*z/(w*w)) - 0.42*exp(-pow(abs(z-w*1.55)/(w*0.42),2.0)));
}
float seaH(vec2 p, float detail){
  vec3 q = vec3(p.x + uTime*3.0, uTime*0.10, p.y);
  float h = vnoise(q*vec3(0.021,0.3,0.026))*2.6;
  h += puff(q*vec3(0.062,0.6,0.070)+vec3(3.0))*2.1;
  h += puff(q*vec3(0.145,0.9,0.155)+vec3(11.0))*1.05;
  if(detail > 0.01) h += (puff(q*vec3(0.36,1.4,0.38)+vec3(23.0))*0.46 + puff(q*vec3(0.85,2.0,0.88))*0.17)*detail;
  return h - wake(p)*3.0;
}
`;
function makeSea() {
  const N = 230, H = 620, geo = new THREE.PlaneGeometry(2, 2, N, N);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, warp = (u) => Math.sign(u) * H * (0.13 * Math.abs(u) + 0.87 * Math.pow(Math.abs(u), 2.5));
  for (let i = 0; i < p.count; i++) p.setXYZ(i, warp(p.getX(i)), 0, warp(p.getZ(i)));
  const m = new THREE.ShaderMaterial({
    uniforms: uniforms(),
    vertexShader: /* glsl */`varying vec3 vW; ${SKY}${SEA}
    void main(){ vec4 w = modelMatrix*vec4(position,1.0);
      w.y += -11.6 + seaH(w.xz, 1.0-smoothstep(30.0,90.0,length(w.xz))); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`varying vec3 vW; ${SKY}${SEA}
    void main(){
      vec3 V = vW - cameraPosition; float dist = length(V); V /= dist;
      float det = 1.0-smoothstep(50.0,170.0,dist), ep = 0.22 + dist*0.006;
      float h = seaH(vW.xz, det), hx = seaH(vW.xz+vec2(ep,0.0), det), hz = seaH(vW.xz+vec2(0.0,ep), det);
      vec3 N = normalize(vec3(h-hx, ep*1.15, h-hz));
      float n = nightAmt(), sd = max(dot(V,uSun),0.0);
      vec3 L = normalize(uSun + vec3(0.0,0.22,0.0));
      float lit = smoothstep(-0.12, 0.85, dot(N,L));
      float crown = smoothstep(0.8, 4.6, h);
      vec3 sky = skyCol(normalize(vec3(N.x*0.5, 0.55, N.z*0.5)));
      vec3 c = mix(cShade*0.75, cMid*0.95, crown*0.6) + sky*0.16*N.y;
      c = mix(c, cLit*1.12, lit*(0.35+0.65*crown));
      // silver lining: thin crowns glow when looking toward the sun
      float rim = pow(1.0-max(dot(N,-V),0.0), 3.0);
      c += cSun*(rim*0.55*pow(sd,3.0) + crown*0.30*pow(sd,6.0))*(0.3+0.7*crown);
      vec3 moon = vec3(0.10,0.14,0.30)*smoothstep(-0.2,0.9,dot(N,normalize(vec3(-0.8,0.5,-0.42)))) + vec3(0.012,0.014,0.045);
      c = mix(c, moon*(0.35+0.75*crown) + cHor*lit*pow(sd,4.0)*0.12, n);
      // bioluminescent spill below the whale
      vec2 o = (vW.xz - vec2(-1.0,0.0))/vec2(17.0,9.0);
      float ring = exp(-pow(abs(length(vW.xz)-mix(52.0,8.0,uSong))/5.0,2.0))*uSong;
      c += cGlow*(exp(-dot(o,o))*(0.07+0.95*uSong) + ring*0.35)*(0.35+0.65*crown);
      float fog = 1.0-exp(-pow(dist/210.0,1.7)); fog = max(fog, smoothstep(300.0,520.0,dist));
      c = mix(c, skyCol(V), fog);
      gl_FragColor = vec4(max(c,0.0),1.0); ${END} }`,
  });
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = -5;
  return mesh;
}

function makePuffs() {
  const N = 64, R = rng(77), geo = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1);
  geo.index = q.index; geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv);
  const a = new Float32Array(N * 4), b = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const near = i < 6, side = R() < 0.5 ? -1 : 1, z = side * (near ? 9 + R() * 5 : 15 + Math.pow(R(), 1.4) * 75);
    a.set([R() * 260, near ? -8 + R() * 3 : -8 + Math.pow(R(), 1.6) * 22, z, 7 + R() * 13 + Math.abs(z) * 0.12], i * 4);
    b.set([R() * 100, 3.4 + R() * 2.6, 0.38 + R() * 0.3, 0.16 + R() * 0.22], i * 4); // seed, speed, aspect, opacity
  }
  geo.setAttribute('aA', new THREE.InstancedBufferAttribute(a, 4)); geo.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4));
  geo.instanceCount = N;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: uniforms(),
    vertexShader: /* glsl */`attribute vec4 aA, aB; uniform float uTime; varying vec2 vUv; varying vec3 vW; varying float vA, vS;
    void main(){ vUv = uv*2.0-1.0; vS = aB.x;
      float x = mod(aA.x - uTime*aB.y, 260.0) - 130.0;
      vec4 mv = viewMatrix*vec4(x, aA.y + sin(uTime*0.2+aB.x)*0.5, aA.z, 1.0);
      vA = aB.w*smoothstep(130.0,95.0,abs(x))*smoothstep(8.0,26.0,-mv.z);
      mv.xy += position.xy*aA.w*vec2(1.7, aB.z*1.7);
      vW = (inverse(viewMatrix)*mv).xyz; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: /* glsl */`varying vec2 vUv; varying vec3 vW; varying float vA, vS; ${SKY}
    void main(){
      float r = length(vUv); if(r > 1.0 || vA < 0.003) discard;
      float f = fbm(vec3(vUv*vec2(2.3,1.5), vS + uTime*0.04));
      float a = smoothstep(0.12, 0.75, (1.0-r)*1.15 + (f-0.5)*1.3)*smoothstep(1.0,0.65,r)*vA;
      vec3 V = normalize(vW-cameraPosition); float sd = max(dot(V,uSun),0.0), n = nightAmt();
      vec3 c = mix(mix(cShade,cMid,0.6), cLit*1.05, smoothstep(-0.7,0.7,vUv.y + (f-0.5)*1.6)) + cSun*pow(sd,5.0)*0.45;
      c = mix(c, vec3(0.045,0.06,0.15), n);
      c = mix(c, skyCol(V), smoothstep(40.0,170.0,length(vW-cameraPosition))*0.7);
      gl_FragColor = vec4(c, a); ${END} }`,
  });
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 5;
  return mesh;
}

export function createSky() {
  const group = new THREE.Group(), dome = makeDome();
  group.add(dome, makeSea(), makePuffs());
  return { group, update(t, dt, camera) { if (camera) dome.position.copy(camera.position); } };
}
