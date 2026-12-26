import * as THREE from "three";
import { mulberry } from "../../sim/frame";
import { ACCENT, STRIP } from "../geo";
import { Hero, type Outfit } from "../hero";
import { LIT, SKY, VERT_LIT } from "../lit";
import { LITE } from "../quality";
import { flareAt, hash, mod, parts, PERIOD, Pool, type World } from "../pool";
import { beam, behind, bendRigid, DOME_VERT, flare, LIGHTS, PACK, stains, U } from "../shader";
import { BALLAST, BED, CITY_KIT, CLOTH, flyover, M, of, PALE, tower, WORN } from "./city-geo";
import { cone } from "./tunnel";

interface Light {
  /** Where the sun is on the picture of the sky (0..1 round, radians up), and where it lights from (degrees right, degrees up). */
  at: [number, number]; from: [number, number];
  sun: [number, number, number]; sky: number; fog: number; night: number; wet: number; expo: number; haze: [number, number, number]; accent: string;
}
/** Morning, sunset, rain, night. */
const LIGHT: Light[] = [
  { at: [0.635, 0.24], from: [30, 27], sun: [9.5, 7.8, 5.6], sky: 1.2, fog: 1 / 620, night: 0, wet: 0.12, expo: 1.12, haze: [0.42, 0.6, 0.88], accent: "#ff6a1f" },
  { at: [0.69, 0.07], from: [-24, 15], sun: [10, 4.6, 1.9], sky: 1.05, fog: 1 / 420, night: 0.45, wet: 0.25, expo: 1.15, haze: [0.85, 0.52, 0.42], accent: "#ff4a1f" },
  { at: [0.48, 0.5], from: [20, 58], sun: [0.55, 0.58, 0.62], sky: 1.5, fog: 1 / 230, night: 0.35, wet: 1, expo: 1.05, haze: [0.55, 0.58, 0.61], accent: "#ff5a20" },
  { at: [0.62, 0.1], from: [-35, 42], sun: [0.16, 0.22, 0.34], sky: 0.16, fog: 1 / 330, night: 1, wet: 0.75, expo: 1.8, haze: [0.09, 0.1, 0.13], accent: "#ff5a1f" },
];

const C = {
  uCol: { value: null as THREE.DataArrayTexture | null }, uNrm: { value: null as THREE.DataArrayTexture | null },
  uSkyA: { value: null as THREE.Texture | null }, uSkyB: { value: null as THREE.Texture | null }, uSkyMix: { value: 1 },
  uAtA: { value: new THREE.Vector4() }, uAtB: { value: new THREE.Vector4() }, uSkyGain: { value: 1 }, uHaze: { value: new THREE.Color() }, uWet: { value: 0 },
};

const DOME = /* glsl */ `
uniform sampler2D uSkyA, uSkyB; uniform float uSkyMix, uSkyGain; uniform vec4 uAtA, uAtB; uniform vec3 uHaze;
vec3 plate(sampler2D t, vec4 at, vec3 q, float lod) { // a photograph of the sky, turned so that its sun is ours
  float e = abs(asin(clamp(q.y, -1.0, 1.0)));
  e = e < at.w ? e * at.y / at.w : at.y + (e - at.w) * (1.5708 - at.y) / (1.5708 - at.w);
  vec3 c = textureLod(t, vec2(at.x + (atan(q.x, -q.z) - at.z) / 6.2832, e / 1.5708), lod).rgb;
  c = pow(c, vec3(2.2)); float l = max(c.r, max(c.g, c.b));
  return c * (1.0 + 3.0 * pow(l, 5.0)); // give the brightest parts back what the picture clipped
}
vec3 dome(vec3 d, float lod) {
  vec3 q = uSky * d, c = plate(uSkyA, uAtA, q, lod);
  if (uSkyMix < 0.999) c = mix(plate(uSkyB, uAtB, q, lod), c, uSkyMix); // the sky before this one is looked up only while it fades
  c *= uSkyGain;
  return mix(c, uHaze * 0.42, smoothstep(0.05, -0.35, q.y)); // streets below
}`;

const PHOTO = /* glsl */ `
precision highp sampler2DArray;
${LIT} ${PACK}
uniform sampler2DArray uCol, uNrm; uniform sampler2D uTex; uniform float uWet;
${DOME}
float ggx(float nh, float nl, float nv, float a) {
  float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0;
  float v = nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2);
  return a2 / (3.14159 * d * d) * 0.5 / max(v, 1e-4);
}
void main() {
  dissolve();
  float kind = floor(vM.z + 0.5), layer = floor(vC.w + 0.5);
  vec3 view = vP - cameraPosition; float dist = length(view);
  vec3 V = -view / dist, N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 an = abs(vLN);
  vec2 at = an.x > an.y && an.x > an.z ? vL.zy : an.y > an.z ? vL.xz : vL.xy;
  float side = an.y > max(an.x, an.z) ? 0.0 : 1.0;
  vec2 uv;
  if (kind == 16.0) uv = (at + (layer > 10.5 ? 0.0 : 1.5)) / max(vM.x, 0.1) + floor(fract(vec2(vFx.x * 13.7, vFx.x * 7.9)) * 6.0) / 6.0;
  else uv = at / max(vM.x, 0.05) + (vM.x > 1.9 && vM.x < 2.05 ? 0.0 : vFx.x * 37.0);

  vec3 alb = texture(uCol, vec3(uv, layer), layer == 12.0 ? -0.8 : 0.0).rgb; alb = pow(alb, vec3(2.2)) * vC.rgb; // painted sleepers are kept a little sharper than a picture of stone needs
  vec3 nr = texture(uNrm, vec3(uv, layer)).rgb;
  float gap = 0.0; // on the painted bed: how much of this pixel is stone between sleepers
  if (layer == 12.0) {
    float g = abs(fract(uv.y * 3.0) - 0.5), w = fwidth(uv.y * 3.0), up = abs(dot(N, V));
    gap = mix(smoothstep(0.195 - w, 0.195 + w, g), 0.61, smoothstep(0.3, 0.8, w));
    // seen low, a sleeper hides the stone behind it and shows its own side instead
    alb = mix(alb, pow(texture(uCol, vec3(uv, 1.0)).rgb, vec3(2.2)) * vC.rgb * 0.85, gap * clamp(0.2 * sqrt(1.0 - up * up) / max(up, 0.01), 0.0, 1.0));
  }
  vec4 stain = texture2D(uTex, at / 11.0 + vFx.x * 5.0), big = texture2D(uTex, at / 47.0 + vFx.x);
  float rough = nr.z, metal = vM.y;
  if (kind == 16.0) { float glassy = smoothstep(0.42, 0.2, rough); metal = glassy * 0.15; rough = mix(rough, 0.06, glassy); alb *= 1.0 - 0.6 * glassy; }
  if (kind == 17.0) { alb = vec3(0.012, 0.014, 0.016); rough = 0.05 + 0.1 * stain.r; metal = 0.0; }

  // dirt gathers in patches, and water in the low ones
  float dirt = 0.62 + 0.62 * smoothstep(0.25, 0.75, 0.6 * stain.b + 0.4 * big.b);
  if (kind != 17.0) { alb *= dirt; rough = clamp(rough * (1.12 - 0.3 * stain.r), 0.04, 1.0); }
  vec2 slope = (nr.xy * 2.0 - 1.0) * (kind == 16.0 ? 0.6 : 1.1);
  vec3 skyUp = vec3(uSky[0][1], uSky[1][1], uSky[2][1]);
  float flat_ = smoothstep(0.75, 0.95, abs(vLN.y)) * step(kind, 0.5) * (1.0 - metal);
  float pool = flat_ * smoothstep(0.86 - 0.5 * uWet, 0.93 - 0.42 * uWet, stain.b * 0.65 + big.b * 0.5) * step(0.02, uWet);
  if (layer == 2.0) pool *= 0.35;
  if (layer == 12.0) pool = 0.0;
  float damp = clamp(uWet * 0.75 + pool, 0.0, 1.0) * step(kind, 0.5) * (1.0 - metal * 0.7);
  alb *= 1.0 - 0.45 * damp; rough = mix(rough, rough * 0.55, damp); rough = mix(rough, 0.05, pool); slope *= 1.0 - 0.93 * pool;
  if (layer == 12.0) rough = max(rough, 0.7); // from afar the eye meets the upright sides of the sleepers, and those do not shine as a wet floor does
  if (uWet > 0.8) { vec2 c = at * 5.0, id = floor(c); float h = hash(id), t = fract(uTime * 1.3 + h * 7.0), l = length(fract(c) - 0.5); slope += pool * sin((l - t * 0.5) * 50.0) * 0.18 * (1.0 - t) * step(l, 0.5) * step(0.4, h) * normalize(fract(c) - 0.499); }

  // the frame of the picture on this surface
  vec3 dp1 = dFdx(vP), dp2 = dFdy(vP); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 p2 = cross(dp2, N), p1 = cross(N, dp1), T = p2 * du1.x + p1 * du2.x, B = p2 * du1.y + p1 * du2.y;
  float inv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  vec3 n = normalize(N + (T * slope.x + B * slope.y) * inv * smoothstep(120.0, 20.0, dist));
  rough = max(rough, 0.35 * smoothstep(30.0, 160.0, dist) * (kind == 16.0 ? 0.0 : 1.0));

  // a surface that turns within one pixel shines from all of it at once: it is taken for a rougher one, or it sparkles
  vec3 nx = dFdx(n), ny = dFdy(n); float a = max(0.004, rough * rough), nv = max(0.02, dot(n, V));
  a = sqrt(min(1.0, a * a + min(0.5 * (dot(nx, nx) + dot(ny, ny)), 0.18))); rough = max(rough, sqrt(a));
  vec3 f0 = mix(vec3(0.04), alb, metal), dif = alb * (1.0 - metal);
  float foot = footprint(), shade = sunlight(N, 0.0007);
  if (layer == 12.0) { // painted sleepers throw no shadow: what lies between them is shaded by as much as a low sun would leave dark
    shade *= 1.0 - gap * clamp(0.08 * abs(dot(B, uSun)) * inversesqrt(max(dot(B, B), 1e-12)) / max(dot(N, uSun), 0.03), 0.0, 1.0);
  }

  vec3 H = normalize(uSun + V); float nl = max(0.0, dot(n, uSun)), vh = max(0.0, dot(V, H));
  vec3 F = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  vec3 col = uSunCol * nl * shade * (dif / 3.14159 * (1.0 - F) + F * min(ggx(max(0.0, dot(n, H)), nl, nv, max(a, 0.012)), 40.0)) ;

  // the sky from all sides, less of it between the walls
  vec3 around = ${LITE ? "dome(normalize(n + skyUp * 0.36), 8.0)" : "dome(n, 8.0) * 0.55 + dome(normalize(n + skyUp * 0.8), 7.0) * 0.45"};
  float open = 0.62 + 0.38 * dot(n, skyUp);
  col += dif * around * open * 1.05;
  vec3 R = reflect(-V, n); vec3 far_ = dome(R, rough * 9.0);
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  col += far_ * (f0 * ab.x + ab.y) * mix(1.0, open, 0.5);

  for (int i = 0; i < ${LIGHTS}; i++) {
    if (uLPos[i].w <= 0.0) continue;
    vec3 L = uLPos[i].xyz - vP; float d = length(L); L /= d;
    float f = clamp(1.0 - d / uLPos[i].w, 0.0, 1.0), att = f * f / (1.0 + d * d * 0.018);
    if (uLDir[i].w > 0.5) att *= smoothstep(0.86, 0.985, dot(-L, uLDir[i].xyz)) * 2.6;
    if (att <= 0.0) continue;
    vec3 h = normalize(L + V); float l = max(0.0, dot(n, L));
    col += uLCol[i] * vec3(1.0, 0.93, 0.8) * att * l * (dif * 1.3 + (f0 + 0.02) * min(ggx(max(0.0, dot(n, h)), l, nv, max(a, 0.03)), 12.0)) * (0.35 + 0.65 * uNight);
  }
  col *= 1.0 - 0.6 * foot;

  float keep = 1.0;
  if (kind == 1.0) { col = vec3(1.0, 0.93, 0.8) * (4.0 + 5.0 * uNight) * vFx.y; keep = 0.6; }
  else if (kind == 2.0) { col = uAccent * (2.2 + 2.0 * uNight) * vFx.y; keep = 0.7; }
  else if (kind == 5.0) { float on = step(0.5, fract(uTime * 1.6 + vP.z * 0.02)); col = col * 0.4 + vec3(1.0, 0.38, 0.03) * (0.12 + 6.0 * on); keep = 0.6; }
  else if (kind == 6.0) col = col * 0.7 + vec3(0.8, 0.85, 0.9) * (0.16 + 0.35 * uNight) * vFx.z;
  else if (kind == 4.0) col = vec3(0.004);
  else if (kind == 16.0 && uNight > 0.02 && layer < 10.5) {
    vec3 e = pow(texture(uCol, vec3(uv, layer + 5.0)).rgb, vec3(2.2));
    vec2 room = floor(uv * 6.0 + 0.5) + floor(vFx.x * 97.0);
    float few = 0.25 + 0.5 * uNight, small = smoothstep(0.3, 0.9, 6.0 * max(fwidth(uv.x), fwidth(uv.y))); // rooms smaller than a pixel: their mean, not one of them by chance
    col += e * mix(step(hash(room), few) * (0.5 + hash(room + 5.0)), few, small) * 1.1 * smoothstep(0.0, 0.5, uNight);
  } else if (kind == 16.0 && uNight > 0.02) {
    vec2 room = vec2(floor(uv.x * 14.0 / 2.0), floor(uv.y * 8.0)) + floor(vFx.x * 97.0);
    float few = 0.32 * uNight, small = smoothstep(0.3, 0.9, 8.0 * max(fwidth(uv.x), fwidth(uv.y)));
    col += smoothstep(0.42, 0.2, nr.z) * mix(step(hash(room), few) * (0.25 + 0.5 * hash(room + 2.0)), few * 0.5, small) * vec3(0.95, 0.88, 0.7) * (0.7 + 0.5 * stain.r);
  } else if (kind == 17.0) { // a lit carriage behind the pane
    vec2 g = vL.zy + (R.zy - V.zy) * 0.25; float seat = smoothstep(1.98, 1.9, g.y) * 0.75, man = step(0.62, hash(vec2(floor(g.x / 0.7), floor(vFx.x * 50.0)))) * smoothstep(0.24, 0.18, length((vec2(fract(g.x / 0.7) - 0.5, g.y - 2.02)) * vec2(0.7, 0.62)));
    col += vec3(1.0, 0.9, 0.72) * (0.22 + 0.9 * uNight) * (1.0 - seat) * (1.0 - man * 0.9) * (0.7 + 0.5 * smoothstep(2.2, 2.6, g.y)) * step(0.3, vFx.y) * side;
  }
  col += vec3(0.75, 0.85, 1.0) * wavefront() * (0.25 + stain.r) * (0.35 + 0.65 * uNight) * (kind == 16.0 ? 0.5 : 1.0);

  float fog = (1.0 - exp(-pow(dist * uFog, 1.25))) * keep;
  vec3 air = ${LITE ? "uHaze * uSkyGain * 0.73" : "mix(uHaze * uSkyGain * 0.62, dome(-V, 6.0), 0.3)"} + uSunCol * 0.1 * pow(max(0.0, dot(-V, uSun)), 7.0);
  gl_FragColor = vec4(pack(mix(col, air, fog)), 1.0);
}`;

const HEAVEN = /* glsl */ `precision highp float; varying vec3 vD; uniform mat3 uSky; uniform vec3 uSun, uSunCol; ${DOME} ${PACK}
uniform float uNight;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 d = normalize(vD), q = uSky * d, c = dome(d, 0.0); float a = max(0.0, dot(d, uSun));
  if (q.y < -0.04) { // the ground far below: blocks and streets, at night their lights
    vec2 g = q.xz / -q.y * 7.0, id = floor(g), f = abs(fract(g) - 0.5); float w = max(fwidth(g.x), fwidth(g.y)), near = smoothstep(0.35, 0.05, w);
    float road = smoothstep(0.38 - w, 0.42 + w, max(f.x, f.y)); vec2 s = floor(g * 9.0); vec2 e = fract(g * 9.0) - 0.5;
    c *= mix(1.0, mix(0.55 + 0.5 * hash(id) + 0.25 * hash(floor(g * 3.0)), 0.75, road), near * 0.8 * smoothstep(-0.05, -0.4, q.y));
    float spot = smoothstep(0.25, 0.05, length(e)) * step(0.72 - 0.4 * road, hash(s)); c = mix(c, c * 0.45 + mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.9, 0.75), hash(s + 3.0)) * mix(0.06, spot * (0.25 + 0.5 * road), near) * 0.8, uNight * smoothstep(-0.04, -0.2, q.y));
  }
  gl_FragColor = vec4(pack(c + uSunCol * (4.0 * smoothstep(0.99985, 0.99996, a) + 0.05 * pow(a, 90.0))), 1.0); }`;

const uniforms = () => ({ ...U, ...SKY, ...C, uTex: stains() });
const photo = (curved: boolean, fx = new THREE.Vector3(0, 1, 1)) => new THREE.ShaderMaterial({
  defines: curved ? { CURVED: 1 } : {}, vertexShader: VERT_LIT, fragmentShader: PHOTO, side: THREE.DoubleSide, uniforms: { ...uniforms(), uFx: { value: fx } },
});

const vest = of(CLOTH, 2.1, 0.5, 0.05), trousers = of(CLOTH, 0.07, 0.08, 0.11);
/** A track worker in a warning jacket with the hood up. */
const WORKER: Outfit = {
  coat: [M.cloth, vest], cloth: [M.cloth, trousers], skin: [M.cloth, of(CLOTH, 0.75, 0.48, 0.36)], hair: [M.cloth, vest], shirt: [M.cloth, vest], shoe: [M.cloth, of(CLOTH, 0.09, 0.07, 0.06)],
  pack: [M.cloth, of(CLOTH, 0.06, 0.065, 0.07)], lamp: [[1, 1, ACCENT], of(WORN)], hem: 0.3, sides: 2.6,
  hat(g) { g.with(vest).tube([{ y: 0.35, rx: 0.02, rz: 0.03, z: 0.02 }, { y: 0.33, rx: 0.09, rz: 0.1, z: 0.02 }, { y: 0.25, rx: 0.135, rz: 0.145, z: 0.025 }, { y: 0.1, rx: 0.14, rz: 0.15, z: 0.03 }, { y: 0, rx: 0.13, rz: 0.13, z: 0.03 }, { y: -0.06, rx: 0.17, rz: 0.14, z: 0.03 }], M.cloth, 30).smooth(); },
  body(g) { // reflecting bands, straps
    const band: [number, number, number] = [1, 1, STRIP]; g.with(of(WORN, 1.6));
    g.tube([{ y: 0.17, rx: 0.212, rz: 0.142 }, { y: 0.115, rx: 0.202, rz: 0.137 }], band, 30).tube([{ y: 0.05, rx: 0.187, rz: 0.13 }, { y: 0, rx: 0.19, rz: 0.133 }], band, 30);
    g.with(of(CLOTH, 0.06)); for (const x of [-0.13, 0.13]) g.box(x - 0.022, x + 0.022, 0.12, 0.5, -0.15, 0.15, M.cloth);
  },
  back(g) { // a rucksack
    g.with(of(CLOTH, 0.1, 0.11, 0.12)).loft([{ z: 0.13, pts: [[-0.12, -0.2], [0.12, -0.2], [0.13, 0.12], [0.07, 0.19], [-0.07, 0.19], [-0.13, 0.12]] }, { z: 0.08, pts: [[-0.16, -0.23], [0.16, -0.23], [0.165, 0.14], [0.09, 0.23], [-0.09, 0.23], [-0.165, 0.14]] }, { z: -0.06, pts: [[-0.15, -0.22], [0.15, -0.22], [0.155, 0.14], [0.09, 0.22], [-0.09, 0.22], [-0.155, 0.14]] }], M.cloth).smooth(0.3);
    g.with(of(WORN, 1.6)).box(-0.1, 0.1, -0.08, -0.05, 0.128, 0.134, [1, 1, STRIP]).with(of(WORN)).box(-0.025, 0.025, 0.02, 0.07, 0.125, 0.145, [1, 1, ACCENT]);
  },
};

const HOME = `${import.meta.env.BASE_URL}city/`;
async function file(name: string, again = true): Promise<Blob> {
  try {
    const r = await fetch(`${HOME}${name}.webp`);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return await r.blob();
  } catch (e) { // a line may drop once
    if (!again) throw e;
    await new Promise((done) => setTimeout(done, 600));
    return file(name, false);
  }
}
const picture = async (name: string) => createImageBitmap(await file(name), { colorSpaceConversion: "none" });
/**
 * Many pictures of one size, stacked. The one at `BED` is put together here: the track bed as it
 * looks from afar, broken stone with three sleepers across it, as `strip` lays them over two metres.
 * Sleepers that are built get finer than a pixel and ripple; painted, they blur as they should.
 */
async function stack(names: string[], size: number, gl: THREE.WebGLRenderer) {
  const data = new Uint8Array(size * size * 4 * (names.length + 1)), pics = await Promise.all(names.map(picture));
  const c = new OffscreenCanvas(size, size).getContext("2d", { willReadFrequently: true })!;
  c.setTransform(1, 0, 0, -1, 0, size); // pictures start at the top, textures at the bottom
  const keep = (i: number) => data.set(c.getImageData(0, 0, size, size).data, size * size * 4 * i);
  pics.forEach((p, i) => { c.drawImage(p, 0, 0, size, size); keep(i < BED ? i : i + 1); });
  c.drawImage(pics[BALLAST], 0, 0, size, size);
  if (names[0][0] === "c") for (let k = 0; k <= 3; k++) { // the stone lies a hand deep between the sleepers: less sky reaches it, least beside them
    const y = (k / 3) * size, h = size / 3, dark = c.createLinearGradient(0, y - h / 2, 0, y + h / 2);
    for (const [at, a] of [[0, 0.1], [0.195, 0.32], [0.5, 0.1], [0.805, 0.32], [1, 0.1]]) dark.addColorStop(at, `rgba(0,0,0,${a})`);
    c.fillStyle = dark; c.fillRect(0, y - h / 2, size, h);
  }
  for (const at of [1 / 6, 1 / 2, 5 / 6]) { c.save(); c.beginPath(); c.rect(0, (at - 0.065) * size, size, 0.13 * size); c.clip(); c.drawImage(pics[PALE], 0, 0, size, size); c.restore(); }
  keep(BED);
  for (const p of pics) p.close();
  const t = new THREE.DataArrayTexture(data, size, size, names.length + 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = LITE ? 4 : 8; t.needsUpdate = true;
  gl.initTexture(t);
  return t;
}
const skies: (THREE.Texture | "loading" | undefined)[] = [];
async function sky(i: number, gl: THREE.WebGLRenderer) {
  if (skies[i]) return;
  skies[i] = "loading";
  try {
    const img = await createImageBitmap(await file(`sky${i}`), { colorSpaceConversion: "none", imageOrientation: "flipY" });
    const t = new THREE.Texture(img);
    t.flipY = false; t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    gl.initTexture(t);
    skies[i] = t;
  } catch { setTimeout(() => { skies[i] = undefined; }, 4000); } // asked for again later; the old sky stays
}

interface Block { side: number; u: number; z: number; top: number; kind: number; seed: number; turn: number }
interface Line { x: number; y: number; angle: number; speed: number; seed: number }

export class City implements World {
  readonly group = new THREE.Group();
  readonly hero = new Hero((fx) => photo(false, fx), WORKER);
  readonly pools: World["pools"];
  readonly grade = "city";
  readonly sun = new THREE.Vector3(0.3, 0.4, -0.8);
  halo = 0.3;
  private blocks: Block[] = [];
  private lines: Line[] = [];
  private shown = -1;
  private rain: THREE.LineSegments;

  static async load(gl: THREE.WebGLRenderer) {
    const size = LITE ? 512 : 1024, n = [...Array(12).keys()];
    const [col, nrm] = await Promise.all([
      stack([...n.map((i) => `c${i}`), "e0", "e1", "e2"], size, gl), stack(n.map((i) => `n${i}`), size, gl), sky(0, gl),
    ]);
    if (!(skies[0] instanceof THREE.Texture)) { skies[0] = undefined; throw new Error("no sky"); }
    C.uCol.value = col; C.uNrm.value = nrm;
    return new City(gl);
  }

  private constructor(private gl: THREE.WebGLRenderer) {
    const heaven = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: uniforms(), fragmentShader: HEAVEN, vertexShader: DOME_VERT,
    }));
    behind(heaven).userData.air = true;
    const r = mulberry(77), rigid = photo(false), far = (g: THREE.BufferGeometry, cap: number) => { const p = new Pool(this.group, g, rigid, cap); p.cull = true; return p; };
    this.rain = this.addRain(r);
    this.group.add(heaven, this.hero.root, this.rain);
    this.pools = {
      ...parts(this.group, CITY_KIT, photo, 420, { strip: 0.14, car: 0.1, rim: 0.1, rimLamp: 0.1, joint2: 0.12, ramp: 0.2 }), flyover: far(flyover(), 100),
      ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((v) => [`tower${v}`, far(tower(v), 110)])),
      beam: new Pool(this.group, cone(), beam(true), 160), flare: new Pool(this.group, new THREE.PlaneGeometry(1, 1), flare(true), 900),
    } as World["pools"];
    this.pools.beam.mesh.renderOrder = 2;
    this.pools.flare.mesh.renderOrder = 3;

    // four cities, each standing on its own ground, meet round the tracks
    for (let side = 0; side < 4; side++) for (let row = 0; row < 13; row++) for (let k = -2; k <= 2; k++) {
      if (r() < (k === 0 ? 0.55 : 0.3)) continue;
      // nothing hangs right over the tracks: the nearest roofs are a street away, and the few straight across far off
      const u = k * 38 + (r() - 0.5) * 9, near = k === 0 ? 95 : Math.max(17, Math.abs(u) * 0.95 - 6);
      this.blocks.push({ side, u, z: row * (PERIOD / 13) + (r() - 0.5) * 7, top: near + r() * r() * 58, kind: Math.floor(r() * 6), seed: r(), turn: Math.floor(r() * 4) });
    }
    for (let i = 0; i < 4; i++) { const a = 0.78 + (i / 4) * 6.283, d = 25 + r() * 12; this.lines.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, angle: (i + 1) * (Math.PI / 2), speed: (r() < 0.5 ? -1 : 1) * (12 + r() * 12), seed: Math.floor(r() * 900) }); }
  }

  private addRain(r: () => number) {
    const n = 1500, pos = new Float32Array(n * 6), end = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const p = [(r() - 0.5) * 30, r() * 26, r() * 46]; pos.set(p, i * 6); pos.set(p, i * 6 + 3); end[i * 2 + 1] = 0.6 + r() * 0.7; }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
    const lines = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: uniforms(),
      vertexShader: /* glsl */ `attribute float aEnd; uniform float uS, uTime; uniform mat3 uSky; varying float vA;
        void main() {
          vec3 p = position; p.y = mod(p.y - uTime * 24.0, 26.0) - 13.0 + aEnd; p.z = mod(p.z + uS, 46.0) - 42.0 - aEnd * 0.55; p.x += aEnd * 0.05;
          vA = smoothstep(-42.0, -25.0, p.z) * (aEnd > 0.0 ? 0.3 : 1.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(p * uSky, 1.0);
        }`,
      fragmentShader: /* glsl */ `varying float vA; uniform vec3 uHaze; uniform float uSkyGain; ${PACK} void main() { gl_FragColor = vec4(pack(uHaze * uSkyGain * 1.3 + 0.05), vA * 0.3); }`,
    }));
    lines.frustumCulled = false; lines.renderOrder = 4; lines.userData.air = true;
    return lines;
  }

  /** How strongly the film is exposed; read by the stage. */
  expo = 1;

  palette(i: number, k: number) {
    i %= LIGHT.length;
    const p = LIGHT[i], rad = Math.PI / 180;
    void sky(i, this.gl); void sky((i + 1) % LIGHT.length, this.gl);
    const t = skies[i];
    if (this.shown !== i && t instanceof THREE.Texture) {
      C.uSkyB.value = C.uSkyA.value ?? t; C.uAtB.value.copy(C.uAtA.value);
      C.uSkyA.value = t; C.uAtA.value.set(p.at[0], p.at[1], p.from[0] * rad, p.from[1] * rad);
      C.uSkyMix.value = this.shown < 0 ? 1 : 0;
      this.shown = i;
    }
    C.uSkyMix.value += (1 - C.uSkyMix.value) * k;
    const ease = (u: { value: number }, to: number) => { u.value += (to - u.value) * k; };
    ease(C.uSkyGain, p.sky); ease(C.uWet, p.wet); ease(SKY.uNight, p.night); ease(U.uFog, p.fog);
    this.expo += (p.expo - this.expo) * k;
    SKY.uSunCol.value.lerp(new THREE.Color().setRGB(...p.sun), k);
    C.uHaze.value.lerp(new THREE.Color().setRGB(...p.haze), k);
    U.uAccent.value.lerp(new THREE.Color(p.accent), k);
    U.uGlow.value.copy(C.uHaze.value);
    const [az, el] = [p.from[0] * rad, p.from[1] * rad];
    this.sun.lerp(new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)), k);
    this.halo = 0.1 + 0.55 * SKY.uNight.value;
    this.rain.visible = C.uWet.value > 0.85;
  }

  scenery(s: number, time: number) {
    const m = new THREE.Matrix4(), base = new THREE.Matrix4(), step = new THREE.Matrix4(), child = new THREE.Matrix4(), tall = [96, 91, 102, 81, 90, 112];
    for (const b of this.blocks) {
      const z = mod(b.z + s, PERIOD) - PERIOD + 60;
      // up is towards the tracks: the foot is far outside. A house follows the shaft by its roof, the end that is near
      m.makeRotationZ((b.side * Math.PI) / 2).multiply(step.makeTranslation(b.u, -b.top, z)).multiply(child.makeRotationY((b.turn * Math.PI) / 2));
      this.pools[`tower${b.kind}`].add(bendRigid(m, 0, m, true, true).multiply(step.makeTranslation(0, -tall[b.kind], 0)), b.seed);
    }
    for (const l of this.lines) {
      base.makeRotationZ(l.angle).setPosition(l.x, l.y, 0);
      const z0 = mod(s, 30) + 36;
      for (let i = 0; i < 15; i++) this.pools.flyover.add(bendRigid(m.multiplyMatrices(base, step.makeTranslation(0, 0, z0 - i * 30)), -15, m, true), 0.2);
      const travel = time * l.speed + s, back = l.speed < 0;
      for (let i = Math.ceil((-370 - travel) / 15); i * 15 + travel < 40; i++) {
        const place = mod(back ? -i : i, 11);
        if (place > 5) continue;
        m.multiplyMatrices(base, step.makeTranslation(0, 0.18, i * 15 + travel + (back ? -14 : 0)));
        if (back) m.multiply(step.makeRotationY(Math.PI));
        bendRigid(m, -7, m, true);
        this.pools.car.add(m, hash(l.seed + i));
        if (place === 5) { this.pools.nose.add(m, 0, 1); for (const e of [-1, 1]) flareAt(this.pools.flare, m, e, 1.06, 0.2, 2.4, 0, 0.8); }
      }
    }
  }
}
