import * as THREE from "three";
import { mulberry } from "../sim/frame";
import { BALLAST, BED, CITY_KIT, coin, flyover, PALE, tower } from "./city-geo";
import { FIGURE, Hero } from "./hero";
import { LIT, SKY, VERT_LIT } from "./lit";
import { cue, Disc, glow, line, note, TONES, Trail } from "./neon";
import { flareAt, hash, mod, parts, PERIOD, Pool, type Pools } from "./pool";
import { coarse } from "./geo";
import { LITE, TUNE } from "./quality";
import { beam, behind, bendRigid, cone, DOME_VERT, END, flare, GONE, MELT, PACK, shown, stains, U } from "./shader";

interface Light {
  /** Where the sun is on the picture of the sky (0..1 round, radians up), and where it lights from (degrees right, degrees up). */
  at: [number, number]; from: [number, number];
  sun: [number, number, number]; sky: number; fog: number; night: number; wet: number; expo: number; haze: [number, number, number]; accent: string;
}
/** How much of a kilometre its light takes to turn into the next one. */
const CHANGE = 0.35;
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
  uAtA: { value: new THREE.Vector4() }, uAtB: { value: new THREE.Vector4() }, uSkyGain: { value: 1 }, uHaze: { value: new THREE.Color() }, uWet: { value: 0 }, uRain: { value: 0 },
  uAround: { value: null as THREE.Texture | null }, uAir: { value: null as THREE.Texture | null }, uGloss: { value: null as THREE.Texture | null },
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
vec3 above(vec3 q, float lod) { // asked in the sky's own frame
  vec3 c = plate(uSkyA, uAtA, q, lod);
  if (uSkyMix < 0.999) c = mix(plate(uSkyB, uAtB, q, lod), c, uSkyMix); // the sky before this one is looked up only while it fades
  c *= uSkyGain;
  return mix(c, uHaze * 0.42, smoothstep(0.05, -0.35, q.y)); // streets below
}
vec3 dome(vec3 d, float lod) { return above(uSky * d, lod); }`;

/**
 * How much light the whole sky sends to a surface that faces a given way, what colour the air far
 * off has in a given direction, and what a surface that is not smooth mirrors of the sky. All three
 * are the sky blurred, the first two until little is left of it, and all were once worked out from
 * the photograph for every point of every surface. They depend on the direction alone: so they are
 * gathered into three small cubes whenever the sky changes, and a surface only looks its answer up.
 *
 * The third keeps as much of the sky as its `GLOSS` squares a side can hold, which is the photograph
 * `MATT` steps down; each step down the cube is one more step down the photograph. What is smoother
 * than that mirrors more than the cube holds, and still asks the photograph itself.
 */
const GLOSS = 128, MATT = 3;
type Blur = "around" | "air" | "gloss";
const GATHER = (kind: Blur) => /* glsl */ `precision highp float; varying vec3 vD; uniform mat3 uSky; ${DOME}
void main() {
  vec3 q = normalize(vD);
  gl_FragColor = vec4(${kind === "air" ? "above(q, 6.0)" : kind === "gloss" ? `above(q, ${MATT}.0)` : LITE ? "above(normalize(q + vec3(0.0, 0.36, 0.0)), 8.0)" : "above(q, 8.0) * 0.55 + above(normalize(q + vec3(0.0, 0.8, 0.0)), 7.0) * 0.45"}, 1.0);
}`;
class Gathered {
  private scene = new THREE.Scene();
  private box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  private sides = (["around", "air", "gloss"] as Blur[]).map((kind) => {
    const target = new THREE.WebGLCubeRenderTarget(kind === "gloss" ? GLOSS : kind === "air" ? 64 : 32, {
      type: THREE.HalfFloatType, depthBuffer: false, ...(kind === "gloss" ? { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter } : {}),
    });
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthTest: false, depthWrite: false, uniforms: { ...C, uSky: { value: new THREE.Matrix3() } }, fragmentShader: GATHER(kind),
      vertexShader: /* glsl */ `varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    });
    return { kind, material, camera: new THREE.CubeCamera(0.1, 10, target), texture: target.texture };
  });
  private was: number[] = [];
  private waited = 0;
  constructor() {
    this.box.frustumCulled = false;
    this.scene.add(this.box);
    C.uAround.value = this.sides[0].texture; C.uAir.value = this.sides[1].texture; C.uGloss.value = this.sides[2].texture;
  }
  /**
   * Gathers again if the sky is not the one it was gathered from. While one sky turns into the next
   * that is every picture, and gathering is eighteen small pictures of its own: so it is done every
   * fourth one. A blurred sky that is a twentieth of a second old cannot be told from the one of now.
   */
  update(gl: THREE.WebGLRenderer) {
    const h = C.uHaze.value, a = C.uAtA.value, b = C.uAtB.value;
    const now = [C.uSkyA.value?.id ?? -1, C.uSkyB.value?.id ?? -1, C.uSkyMix.value, C.uSkyGain.value, h.r, h.g, h.b, a.x, a.y, a.z, a.w, b.x, b.y, b.z, b.w];
    const off = this.was.length ? Math.max(...now.map((v, i) => Math.abs(v - this.was[i]))) : Infinity;
    if (off < 4e-4) return; // less than the eye can tell
    if (off < 0.03 && ++this.waited < 4) return; // a small step, and the last gathering is not old
    this.was = now; this.waited = 0;
    for (const s of this.sides) {
      if (LITE && s.kind === "air") continue; // a small screen takes the air for one colour
      this.box.material = s.material;
      s.camera.update(gl, this.scene);
    }
  }
}
/** The sky as it is seen: the sun in it, and far below the ground with its blocks and streets. */
const HEAVENS = /* glsl */ `
vec3 heavens(vec3 d) {
  vec3 q = uSky * d, c = dome(d, 0.0); float a = max(0.0, dot(d, uSun));
  if (q.y < -0.04) { // the ground far below: blocks and streets, at night their lights
    vec2 g = q.xz / -q.y * 7.0, id = floor(g), f = abs(fract(g) - 0.5); float w = max(fwidth(g.x), fwidth(g.y)), near = smoothstep(0.35, 0.05, w);
    float road = smoothstep(0.38 - w, 0.42 + w, max(f.x, f.y)); vec2 s = floor(g * 9.0); vec2 e = fract(g * 9.0) - 0.5;
    c *= mix(1.0, mix(0.55 + 0.5 * hash(id) + 0.25 * hash(floor(g * 3.0)), 0.75, road), near * 0.8 * smoothstep(-0.05, -0.4, q.y));
    float spot = smoothstep(0.25, 0.05, length(e)) * step(0.72 - 0.4 * road, hash(s)); c = mix(c, c * 0.45 + mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.9, 0.75), hash(s + 3.0)) * mix(0.06, spot * (0.25 + 0.5 * road), near) * 0.8, uNight * smoothstep(-0.04, -0.2, q.y));
  }
  return c + uSunCol * (4.0 * smoothstep(0.99985, 0.99996, a) + 0.05 * pow(a, 90.0));
}`;

const PHOTO = /* glsl */ `
precision highp sampler2DArray;
${LIT} ${PACK}
uniform sampler2DArray uCol, uNrm; uniform sampler2D uTex; uniform float uWet; uniform samplerCube uAround, uAir, uGloss; uniform vec4 uHeart;
${DOME} ${HEAVENS}
float ggx(float nh, float nl, float nv, float a) {
  float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0;
  float v = nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2);
  return a2 / (3.14159 * d * d) * 0.5 / max(v, 1e-4);
}
void main() {
  dissolve();
  float kind = floor(vM.z + 0.5), layer = floor(vC.w + 0.5);
  vec3 view = vP - cameraPosition; float dist = length(view);
  #ifdef TRACK // the track comes out of the thing at its end, and none of it lies beyond
  float into = smoothstep(${(END - MELT).toFixed(1)}, ${END.toFixed(1)}, vFar), over = 0.0, heart = 0.0;
  if (into > 0.0) { // before the thing itself it goes grain by grain and lets it show; beside it, it goes into the sky
    float off = dot(view, uHeart.xyz) > 0.0 ? length(cross(view, uHeart.xyz)) / dist : 9.0;
    over = smoothstep(uHeart.w * 1.08, uHeart.w * 0.92, off); heart = smoothstep(uHeart.w * 0.5, uHeart.w * 0.12, off);
    if (vFar >= ${END.toFixed(1)} || ign(gl_FragCoord.yx + 31.0) < into * over) discard;
  }
  #endif
  #ifdef LEAVES // built sleepers give way to painted ones grain by grain: there is no line where the two meet
  if (ign(gl_FragCoord.xy) < smoothstep(FADE0, FADE1, dist)) discard;
  #endif
  #ifdef COMES
  if (ign(gl_FragCoord.xy) >= smoothstep(FADE0, FADE1, dist)) discard;
  #endif
  #ifdef DEPTH_ONLY // drawn for its depth alone: what is left of it after the grains above is all that is asked
  gl_FragColor = vec4(0.0); return;
  #endif
  #ifdef PLAIN
  gl_FragColor = vec4(pack(vC.rgb * 0.4), 1.0); return;
  #endif
  vec3 V = -view / dist, N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 an = abs(vLN);
  vec2 at = an.x > an.y && an.x > an.z ? vL.zy : an.y > an.z ? vL.xz : vL.xy;
  float side = an.y > max(an.x, an.z) ? 0.0 : 1.0;
  vec2 uv;
  if (kind == 16.0) uv = (at + (layer > 10.5 ? 0.0 : 1.5)) / max(vM.x, 0.1) + floor(fract(vec2(vFx.x * 13.7, vFx.x * 7.9)) * 6.0) / 6.0;
  else uv = at / max(vM.x, 0.05) + (vM.x > 1.9 && vM.x < 2.05 ? 0.0 : vFx.x * 37.0);

  bool bed = layer == ${BED}.0; // the painted bed has no picture of its own: its stone and its sleepers are taken from theirs
  vec3 alb = texture(uCol, vec3(uv, bed ? ${BALLAST}.0 : layer)).rgb; alb *= alb * vC.rgb; // the pictures are kept as roots of their colours: see \`stack\`
  #ifdef CUT_NRM
  vec3 nr = vec3(0.5, 0.5, 0.6);
  #else
  vec3 nr = texture(uNrm, vec3(bed ? uv * 0.667 : uv, bed ? ${PALE}.0 : layer)).rgb;
  #endif
  // the frame of the picture on this surface
  vec3 dp1 = dFdx(vP), dp2 = dFdy(vP); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 p2 = cross(dp2, N), p1 = cross(N, dp1), T = p2 * du1.x + p1 * du2.x, B = p2 * du1.y + p1 * du2.y;
  /*
   * The painted bed: stone with sleepers that are not there. What a built bed shows from this side and in this
   * light is worked out instead: a sleeper stands 8 cm over 41 cm of stone, hides the stone behind it and shows
   * its own side, and throws its shadow on the stone before or behind it. The tops take the sun, the sky, the
   * lamps and the shine of a wet floor; the sides take what reaches an upright face, and do not shine. Two
   * numbers are not reckoned but measured against built sleepers in eight lights: 0.75 of the sun on the
   * tops, 1.3 of the sky on the sides, and half the shine for the sides at night. With them the two beds
   * differ by a few parts in a hundred.
   */
  float sunned = 1.0, sides = 0.0, sheen = 1.0; vec3 sideN = N;
  if (bed) {
    float g = abs(fract(uv.y * 3.0) - 0.5), w = 3.0 * (abs(du1.y) + abs(du2.y));
    float gap = mix(smoothstep(0.195 - w, 0.195 + w, g), 0.61, smoothstep(0.3, 0.8, w)); // how much of this pixel lies between sleepers
    vec3 along = B * inversesqrt(max(dot(B, B), 1e-12));
    float va = dot(along, V), sa = dot(along, uSun), high = max(dot(N, uSun), 0.02);
    float hid = min(0.197 * abs(va) / max(abs(dot(N, V)), 0.01), 1.0), reach = 0.197 * abs(sa) / high, dark = min(reach, 1.0);
    bool behind = va * sa > 0.0; // the sun at the back of the one who looks: shadows fall away, and the sides that are seen are lit
    float stoneLit = behind ? 1.0 - max(hid, dark) : max(0.0, 1.0 - dark - hid);
    float sideLit = behind ? min(abs(sa) / high, 4.0) * (1.0 - clamp(1.0 - 1.0 / max(reach, 1e-3), 0.0, 1.0)) : 0.0;
    vec3 top = textureGrad(uCol, vec3(uv * 0.667, ${PALE}.0), du1 * 0.667, du2 * 0.667).rgb; top *= top * 1.05; vec3 side = top * hid;
    alb *= mix(mix(0.68, 0.9, clamp((g - 0.195) / 0.305, 0.0, 1.0)), 0.8, smoothstep(0.3, 0.8, w)); // the stone lies a hand deep: less sky reaches it, least beside the sleepers
    vec3 inSun = mix(top * 0.75, side * sideLit + alb * stoneLit, gap);
    alb = mix(top, side + alb * (1.0 - hid), gap);
    sides = gap * hid; sideN = along * sign(va); sheen = 1.0 - sides * (1.0 - 0.5 * uNight); // at night the sides give back the lights of the town
    sunned = (inSun.r + inSun.g + inSun.b) / max(alb.r + alb.g + alb.b, 1e-4);
  }
  #ifdef CUT_STAIN
  vec4 stain = vec4(0.5), big = vec4(0.5);
  #else
  vec4 stain = texture2D(uTex, at / 11.0 + vFx.x * 5.0), big = texture2D(uTex, at / 47.0 + vFx.x);
  #endif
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
  float damp = clamp(uWet * 0.75 + pool, 0.0, 1.0) * step(kind, 0.5) * (1.0 - metal * 0.7);
  alb *= 1.0 - 0.45 * damp; rough = mix(rough, rough * 0.55, damp); rough = mix(rough, 0.05, pool); slope *= 1.0 - 0.93 * pool;
  if (uWet > 0.8) { vec2 c = at * 5.0, id = floor(c); float h = hash(id), t = fract(uTime * 1.3 + h * 7.0), l = length(fract(c) - 0.5); slope += pool * smoothstep(0.8, 0.98, uWet) * sin((l - t * 0.5) * 50.0) * 0.18 * (1.0 - t) * step(l, 0.5) * step(0.4, h) * normalize(fract(c) - 0.499); }

  float inv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  vec3 n = normalize(N + (T * slope.x + B * slope.y) * inv * smoothstep(120.0, 20.0, dist));
  rough = max(rough, 0.35 * smoothstep(30.0, 160.0, dist) * (kind == 16.0 ? 0.0 : 1.0));

  // a surface that turns within one pixel shines from all of it at once: it is taken for a rougher one, or it sparkles
  vec3 nx = dFdx(n), ny = dFdy(n); float a = max(0.004, rough * rough), nv = max(0.02, dot(n, V));
  a = sqrt(min(1.0, a * a + min(0.5 * (dot(nx, nx) + dot(ny, ny)), 0.18))); rough = max(rough, sqrt(a));
  vec3 f0 = mix(vec3(0.04), alb, metal), dif = alb * (1.0 - metal);
  float nl = max(0.0, dot(n, uSun));
  float foot = footprint(), shade = nl > 0.0 ? sunlight(N, 0.0007) : 0.0; // what the sun does not reach needs no look at its shadow
  shade *= sunned;

  vec3 H = normalize(uSun + V); float vh = max(0.0, dot(V, H));
  vec3 F = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  vec3 col = uSunCol * nl * shade * (dif / 3.14159 * (1.0 - F) + F * min(ggx(max(0.0, dot(n, H)), nl, nv, max(a, 0.012)), 40.0)) ;

  // the sky from all sides, less of it between the walls
  vec3 around = textureCube(uAround, uSky * n).rgb;
  float open = 0.62 + 0.38 * dot(n, skyUp);
  vec3 sky = around * open;
  if (sides > 0.0) sky = mix(sky, textureCube(uAround, uSky * sideN).rgb * (0.62 + 0.38 * dot(sideN, skyUp)) * 1.3, sides);
  col += dif * sky * 1.05;
  vec3 R = reflect(-V, n);
  #ifdef CUT_SKY
  vec3 far_ = textureCube(uAround, uSky * R).rgb;
  #else // what is not smooth mirrors a sky so blurred that the cube holds all of it: only a smooth thing asks the photograph
  vec3 far_; if (rough * 9.0 > ${MATT}.0) far_ = textureLod(uGloss, uSky * R, rough * 9.0 - ${MATT}.0).rgb; else far_ = dome(R, rough * 9.0);
  #endif
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y; vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  col += far_ * (f0 * ab.x + ab.y) * mix(1.0, open, 0.5) * sheen;

  #ifndef CUT_LAMPS
  for (int i = 0; i < uLCount; i++) { // most of the picture is out of reach of every lamp: that is found out first, and cheaply
    vec3 off = vP - uLBall[i].xyz; if (dot(off, off) > uLBall[i].w) continue;
    vec3 L = uLPos[i].xyz - vP; float d = length(L); L /= d;
    float f = clamp(1.0 - d / uLPos[i].w, 0.0, 1.0), att = f * f / (1.0 + d * d * 0.018);
    if (uLDir[i].w > 0.5) att *= smoothstep(0.86, 0.985, dot(-L, uLDir[i].xyz)) * 2.6;
    if (att <= 0.0) continue;
    vec3 h = normalize(L + V); float l = max(0.0, dot(n, L)); l = mix(l, max(0.0, dot(sideN, L)), sides);
    col += uLCol[i] * vec3(1.0, 0.93, 0.8) * att * l * (dif * 1.3 + (f0 + 0.02) * min(ggx(max(0.0, dot(n, h)), l, nv, max(a, 0.03)), 12.0)) * (0.35 + 0.65 * uNight);
  }
  #endif
  col *= 1.0 - 0.6 * foot;

  float keep = 1.0;
  if (kind > 0.5) { // most of a picture is plain surface: it is not asked what else it might be
  if (kind == 1.0) { col = vec3(1.0, 0.93, 0.8) * (4.0 + 5.0 * uNight) * vFx.y; keep = 0.6; }
  else if (kind == 2.0) { col = uAccent * (2.2 + 2.0 * uNight) * vFx.y; keep = 0.7; }
  else if (kind == 5.0) { float on = step(0.5, fract(uTime * 1.6 + vP.z * 0.02)); col = col * 0.4 + vec3(1.0, 0.38, 0.03) * (0.12 + 6.0 * on); keep = 0.6; }
  else if (kind == 6.0) col = col * 0.7 + vec3(0.8, 0.85, 0.9) * (0.16 + 0.35 * uNight) * vFx.z;
  else if (kind == 4.0) col = vec3(0.004);
  else if (kind == 7.0) { col = vC.rgb * (2.4 + 2.2 * uNight) * vFx.y; keep = 0.45; }
  else if (kind == 16.0 && uNight > 0.02 && layer < 10.5) {
    vec3 e = textureGrad(uCol, vec3(uv, layer + 4.0), du1, du2).rgb; e *= e;
    vec2 room = floor(uv * 6.0 + 0.5) + floor(vFx.x * 97.0);
    float few = 0.25 + 0.5 * uNight, small = smoothstep(0.3, 0.9, 6.0 * max(abs(du1.x) + abs(du2.x), abs(du1.y) + abs(du2.y))); // rooms smaller than a pixel: their mean, not one of them by chance
    col += e * mix(step(hash(room), few) * (0.5 + hash(room + 5.0)), few, small) * 1.1 * smoothstep(0.0, 0.5, uNight);
  } else if (kind == 16.0 && uNight > 0.02) {
    vec2 room = vec2(floor(uv.x * 14.0 / 2.0), floor(uv.y * 8.0)) + floor(vFx.x * 97.0);
    float few = 0.32 * uNight, small = smoothstep(0.3, 0.9, 8.0 * max(abs(du1.x) + abs(du2.x), abs(du1.y) + abs(du2.y)));
    col += smoothstep(0.42, 0.2, nr.z) * mix(step(hash(room), few) * (0.25 + 0.5 * hash(room + 2.0)), few * 0.5, small) * vec3(0.95, 0.88, 0.7) * (0.7 + 0.5 * stain.r);
  } else if (kind == 17.0) { // a lit carriage behind the pane
    vec2 g = vL.zy + (R.zy - V.zy) * 0.25; float seat = smoothstep(1.98, 1.9, g.y) * 0.75, man = step(0.62, hash(vec2(floor(g.x / 0.7), floor(vFx.x * 50.0)))) * smoothstep(0.24, 0.18, length((vec2(fract(g.x / 0.7) - 0.5, g.y - 2.02)) * vec2(0.7, 0.62)));
    col += vec3(1.0, 0.9, 0.72) * (0.22 + 0.9 * uNight) * (1.0 - seat) * (1.0 - man * 0.9) * (0.7 + 0.5 * smoothstep(2.2, 2.6, g.y)) * step(0.3, vFx.y) * side;
  }
  }
  col += vec3(0.75, 0.85, 1.0) * wavefront() * (0.25 + stain.r) * (0.35 + 0.65 * uNight) * (kind == 16.0 ? 0.5 : 1.0);

  float fog = (1.0 - exp(-pow(dist * uFog, 1.25))) * keep;
  vec3 air = ${LITE ? "uHaze * uSkyGain * 0.73" : "mix(uHaze * uSkyGain * 0.62, textureCube(uAir, uSky * -V).rgb, 0.3)"} + uSunCol * 0.1 * pow(max(0.0, dot(-V, uSun)), 7.0);
  col = mix(col, air, fog);
  #ifdef TRACK
  if (into > 0.0) col = mix(col, mix(heavens(-V), vec3(1.0, 0.8, 0.5) * 2.6, heart), into * mix(1.0, heart, over)); // what is left of it before the middle is in its light
  #else
  float gone = smoothstep(${GONE[0].toFixed(1)}, ${GONE[1].toFixed(1)}, vFar);
  if (gone > 0.0) col = mix(col, heavens(-V), gone); // what is only coming into view is still half sky
  #endif
  gl_FragColor = vec4(pack(col), 1.0);
}`;

const HEAVEN = /* glsl */ `precision highp float; varying vec3 vD; uniform mat3 uSky; uniform vec3 uSun, uSunCol; uniform float uNight; ${PACK}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
${DOME} ${HEAVENS}
void main() { gl_FragColor = vec4(pack(heavens(normalize(vD))), 1.0); }`;

const uniforms = () => ({ ...U, ...SKY, ...C, uTex: stains() });
const photo = (curved: boolean, fx = new THREE.Vector3(0, 1, 1), defines: Record<string, string | number> = {}) => new THREE.ShaderMaterial({
  defines: { ...(curved ? { CURVED: 1 } : {}), ...defines }, vertexShader: VERT_LIT, fragmentShader: PHOTO, side: THREE.DoubleSide, uniforms: { ...uniforms(), uFx: { value: fx } },
});

/** She is drawn, not photographed: her own way of taking the same light. */
const figure = (parts: number, palette: Hero["palette"]) => new THREE.ShaderMaterial({ defines: { PARTS: parts }, vertexShader: VERT_LIT, fragmentShader: FIGURE(DOME), side: THREE.DoubleSide, uniforms: { ...uniforms(), ...palette } });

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
/** Many pictures of one size, stacked. */
async function stack(names: string[], size: number, gl: THREE.WebGLRenderer, colour = false) {
  const data = new Uint8Array(size * size * 4 * names.length), pics = await Promise.all(names.map(picture));
  const c = new OffscreenCanvas(size, size).getContext("2d", { willReadFrequently: true })!;
  c.setTransform(1, 0, 0, -1, 0, size); // pictures start at the top, textures at the bottom
  pics.forEach((p, i) => { c.drawImage(p, 0, 0, size, size); data.set(c.getImageData(0, 0, size, size).data, size * size * 4 * i); });
  for (const p of pics) p.close();
  if (colour) { // a colour is its picture to the power 2.2: kept to the power 1.1, a surface has only to square it
    const root = Uint8Array.from({ length: 256 }, (_, v) => Math.round(255 * (v / 255) ** 1.1));
    for (let i = 0; i < data.length; i += 4) { data[i] = root[data[i]]; data[i + 1] = root[data[i + 1]]; data[i + 2] = root[data[i + 2]]; }
  }
  const t = new THREE.DataArrayTexture(data, size, size, names.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = TUNE.slant; t.needsUpdate = true;
  gl.initTexture(t);
  return t;
}
/** A house a hundred metres tall goes plain a hundred and seventy metres off: what stands on its roof is then a few dots. */
const TOWER = 0.3;
/** The face of a train is a quarter the size of a carriage: it goes plain where the carriage behind it does. */
const NOSE = 0.026;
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

/** A city folded in on itself around the tracks: its houses, its sky and its light. */
export class City {
  readonly group = new THREE.Group();
  readonly hero = new Hero(figure);
  /** What her board leaves behind. */
  readonly trail = new Trail();
  readonly pools: Pools;
  readonly sun = new THREE.Vector3(0.3, 0.4, -0.8);
  halo = 0.3;
  /** Where the music comes from, far ahead. */
  readonly disc = new Disc();
  private blocks: Block[] = [];
  private lines: Line[] = [];
  private rain: THREE.LineSegments;
  private gathered = new Gathered();

  static async load(gl: THREE.WebGLRenderer) {
    const size = LITE ? 512 : 1024, n = [...Array(12).keys()];
    const [col, nrm] = await Promise.all([
      stack([...n.map((i) => `c${i}`), "e0", "e1", "e2"], size, gl, true), stack(n.map((i) => `n${i}`), size, gl), sky(0, gl),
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
    const onTrack = (curved: boolean, more: Record<string, string | number> = {}) => photo(curved, undefined, { TRACK: 1, ...more });
    const r = mulberry(77), rigid = photo(false), far = (g: THREE.BufferGeometry, cap: number) => { const p = new Pool(this.group, g, rigid, cap); p.cull = true; return p; };
    this.rain = this.addRain(r);
    this.group.add(heaven, this.hero.root, this.rain);
    const small = onTrack(true); // the notes, the coins and the signs are all of one material: going from one to the next, nothing is set up anew
    this.pools = {
      ...parts(this.group, CITY_KIT, onTrack, 420, { strip: 0.14, car: 0.1, nose: NOSE, tail: NOSE, rim: 0.1, rimLamp: 0.1, joint2: 0.12, ramp: 0.2 }), flyover: far(flyover(), 100),
      ...Object.fromEntries([0, 1, 2, 3, 4, 5].flatMap((v) => { const near = far(tower(v), 110); return [[`tower${v}`, near], [`tower${v}Far`, near.plain(coarse(() => tower(v)), TOWER)]]; })),
      ...Object.fromEntries(TONES.map((_, i) => [`note${i}`, new Pool(this.group, note(i), small, 12, true)])),
      coin: new Pool(this.group, coin(), small, 110, true), line: new Pool(this.group, line(), small, 60, true),
      ...Object.fromEntries([2, 3, 1].map((tone, i) => [`cue${i}`, new Pool(this.group, cue(tone), small, 24, true)])), // up, down, aside
      beam: new Pool(this.group, cone(), beam(), 160), flare: new Pool(this.group, new THREE.PlaneGeometry(1, 1), flare(), 900),
      glow: new Pool(this.group, new THREE.PlaneGeometry(1, 1), glow(), 500),
    } as Pools;
    // The bed changes twice with distance. Stones and clips go first, where the eye cannot tell. The sleepers
    // themselves go far off, and not at once: over the last metres before `edge` both beds are drawn, each
    // leaving the other its grains. All of it lies where built sleepers still throw a real shadow.
    const built = this.pools.stripFar, painted = built.plain(coarse(CITY_KIT.strip, 2), LITE ? 0.065 : 0.05);
    built.blend = LITE ? 18 : 24;
    const meet = (side: string) => onTrack(true, { [side]: 1, FADE0: (built.edge - built.blend).toFixed(1), FADE1: built.edge.toFixed(1) });
    built.mesh.material = meet("LEAVES"); painted.mesh.material = meet("COMES");
    this.pools.stripFarther = painted;
    this.pools.glow.mesh.renderOrder = 3;
    this.group.add(this.disc.mesh, this.trail.mesh);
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
      fragmentShader: /* glsl */ `varying float vA; uniform vec3 uHaze; uniform float uSkyGain, uRain; ${PACK} void main() { gl_FragColor = vec4(pack(uHaze * uSkyGain * 1.3 + 0.05), vA * 0.3 * uRain); }`,
    }));
    lines.frustumCulled = false; lines.renderOrder = 4; lines.userData.air = true;
    return lines;
  }

  /** How strongly the film is exposed; read by the stage. */
  expo = 1;
  /** How hard it rains, 0 to 1. */
  get rainfall() { return C.uRain.value; }

  /** For the probe: the pictures on the surfaces are given `n` looks where they are seen from the side. */
  slant(n: number) { for (const t of [C.uCol.value, C.uNrm.value]) if (t && t.anisotropy !== n) { t.anisotropy = n; t.needsUpdate = true; } }

  /**
   * The light at a depth, counted in kilometres. Each has its own, and over its last stretch the next
   * one comes on: the sun moves across, one sky shows through the other. `k` is how much of the way
   * there is gone in this frame, for the jump when a run starts over.
   */
  light(depth: number, k: number) {
    const n = LIGHT.length, whole = Math.floor(depth), i = mod(whole, n), j = (i + 1) % n, p = LIGHT[i], q = LIGHT[j], rad = Math.PI / 180;
    const f = Math.min(1, Math.max(0, (depth - whole - (1 - CHANGE)) / CHANGE)), t = f * f * (3 - 2 * f);
    void sky(i, this.gl); void sky(j, this.gl);
    const here = skies[i], next = skies[j];
    if (this.plates[0] !== i && here instanceof THREE.Texture) {
      if (this.plates[1] === i) C.uSkyMix.value = 1 - C.uSkyMix.value; // the sky that was coming on is the one here now
      else { // somewhere else altogether: what was seen most stays behind the new one
        if (C.uSkyMix.value >= 0.5) { C.uSkyB.value = C.uSkyA.value; this.plates[1] = this.plates[0]; }
        C.uSkyMix.value = this.plates[0] < 0 ? 1 : 0;
      }
      C.uSkyA.value = here; this.plates[0] = i;
    }
    if (this.plates[1] !== j && next instanceof THREE.Texture && C.uSkyMix.value > 0.999) { C.uSkyB.value = next; this.plates[1] = j; }
    C.uSkyB.value ??= C.uSkyA.value;
    C.uSkyMix.value += ((this.plates[0] === i && this.plates[1] === j ? 1 - t : 1) - C.uSkyMix.value) * k;

    const mix = (a: number, b: number) => a + (b - a) * t, ease = (u: { value: number }, a: number, b: number) => { u.value += (mix(a, b) - u.value) * k; };
    ease(C.uSkyGain, p.sky, q.sky); ease(C.uWet, p.wet, q.wet); ease(SKY.uNight, p.night, q.night); ease(U.uFog, p.fog, q.fog);
    this.expo += (mix(p.expo, q.expo) - this.expo) * k;
    const colour = (a: [number, number, number], b: [number, number, number]) => this.c.setRGB(mix(a[0], b[0]), mix(a[1], b[1]), mix(a[2], b[2]));
    SKY.uSunCol.value.lerp(colour(p.sun, q.sun), k);
    C.uHaze.value.lerp(colour(p.haze, q.haze), k);
    U.uAccent.value.lerp(this.c.set(p.accent).lerp(this.c2.set(q.accent), t), k);
    U.uGlow.value.copy(C.uHaze.value);
    const az = mix(p.from[0], q.from[0]) * rad, el = mix(p.from[1], q.from[1]) * rad;
    this.sun.lerp(this.v.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)), k).normalize();
    // both skies are turned so that their suns stand where ours does
    const at = [Math.atan2(this.sun.x, -this.sun.z), Math.asin(this.sun.y)];
    for (const [u, plate] of [[C.uAtA, this.plates[0]], [C.uAtB, this.plates[1]]] as const) if (plate >= 0) u.value.set(LIGHT[plate].at[0], LIGHT[plate].at[1], at[0], at[1]);
    this.halo = 0.1 + 0.55 * SKY.uNight.value;
    const wet = Math.min(1, Math.max(0, (C.uWet.value - 0.8) / 0.18));
    C.uRain.value = wet * wet * (3 - 2 * wet);
    this.rain.visible = C.uRain.value > 0.01;
    this.gathered.update(this.gl);
  }
  /** Which of the skies the two plates show: the one of this kilometre, the one of the next. */
  private plates = [-1, -1];
  private c = new THREE.Color();
  private c2 = new THREE.Color();
  private v = new THREE.Vector3();

  scenery(s: number, time: number) {
    const m = new THREE.Matrix4(), base = new THREE.Matrix4(), step = new THREE.Matrix4(), child = new THREE.Matrix4(), tall = [96, 91, 102, 81, 90, 112];
    for (const b of this.blocks) {
      const z = mod(b.z + s, PERIOD) - PERIOD + 60;
      if (-z >= GONE[1]) continue;
      // up is towards the tracks: the foot is far outside. A house follows the shaft by its roof, the end that is near
      m.makeRotationZ((b.side * Math.PI) / 2).multiply(step.makeTranslation(b.u, -b.top, z)).multiply(child.makeRotationY((b.turn * Math.PI) / 2));
      this.pools[`tower${b.kind}`].add(bendRigid(m, 0, m, true, true).multiply(step.makeTranslation(0, -tall[b.kind], 0)), b.seed, 1, 1, -z);
    }
    for (const l of this.lines) {
      base.makeRotationZ(l.angle).setPosition(l.x, l.y, 0);
      const z0 = mod(s, 30) + 36;
      for (let i = 0; z0 - i * 30 > -GONE[1]; i++) this.pools.flyover.add(bendRigid(m.multiplyMatrices(base, step.makeTranslation(0, 0, z0 - i * 30)), -15, m, true), 0.2, 1, 1, i * 30 - z0);
      const travel = time * l.speed + s, back = l.speed < 0;
      for (let i = Math.ceil((-GONE[1] - travel) / 15); i * 15 + travel < 40; i++) {
        const place = mod(back ? -i : i, 11);
        if (place > 5) continue;
        const far = -(i * 15 + travel), seen = shown(far);
        m.multiplyMatrices(base, step.makeTranslation(0, 0.18, i * 15 + travel + (back ? -14 : 0)));
        if (back) m.multiply(step.makeRotationY(Math.PI));
        bendRigid(m, -7, m, true);
        this.pools.car.add(m, hash(l.seed + i), 1, 1, far);
        if (place === 5) { this.pools.nose.add(m, 0, 1, 1, far); for (const e of [-1, 1]) flareAt(this.pools.flare, m, e, 1.06, 0.2, 2.4, 0, 0.8 * seen); }
      }
    }
  }
}
