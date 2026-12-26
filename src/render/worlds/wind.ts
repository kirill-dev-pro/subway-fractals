import * as THREE from "three";
import { mulberry } from "../../sim/frame";
import { coarse, LAMP, STRIP } from "../geo";
import { Hero, type Outfit } from "../hero";
import { LIT, SKY, VERT_LIT } from "../lit";
import { flareAt, hash, mod, parts, PERIOD, Pool, type World } from "../pool";
import { beam, behind, bend, bendRigid, DOME_VERT, flare, LIGHTS, stains, U } from "../shader";
import { cone } from "./tunnel";
import { bird, cloud, dye, island, petal, sails, viaduct, WIND_KIT } from "./wind-geo";

interface Weather {
  sun: [right: number, up: number, ahead: number];
  zenith: string; horizon: string; mist: string; light: [number, number, number]; shade: [number, number, number]; glow: [number, number, number];
  cloudLit: string; cloudShade: string; leaf: string; leafMix: number; accent: string; night: number;
}
/** A day from noon to night, and the blossom after it. */
const WEATHER: Weather[] = [
  { sun: [0.62, 0.92, -0.9], zenith: "#2a7fd6", horizon: "#b5e2f7", mist: "#9fcdeb", light: [1.42, 1.3, 1.05], shade: [0.36, 0.5, 0.7], glow: [0.5, 0.42, 0.24], cloudLit: "#fffef8", cloudShade: "#9dbfe0", leaf: "#5fae3a", leafMix: 0, accent: "#ff7a3a", night: 0 },
  { sun: [0.55, 0.5, -1.25], zenith: "#5b78c4", horizon: "#ffd09a", mist: "#f5a78f", light: [1.7, 1.0, 0.58], shade: [0.46, 0.38, 0.6], glow: [1.0, 0.5, 0.2], cloudLit: "#ffe0b8", cloudShade: "#b9809f", leaf: "#c98a2e", leafMix: 0.35, accent: "#ff5f3a", night: 0.25 },
  { sun: [-0.5, 0.85, -0.95], zenith: "#0f2456", horizon: "#3f78a8", mist: "#25497c", light: [0.34, 0.5, 0.78], shade: [0.1, 0.17, 0.34], glow: [0.1, 0.16, 0.24], cloudLit: "#86a9d6", cloudShade: "#294a80", leaf: "#3f7f6a", leafMix: 0.4, accent: "#ffa445", night: 1 },
  { sun: [-0.6, 0.8, -0.95], zenith: "#6fb6cf", horizon: "#fbe6e4", mist: "#dcc9dc", light: [1.38, 1.24, 1.1], shade: [0.5, 0.5, 0.68], glow: [0.4, 0.3, 0.26], cloudLit: "#fff7f4", cloudShade: "#c2b4d2", leaf: "#f29cb7", leafMix: 0.92, accent: "#ff5d7d", night: 0 },
];

const colour = (v = "#fff") => ({ value: new THREE.Color(v) });
const W = { uZenith: colour(), uHorizon: colour(), uMist: colour(), uShade: colour(), uSunGlow: colour(), uCloudLit: colour(), uCloudShade: colour(), uLeaf: { value: new THREE.Vector4() } };

const AIR = /* glsl */ `
uniform vec3 uZenith, uHorizon, uMist, uSunGlow, uCloudLit, uCloudShade;
vec3 air(vec3 d) {
  float y = (uSky * d).y, a = max(0.0, dot(d, uSun));
  vec3 c = y > 0.0 ? mix(uHorizon, uZenith, 1.0 - exp(-y * 2.6)) : mix(uHorizon, uMist, 1.0 - exp(y * 6.0));
  return c + uSunGlow * (0.3 * pow(a, 6.0) + 0.5 * pow(a, 70.0));
}`;

const PAINT = /* glsl */ `
${LIT}
uniform sampler2D uTex; uniform vec3 uShade; uniform vec4 uLeaf;
${AIR}
void main() {
  dissolve();
  float kind = floor(vM.z + 0.5);
  vec3 view = vP - cameraPosition; float dist = length(view);
  vec3 V = view / dist, N = normalize(vN);
  if (!gl_FrontFacing && kind != 11.0) N = -N;
  vec3 an = abs(vLN);
  vec2 uv = (an.x > an.y && an.x > an.z ? vL.zy : an.y > an.z ? vL.xz : vL.xy) + vFx.x * 37.0;
  vec4 t = texture2D(uTex, uv / 5.0), big = texture2D(uTex, uv / 29.0 + 0.3);

  vec3 alb = vC.rgb;
  if (kind == 13.0) { float h = fract(vFx.x * 7.31); alb = h < 0.36 ? alb : h < 0.62 ? vec3(0.02, 0.24, 0.28) : h < 0.84 ? vec3(0.72, 0.33, 0.04) : vec3(0.05, 0.13, 0.33); }
  if (kind == 10.0 || kind == 11.0) { big = texture2D(uTex, vec2(vP.z - uS, vL.x) / 29.0); alb = mix(alb * vec3(0.6, 0.8, 0.62), alb * vec3(1.45, 1.22, 0.8), smoothstep(0.36, 0.62, 0.8 * big.b + 0.2 * t.b)); }
  if (kind == 12.0) alb = mix(alb, uLeaf.rgb * (0.75 + 0.5 * dot(alb, vec3(1.0))), uLeaf.w);
  alb *= 0.8 + 0.4 * t.r; // dabs of the brush

  vec3 n = normalize(N + (vec3(t.r, t.b, big.r) - 0.5) * (kind == 0.0 ? 0.4 : 0.15));
  float nl = dot(n, uSun) + (t.r - 0.5) * 0.35, sun = sunlight(N, 0.0011);
  if (kind == 12.0) nl = nl * 0.75 + 0.18;
  float lit = smoothstep(0.0, 0.16, nl) * smoothstep(0.2, 0.6, sun), more = smoothstep(0.34, 0.66, nl);
  vec3 skyUp = vec3(uSky[0][1], uSky[1][1], uSky[2][1]);
  vec3 col = alb * (uShade * (0.86 + 0.34 * dot(N, skyUp)) + uSunCol * lit * (0.62 + 0.3 * more));

  float lamps = 0.12 + 0.88 * uNight;
  for (int i = 0; i < ${LIGHTS}; i++) {
    if (uLPos[i].w <= 0.0) continue;
    vec3 L = uLPos[i].xyz - vP; float d = length(L); L /= d;
    float f = clamp(1.0 - d / uLPos[i].w, 0.0, 1.0), att = f * f / (1.0 + d * d * 0.018);
    if (uLDir[i].w > 0.5) att *= smoothstep(0.86, 0.97, dot(-L, uLDir[i].xyz)) * 1.6;
    if (att <= 0.0) continue;
    col += alb * uLCol[i] * vec3(1.0, 0.85, 0.6) * att * smoothstep(-0.1, 0.3, dot(n, L)) * lamps;
  }
  col *= 1.0 - 0.5 * footprint();

  float keep = 1.0;
  if (kind == 1.0) { col = mix(vC.rgb * 0.9 + 0.15, mix(vC.rgb, vec3(1.0, 0.72, 0.36), 0.6) * 2.6, uNight) * (0.5 + 0.5 * vFx.y); keep = 0.75; }
  else if (kind == 2.0) { col = vC.rgb * (1.0 + 1.6 * uNight) * vFx.y; keep = 0.7; }
  else if (kind == 5.0) { float on = step(0.5, fract(uTime * 1.5 + vP.z * 0.02)); col = mix(vC.rgb * 0.8, vec3(1.0, 0.62, 0.2) * 1.7, on); keep = 0.6; }
  else if (kind == 6.0) { col = vC.rgb * (0.95 + 0.35 * uNight + 0.2 * N.y); keep = 0.7; }
  else if (kind == 4.0) col = vC.rgb * 0.15;
  else if (kind == 3.0) { // panes hold a strip of sky by day and a warm room by night
    vec3 day = mix(vec3(0.05, 0.13, 0.17), air(reflect(V, N)), 0.32) + 0.22 * smoothstep(0.05, 0.0, abs(fract((vL.z + vL.x + vL.y) * 0.45) - 0.4) - 0.07);
    col = mix(day, vec3(1.25, 0.72, 0.26) * (0.8 + 0.35 * t.r), clamp(uNight * 1.3, 0.0, 1.0) * step(0.12, vFx.y));
    keep = 0.8;
  } else if (kind == 14.0) {
    float s = dot(normalize(vN), uSun) * 0.62 + dot(normalize(vN), skyUp) * 0.38 + (big.b - 0.5) * 0.45 + (t.b - 0.5) * 0.2;
    col = mix(uCloudShade, uCloudLit, 0.5 * smoothstep(-0.5, 0.05, s) + 0.5 * smoothstep(0.1, 0.45, s));
    col += uSunGlow * 0.25 * pow(max(0.0, dot(V, uSun)), 5.0);
    keep = 0.85;
  } else if (kind == 15.0) {
    float run = vM.x > 0.5 ? vL.y * 0.16 + uTime * 0.75 : uTime * 0.03;
    float foam = texture2D(uTex, vec2(vL.z * 0.21, run)).b + 0.3 * texture2D(uTex, vec2(vL.z * 0.6, run * 1.7)).r;
    col = mix(vC.rgb * (uShade + uSunCol * 0.5), vec3(1.0) * (uShade * 0.7 + uSunCol * 0.6), smoothstep(0.55, 0.72, foam + vM.x * 0.12));
  }
  col += (uSunGlow * 0.6 + 0.35) * wavefront() * (0.4 + t.r);

  float fog = (1.0 - exp(-pow(dist * uFog, 1.7))) * keep;
  gl_FragColor = vec4(mix(col, air(V), fog), 1.0);
}`;

const HEAVEN = /* glsl */ `
precision highp float; varying vec3 vD;
uniform vec3 uSun, uSunCol; uniform mat3 uSky; uniform float uTime, uNight; uniform sampler2D uTex;
${AIR}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// a bank of cumulus along the horizon: rows of balls, each lit as a ball
vec4 bank(vec2 q, float n, float seed, float tall, vec3 sun) {
  float x = q.x * n, i0 = floor(x), solid = 0.0; vec3 nor = vec3(0.0, 0.0, 1.0); float top = -9.0;
  for (int k = 0; k < 5; k++) for (int i = -1; i <= 1; i++) {
    float id = mod(i0 + float(i), n), row = float(k);
    float h = hash(vec2(id, seed + row)), hill = 0.35 + 0.65 * smoothstep(0.25, 0.8, texture2D(uTex, vec2((id + 0.5) / n * 2.0 + seed, 0.37)).b);
    vec2 c = vec2(i0 + float(i) + 0.5 + (h - 0.5) * 0.9, tall * n * 0.159 * hill * (row / 4.2) * (0.7 + 0.5 * h));
    float r = 0.86 - 0.13 * row + 0.2 * hash(vec2(h, row));
    vec2 d = vec2(x, q.y * n * 0.159) - c; float l = length(d);
    l += 0.02 * sin(atan(d.y, d.x) * 5.0 + h * 40.0) + 0.02 * sin(d.x * 13.0 + h * 90.0);
    if (l < r && c.y + 0.02 * row > top) { solid = 1.0; top = c.y + 0.02 * row; vec2 e = d / r; nor = vec3(e, sqrt(max(0.05, 1.0 - min(1.0, dot(e, e))))); }
  }
  float s = dot(normalize(nor), sun);
  return vec4(mix(uCloudShade, uCloudLit, 0.55 * smoothstep(-0.25, 0.0, s) + 0.45 * smoothstep(0.35, 0.6, s)), solid * smoothstep(-0.7, 0.7, q.y * n * 0.159));
}
void main() {
  vec3 d = normalize(vD), q = uSky * d; vec3 col = air(d);
  float az = atan(q.x, -q.z), el = asin(clamp(q.y, -1.0, 1.0));
  vec3 sq = uSky * uSun; float saz = atan(sq.x, -sq.z);
  // thin brushed cloud high up
  vec2 hi = q.xz / (abs(q.y) + 0.35);
  float veil = texture2D(uTex, hi * vec2(0.11, 0.05) + uTime * 0.0008).b * 0.7 + 0.3 * texture2D(uTex, hi * vec2(0.4, 0.13)).r;
  col = mix(col, uCloudLit, 0.42 * smoothstep(0.5, 0.72, veil) * smoothstep(0.02, 0.3, q.y));
  if (uNight > 0.02) { vec2 g = vec2(az * 60.0 * cos(el), el * 60.0); vec2 id = floor(g); float h = hash(id);
    col += uNight * step(0.955, h) * smoothstep(0.16, 0.02, length(fract(g) - 0.5 - (vec2(hash(id + 3.0), hash(id + 7.0)) - 0.5) * 0.6)) * (0.5 + 0.5 * sin(uTime * 2.0 + h * 900.0)) * smoothstep(0.0, 0.3, q.y) * 1.3; }
  float a = dot(d, uSun), size = mix(0.9992, 0.9984, uNight);
  col = mix(col, mix(vec3(1.6, 1.45, 1.15), vec3(1.15, 1.18, 1.1), uNight), smoothstep(size - 0.0002, size + 0.0002, a));
  if (q.y < 0.0) { // a sea of cloud far below
    vec2 p = q.xz / (0.12 - q.y); float deep = smoothstep(0.0, 0.25, -q.y);
    float h = texture2D(uTex, p * 0.09 + uTime * 0.0012).b * 0.75 + texture2D(uTex, p * 0.31).b * 0.35, h2 = texture2D(uTex, p * 0.09 + uTime * 0.0012 + 0.012 * normalize(sq.xz + 0.001)).b * 0.75 + texture2D(uTex, p * 0.31 + 0.03 * normalize(sq.xz + 0.001)).b * 0.35;
    vec3 c = mix(uCloudShade, uCloudLit, 0.35 + 0.65 * smoothstep(-0.02, 0.05, h - h2));
    col = mix(col, mix(uMist, c, 0.75), smoothstep(0.5, 0.56, h) * deep);
  }
  for (int k = 0; k < 3; k++) {
    float f = float(k), n = 46.0 + f * 16.0;
    vec3 s = normalize(vec3(sin(saz - az), 0.75, 0.35 + 0.3 * cos(saz - az)));
    vec4 b = bank(vec2(fract(az / 6.2832 + 0.137 * f + uTime * 0.0002 * (f + 1.0)), el + 0.02 + 0.075 * f), n, f * 7.0 + 1.0, 0.33 - 0.09 * f, s);
    col = mix(col, mix(b.rgb, air(d), 0.62 - 0.2 * f), b.a);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const uniforms = () => ({ ...U, ...SKY, ...W, uTex: stains() });
const paint = (curved: boolean, fx = new THREE.Vector3(0, 1, 1)) => new THREE.ShaderMaterial({
  defines: curved ? { CURVED: 1 } : {}, vertexShader: VERT_LIT, fragmentShader: PAINT, side: THREE.DoubleSide, uniforms: { ...uniforms(), uFx: { value: fx } },
});

const RUNNER: Outfit = {
  coat: [[0, 0], dye("#d6472c")], sleeve: [[0, 0], dye("#fbf3e0")], cloth: [[0, 0], dye("#e8b38c")], shin: [[0, 0], dye("#e8b38c")], skin: [[0, 0], dye("#eab98f")],
  hair: [[0, 0], dye("#4a2f28")], shirt: [[0, 0], dye("#fbf3e0")], shoe: [[0, 0], dye("#6b3f2a")], pack: [[0, 0], dye("#b07a3c")], lamp: [[1, 1, STRIP], dye("#ffcf5a")], hem: 0.62, sides: 1.6,
  hips(g) { // a skirt
    g.with(dye("#d6472c")).tube([{ y: 0.08, rx: 0.17, rz: 0.13 }, { y: -0.08, rx: 0.21, rz: 0.17 }, { y: -0.3, rx: 0.29, rz: 0.25 }], [0, 0], 18).smooth();
  },
  hat(g) { // a straw hat, and hair to the shoulders
    const straw = dye("#eccb76");
    g.with(dye("#4a2f28")).tube([{ y: 0.2, rx: 0.125, rz: 0.13, z: 0.02 }, { y: 0.05, rx: 0.145, rz: 0.12, z: 0.05 }, { y: -0.06, rx: 0.13, rz: 0.09, z: 0.07 }, { y: -0.07, rx: 0.02, rz: 0.02, z: 0.07 }], [0, 0], 16);
    g.with(straw).tube([{ y: 0.38, rx: 0.01, rz: 0.01, z: 0.01 }, { y: 0.37, rx: 0.09, rz: 0.09, z: 0.01 }, { y: 0.33, rx: 0.13, rz: 0.135, z: 0.01 }, { y: 0.235, rx: 0.145, rz: 0.15, z: 0.015 }, { y: 0.225, rx: 0.3, rz: 0.31, z: 0.02 }, { y: 0.2, rx: 0.32, rz: 0.33, z: 0.02 }, { y: 0.215, rx: 0.14, rz: 0.14, z: 0.015 }], [0, 0], 20).smooth();
    g.with(dye("#d6472c")).tube([{ y: 0.285, rx: 0.142, rz: 0.147, z: 0.013 }, { y: 0.238, rx: 0.15, rz: 0.155, z: 0.015 }], [0, 0], 20);
  },
  back(g) { g.with(dye("#8a5a2c")).box(-0.12, 0.12, 0.02, 0.15, -0.055, 0.06, [0, 0]).with(dye("#ffd977")).box(-0.02, 0.02, -0.02, 0.03, 0.055, 0.075, [1, 1, LAMP]); },
};

/** Something afloat out there; `turns` things keep the right way up by themselves. */
interface Float { x: number; y: number; z: number; size: number; kind: number; seed: number }
interface Line { x: number; y: number; angle: number; speed: number; seed: number }

export class Wind implements World {
  readonly group = new THREE.Group();
  readonly hero = new Hero((fx) => paint(false, fx), RUNNER);
  readonly pools: World["pools"];
  readonly grade = "wind";
  readonly sun = new THREE.Vector3(...WEATHER[0].sun);
  halo = 0.2;
  private islands: Float[] = [];
  private clouds: Float[] = [];
  private lines: Line[] = [];
  private flocks: { x: number; y: number; z: number; seed: number }[] = [];
  private petals: { p: THREE.Vector3; seed: number }[] = [];

  constructor() {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: uniforms(), fragmentShader: HEAVEN, vertexShader: DOME_VERT,
    }));
    sky.userData.air = true;
    this.group.add(behind(sky), this.hero.root);
    const rigid = paint(false), far = (g: THREE.BufferGeometry, cap: number) => { const p = new Pool(this.group, g, rigid, cap); p.cull = true; return p; };
    this.pools = {
      ...parts(this.group, WIND_KIT, paint, 500, { strip: 0.08, rim: 0.08, rimLamp: 0.08, joint0: 0.08, joint1: 0.08, joint2: 0.08 }),
      sails: far(sails(), 120), viaduct: far(viaduct(), 260), bird: far(bird(), 80), petal: far(petal(), 200),
      beam: new Pool(this.group, cone(), beam(), 160), flare: new Pool(this.group, new THREE.PlaneGeometry(1, 1), flare(), 900),
    };
    // land and clouds are drawn plainer the smaller they look
    for (let v = 0; v < 4; v++) {
      const near = (this.pools[`island${v}`] = far(island(v), 120)), mid = (this.pools[`island${v}Far`] = near.plain(coarse(() => island(v)), 0.16));
      this.pools[`island${v}Tiny`] = mid.plain(coarse(() => island(v), 2), 0.05);
    }
    for (let v = 0; v < 3; v++) this.pools[`cloud${v}Far`] = (this.pools[`cloud${v}`] = far(cloud(v), 40)).plain(coarse(() => cloud(v)), 0.2);
    this.pools.beam.mesh.renderOrder = 2;
    this.pools.flare.mesh.renderOrder = 3;

    const r = mulberry(23);
    for (let i = 0; i < 34; i++) {
      const size = 0.45 + r() * r() * 2.4, a = r() * 6.283, d = 15 + 11 * size + r() * r() * 70;
      this.islands.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, z: ((i + r() * 0.7) / 34) * PERIOD, size, kind: i % 4, seed: r() });
    }
    for (let i = 0; i < 30; i++) {
      const size = 1.2 + r() * r() * 5, a = r() * 6.283, d = 26 + 11 * size + r() * 90;
      this.clouds.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, z: ((i + r()) / 30) * PERIOD, size, kind: i % 3, seed: r() });
    }
    for (let i = 0; i < 5; i++) { const a = 0.6 + (i / 5) * 6.283 + r() * 0.5, d = 32 + r() * 34; this.lines.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, angle: Math.round(r() * 4) * (Math.PI / 2), speed: (r() < 0.5 ? -1 : 1) * (9 + r() * 12), seed: Math.floor(r() * 900) }); }
    for (let i = 0; i < 6; i++) { const a = r() * 6.283, d = 13 + r() * 16; this.flocks.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, z: r() * 300, seed: r() }); }
    for (let i = 0; i < 170; i++) this.petals.push({ p: new THREE.Vector3((r() - 0.5) * 26, (r() - 0.5) * 26, r() * 70), seed: r() });
  }

  palette(i: number, k: number) {
    const p = WEATHER[i % WEATHER.length];
    const to = (u: { value: THREE.Color }, c: string | number[]) => u.value.lerp(typeof c === "string" ? new THREE.Color(c) : new THREE.Color().setRGB(c[0], c[1], c[2]), k);
    to(W.uZenith, p.zenith); to(W.uHorizon, p.horizon); to(W.uMist, p.mist); to(W.uCloudLit, p.cloudLit); to(W.uCloudShade, p.cloudShade);
    to(SKY.uSunCol, p.light); to(W.uShade, p.shade); to(W.uSunGlow, p.glow);
    to(U.uAccent, p.accent); to(U.uGlow, p.horizon);
    const l = new THREE.Color(p.leaf);
    W.uLeaf.value.lerp(new THREE.Vector4(l.r, l.g, l.b, p.leafMix), k);
    this.sun.lerp(new THREE.Vector3(...p.sun), k);
    SKY.uNight.value += (p.night - SKY.uNight.value) * k;
    U.uFog.value = 1 / 235;
    this.halo = 0.12 + 0.75 * SKY.uNight.value;
  }

  private place(f: Float, s: number, roll: number, size: number) {
    const z = mod(f.z + s, PERIOD) - PERIOD + 70;
    const m = new THREE.Matrix4().makeRotationZ(roll).multiply(new THREE.Matrix4().makeRotationY(f.seed * 6.283));
    size *= Math.min(1, (z + PERIOD - 70) / 45); // grows out of the haze
    return bendRigid(m.scale(new THREE.Vector3().setScalar(Math.max(0.001, size))).setPosition(f.x, f.y, z), 0, m, true, true);
  }

  scenery(s: number, time: number, _dt: number, roll: number) {
    const pools = this.pools, child = new THREE.Matrix4(), step = new THREE.Matrix4();
    // an island has islands about it, and those have theirs
    const land = (m: THREE.Matrix4, kind: number, seed: number, depth: number) => {
      pools[`island${kind}`].add(m, seed);
      if (kind === 2) pools.sails.add(step.multiplyMatrices(m, child.makeRotationZ(time * 0.7 + seed * 9).setPosition(0, 6, 2.15)), 0);
      if (depth === 0) return;
      for (let i = 0; i < 3; i++) {
        const a = seed * 20 + i * 2.1 + time * 0.03 * (i - 1), q = new THREE.Matrix4().makeRotationY(a * 3).scale(new THREE.Vector3().setScalar(0.24));
        q.setPosition(Math.cos(a) * 13.5, 2.5 * Math.sin(seed * 50 + i * 2 + time * 0.25), Math.sin(a) * 13.5);
        land(new THREE.Matrix4().multiplyMatrices(m, q), (kind + i + 1) % 4, hash(seed * 100 + i), depth - 1);
      }
    };
    for (const f of this.islands) land(this.place({ ...f, y: f.y + Math.sin(time * 0.3 + f.seed * 30) * 0.8 }, s, roll, f.size), f.kind, f.seed, f.size > 0.9 ? 2 : 1);
    for (const c of this.clouds) pools[`cloud${c.kind}`].add(this.place(c, s * 0.8 + time * 1.2, roll, c.size), c.seed);

    for (const l of this.lines) {
      const base = new THREE.Matrix4().makeRotationZ(l.angle).setPosition(l.x, l.y, 0), m = new THREE.Matrix4();
      const z0 = mod(s, 12) + 24;
      for (let i = 0; i < 34; i++) pools.viaduct.add(bendRigid(m.multiplyMatrices(base, step.makeTranslation(0, 0, z0 - i * 12)), -6, m, true), hash(l.seed + i));
      const travel = time * l.speed + s, back = l.speed < 0;
      for (let i = Math.ceil((-370 - travel) / 15); i * 15 + travel < 40; i++) {
        const place = mod(back ? -i : i, 12);
        if (place > 3) continue;
        m.multiplyMatrices(base, step.makeTranslation(0, 0.05, i * 15 + travel + (back ? -14 : 0)));
        if (back) m.multiply(step.makeRotationY(Math.PI));
        bendRigid(m, -7, m, true);
        pools.car.add(m, hash(l.seed + Math.floor((back ? -i : i) / 12)));
        if (place === 3) { pools.nose.add(m, 0, 1); flareAt(pools.flare, m, 0, 3.06, 0.2, 2.6, 0, 0.8); }
        if (place === 0) pools.tail.add(m.multiply(step.makeTranslation(0, 0, -14).multiply(child.makeRotationY(Math.PI))), 0);
      }
    }

    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(), size = new THREE.Vector3();
    for (const f of this.flocks) for (let i = 0; i < 9; i++) {
      const w = Math.abs(i - 4), z = mod(f.z + s * 0.55 + time * 2 * (f.seed - 0.2), 300) - 260;
      p.set((i - 4) * 1.5, Math.sin(time * 1.1 + i) * 0.4, w * 1.4).applyAxisAngle(new THREE.Vector3(0, 0, 1), roll);
      bend(p.add(new THREE.Vector3(f.x, f.y, z)), true);
      pools.bird.add(m.compose(p, q.setFromEuler(e.set(0, 0, roll)), size.set(0.7, 0.7 * (0.35 + 0.95 * Math.sin(time * 7 + i * 1.7 + f.seed * 9)), 0.7)));
    }
    const lift = Math.sin(time * 0.3) * 2;
    for (const f of this.petals) {
      const t = time * (0.6 + f.seed * 0.5);
      p.set(mod(f.p.x + t * 2.2, 26) - 13, mod(f.p.y - t * 1.1 + lift, 26) - 13, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), roll);
      p.x += Math.sin(t * 2 + f.seed * 40) * 0.5;
      p.z = mod(f.p.z + s * 0.9, 70) - 70;
      pools.petal.add(m.compose(bend(p), q.setFromEuler(e.set(t * 3, t * 2 + f.seed * 9, t)), size.setScalar(0.8 + f.seed * 0.7)), f.seed);
    }
  }
}
