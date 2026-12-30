import * as THREE from "three";
import { mulberry } from "../sim/frame";
import { ACCENT, CHASE, FACADE, far, Geo, GLASS, HOLE, LAMP, type Mat, type P3, round, STRIP, sunward } from "./geo";
import type { Kit } from "./pool";

/** Photographed surfaces, in the order they are packed (public/city). */
const CONCRETE = 0, PALE = 1, BALLAST = 2, RUST = 3, STEEL = 4, TAR = 5, CLOTH = 6, WORN = 7, BRICK = 8, SLATE = 9, UMBER = 10, OFFICE = 11;
/** Not a photograph: the track bed from afar, stone and sleepers worked out where it is drawn. The lit windows of the houses are packed from here on. */
const BED = 12;
const of = (layer: number, r = 1, g = r, b = r) => [r, g, b, layer];
/** Metres a picture covers, how metallic it is, kind. */
const M = { wall: [3, 0] as Mat, stones: [2, 0] as Mat, rust: [1.5, 0.2] as Mat, bright: [0.8, 1] as Mat, panel: [2.2, 0.85] as Mat, paint: [2.4, 0.25] as Mat, cloth: [0.35, 0] as Mat, front: [18, 0, FACADE] as Mat, office: [28, 0, FACADE] as Mat, glass: [3, 0, GLASS] as Mat };
const concrete = of(CONCRETE, 1.25), pale = of(PALE, 1.05), stones = of(BALLAST, 1, 0.97, 0.94), rust = of(RUST, 0.3, 0.38, 0.5), steel = of(STEEL, 0.95), head = of(STEEL, 1.15), dark = of(STEEL, 0.12), tar = of(TAR, 0.9), black = of(WORN, 0.06),
  yellow = of(WORN, 1.5, 0.95, 0.08), orange = of(WORN, 1.7, 0.42, 0.06), white = of(WORN, 1.5, 1.5, 1.5), signal = of(WORN, 1.3, 0.08, 0.05), glass = of(STEEL, 0.03, 0.035, 0.04), lampInk = of(PALE), green = of(WORN, 0.25, 0.42, 0.34);
const L = 6, LOW = -2.4;

/** `shows` says which way round the pipe is worth building, by the angle from its first side to the second. */
export function pipe(g: Geo, a: P3, b: P3, r: number, m: Mat, n = 8, shows?: (q: number) => boolean) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), v = d.clone().cross(u);
  const at = (p: P3, q: number): P3 => [p[0] + (u.x * Math.cos(q) + v.x * Math.sin(q)) * r, p[1] + (u.y * Math.cos(q) + v.y * Math.sin(q)) * r, p[2] + (u.z * Math.cos(q) + v.z * Math.sin(q)) * r];
  for (let i = 0; i < n; i++) { const p = (i / n) * 6.2832, q = ((i + 1) / n) * 6.2832; if (shows && !shows(p) && !shows(q)) continue; g.quad(at(a, p), at(a, q), at(b, q), at(b, p), m); }
}

function strip() {
  const g = new Geo(), r = mulberry(2);
  // a bed of broken stone between two kerbs
  const bed: [number, number][] = [[-2, 0], [-1.72, 0.02], [-1.42, 0.13], [1.42, 0.13], [1.72, 0.02], [2, 0]];
  // a little way off: no loose stones and no clips; from afar the sleepers too are only painted on the bed
  const near = far() === 0 && !sunward(), plainer = far() > 1;
  // What lies under another thing or against it is not built: nobody can see it. Rails go on into the next
  // stretch, so they have no ends; only close by does the end of a rail show, where a track begins.
  const ends = near ? "z" : "zZ";
  for (let i = 0; i + 1 < bed.length; i++) { const [a, y] = bed[i], [b, z] = bed[i + 1], kerb = i === 0 || i === 4; if (plainer && i === 2) continue; g.with(kerb ? pale : stones).quad([a, y, 0], [b, z, 0], [b, z, -L], [a, y, -L], kerb ? M.wall : M.stones); }
  if (plainer) g.with(of(BED, 1, 0.97, 0.94)).quad([-1.28, 0.2, 0], [1.28, 0.2, 0], [1.28, 0.2, -L], [-1.28, 0.2, -L], M.stones).with(stones).quad([-1.42, 0.13, 0], [-1.28, 0.2, 0], [-1.28, 0.2, -L], [-1.42, 0.13, -L], M.stones).quad([1.28, 0.2, 0], [1.42, 0.13, 0], [1.42, 0.13, -L], [1.28, 0.2, -L], M.stones);
  if (near) for (let i = 0; i < 46; i++) { const x = (r() - 0.5) * 3, z = -r() * L; if (Math.abs(Math.abs(x) - 0.85) > 0.13) { g.with(of(BALLAST, 0.8 + r() * 0.5)); const at: P3 = [x, 0.13, z], size = 0.045 + r() * 0.05; if (Math.abs(x) < 1.3) g.stone(at, size, M.stones, [1.2, 0.7, 1]); else g.ball(at, size, M.stones, 0, [1.2, 0.7, 1]); } } // past the edge of the bed a stone shows whole
  for (let i = 0; i < 9; i++) { // concrete sleepers, waisted in the middle
    const z = -0.333 - i * 0.6667;
    if (plainer || sunward()) break; // they lie a hand above the bed: the shadow they throw is thinner than a dot of the sun's map
    g.with(pale).loft([{ z: z + 0.13, pts: [[-1.28, 0.1], [1.28, 0.1], [1.26, 0.21], [0.55, 0.2], [0.3, 0.17], [-0.3, 0.17], [-0.55, 0.2], [-1.26, 0.21]] }, { z: z - 0.13, pts: [[-1.28, 0.1], [1.28, 0.1], [1.26, 0.21], [0.55, 0.2], [0.3, 0.17], [-0.3, 0.17], [-0.55, 0.2], [-1.26, 0.21]] }], M.wall, true, [0]);
    if (near) for (const x of [-0.85, 0.85]) for (const s of [-1, 1]) g.with(rust).box(x + s * 0.13 - 0.04, x + s * 0.13 + 0.04, 0.2, 0.245, z - 0.055, z + 0.055, M.rust, "y");
  }
  for (const x of [-0.85, 0.85]) {
    g.with(rust).box(x - 0.085, x + 0.085, 0.2, 0.222, -L, 0, M.rust, "y" + ends).box(x - 0.014, x + 0.014, 0.22, 0.33, -L, 0, M.rust, "yY" + ends).box(x - 0.038, x + 0.038, 0.32, 0.352, -L, 0, M.rust, "yY" + ends);
    // the bright head of a rail is seven centimetres wide: from afar that is less than a pixel, and a bright line thinner than a pixel breaks into sparks. It is drawn wider there
    const w = 0.034 * [1, 1.6, 2.8][Math.min(far(), 2)];
    g.with(head).quad([x - w, 0.36, 0], [x + w, 0.36, 0], [x + w, 0.36, -L], [x - w, 0.36, -L], M.bright).quad([x - w - 0.004, 0.352, 0], [x - w, 0.36, 0], [x - w, 0.36, -L], [x - w - 0.004, 0.352, -L], M.bright).quad([x + w, 0.36, 0], [x + w + 0.004, 0.352, 0], [x + w + 0.004, 0.352, -L], [x + w, 0.36, -L], M.bright);
  }
  g.with(concrete).quad([-2, -0.5, -L], [2, -0.5, -L], [2, -0.5, 0], [-2, -0.5, 0], M.wall);
  for (const x of [-1.5, 1.5]) g.box(x - 0.25, x + 0.25, LOW, -0.5, -L, 0, M.wall, "Y"); // girders: their ends show from below wherever a track stops
  g.box(-2, 2, -1.5, -0.5, -3.2, -2.8, M.wall, "Y");
  return g.build();
}

function joint(v: 0 | 1 | 2) {
  const g = new Geo(), r = mulberry(40 + v);
  if (v === 0) for (let i = 0; i < 6; i++) g.with(of(PALE, 0.85 + r() * 0.2)).box(-0.3, 0.3, 0, 0.1 + r() * 0.012, -i - 0.985, -i - 0.015, M.wall, "y"); // lids of the cable duct
  if (v === 1) { for (const x of [-0.18, 0, 0.18]) { pipe(g.with(black), [x, 0.09, 0], [x, 0.09, -L], 0.05, M.paint); } for (let i = 0; i < 4; i++) g.with(steel).box(-0.3, 0.3, 0, 0.16, -0.8 - i * 1.5, -0.74 - i * 1.5, M.panel, "y"); }
  if (v === 2) {
    if (far()) g.with(of(STEEL, 0.4)).box(-0.32, 0.32, 0.02, 0.07, -L, 0, M.panel); // the bars of the grating run together
    else for (let i = 0; i < 24; i++) g.with(steel).box(-0.32, 0.32, 0.02, 0.07, -0.1 - i * 0.245, -0.03 - i * 0.245, M.panel);
    g.box(-0.36, -0.32, 0, 0.09, -L, 0, M.panel).box(0.32, 0.36, 0, 0.09, -L, 0, M.panel);
    g.with(of(WORN, 0.75)).box(-0.22, 0.22, 0.05, 0.4, -4.4, -3.9, M.paint);
  }
  return g.build();
}

function rim(lamp: boolean) {
  const g = new Geo(), thin = far() ? 1.9 : 1, n = far() ? 4 : 6; // from afar a rail thinner than a pixel breaks into dashes: it is drawn thicker
  g.with(pale).quad([0, 0, 0], [0.2, 0, 0], [0.2, 0, -L], [0, 0, -L], M.wall).quad([0.2, 0.22, 0], [1.2, 0.22, 0], [1.2, 0.22, -L], [0.2, 0.22, -L], M.wall).quad([0.2, 0, 0], [0.2, 0.22, 0], [0.2, 0.22, -L], [0.2, 0, -L], M.wall);
  g.with(yellow).quad([0.24, 0.225, 0], [0.34, 0.225, 0], [0.34, 0.225, -L], [0.24, 0.225, -L], M.paint);
  g.with(concrete).box(1.2, 1.45, -0.9, 0.42, -L, 0, M.wall).quad([1.45, -0.9, 0], [0.9, LOW, 0], [0.9, LOW, -L], [1.45, -0.9, -L], M.wall).quad([0, LOW, -L], [0.9, LOW, -L], [0.9, LOW, 0], [0, LOW, 0], M.wall);
  for (let i = 0; i < 4; i++) g.with(steel).box(1.29, 1.35, 0.42, 1.18, -0.78 - i * 1.5, -0.72 - i * 1.5, M.panel, "y"); // posts stand on the wall
  for (const y of [0.78, 1.18]) pipe(g.with(steel), [1.32, y, 0], [1.32, y, -L], 0.026 * thin, M.panel, n);
  pipe(g.with(black), [1.5, -0.1, 0], [1.5, -0.1, -L], 0.06, M.paint, n); pipe(g.with(rust), [1.52, -0.34, 0], [1.52, -0.34, -L], 0.09, M.rust, n + 2);
  if (lamp) {
    g.with(dark); pipe(g, [1.32, 0.4, -3], [1.32, 3.1, -3], 0.045 * thin, M.panel, n + 2); pipe(g, [1.32, 3.1, -3], [0.75, 3.35, -3], 0.035 * thin, M.panel, n);
    g.box(0.35, 0.85, 3.3, 3.38, -3.12, -2.88, M.panel).with(lampInk).box(0.4, 0.8, 3.27, 3.3, -3.09, -2.91, [1, 1, LAMP]);
  }
  return g.build();
}
/** Torn concrete with the steel still in it. */
function torn(g: Geo, r: () => number, x0: number, x1: number, y0: number, y1: number, n: number) {
  for (let i = 0; i < n; i++) {
    const a = x0 + ((x1 - x0) * i) / n, b = x0 + ((x1 - x0) * (i + 1)) / n, d = 0.1 + r() * 0.55;
    const c: P3 = [(a + b) / 2, y0 + (y1 - y0) * (0.35 + r() * 0.4), d];
    g.with(of(CONCRETE, 1.1 + r() * 0.5)).tri([a, y0, 0], [b, y0, 0], c, M.wall).tri([b, y0, 0], [b, y1, 0], c, M.wall).tri([b, y1, 0], [a, y1, 0], c, M.wall).tri([a, y1, 0], [a, y0, 0], c, M.wall);
    if (i % 2) pipe(g.with(rust), [a, y1 - 0.12, 0], [a + (r() - 0.5) * 0.3, y1 - 0.12 + (r() - 0.6) * 0.5, 0.6 + r() * 0.8], 0.016, M.rust, 5);
  }
}
function stripEnd() { const g = new Geo(); torn(g, mulberry(61), -2, 2, -0.5, 0, 9); for (const x of [-1.5, 1.5]) torn(g, mulberry(62), x - 0.25, x + 0.25, LOW, -0.5, 2); return g.build(); }
function rimEnd(s: 1 | -1) { const g = new Geo(), r = mulberry(63); if (s > 0) { torn(g, r, 0, 1.4, -0.9, 0.2, 4); torn(g, r, 0, 0.95, LOW, -0.9, 3); } else { torn(g, r, -1.4, 0, -0.9, 0.2, 4); torn(g, r, -0.95, 0, LOW, -0.9, 3); } return g.build(); }
function hazard(g: Geo, x0: number, x1: number, y0: number, y1: number, z: number, n: number, a = signal, b = white) {
  if (sunward()) return; // paint throws no shadow
  const w = (x1 - x0) / n, k = (y1 - y0) * 0.6, cut = (x: number) => Math.min(x1, Math.max(x0, x));
  for (let i = -1; i <= n; i++) g.with(((i % 2) + 2) % 2 ? b : a).quad([cut(x0 + i * w), y0, z], [cut(x0 + (i + 1) * w), y0, z], [cut(x0 + (i + 1) * w + k), y1, z], [cut(x0 + i * w + k), y1, z], M.paint);
}
function beacon(g: Geo, x: number, y: number, z: number) { g.with(black).box(x - 0.09, x + 0.09, y, y + 0.09, z - 0.05, z + 0.05, M.paint); g.with(lampInk).ball([x, y + 0.2, z], 0.11, [1, 1, CHASE], 1, [1, 1, 0.6]); }
function stripBrink() {
  const g = new Geo();
  for (const x of [-1.2, 1.2]) { g.with(black).box(x - 0.2, x + 0.2, 0, 0.12, -5.95, -5.6, M.paint); beacon(g, x, 0.42, -5.8); }
  hazard(g, -1.3, 1.3, 0.2, 0.42, -5.75, 9); g.with(of(WORN, 0.8)).box(-1.3, 1.3, 0.2, 0.42, -5.82, -5.76, M.paint);
  return g.build();
}
function rimBrink() {
  const g = new Geo();
  for (const z of [-1, -2.6, -4.2]) { g.with(black).box(0.55, 0.85, 0.22, 0.44, z - 0.12, z + 0.12, M.paint).with(orange).box(0.52, 0.88, 0.44, 0.48, z - 0.15, z + 0.15, M.paint); beacon(g, 0.7, 0.48, z); }
  return g.build();
}

function low() { // a concrete block with a board on it
  const g = new Geo(), p: [number, number][] = [[-0.36, 0], [0.36, 0], [0.34, 0.12], [0.16, 0.38], [0.11, 0.72], [-0.11, 0.72], [-0.16, 0.38], [-0.34, 0.12]];
  for (let i = 0; i < p.length; i++) { const [a, y] = p[i], [b, z] = p[(i + 1) % p.length]; g.with(pale).quad([-1.6, y, a - 0.36], [-1.6, z, b - 0.36], [1.6, z, b - 0.36], [1.6, y, a - 0.36], M.wall); }
  for (const x of [-1.6, 1.6]) for (let i = 1; i + 1 < p.length; i++) g.tri([x, p[0][1], p[0][0] - 0.36], [x, p[i][1], p[i][0] - 0.36], [x, p[i + 1][1], p[i + 1][0] - 0.36], M.wall);
  hazard(g, -1.55, 1.55, 0.72, 1.02, -0.2, 9); g.with(of(WORN, 0.8)).box(-1.55, 1.55, 0.72, 1.02, -0.3, -0.21, M.paint);
  for (const x of [-1.35, 1.35]) { g.with(black).box(x - 0.1, x + 0.1, 1.02, 1.08, -0.32, -0.18, M.paint); g.with(lampInk).ball([x, 1.17, -0.25], 0.12, [1, 1, ACCENT], 1, [1, 1, 0.6]); }
  return g.build();
}
function high() { // a gantry with a height bar
  const g = new Geo();
  for (const x of [-1.78, 1.62]) { for (const z of [-0.5, -0.1]) g.with(steel).box(x, x + 0.08, 0, 4.4, z - 0.04, z + 0.04, M.panel).box(x + 0.09, x + 0.16, 0, 4.4, z - 0.04, z + 0.04, M.panel); for (let i = 0; i < 6; i++) pipe(g.with(steel), [x + 0.08, 0.1 + i * 0.7, i % 2 ? -0.5 : -0.1], [x + 0.08, 0.8 + i * 0.7, i % 2 ? -0.1 : -0.5], 0.022, M.panel, 5); }
  g.with(green).box(-1.62, 1.62, 2.0, 4.15, -0.38, -0.3, M.paint);
  g.with(white).box(-1.5, 1.5, 3.98, 4.03, -0.3, -0.29, M.paint).box(-1.5, 1.5, 2.12, 2.17, -0.3, -0.29, M.paint);
  for (const x of [-0.75, 0.75]) g.with(white).quad([x - 0.1, 3.7, -0.285], [x - 0.1, 3.0, -0.285], [x + 0.1, 3.0, -0.285], [x + 0.1, 3.7, -0.285], M.paint).tri([x - 0.32, 3.05, -0.285], [x, 2.45, -0.285], [x + 0.32, 3.05, -0.285], M.paint); // arrows down
  hazard(g, -1.6, 1.6, 1.3, 1.72, -0.18, 10, black, yellow); g.with(yellow).box(-1.6, 1.6, 1.3, 1.72, -0.3, -0.19, M.paint);
  g.with(steel).box(-1.8, 1.8, 4.3, 4.42, -0.55, -0.05, M.panel); for (const x of [-1.1, 1.1]) pipe(g.with(steel), [x, 1.72, -0.24], [x, 2, -0.3], 0.02, M.panel, 5);
  g.with(lampInk).box(-1.5, 1.5, 1.27, 1.3, -0.28, -0.2, [1, 1, LAMP]);
  return g.build();
}
function ramp() {
  const g = new Geo(), len = -10, y = 3.4, at = (x: number, t: number, o = 0): P3 => [x, y * t + 0.03 + o, len * t];
  for (let i = 0; i < 5; i++) g.with(of(STEEL, 0.42 + (i % 2) * 0.05)).quad(at(-1.5, i / 5), at(1.5, i / 5), at(1.5, (i + 0.995) / 5), at(-1.5, (i + 0.995) / 5), M.panel);
  if (!far()) for (let i = 0; i < 38; i++) g.with(steel).quad(at(-1.42, i / 38, 0.012), at(1.42, i / 38, 0.012), at(1.42, i / 38 + 0.006, 0.024), at(-1.42, i / 38 + 0.006, 0.024), M.panel);
  for (const x of [-1.5, 1.42]) { g.with(yellow).quad(at(x, 0, 0.03), at(x + 0.08, 0, 0.03), at(x + 0.08, 1, 0.03), at(x, 1, 0.03), M.paint); for (let i = 1; i <= 6; i++) g.with(steel).box(x, x + 0.08, 0, (y * i) / 6, (len * i) / 6, (len * i) / 6 + 0.1, M.panel); for (let i = 1; i < 6; i++) pipe(g, [x + 0.04, (y * i) / 6, (len * i) / 6], [x + 0.04, 0.05, (len * (i + 1)) / 6], 0.03, M.panel, 5); }
  for (let i = 0; i < 4; i++) { const a = 0.18 + i * 0.2; g.with(white).quad(at(-0.95, a - 0.07, 0.035), at(0, a, 0.035), at(0, a + 0.045, 0.035), at(-0.95, a - 0.025, 0.035), [1, 1, STRIP]).quad(at(0, a, 0.035), at(0.95, a - 0.07, 0.035), at(0.95, a - 0.025, 0.035), at(0, a + 0.045, 0.035), [1, 1, STRIP]); }
  return g.build();
}
function portal() {
  const g = new Geo(), w = 2.05, t = 0.5, h = 0.7;
  g.with(concrete).box(-w - t, w + t, 0, h, -w - t, -w, M.wall).box(-w - t, w + t, 0, h, w, w + t, M.wall).box(-w - t, -w, 0, h, -w, w, M.wall).box(w, w + t, 0, h, -w, w, M.wall);
  g.with(black).quad([-w, 0.3, w], [w, 0.3, w], [w, 0.3, -w], [-w, 0.3, -w], [0, 0, HOLE]);
  for (let i = 0; i < 12; i++) for (const s of [-1, 1]) { const a = -w + (i / 12) * 2 * w, b = a + w / 6 - 0.01; g.with(i % 2 ? black : yellow).box(a, b, h, h + 0.02, s * (w + 0.12) - 0.1, s * (w + 0.12) + 0.1, M.paint).box(s * (w + 0.12) - 0.1, s * (w + 0.12) + 0.1, h, h + 0.02, a, b, M.paint); }
  for (const x of [-1, 0, 1]) for (const s of [-1, 1]) { g.with(lampInk).ball([x * w, h + 0.1, s * (w + 0.35)], 0.13, [1, 1, CHASE], 1, [1, 0.8, 1]); }
  return g.build();
}

const shell = (d: number, l = 0, n = 6) => round(-1.5 + d, 1.5 - d, 0.62 + d * 0.3, 3.4 - d - l, 0.42, n);
function side(g: Geo, s: number, o: number, y0: number, y1: number, z0: number, z1: number, m: Mat) {
  const x = s * (1.5 + o); if (s > 0) g.quad([x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], m); else g.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], m);
}
function car() { // stainless steel, ribbed below the windows
  // from afar: no ribs, wheels or roof slats, and the body is one plain length. For the sun the same, without what is only
  // painted on, and with corners of fewer sides: steel shows every side of a corner in what it mirrors, a shadow none
  const g = new Geo(), sun = sunward(), plainer = far() > 0 || sun;
  if (sun) g.with(steel).loft([{ z: 0, pts: shell(0) }, { z: -14, pts: shell(0) }], M.panel);
  else if (plainer) g.with(steel).loft([{ z: 0, pts: shell(0.1) }, { z: -0.16, pts: shell(0) }, { z: -13.84, pts: shell(0) }, { z: -14, pts: shell(0.1) }], M.panel).smooth(0.75); // its ends are still rounded, in one step
  else g.with(steel).loft([{ z: 0, pts: shell(0.1) }, { z: -0.06, pts: shell(0.03) }, { z: -0.16, pts: shell(0) }, { z: -13.84, pts: shell(0) }, { z: -13.94, pts: shell(0.03) }, { z: -14, pts: shell(0.1) }], M.panel).smooth(0.75);
  for (const s of [-1, 1]) {
    if (!plainer) for (let i = 0; i < 7; i++) { const y = 0.98 + i * 0.09; g.with(steel).box(s > 0 ? 1.5 : -1.525, s > 0 ? 1.525 : -1.5, y, y + 0.045, -13.7, -0.3, M.panel, s > 0 ? "x" : "X"); }
    if (sun) continue;
    for (let i = 0; i < 3; i++) {
      const z = -1.6 - i * 4.5; // a pair of doors, then windows
      g.with(of(STEEL, 0.8)); side(g, s, 0.03, 0.72, 2.75, z - 1.5, z, M.panel); g.with(black); side(g, s, 0.032, 0.72, 2.75, z - 0.76, z - 0.74, M.paint);
      for (const d of [0.12, 0.86]) { g.with(glass); side(g, s, 0.034, 1.5, 2.5, z - d - 0.52, z - d, M.glass); }
      g.with(signal); side(g, s, 0.036, 2.62, 2.68, z - 1.5, z, M.paint);
      if (i < 2) { g.with(black); side(g, s, 0.02, 1.62, 2.56, z - 4.1, z - 1.9, M.paint); g.with(glass); side(g, s, 0.026, 1.68, 2.5, z - 2.96, z - 1.95, M.glass); side(g, s, 0.026, 1.68, 2.5, z - 4.05, z - 3.04, M.glass); }
    }
    g.with(of(WORN, 0.12, 0.28, 0.62)); side(g, s, 0.01, 2.8, 2.92, -13.8, -0.2, M.paint);
  }
  // A train that comes between the eye and the runner is seen through, and so from within: its floor is the dark
  // frame under it, and the tops of its wheels stand out of that. Only what is shut in by these is left out.
  g.with(dark).box(-1.25, 1.25, 0.3, 0.66, -9.6, -4.4, M.panel, "Y").box(-1.35, 1.35, 0.55, 0.7, -13.8, -0.2, M.panel);
  for (const z of [-2.3, -11.7]) {
    g.with(black).box(-1.12, 1.12, plainer ? 0.02 : 0.36, 0.62, z - 1.4, z + 1.4, M.paint, "Y"); // without wheels a bogie reaches down to the bed: no light shows under a train
    if (plainer) continue;
    const above = (y: number) => y > -0.3; // of a wheel, what is not inside its bogie
    for (const w of [-0.9, 0.9]) for (const x of [-0.85, 0.85]) {
      pipe(g.with(rust), [x - 0.07, 0.72, z + w], [x + 0.07, 0.72, z + w], 0.36, M.rust, 16, (q) => above(Math.sin(q)));
      const e = x + Math.sign(x) * 0.07;
      for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.2832, b = ((i + 1) / 16) * 6.2832; if (above(Math.cos(a)) || above(Math.cos(b))) g.with(head).tri([e, 0.72, z + w], [e, 0.72 + Math.cos(a) * 0.36, z + w + Math.sin(a) * 0.36], [e, 0.72 + Math.cos(b) * 0.36, z + w + Math.sin(b) * 0.36], M.bright); }
    }
  }
  g.with(black).box(-0.62, 0.62, 0.85, 2.85, -15, -13.95, M.paint).with(dark).box(-0.15, 0.15, 0.6, 0.85, -15, -13.9, M.panel);
  g.with(of(STEEL, 0.6)).box(-0.75, 0.75, 3.38, 3.6, -5.6, -1.6, M.panel).box(-0.75, 0.75, 3.38, 3.6, -12.4, -8.4, M.panel);
  if (!plainer) for (let i = 0; i < 9; i++) for (const z of [-1.8, -8.6]) g.with(black).box(-0.6, 0.6, 3.6, 3.615, z - 0.3 - i * 0.4, z - 0.1 - i * 0.4, M.paint, "y");
  return g.build();
}
function cab(g: Geo, z: number) {
  const n = far() ? 1 : 4; // from afar the corners of its panes have one side each, and there are no wipers
  g.with(black).loft([{ z: z + 0.02, pts: round(-1.3, 1.3, 1.45, 3.12, 0.22, far() ? 2 : 5) }, { z: z - 0.05, pts: round(-1.33, 1.33, 1.42, 3.15, 0.22, far() ? 2 : 5) }], M.paint);
  g.with(glass).loft([{ z: z + 0.035, pts: round(-1.2, -0.38, 1.6, 2.7, 0.08, n) }, { z, pts: round(-1.2, -0.38, 1.6, 2.7, 0.08, n) }], M.glass).loft([{ z: z + 0.035, pts: round(0.38, 1.2, 1.6, 2.7, 0.08, n) }, { z, pts: round(0.38, 1.2, 1.6, 2.7, 0.08, n) }], M.glass).loft([{ z: z + 0.035, pts: round(-0.3, 0.3, 1.6, 2.7, 0.08, n) }, { z, pts: round(-0.3, 0.3, 1.6, 2.7, 0.08, n) }], M.glass);
  g.with(yellow).loft([{ z: z + 0.03, pts: round(-1.42, 1.42, 0.72, 1.4, 0.14, n) }, { z: z - 0.08, pts: round(-1.44, 1.44, 0.7, 1.42, 0.14, n) }], M.paint);
  g.with(dark).box(-0.2, 0.2, 0.5, 0.78, z - 0.1, z + 0.35, M.panel).box(-1.2, 1.2, 0.28, 0.6, z - 0.2, z + 0.06, M.panel);
  if (!far()) for (const x of [-0.34, 0.34]) pipe(g.with(black), [x * 1.6, 1.62, z + 0.05], [x * 2.6, 2.3, z + 0.05], 0.012, M.paint, 4); // wipers
}
/** Dots of a display: rows of a five by seven face. From afar the dots of a row that stand side by side run together. */
const GLYPH: Record<string, string> = { "8": "01110100011000101110100011000101110", A: "01110100011000111111100011000110001", "3": "11110000010000101110000010000111110" };
function display(g: Geo, text: string, x: number, y: number, z: number, d: number) {
  [...text].forEach((c, k) => [...(GLYPH[c] ?? "")].forEach((on, i, all) => {
    if (on !== "1" || (far() && i % 5 && all[i - 1] === "1")) return;
    let w = 1; if (far()) while ((i + w) % 5 && all[i + w] === "1") w++;
    const px = x + (k * 6 + (i % 5)) * d, py = y - Math.floor(i / 5) * d, to = px + (w - 0.2) * d;
    g.with(lampInk).quad([px, py - d * 0.8, z], [to, py - d * 0.8, z], [to, py, z], [px, py, z], [1, 1, ACCENT]);
  }));
}
function lampDisc(g: Geo, x: number, y: number, z: number, r: number, m: Mat) {
  const n = far() ? 8 : 18;
  g.with(steel); for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; g.with(steel).quad([x + Math.cos(a) * r, y + Math.sin(a) * r, z + 0.03], [x + Math.cos(a) * r * 1.2, y + Math.sin(a) * r * 1.2, z], [x + Math.cos(b) * r * 1.2, y + Math.sin(b) * r * 1.2, z], [x + Math.cos(b) * r, y + Math.sin(b) * r, z + 0.03], M.bright); g.with(lampInk).tri([x, y, z + 0.03], [x + Math.cos(a) * r, y + Math.sin(a) * r, z + 0.03], [x + Math.cos(b) * r, y + Math.sin(b) * r, z + 0.03], m); }
}
function nose() { const g = new Geo(); cab(g, 0.06); for (const x of [-1.05, 1.05]) lampDisc(g, x, 1.06, 0.1, 0.13, [1, 1, LAMP]); for (const x of [-0.74, 0.74]) lampDisc(g, x, 1.06, 0.1, 0.09, [1, 1, LAMP]); display(g, "8A3", -0.36, 3.02, 0.1, 0.036); return g.build(); }
function tail() { const g = new Geo(); cab(g, 0.06); for (const x of [-1.05, 1.05]) lampDisc(g, x, 1.06, 0.1, 0.12, [1, 1, ACCENT]); return g.build(); }

/** A brass token for the turnstile: rows of them show the way. */
export function coin() {
  const g = new Geo(), n = 28, brass = of(STEEL, 2.6, 1.75, 0.6), r = 0.33, z = 0.035, p = (i: number, d: number, k: number): P3 => [Math.cos((i / n) * 6.2832) * d, Math.sin((i / n) * 6.2832) * d, k];
  g.with(brass);
  for (let i = 0; i < n; i++) for (const s of [1, -1]) {
    const q = (a: P3, b: P3, c: P3, d: P3) => (s > 0 ? g.quad(a, b, c, d, M.bright) : g.quad(d, c, b, a, M.bright));
    q(p(i, r * 0.8, s * z), p(i, r, s * z), p(i + 1, r, s * z), p(i + 1, r * 0.8, s * z)); q(p(i, 0.11, s * z * 0.5), p(i, r * 0.8, s * z * 0.5), p(i + 1, r * 0.8, s * z * 0.5), p(i + 1, 0.11, s * z * 0.5)); q(p(i, r * 0.8, s * z * 0.5), p(i, r * 0.8, s * z), p(i + 1, r * 0.8, s * z), p(i + 1, r * 0.8, s * z * 0.5));
    if (s > 0) g.quad(p(i, r, -z), p(i + 1, r, -z), p(i + 1, r, z), p(i, r, z), M.bright).quad(p(i + 1, 0.11, -z), p(i, 0.11, -z), p(i, 0.11, z), p(i + 1, 0.11, z), M.bright);
  }
  return g.build();
}

export const CITY_KIT: Kit = {
  car, nose, tail, strip, rim: () => rim(false), rimLamp: () => rim(true), joint0: () => joint(0), joint1: () => joint(1), joint2: () => joint(2),
  stripEnd, rimEndR: () => rimEnd(1), rimEndL: () => rimEnd(-1), stripBrink, rimBrink, low, high, ramp, portal,
};

/** A block of floors: walls with windows, a ledge and a flat roof. Sizes are multiples of three metres. */
function block(g: Geo, x: number, z: number, w: number, d: number, y0: number, y1: number, wall: number, tint = 1) {
  const m = wall === OFFICE ? M.office : M.front, ink = of(wall, tint);
  g.with(ink);
  const a = x - w, b = x + w, c = z - d, e = z + d;
  g.quad([a, y0, e], [b, y0, e], [b, y1, e], [a, y1, e], m).quad([b, y0, c], [a, y0, c], [a, y1, c], [b, y1, c], m).quad([b, y0, e], [b, y0, c], [b, y1, c], [b, y1, e], m).quad([a, y0, c], [a, y0, e], [a, y1, e], [a, y1, c], m);
  g.with(tar).quad([a, y1, e], [b, y1, e], [b, y1, c], [a, y1, c], M.wall);
  if (w > 6 && d > 5) for (let i = 1; i < 4; i++) { // seams of the roofing, duckboards
    const q = a + (i / 4) * 2 * w; g.with(of(TAR, 0.45)).quad([q - 0.12, y1 + 0.02, e], [q + 0.12, y1 + 0.02, e], [q + 0.12, y1 + 0.02, c], [q - 0.12, y1 + 0.02, c], M.wall);
    if (i === 2) g.with(of(PALE, 0.7)).box(a + 1, b - 1, y1, y1 + 0.12, z - 0.5, z + 0.5, M.wall);
  }
  const t = 0.35, h = 0.9; g.with(pale); // the parapet
  g.box(a - t, b + t, y1 - 0.5, y1 + h, e - t, e + t, M.wall).box(a - t, b + t, y1 - 0.5, y1 + h, c - t, c + t, M.wall).box(a - t, a + t, y1 - 0.5, y1 + h, c, e, M.wall).box(b - t, b + t, y1 - 0.5, y1 + h, c, e, M.wall);
}
function plant(g: Geo, r: () => number, x: number, z: number, w: number, d: number, y: number) { // what stands on roofs
  // Things stand out over the edge of a roof, so their undersides show. From afar a tank is a dot: it has half its sides and no legs.
  const n = 6 + Math.floor(r() * 5), plain = far() > 0, round = plain ? 7 : 14;
  for (let i = 0; i < n; i++) {
    const px = x + (r() - 0.5) * w * 1.4, pz = z + (r() - 0.5) * d * 1.4, k = r();
    if (k < 0.45) { const a = 0.8 + r() * 1.2, b = 0.7 + r(), h = 1 + r() * 1.3; g.with(of(WORN, 0.75)).box(px - a, px + a, y, y + h, pz - b, pz + b, M.paint).with(black).box(px - a * 0.7, px + a * 0.7, y + h, y + h + 0.06, pz - b * 0.7, pz + b * 0.7, M.paint, "y"); }
    else if (k < 0.65) { const R = 1.3 + r() * 0.6; if (!plain) for (const s of [-1, 1]) for (const q of [-1, 1]) g.with(rust).box(px + s * R * 0.6 - 0.08, px + s * R * 0.6 + 0.08, y, y + 2, pz + q * R * 0.6 - 0.08, pz + q * R * 0.6 + 0.08, M.rust); pipe(g.with(of(WORN, 0.6, 0.45, 0.35)), [px, y + 2, pz], [px, y + 5, pz], R, M.paint, round); for (let j = 0; j < round; j++) { const a = (j / round) * 6.2832, b = ((j + 1) / round) * 6.2832; g.with(rust).tri([px, y + 6, pz], [px + Math.cos(b) * R * 1.08, y + 5, pz + Math.sin(b) * R * 1.08], [px + Math.cos(a) * R * 1.08, y + 5, pz + Math.sin(a) * R * 1.08], M.rust); } }
    else if (k < 0.85) { g.with(concrete).box(px - 2, px + 2, y, y + 3, pz - 1.6, pz + 1.6, M.wall, "Y").with(tar).box(px - 2.2, px + 2.2, y + 3, y + 3.2, pz - 1.8, pz + 1.8, M.wall); }
    else pipe(g.with(steel), [px - w * 0.3, y + 0.5, pz], [px + w * 0.3, y + 0.5, pz], 0.3, M.panel, plain ? 4 : 8);
  }
}
/** Houses stand with their feet far out and their roofs towards the tracks. */
export function tower(v: number) {
  const g = new Geo(), r = mulberry(300 + v);
  if (v === 0) { block(g, 0, 0, 12, 9, 0, 84, BRICK); block(g, 0, 0, 9, 6, 84, 96, BRICK); plant(g, r, 0, 0, 7, 4, 96); plant(g, r, 0, 7.5, 9, 1, 84); }
  if (v === 1) { block(g, 0, 0, 14, 10.5, 0, 91, OFFICE); plant(g, r, 0, 0, 10, 7, 91); g.with(pale).box(-6, 6, 91, 95, -4, 4, M.wall); }
  if (v === 2) { block(g, 0, 0, 9, 9, 0, 102, SLATE); for (let i = 0; i <= 3; i++) for (const s of [-1, 1]) { const x = -9 + i * 6; g.with(pale).box(x - 0.35, x + 0.35, 0, 103, s * 9 - (s < 0 ? 1.1 : 0), s * 9 + (s > 0 ? 1.1 : 0), M.wall).box(s * 9 - (s < 0 ? 1.1 : 0), s * 9 + (s > 0 ? 1.1 : 0), 0, 103, x - 0.35, x + 0.35, M.wall); } plant(g, r, 0, 0, 6, 6, 102); }
  if (v === 3) { block(g, 0, 0, 15, 12, 0, 60, UMBER); block(g, -6, 0, 6, 9, 60, 81, UMBER); plant(g, r, 8, 0, 5, 9, 60); plant(g, r, -6, 0, 4, 6, 81); for (let y = 6; y < 60; y += 3) g.with(pale).box(-15.6, 15.6, y - 0.18, y + 0.12, 12, 13.2, M.wall, "z"); }
  if (v === 4) { for (let i = 0; i < 6; i++) { const w = i % 2 ? 9 : 12; block(g, i % 2 ? 1.5 : 0, 0, w, i % 2 ? 9 : 10.5, i * 15, i * 15 + 15, SLATE, 1.25); g.with(concrete).box(-12.6, 12.6, i * 15 + 14, i * 15 + 15.4, -11, 11, M.wall); } plant(g, r, 0, 0, 8, 7, 90); }
  if (v === 5) { block(g, 0, 0, 7, 7, 0, 105, OFFICE, 0.85); block(g, 0, 0, 5, 5, 105, 112, OFFICE, 0.85); pipe(g.with(signal), [0, 112, 0], [0, 126, 0], 0.22, M.paint, 6); g.with(lampInk).ball([0, 126.4, 0], 0.5, [1, 1, ACCENT], 1); plant(g, r, 0, 6, 5, 0.5, 105); }
  return g.build();
}
/** Thirty metres of a flyover, its track at y = 0. */
export function flyover() {
  const g = new Geo();
  g.with(pale).box(-2.6, 2.6, -0.5, -0.05, -30, 0, M.wall).with(concrete); const p: [number, number][] = [[-2.3, -0.5], [-1.2, -2], [1.2, -2], [2.3, -0.5]];
  for (let i = 0; i < 3; i++) g.quad([p[i][0], p[i][1], 0], [p[i + 1][0], p[i + 1][1], 0], [p[i + 1][0], p[i + 1][1], -30], [p[i][0], p[i][1], -30], M.wall);
  for (const s of [-1, 1]) { g.with(pale).box(s * 2.45 - 0.15, s * 2.45 + 0.15, -0.05, 0.7, -30, 0, M.wall); g.with(head).box(s * 0.85 - 0.05, s * 0.85 + 0.05, -0.05, 0.2, -30, 0, M.bright); }
  g.with(stones).quad([-2, 0, 0], [2, 0, 0], [2, 0, -30], [-2, 0, -30], M.stones);
  g.with(concrete).box(-2.6, 2.6, -3.4, -2, -16.2, -13.8, M.wall).box(-1.1, 1.1, -70, -3.4, -15.9, -14.1, M.wall);
  return g.build();
}
export { BALLAST, BED, CLOTH, M, of, PALE, WORN };
