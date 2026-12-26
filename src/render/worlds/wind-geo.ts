import * as THREE from "three";
import { mulberry } from "../../sim/frame";
import { ACCENT, BODY, CHASE, CLOUD, far, Geo, GRASS, HOLE, LAMP, LEAF, type Mat, type P3, round, STRIP, SWAY, WATER, WINDOW } from "../geo";
import type { Kit } from "../pool";

/** A colour as painted, ready for the shader. */
export const dye = (hex: string, layer = 0) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b, layer]; };

const FLAT: Mat = [0, 0], TURF: Mat = [0, 0, GRASS], TREE: Mat = [0, 0, LEAF], PAINT: Mat = [0, 0, BODY], PANE: Mat = [0, 0, WINDOW], LIT: Mat = [1, 1, STRIP], RED: Mat = [1, 1, ACCENT];
const grass = dye("#7fb53c"), blade = dye("#8cc044"), dark = dye("#5f9a37"), sand = dye("#d3b98a"), earth = dye("#8f6a4a"), rock = dye("#9c9a94"), rock2 = dye("#7f7f80"),
  wood = dye("#8a5a3a"), plank = dye("#b98654"), cream = dye("#f6ecd2"), white = dye("#fbf8ef"), iron = dye("#6b5a55"), shine = dye("#d9dce0"), roof = dye("#5a6b63"),
  red = dye("#d1452f"), indigo = dye("#2f4a86"), leaf = dye("#4f9a3c"), leaf2 = dye("#6fb544"), bark = dye("#7a5439"), tile = dye("#d9603f"), stone = dye("#c9bfa8"), black = dye("#33303a");
const L = 6, LOW = -1.7;

/** Blades of grass: each a thin triangle that the shader bends. */
function tuft(g: Geo, r: () => number, x: number, z: number, h: number, n: number, spread: number, y = 0) {
  if (far()) return; // grass and flowers are for close by
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283, d = r() * spread, bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d, w = 0.05 + r() * 0.05, t = h * (0.6 + r() * 0.6);
    const c = Math.cos(a) * w, s = Math.sin(a) * w, lx = (r() - 0.5) * t * 0.7, lz = (r() - 0.5) * t * 0.7;
    g.with(r() < 0.3 ? dark : blade).tri([bx - c, y, bz - s], [bx + c, y, bz + s], [bx + lx, y + t, bz + lz], [0, 1, SWAY]);
  }
}
const PETALS = ["#ffffff", "#ffd34a", "#f08aa6", "#8aa4f0"].map((h) => dye(h));
function flower(g: Geo, r: () => number, x: number, z: number, h: number) {
  if (far()) return;
  const c = PETALS[Math.floor(r() * 4)], s = 0.09 + r() * 0.05, m: Mat = [0, 1, SWAY];
  g.with(dark).tri([x - 0.02, 0, z], [x + 0.02, 0, z], [x, h, z], m);
  g.with(c).quad([x - s, h, z], [x, h - 0.02, z + s], [x + s, h, z], [x, h - 0.02, z - s], m).quad([x - s, h - s * 0.6, z], [x, h - s, z], [x + s, h - s * 0.6, z], [x, h + s * 0.7, z], m);
}

function strip() {
  const g = new Geo(), r = mulberry(3);
  for (const s of [-1, 1]) g.with(grass).quad([Math.min(s * 2, s * 1.35), 0, 0], [Math.max(s * 2, s * 1.35), 0, 0], [Math.max(s * 2, s * 1.35), 0, -L], [Math.min(s * 2, s * 1.35), 0, -L], TURF);
  g.with(sand).quad([-1.35, 0, 0], [1.35, 0, 0], [1.35, 0, -L], [-1.35, 0, -L], FLAT);
  g.with(rock2).quad([-2, LOW, -L], [2, LOW, -L], [2, LOW, 0], [-2, LOW, 0], FLAT);
  for (let i = 0; i < 7; i++) { const z = -0.43 - i * 0.857, e = (r() - 0.5) * 0.12; g.with(i % 3 === 1 ? plank : wood).box(-1.2 + e, 1.2 + e, 0, 0.12, z - 0.15, z + 0.15, FLAT); }
  for (const x of [-0.85, 0.85]) { g.with(iron).box(x - 0.09, x + 0.09, 0.1, 0.16, -L, 0, FLAT).box(x - 0.03, x + 0.03, 0.16, 0.25, -L, 0, FLAT); g.with(shine).box(x - 0.05, x + 0.05, 0.25, 0.3, -L, 0, FLAT); }
  for (let i = 0; i < 12; i++) for (const s of [-1, 1]) tuft(g, r, s * (1.45 + r() * 0.5), -r() * L, 0.26, 4, 0.16);
  for (let i = 0; i < 8; i++) tuft(g, r, (r() - 0.5) * 1.2, -r() * L, 0.13, 3, 0.08);
  for (let i = 0; i < 4; i++) flower(g, r, (r() < 0.5 ? -1 : 1) * (1.5 + r() * 0.4), -r() * L, 0.22 + r() * 0.12);
  // what the slab was torn out with
  for (let i = 0; i < 4; i++) g.with(i % 2 ? rock : earth).ball([(r() - 0.5) * 2.6, LOW, -0.9 - i * 1.4], 0.9 + r() * 0.5, FLAT, 1, [1.1, 0.9 + r() * 0.9, 0.8], (x, y, z) => 0.85 + 0.25 * Math.sin(x * 5 + i) * Math.cos(z * 6 + y * 4));
  return g.build();
}

function joint(v: 0 | 1 | 2) {
  const g = new Geo(), r = mulberry(20 + v);
  if (v === 0) for (let i = 0; i < 7; i++) tuft(g, r, (r() - 0.5) * 0.5, -0.4 - i * 0.8, 0.34, 6, 0.2);
  if (v === 1) for (let i = 0; i < 16; i++) flower(g, r, (r() - 0.5) * 0.7, -0.3 - r() * 5.4, 0.2 + r() * 0.2);
  if (v === 2) for (let i = 0; i < 5; i++) { const z = -0.7 - i * 1.15; g.with(i % 2 ? rock : stone).ball([(r() - 0.5) * 0.3, 0, z], 0.3 + r() * 0.1, FLAT, 1, [1.1, 0.45, 1.2]); tuft(g, r, 0, z - 0.5, 0.25, 4, 0.2); }
  return g.build();
}

const LIP: [number, number][] = [[0, 0], [1.0, 0], [1.32, -0.12], [1.5, -0.42], [1.38, -0.62], [1.42, -1.05], [1.0, -1.55], [0, LOW]];
function rim(lamp: boolean) {
  const g = new Geo(), r = mulberry(lamp ? 8 : 7), inks = [grass, grass, dark, earth, earth, rock, rock2];
  for (let i = 0; i + 1 < LIP.length; i++) {
    const [ax, ay] = LIP[i], [bx, by] = LIP[i + 1];
    g.with(inks[i]).quad([ax, ay, 0], [bx, by, 0], [bx, by, -L], [ax, ay, -L], i < 3 ? TURF : FLAT);
  }
  for (let i = 0; i < 16; i++) tuft(g, r, 0.25 + r() * 0.95, -r() * L, 0.34 + r() * 0.16, 5, 0.2);
  for (let i = 0; i < 6; i++) flower(g, r, 0.3 + r() * 0.85, -r() * L, 0.3 + r() * 0.2);
  if (!far()) for (let i = 0; i < 26; i++) { // grass hangs over the brink
    const z = -r() * L, h = 0.35 + r() * 0.55, w = 0.07 + r() * 0.07;
    g.with(r() < 0.5 ? dark : blade).tri([1.47, -0.3, z - w], [1.47, -0.3, z + w], [1.56, -0.3 - h, z + (r() - 0.5) * 0.2], [0, 0.4, SWAY]);
  }
  for (let i = 0; i < 3; i++) g.with(i % 2 ? rock : earth).ball([0.8, -1.35, -1 - i * 2], 0.7 + r() * 0.3, FLAT, 1, [0.9, 0.9 + r() * 0.6, 1.1]);
  if (lamp) { // a paper lantern on a post
    g.with(wood).box(0.92, 1.02, 0, 1.75, -3.05, -2.95, FLAT).box(0.62, 1.02, 1.66, 1.74, -3.04, -2.96, FLAT);
    g.with(red).ball([0.7, 1.4, -3], 0.19, [1, 1, LAMP], 1, [1, 1.15, 1]);
    g.with(black).box(0.61, 0.79, 1.59, 1.63, -3.09, -2.91, FLAT).box(0.61, 0.79, 1.17, 1.21, -3.09, -2.91, FLAT);
  }
  return g.build();
}

function stripEnd() {
  const g = new Geo(), r = mulberry(31);
  g.with(earth).quad([-2, -0.7, 0], [2, -0.7, 0], [2, 0, 0], [-2, 0, 0], FLAT);
  g.with(rock).quad([-2, LOW, 0], [2, LOW, 0], [2, -0.7, 0], [-2, -0.7, 0], FLAT);
  for (let i = 0; i < 6; i++) g.with(i % 2 ? rock : earth).ball([-1.7 + i * 0.68, -0.9 - r() * 0.7, 0], 0.45 + r() * 0.3, FLAT, 1, [1, 0.8, 0.5]);
  for (let i = 0; i < 22; i++) { const x = -2 + r() * 4, h = 0.3 + r() * 0.5; g.with(r() < 0.5 ? dark : blade).tri([x - 0.08, 0, 0.02], [x + 0.08, 0, 0.02], [x, -h, 0.12], [0, 0.3, SWAY]); }
  return g.build();
}
function rimEnd(side: 1 | -1) {
  const g = new Geo();
  for (let i = 1; i + 1 < LIP.length; i++) {
    const a: P3 = [0, -0.8, 0], b: P3 = [LIP[i][0] * side, LIP[i][1], 0], c: P3 = [LIP[i + 1][0] * side, LIP[i + 1][1], 0];
    g.with(i < 4 ? earth : rock); if (side > 0) g.tri(a, c, b, FLAT); else g.tri(a, b, c, FLAT);
  }
  g.with(earth); if (side > 0) g.tri([0, -0.8, 0], [1, 0, 0], [0, 0, 0], FLAT); else g.tri([0, -0.8, 0], [0, 0, 0], [-1, 0, 0], FLAT);
  return g.build();
}
function stripBrink() {
  const g = new Geo();
  for (const x of [-1.05, 1.05]) { g.with(wood).box(x - 0.05, x + 0.05, 0, 0.5, -5.85, -5.75, FLAT); g.with(red).ball([x, 0.62, -5.8], 0.16, [1, 1, CHASE], 1); }
  g.with(white).box(-1.05, 1.05, 0.33, 0.42, -5.83, -5.78, FLAT);
  return g.build();
}
function rimBrink() {
  const g = new Geo();
  for (const z of [-1, -2.6, -4.2]) { g.with(wood).box(0.5, 0.58, 0, 0.55, z - 0.04, z + 0.04, FLAT); g.with(red).ball([0.54, 0.68, z], 0.17, [1, 1, CHASE], 1); }
  return g.build();
}

function low() { // the arm of a level crossing
  const g = new Geo();
  for (const x of [-1.5, 1.4]) g.with(wood).box(x, x + 0.14, 0, 1.12, -0.36, -0.2, FLAT);
  for (const [y, h] of [[0.72, 0.3], [0.24, 0.24]]) for (let i = 0; i < 7; i++) g.with(i % 2 ? white : red).box(-1.6 + i * 0.457, -1.6 + (i + 1) * 0.457, y, y + h, -0.2, -0.08, FLAT);
  g.with(red).ball([-1.43, 1.2, -0.28], 0.11, RED, 1).ball([1.47, 1.2, -0.28], 0.11, RED, 1);
  return g.build();
}
function high() { // a gate with a curtain: go under it
  const g = new Geo();
  for (const x of [-1.8, 1.62]) g.with(red).box(x, x + 0.18, 0, 4.35, -0.4, -0.2, FLAT).with(black).box(x - 0.03, x + 0.21, 0, 0.35, -0.43, -0.17, FLAT);
  g.with(red).box(-2.1, 2.1, 3.85, 4.03, -0.38, -0.22, FLAT); g.with(black).box(-2.35, 2.35, 4.3, 4.48, -0.45, -0.15, FLAT); g.with(red).box(-2.25, 2.25, 4.16, 4.3, -0.4, -0.2, FLAT);
  for (let i = 0; i < 4; i++) {
    const a = -1.58 + i * 0.795, b = a + 0.76, top = 3.86, end = 1.3 + (i % 2) * 0.05, n = 4;
    for (let k = 0; k < n; k++) {
      const y0 = top + ((end - top) * k) / n, y1 = top + ((end - top) * (k + 1)) / n, z = (y: number) => -0.28 + Math.sin((top - y) * 1.7 + i) * 0.07;
      g.with(k === 3 ? white : indigo).quad([a, y1, z(y1)], [b, y1, z(y1) + 0.03], [b, y0, z(y0) + 0.03], [a, y0, z(y0)], FLAT);
    }
    const c = (a + b) / 2; // a white wave on each
    g.with(white); for (let k = 0; k < 10; k++) { const p = (q: number): P3 => [c + Math.cos(q) * 0.24, 2.75 + Math.sin(q) * 0.24, -0.17], u = (k / 10) * 6.283, v = ((k + 1) / 10) * 6.283; g.tri([c, 2.75, -0.17], p(u), p(v), FLAT); }
  }
  return g.build();
}
function ramp() {
  const g = new Geo(), len = -10, y = 3.4, n = 16;
  for (let i = 0; i < n; i++) { const a = i / n, b = (i + 0.9) / n; g.with(i % 3 ? plank : wood).quad([-1.5, 0.04 + y * a, len * a], [1.5, 0.04 + y * a, len * a], [1.5, 0.04 + y * b, len * b], [-1.5, 0.04 + y * b, len * b], FLAT); }
  g.with(bark).tri([1.5, 0, 0], [1.5, 0, len], [1.5, y, len], FLAT).tri([-1.5, 0, len], [-1.5, 0, 0], [-1.5, y, len], FLAT);
  for (let i = 0; i < 4; i++) {
    const a = 0.16 + i * 0.2, b = a + 0.05, p = (x: number, t: number): P3 => [x, y * t + 0.09, len * t];
    g.with(white).quad(p(-1, a - 0.06), p(0, a), p(0, b), p(-1, b - 0.06), LIT).quad(p(0, a), p(1, a - 0.06), p(1, b - 0.06), p(0, b), LIT);
  }
  return g.build();
}
function portal() {
  const g = new Geo(), n = 20, a = 2.05, r = mulberry(4);
  for (let i = 0; i < n; i++) {
    const u = (i / n) * 6.283, v = ((i + 1) / n) * 6.283 - 0.03, at = (q: number, d: number, y: number): P3 => [Math.cos(q) * d, y, Math.sin(q) * d];
    const h = 0.6 + r() * 0.25, o = a + 0.55 + r() * 0.12;
    g.with(i % 3 ? stone : rock).quad(at(v, a, h), at(u, a, h), at(u, o, h), at(v, o, h), FLAT).quad(at(u, o, h), at(u, o, 0), at(v, o, 0), at(v, o, h), FLAT).quad(at(u, a, 0), at(u, a, h), at(v, a, h), at(v, a, 0), FLAT);
    g.with(black).tri([0, 0.3, 0], at(v + 0.04, a, 0.3), at(u, a, 0.3), [0, 0, HOLE]);
    if (i % 2) tuft(g, r, Math.cos(u) * 2.4, Math.sin(u) * 2.4, 0.35, 5, 0.25, h);
    if (i % 5 === 0) g.with(red).ball(at(u, 2.35, h + 0.15), 0.16, [1, 1, CHASE], 1);
  }
  return g.build();
}
function shard() { // an acorn made of light
  const g = new Geo();
  g.with(dye("#ffd23f")).ball([0, -0.1, 0], 0.27, LIT, 2, [0.9, 1.2, 0.9], (_x, y) => (y < -0.8 ? 1.12 : 1));
  g.with(dye("#d98a35")).ball([0, 0.17, 0], 0.27, LIT, 1, [1, 0.42, 1]).box(-0.03, 0.03, 0.24, 0.4, -0.03, 0.03, FLAT);
  return g.build();
}

/** The outline of a carriage, with places on its sides where the paint changes. */
function hull(d: number): [number, number][] {
  const p = round(-1.46 + d, 1.46 - d, 0.5 + d * 0.4, 3.4 - d, 0.7, 5), cuts = [1.5, 1.62, 2.62].map((y, i) => Math.min(y, 2.68 - d - (2 - i) * 0.02));
  const right = p.slice(0, 6), rest = p.slice(6, 18), last = p.slice(18);
  return [...right, ...cuts.map((y): [number, number] => [1.46 - d, y]), ...rest, ...cuts.slice().reverse().map((y): [number, number] => [-1.46 + d, y]), ...last];
}
function coat(g: Geo) {
  return (_y: number, side: number): Mat => {
    const i = side > 14 ? 28 - side : side; // the same from both sides up
    if (i <= 5) { g.ink = red; return PAINT; }
    g.ink = i === 6 ? red : i < 11 ? cream : roof;
    return FLAT;
  };
}
function car() {
  const g = new Geo();
  g.loft([{ z: 0, pts: hull(0.42) }, { z: -0.1, pts: hull(0.2) }, { z: -0.35, pts: hull(0.06) }, { z: -0.7, pts: hull(0) }, { z: -13.3, pts: hull(0) }, { z: -13.65, pts: hull(0.06) }, { z: -13.9, pts: hull(0.2) }, { z: -14, pts: hull(0.42) }], coat(g), false);
  const end = hull(0.42), ink = coat(g); // the ends, cut across so that the paint runs straight round
  for (let i = 0; i < 14; i++) {
    const [a, b, c, d] = [end[29 - i], end[i], end[i + 1], end[28 - i]], m = ink(0, i);
    g.quad([...a, 0], [...b, 0], [...c, 0], [...d, 0], m).quad([...b, -14], [...a, -14], [...d, -14], [...c, -14], m);
  }
  g.smooth(0.6);
  for (const z of [-2.7, -11.3]) for (const w of [-0.85, 0.85]) for (const x of [-0.92, 0.78]) {
    g.with(black);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283, b = ((i + 1) / 8) * 6.283, p = (q: number, o: number): P3 => [x + o, 0.38 + Math.sin(q) * 0.38, z + w + Math.cos(q) * 0.38]; g.quad(p(a, 0), p(b, 0), p(b, 0.14), p(a, 0.14), FLAT).tri([x, 0.38, z + w], p(b, 0), p(a, 0), FLAT).tri([x + 0.14, 0.38, z + w], p(a, 0.14), p(b, 0.14), FLAT); }
  }
  g.with(black).box(-1.1, 1.1, 0.3, 0.55, -12.8, -1.2, FLAT).box(-0.2, 0.2, 0.6, 0.9, -15, -13.9, FLAT);
  g.with(roof); for (const z of [-3.2, -7, -10.8]) g.box(-0.4, 0.4, 3.36, 3.62, z - 0.7, z + 0.7, FLAT);
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const z = -1.55 - i * 1.98, x = s * 1.475, door = i === 1 || i === 4;
    const side = (y0: number, y1: number, z0: number, z1: number, o: number, m: Mat) => s > 0 ? g.quad([x + o * s, y0, z1], [x + o * s, y0, z0], [x + o * s, y1, z0], [x + o * s, y1, z1], m) : g.quad([x + o * s, y0, z0], [x + o * s, y0, z1], [x + o * s, y1, z1], [x + o * s, y1, z0], m);
    g.with(plank); side(door ? 0.7 : 1.72, 2.68, z - 1.36, z + 0.06, 0.008, FLAT);
    g.with(cream); side(1.8, 2.6, z - 1.28, z - 0.02, 0.016, PANE);
    if (!door) { g.with(plank); side(1.8, 2.6, z - 0.68, z - 0.62, 0.022, FLAT); }
  }
  return g.build();
}
function face(g: Geo, z: number) {
  for (const [a, b] of [[-1.02, -0.4], [-0.32, 0.32], [0.4, 1.02]]) {
    g.with(plank).box(a - 0.05, b + 0.05, 1.72, 2.72, z - 0.05, z, FLAT);
    g.with(cream).quad([a, 1.78, z + 0.012], [b, 1.78, z + 0.012], [b, 2.66, z + 0.012], [a, 2.66, z + 0.012], PANE);
  }
  g.with(black).box(-1.15, 1.15, 0.32, 0.62, z - 0.1, z + 0.12, FLAT);
}
function disc(g: Geo, x: number, y: number, z: number, r: number, m: Mat) {
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, b = ((i + 1) / 12) * 6.283; g.tri([x, y, z], [x + Math.cos(a) * r, y + Math.sin(a) * r, z], [x + Math.cos(b) * r, y + Math.sin(b) * r, z], m); }
}
function nose() {
  const g = new Geo(); face(g, 0.04);
  for (const x of [-0.7, 0.7]) { g.with(shine); disc(g, x, 1.12, 0.07, 0.23, FLAT); g.with(white); disc(g, x, 1.12, 0.09, 0.18, [1, 1, LAMP]); }
  g.with(shine); disc(g, 0, 3.06, 0.05, 0.24, FLAT); g.with(white); disc(g, 0, 3.06, 0.07, 0.19, [1, 1, LAMP]);
  g.with(cream).box(-0.32, 0.32, 0.98, 1.26, 0.02, 0.07, FLAT);
  return g.build();
}
function tail() {
  const g = new Geo(); face(g, 0.04);
  for (const x of [-0.8, 0.8]) { g.with(red); disc(g, x, 1.1, 0.07, 0.17, RED); }
  return g.build();
}

export const WIND_KIT: Kit = {
  car, nose, tail, strip, rim: () => rim(false), rimLamp: () => rim(true), joint0: () => joint(0), joint1: () => joint(1), joint2: () => joint(2),
  stripEnd, rimEndR: () => rimEnd(1), rimEndL: () => rimEnd(-1), stripBrink, rimBrink, low, high, ramp, portal, shard,
};

function tree(g: Geo, r: () => number, x: number, y: number, z: number, h: number) {
  g.with(bark);
  const w = h * 0.055, top = y + h * 0.55;
  for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283, b = ((i + 1) / 6) * 6.283; g.quad([x + Math.cos(a) * w * 1.6, y - 0.2, z + Math.sin(a) * w * 1.6], [x + Math.cos(a) * w, top, z + Math.sin(a) * w], [x + Math.cos(b) * w, top, z + Math.sin(b) * w], [x + Math.cos(b) * w * 1.6, y - 0.2, z + Math.sin(b) * w * 1.6], FLAT); }
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4 + r(), d = i === 0 ? 0 : h * 0.24, o = r() * 9;
    g.with(r() < 0.5 ? leaf : leaf2).ball([x + Math.cos(a) * d, y + h * (0.62 + r() * 0.26) + (i ? 0 : h * 0.12), z + Math.sin(a) * d], h * (0.2 + r() * 0.1), TREE, 2, [1, 0.86, 1], (p, q, s) => 1 + 0.11 * Math.sin(p * 9 + o) * Math.sin(q * 8 + o) * Math.sin(s * 9), [x, y + h * 0.55, z]);
  }
}
function house(g: Geo, x: number, y: number, z: number, w: number, d: number, h: number) {
  g.with(cream).box(x - w, x + w, y - 0.4, y + h, z - d, z + d, FLAT);
  const e = 0.3, t = y + h + w * 0.95;
  g.with(tile).quad([x - w - e, y + h - e, z + d + e], [x, t, z + d + e], [x, t, z - d - e], [x - w - e, y + h - e, z - d - e], FLAT).quad([x, t, z + d + e], [x + w + e, y + h - e, z + d + e], [x + w + e, y + h - e, z - d - e], [x, t, z - d - e], FLAT);
  g.with(cream).tri([x - w, y + h, z + d], [x + w, y + h, z + d], [x, t - 0.1, z + d], FLAT).tri([x + w, y + h, z - d], [x - w, y + h, z - d], [x, t - 0.1, z - d], FLAT);
  g.with(stone).box(x + w * 0.4, x + w * 0.7, y + h, t + 0.5, z - d * 0.4, z, FLAT);
  for (const s of [-1, 1]) for (const k of [-0.5, 0.5]) { g.with(wood).box(x + k * w - 0.3, x + k * w + 0.3, y + h * 0.4, y + h * 0.85, z + s * d - 0.05, z + s * d + 0.05, FLAT); g.with(cream).box(x + k * w - 0.22, x + k * w + 0.22, y + h * 0.45, y + h * 0.8, z + s * d - 0.07, z + s * d + 0.07, PANE); }
}

/** A piece of land in the sky, ten metres in radius; its top is at y = 0. */
export function island(v: number) {
  const g = new Geo(), r = mulberry(70 + v), n = 26, R = 10, wob = (a: number) => 1 + 0.12 * Math.sin(a * 3 + v) + 0.07 * Math.sin(a * 7 + v * 2);
  const ring = (k: number, y: number): P3[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.283, d = R * k * wob(a) * (1 + (y < -1 ? 0.12 * Math.sin(i * 2.7 + y) : 0)); return [Math.cos(a) * d, y + (y < -1 ? Math.sin(i * 1.9 + y) * 0.7 : 0), Math.sin(a) * d]; });
  const hill = (x: number, z: number) => 0.5 * Math.sin(x * 0.4 + v) * Math.cos(z * 0.35) + 0.6;
  const rings: [P3[], number[], Mat][] = [[ring(0.55, 0.45), grass, TURF], [ring(0.93, 0.1), grass, TURF], [ring(1, -0.55), dark, TURF], [ring(0.96, -1.3), earth, FLAT], [ring(0.8, -3.4), rock, FLAT], [ring(0.55, -6.2), rock2, FLAT], [ring(0.28, -9.5), rock, FLAT], [ring(0.06, -13), rock2, FLAT]];
  const c: P3 = [0, 0.9, 0];
  rings[0][0].forEach((p, i, all) => g.with(grass).tri(c, all[(i + 1) % n], p, TURF));
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; g.with(rings[k + 1][1]).quad(rings[k][0][i], rings[k][0][j], rings[k + 1][0][j], rings[k + 1][0][i], rings[k + 1][2]); }
  const spots = Array.from({ length: 9 }, () => { const a = r() * 6.283, d = 2.5 + r() * 6; return [Math.cos(a) * d, Math.sin(a) * d]; });
  if (v === 0) { house(g, 0, 0.7, 0, 1.7, 2.2, 2.4); for (const [x, z] of spots.slice(0, 5)) if (Math.hypot(x, z) > 4) tree(g, r, x, 0.2, z, 3.4 + r() * 2.4); }
  if (v === 1) { tree(g, r, 0, 0.6, 0, 11); for (const [x, z] of spots.slice(0, 3)) tree(g, r, x, 0.2, z, 2.4 + r() * 1.5); }
  if (v === 2) { // a windmill; its sails are hung on by the world
    g.with(cream); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283, b = ((i + 1) / 10) * 6.283, p = (q: number, d: number, y: number): P3 => [Math.cos(q) * d, y, Math.sin(q) * d]; g.with(cream).quad(p(b, 1.9, 0.2), p(a, 1.9, 0.2), p(a, 1.25, 6.4), p(b, 1.25, 6.4), FLAT); g.with(tile).tri(p(b, 1.6, 6.3), p(a, 1.6, 6.3), [0, 8.3, 0], FLAT); }
    g.with(wood).box(-0.12, 0.12, 5.9, 6.15, 1, 2.1, FLAT).box(-0.45, 0.45, 0.4, 2.1, 1.55, 1.95, FLAT); g.with(cream).box(-0.3, 0.3, 3.3, 4.1, 1.3, 1.68, PANE);
    for (const [x, z] of spots.slice(0, 4)) if (Math.hypot(x, z) > 3.6) tree(g, r, x, 0.2, z, 2.6 + r() * 1.5);
  }
  if (v === 3) { // a pond that falls over the edge
    g.with(dye("#6fc3dc")); for (let i = 0; i < 16; i++) { const p = (k: number): P3 => { const a = (k / 16) * 6.283; return [3 + Math.cos(a) * 3.6, 0.98 - Math.hypot(3 + Math.cos(a) * 3.6, Math.sin(a) * 2.6) * 0.02, Math.sin(a) * 2.6]; }; g.tri([3, 0.98, 0], p(i + 1), p(i), [0, 0, WATER]); }
    const fall: [number, number][] = [[6, 0.9], [9.6, 0.35], [10.9, -0.5], [11.4, -3], [11.7, -9], [11.8, -19]];
    for (let i = 0; i + 1 < fall.length; i++) { const [a, y] = fall[i], [b, z] = fall[i + 1], w = 1.1 + i * 0.12; g.quad([a, y, w], [b, z, w + 0.12], [b, z, -w - 0.12], [a, y, -w], [1, 0, WATER]); }
    for (const [x, z] of spots.slice(0, 6)) if (x < -0.5) tree(g, r, x, 0.3, z, 3 + r() * 3);
  }
  if (far() < 2) for (let i = 0; i < 26; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 8.6, x = Math.cos(a) * d, z = Math.sin(a) * d; if (v !== 3 || x < -0.5) g.with(r() < 0.5 ? leaf : dark).ball([x, hill(x, z) * 0.6, z], 0.25 + r() * 0.35, TREE, 1, [1.2, 0.8, 1.2]); }
  return g.build();
}
export function sails() {
  const g = new Geo();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a), p = (x: number, y: number, z: number): P3 => [x * c - y * s, x * s + y * c, z];
    g.with(wood).quad(p(-0.07, 0, 0), p(0.07, 0, 0), p(0.07, 4.6, 0), p(-0.07, 4.6, 0), FLAT);
    g.with(white).quad(p(0.1, 0.9, 0.05), p(1.15, 0.9, 0.25), p(1.15, 4.5, 0.25), p(0.1, 4.5, 0.05), FLAT);
  }
  return g.build();
}
export function cloud(v: number) {
  const g = new Geo(), r = mulberry(200 + v), n = 15 + v * 3;
  g.with(white);
  for (let i = 0; i < n; i++) {
    const t = i / n, a = r() * 6.283, d = Math.sqrt(r()) * (1 - t * 0.75), R = 2.2 + r() * 1.7 - t * 0.7, o = r() * 9;
    g.ball([Math.cos(a) * d * 8.5, R * 0.45 + t * (5 + v * 1.3), Math.sin(a) * d * 4.5], R, [0, 0, CLOUD], 3, [1.1, 1, 1], (x, y, z) => (1 + 0.09 * Math.sin(x * 6 + o) * Math.sin(y * 7 + o * 2) * Math.sin(z * 6 + 1) + 0.035 * Math.sin(x * 15 + o) * Math.sin(y * 14) * Math.sin(z * 13 + o)) * (y < -0.3 ? 0.75 : 1), [0, 0.5, 0]);
  }
  return g.build();
}
/** Twelve metres of an old stone viaduct, its track at y = 0. */
export function viaduct() {
  const g = new Geo(), n = 10;
  g.with(stone).box(-1.9, 1.9, -0.9, 0, -12, 0, FLAT); g.with(grass).box(-1.9, -1.3, 0, 0.1, -12, 0, TURF).box(1.3, 1.9, 0, 0.1, -12, 0, TURF);
  for (const x of [-0.85, 0.85]) g.with(iron).box(x - 0.05, x + 0.05, 0, 0.2, -12, 0, FLAT);
  for (let i = 0; i < n; i++) { // an arch and what it stands on
    const y = (k: number) => -0.9 - 4.6 * (1 - Math.sin((k / n) * Math.PI)), a = -1 - (i / n) * 10, b = -1 - ((i + 1) / n) * 10;
    for (const x of [-1.7, 1.7]) g.with(stone).quad([x, -0.9, a], [x, -0.9, b], [x, y(i + 1), b], [x, y(i), a], FLAT);
    g.with(rock).quad([-1.7, y(i), a], [1.7, y(i), a], [1.7, y(i + 1), b], [-1.7, y(i + 1), b], FLAT);
  }
  g.with(stone).box(-1.7, 1.7, -9, -0.9, -1, 0, FLAT).box(-1.7, 1.7, -9, -0.9, -12, -11, FLAT); g.with(rock).box(-2, 2, -13, -9, -1.6, 0, FLAT).box(-2, 2, -13, -9, -12, -10.4, FLAT);
  return g.build();
}
export function bird() {
  const g = new Geo().with(white);
  for (const s of [-1, 1]) g.tri([0, 0, 0.25], [0, 0, -0.25], [s * 0.7, 0.35, 0.05], FLAT).tri([s * 0.7, 0.35, 0.05], [0, 0, -0.25], [s * 1.3, 0.2, -0.25], FLAT);
  g.ball([0, 0, 0], 0.16, FLAT, 1, [0.8, 0.7, 2.4]);
  return g.build();
}
export const petal = () => new Geo().with(white).quad([-0.05, 0, 0.09], [0.06, 0.02, 0.03], [0.05, 0, -0.09], [-0.06, 0.02, -0.03], TREE).build();
