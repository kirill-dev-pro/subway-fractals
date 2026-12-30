import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { pipe } from "./city-geo";
import { Geo, type Mat, NEON, type P3, round } from "./geo";
import { LIT } from "./lit";
import { TONES } from "./neon";
import { LIGHTS, PACK } from "./shader";

/** `tuck` is the hop of a quick runner: her legs drawn up under her, herself hardly higher than she ran. */
export type Pose = "run" | "air" | "tuck" | "slide" | "turn" | "fall";

/** What a surface of hers is, for the light: cloth, skin, hair, something that shines, and what is painted flat. */
const CLOTH = 0, SKIN = 1, HAIR = 2, GLOSS = 3, FLAT = 4;
const ink = (hex: string, cls = CLOTH, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k, cls]; };
const C = {
  skin: ink("#ffd6c2", SKIN), blush: ink("#ff9f98", SKIN), hair: ink("#ece6ff", HAIR), white: ink("#d9dae2"), coat: ink("#ffbf12"), navy: ink("#1c2030"), black: ink("#0f1116", GLOSS),
  graphite: ink("#22252d", GLOSS), sole: ink("#eceef2", GLOSS), pearl: ink("#dfe3ee", GLOSS), cyan: ink("#19e3ff"), pink: ink("#ff2fd6"), lime: ink("#b6ff2e"),
  eye: ink("#f3f1ff", FLAT), iris: ink("#1fb4f0", FLAT), deep: ink("#0b4aa8", FLAT), pupil: ink("#06122b", FLAT), lash: ink("#2a2136", FLAT), lip: ink("#cf5f70", FLAT), brow: ink("#a297c6", FLAT), shine: ink("#ffffff", FLAT, 1.5),
};
const M: Mat = [1, 0], GLOW: Mat = [1, 0, NEON];

/**
 * How she is lit: as drawn by hand rather than photographed. Light and shade meet in a soft line,
 * shade keeps its colour, a band of light lies across the hair and the sky outlines her from behind.
 * `dome` is the city's sky.
 */
export const FIGURE = (dome: string) => /* glsl */ `
${LIT} ${PACK} ${dome}
void main() {
  float kind = floor(vM.z + 0.5), cls = floor(vC.w + 0.5);
  vec3 view = vP - cameraPosition, V = -normalize(view), N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 alb = vC.rgb, skyUp = vec3(uSky[0][1], uSky[1][1], uSky[2][1]);
  float nl = dot(N, uSun), nv = max(0.0, dot(N, V)), lit = smoothstep(-0.1, 0.18, nl) * sunlight(N, 0.0009);
  vec3 around = dome(normalize(N + skyUp * 0.6), 8.0) * (0.74 + 0.26 * dot(N, skyUp));
  vec3 lamps = vec3(0.0);
  for (int i = 0; i < ${LIGHTS}; i++) {
    if (uLPos[i].w <= 0.0) continue;
    vec3 L = uLPos[i].xyz - vP; float d = length(L); L /= d;
    float f = clamp(1.0 - d / uLPos[i].w, 0.0, 1.0), att = f * f / (1.0 + d * d * 0.018);
    if (uLDir[i].w > 0.5) att *= smoothstep(0.86, 0.985, dot(-L, uLDir[i].xyz)) * 2.6;
    lamps += uLCol[i] * vec3(1.0, 0.93, 0.8) * att * smoothstep(-0.15, 0.35, dot(N, L)) * 1.2 * (0.35 + 0.65 * uNight);
  }
  vec3 shade = cls == 1.0 ? vec3(1.0, 0.8, 0.78) : cls == 2.0 ? vec3(0.84, 0.83, 1.0) : vec3(0.9, 0.92, 1.0);
  vec3 col = alb * (around * mix(shade, vec3(1.0), lit) * 1.05 + uSunCol * lit * (0.5 + 0.5 * max(nl, 0.0)) / 3.14159 + lamps);
  if (cls == 4.0) col = alb * (dot(around, vec3(0.34)) + dot(uSunCol, vec3(0.34)) * 0.2 * (0.35 + 0.65 * lit) + lamps);
  else {
    vec3 H = normalize(uSun + V);
    if (cls == 3.0) col += uSunCol * lit * pow(max(0.0, dot(N, H)), 48.0) * 0.25 + dome(reflect(-V, N), 5.0) * (0.03 + 0.22 * pow(1.0 - nv, 4.0));
    if (cls == 2.0) { // the band of light across hair, broken into strands
      float th = dot(normalize(uUp + N * 0.25), normalize(V + skyUp)), strand = 0.62 + 0.38 * sin(atan(vL.x, vL.z) * 44.0);
      col += (around * 0.9 + uSunCol * lit * 0.1) * exp(-th * th * 36.0) * strand * 0.5;
    }
    float rim = pow(1.0 - nv, 3.0) * (0.35 + 0.65 * smoothstep(-0.3, 0.6, dot(N, skyUp)));
    col += (around * 0.8 + uSunCol * lit * 0.07 + lamps * 0.6) * rim * (cls == 0.0 ? 0.5 : 0.9);
  }
  if (kind == 7.0) col = col * (1.0 - 0.7 * min(1.0, vFx.y)) + vC.rgb * (2.0 + 2.0 * uNight) * vFx.y;
  col += vec3(0.75, 0.85, 1.0) * wavefront() * 0.3;
  gl_FragColor = vec4(pack(col), 1.0);
}`;

type Ring = { y: number; rx: number; rz: number; z?: number; x?: number };
const R = (y: number, rx: number, rz = rx, z = 0, x = 0): Ring => ({ y, rx, rz, z, x });
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const T4 = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

/** Ovals stacked from the top down and skinned; `open` leaves a hole where it says so, by the angle round and the height. */
function skin(g: Geo, rings: Ring[], sides: number, m: Mat, open?: (a: number, y: number) => boolean) {
  const at = (r: Ring, i: number): P3 => { const a = (i / sides) * 6.2832; return [Math.cos(a) * r.rx + (r.x ?? 0), r.y, Math.sin(a) * r.rz + (r.z ?? 0)]; };
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < sides; i++) {
    if (open?.(((i + 0.5) / sides) * 6.2832, (rings[r].y + rings[r + 1].y) / 2)) continue;
    g.quad(at(rings[r], i), at(rings[r], i + 1), at(rings[r + 1], i + 1), at(rings[r + 1], i), m);
  }
  return g;
}
/** How wide such a stack is at a height, and where its front (or back) is beside the middle. */
function at(rings: Ring[], y: number) {
  let i = 0;
  while (i + 2 < rings.length && (y - rings[i + 1].y) * (rings[i].y - rings[i + 1].y) < 0) i++;
  const a = rings[i], b = rings[i + 1], t = Math.min(1, Math.max(0, (y - a.y) / (b.y - a.y)));
  return R(y, mix(a.rx, b.rx, t), mix(a.rz, b.rz, t), mix(a.z ?? 0, b.z ?? 0, t), mix(a.x ?? 0, b.x ?? 0, t));
}
type Surface = (x: number, y: number, back?: boolean) => number;
const surface = (rings: Ring[]): Surface => (x, y, back = false) => { const r = at(rings, y); return r.z! + (back ? 1 : -1) * r.rz * Math.sqrt(Math.max(0, 1 - ((x - r.x!) / r.rx) ** 2)); };

type P2 = [number, number];
const arc = (cx: number, cy: number, rx: number, ry: number, from = 0, to = 6.2832, n = 14): P2[] => Array.from({ length: n }, (_, i) => { const a = from + ((to - from) * i) / (to - from > 6.28 ? n : n - 1); return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
/** A flat shape painted on a surface, a little above it. */
function patch(g: Geo, f: Surface, pts: P2[], m: Mat, lift = 0.003, back = false) {
  const on = ([x, y]: P2): P3 => [x, y, f(x, y, back) + (back ? lift : -lift)], n = pts.length;
  const c: P2 = [pts.reduce((a, p) => a + p[0], 0) / n, pts.reduce((a, p) => a + p[1], 0) / n];
  pts.forEach((p, i) => { const q = pts[(i + 1) % n]; if (back) g.tri(on(c), on(p), on(q), m); else g.tri(on(c), on(q), on(p), m); });
}
/** A line drawn on a surface. */
function stroke(g: Geo, f: Surface, pts: P2[], w: number | ((t: number) => number), m: Mat, lift = 0.004, back = false, closed = false) {
  const n = pts.length, edge: [P3, P3][] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, h = (typeof w === "number" ? w : w(i / (n - 1))) / 2;
    const nx = (-(b[1] - a[1]) / l) * h, ny = ((b[0] - a[0]) / l) * h, on = (x: number, y: number): P3 => [x, y, f(x, y, back) + (back ? lift : -lift)];
    edge.push([on(pts[i][0] + nx, pts[i][1] + ny), on(pts[i][0] - nx, pts[i][1] - ny)]);
  }
  for (let i = 0; i + 1 < n + (closed ? 1 : 0); i++) {
    const [l0, r0] = edge[i], [l1, r1] = edge[(i + 1) % n];
    if (back) g.quad(r0, r1, l1, l0, m); else g.quad(l0, l1, r1, r0, m);
  }
}
/** A band of light down the outer side of a limb. */
function stripe(g: Geo, rings: Ring[], side: number, from: number, to: number, w = 0.008) {
  for (let i = 0; i < 6; i++) {
    const y0 = mix(from, to, i / 6), y1 = mix(from, to, (i + 1) / 6), a = at(rings, y0), b = at(rings, y1), x0 = side * (a.rx + 0.002), x1 = side * (b.rx + 0.002);
    g.quad([x0, y0, a.z! + side * w], [x0, y0, a.z! - side * w], [x1, y1, b.z! - side * w], [x1, y1, b.z! + side * w], GLOW);
  }
}

// She faces -z; +z is her back.
function torso() {
  const g = new Geo();
  g.with(C.black); skin(g, [R(0.13, 0.122, 0.092), R(0.06, 0.108, 0.082), R(-0.03, 0.112, 0.086)], 20, M);
  // a short jacket: dark over the shoulders, a line of light where the dark ends
  const coat = [R(0.37, 0.055, 0.055), R(0.352, 0.092, 0.078), R(0.322, 0.15, 0.094), R(0.275, 0.166, 0.11), R(0.2, 0.158, 0.118, -0.006), R(0.1, 0.14, 0.108), R(0.082, 0.127, 0.099)];
  g.with(C.navy); skin(g, coat.slice(0, 4), 22, M);
  g.with(C.coat); skin(g, coat.slice(3), 22, M);
  g.with(C.navy); skin(g, [R(0.098, 0.131, 0.103), R(0.072, 0.126, 0.098), R(0.066, 0.112, 0.086)], 22, M);
  g.with(C.cyan); skin(g, [R(0.282, 0.168, 0.112), R(0.271, 0.168, 0.114, -0.001)], 22, GLOW);
  g.with(C.coat); skin(g, [R(0.392, 0.062, 0.06, 0.01), R(0.374, 0.075, 0.07, 0.008), R(0.345, 0.082, 0.076, 0.004)], 18, M);
  g.with(C.navy); skin(g, [R(0.392, 0.062, 0.06, 0.01), R(0.386, 0.05, 0.048, 0.008), R(0.36, 0.046, 0.046)], 18, M);
  // the hood lies folded on her back
  g.with(C.coat).ball([0, 0.308, 0.098], 1, M, 2, [0.1, 0.05, 0.034]).ball([0, 0.264, 0.108], 1, M, 2, [0.058, 0.05, 0.022]);
  // on the back, the flower from the end of the way
  const body = surface(coat);
  g.with(C.pink); stroke(g, body, arc(0, 0.185, 0.064, 0.064, 0, 6.2832, 24), 0.007, GLOW, 0.004, true, true);
  for (let i = 0; i < 7; i++) { const a = (i / 6) * 6.2832, d = i < 6 ? 0.0427 : 0; stroke(g, body, arc(Math.cos(a) * d, 0.185 + Math.sin(a) * d, 0.0213, 0.0213, 0, 6.2832, 14), 0.005, GLOW, 0.004, true, true); }
  g.with(C.cyan); stroke(g, body, [[0, 0.09], [0, 0.17], [0, 0.25], [0, 0.345]], 0.007, GLOW, 0.003);
  return g.smooth(0.3).build();
}

function pelvis() {
  const g = new Geo();
  g.with(C.navy); skin(g, [R(0.115, 0.112, 0.086), R(0.06, 0.132, 0.1), R(-0.03, 0.157, 0.116), R(-0.1, 0.15, 0.112), R(-0.135, 0.07, 0.07), R(-0.14, 0.005)], 20, M);
  g.with(C.graphite); skin(g, [R(0.12, 0.116, 0.09), R(0.096, 0.125, 0.097)], 20, M);
  g.with(C.lime).box(-0.02, 0.02, 0.097, 0.119, -0.101, -0.088, GLOW);
  return g.smooth(0.3).build();
}

function thigh(s: number) {
  const g = new Geo(), leg = [R(0.04, 0.07), R(0, 0.088, 0.092), R(-0.2, 0.073, 0.078), R(-0.37, 0.057, 0.06), R(-0.42, 0.052, 0.054)];
  g.with(C.black); skin(g, leg, 14, M);
  g.with(C.navy); skin(g, [R(0.05, 0.085, 0.09), R(0, 0.099, 0.103), R(-0.1, 0.097, 0.1), R(-0.116, 0.084, 0.088)], 14, M); // the leg of her shorts
  g.with(C.cyan); stripe(g, leg, s, -0.118, -0.42);
  if (s > 0) { g.with(C.graphite); skin(g, [R(-0.2, 0.078, 0.083), R(-0.224, 0.075, 0.08)], 14, M); }
  return g.smooth(0.3).build();
}

function shin(s: number) {
  const g = new Geo(), leg = [R(0.03, 0.05, 0.052), R(-0.02, 0.056, 0.058), R(-0.13, 0.057, 0.064, 0.008), R(-0.28, 0.042, 0.044, 0.004), R(-0.4, 0.036, 0.038)];
  g.with(C.black); skin(g, leg, 14, M);
  g.with(C.cyan); stripe(g, leg, s, 0.03, -0.232);
  g.with(C.white); skin(g, [R(-0.232, 0.045, 0.048, 0.004), R(-0.258, 0.055, 0.057, 0.004), R(-0.29, 0.05, 0.052, 0.003), R(-0.32, 0.056, 0.058, 0.002), R(-0.352, 0.05, 0.052), R(-0.39, 0.053, 0.055)], 14, M);
  g.with(C.graphite).ball([0, -0.02, -0.048], 1, M, 1, [0.04, 0.052, 0.022]);
  g.with(C.pink).ball([0, -0.02, -0.066], 1, GLOW, 1, [0.013, 0.013, 0.006]);
  return g.smooth(0.3).build();
}

/** A thick-soled trainer; the ankle is at the origin and the ground 7 cm below. */
function foot() {
  const g = new Geo(), prof: [number, number, number][] = [[0.085, 0.04, 0.035], [0.06, 0.05, 0.045], [-0.02, 0.054, 0.03], [-0.1, 0.056, -0.012], [-0.17, 0.05, -0.03], [-0.205, 0.03, -0.04]];
  g.with(C.white).loft(prof.map(([z, w, top]) => ({ z, pts: round(-w, w, -0.05, top, Math.min(w, (top + 0.05) / 2) * 0.8, 3) })), M);
  g.with(C.navy).loft(prof.slice(3).map(([z, w, top]) => ({ z: z - 0.004, pts: round(-w - 0.003, w + 0.003, -0.05, top + 0.003, Math.min(w, (top + 0.053) / 2) * 0.8, 3) })), M);
  g.with(C.pink).loft(prof.map(([z, w]) => ({ z: z * 1.03 + 0.002, pts: round(-w - 0.004, w + 0.004, -0.056, -0.046, 0.004, 3) })), GLOW);
  g.with(C.sole).loft(prof.map(([z, w]) => ({ z: z * 1.05 + 0.003, pts: round(-w - 0.007, w + 0.007, -0.07, -0.054, 0.006, 3) })), M);
  g.with(C.white); skin(g, [R(0.06, 0.046, 0.05, 0.012), R(0, 0.051, 0.055, 0.014)], 12, M);
  return g.smooth(0.3).build();
}

function upperArm() {
  const g = new Geo();
  g.with(C.navy); skin(g, [R(0.04, 0.032), R(0, 0.054, 0.058), R(-0.04, 0.056, 0.059)], 12, M);
  g.with(C.coat); skin(g, [R(-0.04, 0.056, 0.059), R(-0.11, 0.056, 0.059), R(-0.22, 0.049, 0.051), R(-0.265, 0.044, 0.046)], 12, M);
  g.with(C.cyan); skin(g, [R(-0.035, 0.0575, 0.0605), R(-0.046, 0.0575, 0.0605)], 12, GLOW);
  return g.smooth(0.3).build();
}

function foreArm(s: number) {
  const g = new Geo();
  g.with(C.coat); skin(g, [R(0.03, 0.043, 0.045), R(-0.07, 0.05, 0.052), R(-0.15, 0.044, 0.046), R(-0.176, 0.035)], 12, M);
  g.with(C.navy); skin(g, [R(-0.168, 0.038), R(-0.2, 0.034), R(-0.208, 0.024)], 12, M);
  g.with(C.graphite).ball([0, -0.237, 0], 1, M, 1, [0.02, 0.038, 0.03]);
  g.with(C.skin).ball([0, -0.275, -0.005], 1, M, 1, [0.018, 0.024, 0.024]).ball([-s * 0.01, -0.243, -0.027], 1, M, 1, [0.01, 0.02, 0.011]);
  return g.smooth(0.3).build();
}

function head() {
  const g = new Geo();
  g.with(C.skin); skin(g, [R(0.03, 0.033), R(-0.085, 0.036)], 12, M);
  const skull = [R(0.247, 0.015, 0.015, 0.005), R(0.236, 0.055, 0.06, 0.005), R(0.21, 0.083, 0.09, 0.006), R(0.17, 0.096, 0.104, 0.008), R(0.125, 0.099, 0.106, 0.008), R(0.085, 0.095, 0.1, 0.006), R(0.05, 0.083, 0.09), R(0.025, 0.062, 0.075, -0.008), R(0.005, 0.036, 0.05, -0.02), R(-0.006, 0.01, 0.018, -0.026)];
  skin(g, skull, 24, M);
  const face = surface(skull);
  g.ball([0, 0.078, face(0, 0.078) - 0.001], 1, M, 1, [0.006, 0.008, 0.007]);
  g.with(C.lip); stroke(g, face, [[-0.013, 0.047], [-0.006, 0.043], [0.006, 0.043], [0.013, 0.047]], 0.0042, M, 0.002);
  for (const s of [-1, 1]) {
    const x = s * 0.043, y = 0.112;
    g.with(C.blush); patch(g, face, arc(s * 0.062, 0.073, 0.017, 0.008), M, 0.0012);
    g.with(C.eye); patch(g, face, arc(x, y, 0.0235, 0.0265), M, 0.002);
    g.with(C.iris); patch(g, face, arc(x - s * 0.002, y - 0.002, 0.0172, 0.0222), M, 0.003);
    g.with(C.deep); patch(g, face, arc(x - s * 0.002, y - 0.002, 0.0172, 0.0222, 0.25, Math.PI - 0.25, 9), M, 0.0036);
    g.with(C.pupil); patch(g, face, arc(x - s * 0.002, y - 0.002, 0.007, 0.011, 0, 6.2832, 10), M, 0.0042);
    g.with(C.shine); patch(g, face, arc(x + 0.0075, y + 0.01, 0.0058, 0.0062, 0, 6.2832, 9), M, 0.005); patch(g, face, arc(x - 0.008, y - 0.013, 0.003, 0.003, 0, 6.2832, 7), M, 0.005);
    // the lash: thick over the eye, with a flick at the outer end
    const lash = arc(x, y - 0.004, 0.0262, 0.03, s > 0 ? 0.12 : Math.PI - 0.12, s > 0 ? Math.PI - 0.3 : 0.3, 10);
    lash.unshift([x + s * 0.033, y + 0.006]);
    g.with(C.lash); stroke(g, face, lash, (t) => 0.0035 + 0.0055 * Math.sin(Math.min(1, t * 1.25) * Math.PI), M, 0.0055);
    stroke(g, face, arc(x, y + 0.004, 0.024, 0.03, s > 0 ? -0.35 : Math.PI + 0.35, s > 0 ? -1.1 : Math.PI + 1.1, 5), 0.0024, M, 0.0045);
    g.with(C.brow); stroke(g, face, [[x - s * 0.022, 0.151], [x - s * 0.006, 0.157], [x + s * 0.012, 0.157], [x + s * 0.026, 0.151]], (t) => 0.0048 - 0.002 * t, M, 0.003);
  }

  // hair: a cap open over the face, a fringe, a lock before each ear, and all the rest gathered at the back
  const cap = [R(0.264, 0.02, 0.02, 0.012), R(0.252, 0.066, 0.07, 0.012), R(0.217, 0.099, 0.105, 0.014), R(0.17, 0.111, 0.119, 0.018), R(0.12, 0.114, 0.121, 0.024), R(0.07, 0.108, 0.113, 0.032), R(0.03, 0.09, 0.09, 0.045), R(-0.005, 0.05, 0.05, 0.056), R(-0.012, 0.008, 0.008, 0.058)];
  g.with(C.hair); skin(g, cap, 26, M, (a, y) => y < 0.168 && Math.abs(a - 4.712) < 1.05);
  for (let i = 0; i < 9; i++) {
    const t = (i - 4) / 4, x0 = t * 0.088, len = 0.068 + 0.05 * t * t + (i % 2) * 0.014, lean = (i % 2 ? 0.01 : -0.006) + t * 0.012;
    skin(g, [0, 0.3, 0.65, 1].map((k) => {
      const y = 0.222 - k * len, x = x0 + lean * k * k;
      return R(y, 0.02 * (1 - k * 0.88) + 0.002, 0.0095 * (1 - k * 0.7) + 0.002, face(x, y) - 0.012 + k * 0.003, x);
    }), 8, M);
  }
  for (const s of [-1, 1]) skin(g, [R(0.17, 0.014, 0.03, -0.03, s * 0.1), R(0.09, 0.017, 0.03, -0.048, s * 0.101), R(0.02, 0.013, 0.02, -0.052, s * 0.095), R(-0.035, 0.002, 0.003, -0.05, s * 0.088)], 8, M);
  g.ball([0, 0.178, 0.122], 1, M, 2, [0.036, 0.036, 0.034]);
  // strands drawn back over the head to where the plait starts
  for (let k = 0; k < 9; k++) {
    const from = 1.5708 + (k - 4) * 0.42, top = 0.115 + 0.135 * Math.cos((k - 4) * 0.38), way = (t: number): P3 => {
      const q = at(cap, mix(top, 0.18, t)), a = mix(from, 1.5708, t), lift = 1 - 0.035 * Math.sin(t * Math.PI);
      return [Math.cos(a) * q.rx * lift, q.y, q.z! + Math.sin(a) * q.rz * lift];
    };
    for (let i = 0; i < 5; i++) pipe(g, way(i / 5), way((i + 1) / 5), 0.0135 - 0.004 * (i / 5), M, 6);
  }
  skin(g, [R(0.262, 0.009), R(0.29, 0.0075, 0.0075, -0.012, 0.012), R(0.314, 0.005, 0.005, -0.034, 0.03), R(0.324, 0.0015, 0.0015, -0.056, 0.05)], 6, M);
  g.with(C.pink).put(T4(0, 0.176, 0.146).multiply(new THREE.Matrix4().makeRotationX(-1.0)), (q) => skin(q, [R(0.014, 0.02), R(0.006, 0.03), R(-0.006, 0.03), R(-0.014, 0.02)], 12, GLOW));

  // headphones with ears
  const band = 0.129, on = (a: number): P3 => [Math.cos(a) * band, 0.106 + Math.sin(a) * band, 0.012];
  g.with(C.graphite);
  for (let i = 0; i < 12; i++) pipe(g, on(0.2 + (i / 12) * 2.74), on(0.2 + ((i + 1) / 12) * 2.74), 0.0115, M, 8);
  for (const s of [-1, 1]) {
    const cup = T4(s * 0.114, 0.104, 0.012).multiply(new THREE.Matrix4().makeRotationZ((-s * Math.PI) / 2));
    g.with(C.graphite).put(cup, (q) => skin(q, [R(0.031, 0.002), R(0.03, 0.03), R(0.024, 0.047), R(0.01, 0.053), R(-0.016, 0.05), R(-0.024, 0.04)], 18, M));
    g.with(C.cyan).put(cup, (q) => skin(q, [R(0.0285, 0.036), R(0.025, 0.046)], 18, GLOW));
    const a = s > 0 ? 0.98 : Math.PI - 0.98, ear = T4(...on(a)).multiply(new THREE.Matrix4().makeRotationZ(a - Math.PI / 2));
    g.with(C.graphite).put(ear, (q) => skin(q, [R(0.074, 0.003, 0.002), R(0, 0.04, 0.016)], 10, M));
    g.with(C.pink).put(ear, (q) => skin(q, [R(0.054, 0.002, 0.002), R(0.006, 0.026, 0.0195)], 8, GLOW));
  }
  return g.smooth(0.3).build();
}

/** One turn of the plait: two strands crossing. Every second one crosses the other way. */
function link(colour: number[], r: number, len: number, flip: boolean) {
  const g = new Geo().with(colour), k = flip ? -1 : 1;
  for (const s of [-1, 1]) g.put(new THREE.Matrix4().makeRotationZ(s * k * 0.55).setPosition(s * r * 0.45, s * k * len * 0.12, 0), (q) => q.ball([0, 0, 0], 1, GLOW, 2, [r * 0.72, len * 0.8, r * 0.68]));
  return g.smooth(-1).build();
}
function tuft(colour: number[]) {
  const g = new Geo().with(colour);
  skin(g, [R(0.01, 0.01), R(-0.025, 0.021), R(-0.07, 0.016), R(-0.125, 0.002)], 10, GLOW);
  g.with(C.cyan); skin(g, [R(0.022, 0.014), R(0.012, 0.02), R(0.002, 0.014)], 10, GLOW);
  return g.smooth(0.2).build();
}

/** The board: its top is at the origin, its nose towards -z. */
function board() {
  const g = new Geo(), prof: [number, number, number][] = [[0.56, 0.05, 0.05], [0.5, 0.11, 0.028], [0.4, 0.15, 0.01], [0.2, 0.172, 0], [-0.15, 0.178, 0], [-0.42, 0.15, 0.01], [-0.56, 0.095, 0.034], [-0.64, 0.03, 0.06]];
  g.with(C.pearl).loft(prof.map(([z, w, y]) => ({ z, pts: round(-w, w, y - 0.034, y, 0.014, 3) })), M);
  g.with(C.graphite).loft(prof.slice(1, 7).map(([z, w, y]) => ({ z, pts: round(-w + 0.024, w - 0.024, y - 0.004, y + 0.004, 0.003, 3) })), M);
  g.with(C.cyan).loft(prof.map(([z, w, y]) => ({ z: z * 1.004, pts: round(-w - 0.004, w + 0.004, y - 0.023, y - 0.012, 0.004, 3) })), GLOW);
  for (const x of [-0.1, 0.1]) g.box(x - 0.024, x + 0.024, -0.045, -0.034, -0.36, 0.36, GLOW);
  g.with(C.graphite).box(-0.06, 0.06, -0.078, -0.034, 0.14, 0.46, M);
  for (const s of [-1, 1]) g.quad([s * 0.13, -0.03, 0.3], [s * 0.2, -0.1, 0.5], [s * 0.19, -0.1, 0.56], [s * 0.12, -0.03, 0.47], M);
  g.with(C.pink).box(-0.046, 0.046, -0.07, -0.042, 0.46, 0.468, GLOW).box(-0.007, 0.007, 0.004, 0.008, -0.4, 0.36, GLOW);
  return g.smooth(0.3).build();
}

const LINKS = 20, LINK = 0.047, HIP = 0.88, THIGH = 0.41, SHIN = 0.4, SOLE = 0.07;
/** What the stage tells her every frame. */
export interface Frame {
  dt: number; time: number; pose: Pose;
  /** Her moves are made at once: she is in the new pose within a frame or two, whatever she was doing. */
  quick?: boolean;
  /** Where she is in her stride, counted in strides: two steps, one to a half beat of the music. */
  step: number;
  /** Whether she has the board, and whether the run is over. */
  board: boolean; dead: boolean;
  /** Which way is up for her, in the world. */
  up: THREE.Vector3;
  /** How brightly each part of the music glows in her plait, and how hard the beat has just hit. */
  glow: number[]; kick: number;
}
interface Limb { upper: THREE.Group; lower: THREE.Group; end: THREE.Group }

/**
 * One stride of a run, seen from the side, at eight moments from one footfall to the next of the same
 * foot: how far ahead of the hip the ankle is, how high off the ground, and how the foot is tipped
 * (toes up above zero). The foot is on the ground for the first three.
 */
const STRIDE: [number, number, number][] = [
  [0.21, 0, 0.1], [0, 0, 0], [-0.21, 0.015, -0.15], [-0.4, 0.14, -0.8], [-0.36, 0.4, -1.2], [-0.04, 0.43, -0.75], [0.3, 0.27, -0.25], [0.4, 0.1, 0.15],
];
function stride(u: number, k: 0 | 1 | 2) {
  const x = (u - Math.floor(u)) * 8, i = Math.floor(x), t = x - i, at = (j: number) => STRIDE[(i + j + 8) % 8][k];
  const a = at(-1), b = at(0), c = at(1), d = at(2);
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}
/** How high her hips are through the stride: lowest over the standing foot, highest in the air between steps. */
const rise = (u: number) => 0.832 + 0.03 * Math.cos(4 * Math.PI * (u - 0.44));
/** The turn of the thigh and of the knee that put the ankle `ahead` of the hip and `below` it. */
function legTo(ahead: number, below: number): [number, number] {
  const d = Math.min(Math.hypot(ahead, below), THIGH + SHIN - 0.004);
  const knee = Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN))));
  return [Math.atan2(ahead, below) + Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d)))), knee - Math.PI];
}

/**
 * The runner: a girl in a short jacket and headphones, her hair in one long plait dyed in the colours of
 * the music. When she has run long and well enough a board comes under her feet.
 */
export class Hero {
  /** Stays where the world is: what hangs loose from her is worked out there. */
  readonly root = new THREE.Group();
  /** Herself; the stage puts her where she runs. */
  readonly figure = new THREE.Group();
  /** How far she is on the board, 0 to 1, and how high it floats. */
  ride = 0;
  hover = 0.2;
  private fx = new THREE.Vector3(0, 0.6, 1);
  private hips = new THREE.Group();
  private chest = new THREE.Group();
  private head = new THREE.Group();
  private knot = new THREE.Object3D();
  private deck = new THREE.Group();
  private board: THREE.Object3D;
  private arms: Limb[];
  private legs: Limb[];
  private links: { mesh: THREE.Object3D; fx: THREE.Vector3; part: number }[] = [];
  /**
   * All of her is one mesh, drawn at once: every part of her knows which it is, and the mesh is told
   * where each part is and how it glows. `where` holds three rows of each part's place, `glows` its
   * seed, glow and brightness.
   */
  readonly mesh: THREE.Mesh;
  readonly palette: { uPart: { value: Float32Array }; uPartFx: { value: Float32Array } };
  private parts: { at: THREE.Object3D; fx: THREE.Vector3 }[] = [];
  private pts = Array.from({ length: LINKS + 1 }, () => new THREE.Vector3());
  private was = Array.from({ length: LINKS + 1 }, () => new THREE.Vector3());
  private hung = false;
  private away = 9; // seconds since the board left her
  private blend: Record<Pose, number> = { run: 1, air: 0, tuck: 0, slide: 0, turn: 0, fall: 0 };

  constructor(material: (parts: number, palette: Hero["palette"]) => THREE.Material) {
    const made: THREE.BufferGeometry[] = [];
    // a piece is a shape that goes wherever the thing it is put in goes: `mesh` gives that thing back, to be put there
    const piece = (g: THREE.BufferGeometry, at: THREE.Object3D, fx = this.fx) => {
      g = g.clone(); // both feet are one shape
      g.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count).fill(this.parts.length), 1));
      made.push(g); this.parts.push({ at, fx });
    };
    const mesh = (g: THREE.BufferGeometry) => { const at = new THREE.Object3D(); piece(g, at); return at; };
    this.root.add(this.figure);
    this.figure.add(this.hips, this.deck);
    this.hips.add(mesh(pelvis()), this.chest);
    this.chest.position.y = 0.11;
    this.chest.add(mesh(torso()), this.head);
    this.head.position.y = 0.405;
    this.head.add(mesh(head()), this.knot);
    this.knot.position.set(0, 0.168, 0.156);
    this.deck.add(this.board = mesh(board()));
    const limb = (parent: THREE.Object3D, x: number, y: number, len: number, a: THREE.BufferGeometry, b: THREE.BufferGeometry, c?: THREE.BufferGeometry, at = 0): Limb => {
      const upper = new THREE.Group(), lower = new THREE.Group(), end = new THREE.Group();
      upper.position.set(x, y, 0); lower.position.y = -len; end.position.y = -at;
      upper.add(mesh(a), lower); lower.add(mesh(b), end);
      if (c) end.add(mesh(c));
      parent.add(upper);
      return { upper, lower, end };
    };
    const shoe = foot();
    this.legs = [-1, 1].map((s) => limb(this.hips, s * 0.085, -0.03, THIGH, thigh(s), shin(s), shoe, SHIN));
    this.arms = [-1, 1].map((s) => limb(this.chest, s * 0.172, 0.29, 0.25, upperArm(), foreArm(s)));
    // the plait: two turns of her own colour, then three for each part of the music
    for (let i = 0; i < LINKS; i++) {
      const part = Math.floor((i - 2) / 3), c = part < 0 ? C.hair : [...TONES[part].toArray(), HAIR], fx = new THREE.Vector3(0, 0, 1), r = 0.034 - 0.015 * (i / LINKS);
      const m = new THREE.Object3D();
      piece(link(c, r, LINK, i % 2 > 0), m, fx);
      if (i === LINKS - 1) piece(tuft(c), m, fx);
      this.links.push({ mesh: m, fx, part });
      this.root.add(m);
    }
    const n = this.parts.length, all = mergeGeometries(made);
    if (!all) throw new Error("her parts do not go together");
    this.palette = { uPart: { value: new Float32Array(n * 12) }, uPartFx: { value: new Float32Array(n * 3) } };
    this.mesh = new THREE.Mesh(all, material(n, this.palette));
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);
  }

  /** Tells the mesh where every part of her is now. A part that is put away is nowhere: it has no size. */
  private place() {
    const where = this.palette.uPart.value, glows = this.palette.uPartFx.value;
    this.parts.forEach(({ at, fx }, i) => {
      const e = at.matrixWorld.elements, k = at === this.board && !this.deck.visible ? 0 : 1;
      for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) where[i * 12 + row * 4 + col] = e[col * 4 + row] * (col < 3 ? k : 1);
      glows[i * 3] = fx.x; glows[i * 3 + 1] = fx.y; glows[i * 3 + 2] = fx.z;
    });
  }

  /** She is somewhere else all at once: what hangs from her comes with her as it hung, and is not whipped after her. */
  carry(by: THREE.Vector3) { for (const p of this.pts) p.add(by); for (const p of this.was) p.add(by); }

  update(o: Frame) {
    const { dt, time } = o, B = this.blend, sin = Math.sin, cos = Math.cos;
    for (const p of Object.keys(B) as Pose[]) B[p] += ((p === o.pose ? 1 : 0) - B[p]) * Math.min(1, dt * (o.quick ? 55 : 16));
    if (this.ride > 0.5 && !o.board) this.away = 0;
    this.away += dt;
    this.ride += ((o.board ? 1 : 0) - this.ride) * Math.min(1, dt * (o.board ? 5 : 10));
    const r = this.ride, run = B.run * (1 - r), surf = B.run * r, air = B.air * (1 - r), tuck = B.tuck * (1 - r), hop = (B.air + B.tuck) * r, slide = B.slide * (1 - r), duck = B.slide * r, turn = B.turn, fall = B.fall, on = surf + hop + duck;
    const u = o.step, swing = cos(2 * Math.PI * (u - 0.86)), sway = sin(time * 2.3), high = rise(u); // `swing`: one when the left leg is furthest ahead

    this.hover = 0.2 + 0.03 * sin(time * 3.1);

    // running, her hips turn with the leg that leads and her shoulders against them; her head stays on the way ahead
    const lean = 0.13;
    this.hips.rotation.set(-lean * run + slide * 1.15 - turn * 0.5 + fall * 0.4 - 0.12 * tuck - 0.05 * surf - 0.15 * hop - 0.25 * duck, -run * 0.15 * swing + on * (1.3 + 0.05 * sway), run * 0.045 * sin(2 * Math.PI * (u - 0.1)));
    this.chest.rotation.set(-0.17 * run + slide * 0.12 - turn * 0.5 - air * 0.05 - tuck * 0.3 - surf * 0.2 - hop * 0.4 - duck * 0.8, run * 0.36 * swing - on * 0.42, on * 0.06 * sway - run * 0.03 * sin(2 * Math.PI * (u - 0.1)));
    this.head.rotation.set(0.24 * run - slide * 0.9 + turn * 0.3 + tuck * 0.3 + surf * 0.12 + hop * 0.2 + duck * 0.5, -run * 0.2 * swing - on * 0.8, 0);
    let reach = 0; // how far below her hips her feet are
    [-1, 1].forEach((side, i) => {
      const leg = this.legs[i], arm = this.arms[i], flail = sin(time * 13 + i * 2.4), ui = u + i * 0.5, back = i ? -swing : swing; // `back`: one when this side's arm is furthest behind her
      // the foot goes where a runner's goes, and the leg bends to reach it; her lean is taken out, the leg hangs from tilted hips
      const [thigh, bend] = legTo(stride(ui, 0), high - 0.03 - SOLE - stride(ui, 1));
      const hip = run * (thigh + lean) + air * (i ? 1.25 : -0.35) + tuck * (i ? 1.6 : 1.35) + slide * (i ? 0.55 : 0.15) + turn * (i ? 1.9 : 1.5) + fall * flail * 0.9 + surf * 0.55 + hop * 1.15 + duck * 1.5;
      const knee = run * bend - (air * (i ? 1.5 : 0.7) + tuck * (i ? 2.3 : 2.05) + slide * (i ? 1.1 : 0.1) + turn * 2 + fall * (0.8 + flail * 0.4) + surf * 1.05 + hop * 1.9 + duck * 2.35);
      const apart = side * (on * 0.34 + fall * 0.3 + air * 0.05 + tuck * 0.07);
      leg.upper.rotation.set(hip, 0, apart);
      leg.lower.rotation.x = knee;
      // on the board her soles lie flat on it; running, the foot rolls from heel to toe
      leg.end.rotation.set(mix(run * (stride(ui, 2) - thigh - bend) + air * 0.45 + tuck * 0.35 + fall * 0.5, -(hip + knee), r), 0, -apart * r);
      reach = Math.max(reach, (THIGH * cos(hip) + SHIN * cos(hip + knee)) * cos(apart) + SOLE);
      const front = i ? 1 : 0;
      arm.upper.rotation.x = run * (-0.95 * back - 0.12) + air * (i ? -1.1 : 0.7) + tuck * (i ? 0.45 : 0.25) - slide * (i ? 1.1 : 0.2) + turn * 1.1 + fall * (2.6 + flail) + surf * (front ? 0.3 : -0.25) + hop * (front ? 0.85 : -0.5) + duck * 0.5;
      arm.upper.rotation.z = side * ((0.1 + 0.1 * back) * run + 0.75 * air + 0.5 * tuck + 0.55 * slide + 0.35 * turn + 0.9 * fall + surf * (1.05 + 0.1 * sway * side) + hop * (front ? 0.5 : 1.3) + duck * 0.6);
      arm.lower.rotation.x = run * (1.6 - 0.45 * back) + air * 0.6 + tuck * 1.1 + slide * 0.4 + turn * 1.7 + fall * 0.3 + surf * 0.35 + hop * 0.5 + duck * 0.9;
    });
    // in a tuck her feet are where the run has them and her hips just over them: it is her legs that go up, not she
    const afoot = mix(HIP + run * (high - HIP) - slide * 0.6 + turn * 0.02, reach, tuck);
    this.hips.position.set(0, mix(afoot, this.hover + reach, r), slide * 0.1);

    // the board comes in from behind and slides under her; when it has saved her it shoots away
    const deck = this.deck, gone = this.away < 0.8 && !o.board;
    deck.visible = r > 0.02 || gone;
    if (gone) {
      const t = this.away;
      deck.position.set(sin(t * 9) * 0.4, this.hover + t * 7, -t * 46);
      deck.rotation.set(t * 7, 0, t * 11);
      deck.scale.setScalar(1);
    } else {
      deck.position.set(0, this.hips.position.y - reach - (1 - r) * 0.12, (1 - r) * (1 - r) * 3.2);
      deck.rotation.set(hop * 0.22 - duck * 0.05, 0.06 * sway * surf, 0.05 * sin(time * 1.7) * on);
      deck.scale.setScalar(Math.min(1, r * 2.5));
    }

    this.fx.y = 0.55 + 0.9 * o.kick;
    this.figure.updateMatrixWorld(true);
    this.plait(o);
  }

  /** The plait is a chain: each turn follows the one before it, the wind of the run takes it back, and its own weight down. */
  private plait(o: Frame) {
    const { pts, was } = this, n = pts.length, anchor = this.knot.getWorldPosition(V0);
    if (!this.hung || anchor.distanceToSquared(pts[0]) > 9) {
      for (let i = 0; i < n; i++) { pts[i].copy(anchor).addScaledVector(Z, i * LINK * 0.8).addScaledVector(o.up, -i * LINK * 0.6); was[i].copy(pts[i]); }
      this.hung = true;
    }
    const steps = Math.max(1, Math.min(4, Math.round(o.dt * 120))), h = o.dt / steps, wind = o.dead ? 0 : 27;
    const spine = this.chest.getWorldPosition(V1), skull = this.head.getWorldPosition(V2), back = V4.copy(spine).lerp(skull, 0.62);
    skull.addScaledVector(o.up, 0.12);
    for (let s = 0; s < steps; s++) {
      pts[0].lerp(anchor, (s + 1) / steps);
      for (let i = 1; i < n; i++) {
        const q = pts[i], k = i / n, t = o.time * 9 - i * 0.75;
        V3.copy(q).sub(was[i]).multiplyScalar(0.94); // hair is light: the air takes most of its speed
        was[i].copy(q);
        q.add(V3).addScaledVector(o.up, -21 * h * h).addScaledVector(Z, wind * h * h); // the wind of her run takes it back more than its weight takes it down
        // the air behind her is not still
        if (wind) q.addScaledVector(SIDE.crossVectors(o.up, Z), Math.sin(t) * 14 * k * h * h).addScaledVector(o.up, Math.cos(t * 0.8 + 1) * 12 * k * h * h);
      }
      // every turn pulls on both its neighbours alike: were each only dragged after the one before, the end would crack like a whip at her every step
      for (let pass = 0; pass < 8; pass++) for (let i = 1; i < n; i++) {
        const q = pts[i], d = V3.copy(q).sub(pts[i - 1]), len = d.length() || 1e-4;
        d.multiplyScalar((len - LINK) / len);
        if (i === 1) q.sub(d); else { pts[i - 1].addScaledVector(d, 0.5); q.addScaledVector(d, -0.5); }
        // it lies on her back and her head, not in them
        for (const [c, rad] of [[back, 0.15], [skull, 0.128]] as const) { const d = q.distanceTo(c); if (d < rad && d > 1e-4) q.sub(c).multiplyScalar(rad / d).add(c); }
      }
    }
    this.links.forEach((l, i) => {
      V3.copy(pts[i]).sub(pts[i + 1]).normalize();
      l.mesh.position.copy(pts[i]).add(pts[i + 1]).multiplyScalar(0.5);
      l.mesh.quaternion.setFromUnitVectors(Y, V3);
      l.mesh.scale.setScalar(this.figure.scale.x);
      l.fx.y = l.part < 0 ? 0 : o.glow[l.part];
      l.mesh.updateMatrixWorld();
    });
    this.place();
  }
}
const V0 = new THREE.Vector3(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), V4 = new THREE.Vector3(), SIDE = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
