import * as THREE from "three";

export type P3 = [number, number, number];
/** Surface: how light, how wet, and which kind of lamp it is (see shader). */
export type Mat = [albedo: number, gloss: number, kind?: number];

export const LAMP = 1, ACCENT = 2, WINDOW = 3, HOLE = 4, CHASE = 5, STRIP = 6;
/** Kinds of the coloured worlds: blades that sway, bodies painted by seed, and so on. */
export const GRASS = 10, SWAY = 11, LEAF = 12, BODY = 13, CLOUD = 14, WATER = 15, FACADE = 16, GLASS = 17;

/** How much plainer things are being built: far copies leave out what cannot be seen from there. */
let plain = 0;
export const far = () => plain;
export function coarse<T>(build: () => T, by = 1): T { plain += by; try { return build(); } finally { plain -= by; } }

/** Collects flat-shaded faces into one buffer. */
export class Geo {
  private pos: number[] = [];
  private nor: number[] = [];
  private mat: number[] = [];
  private col: number[] = [];
  /** Colour and texture layer of what is added next; only the coloured worlds use it. */
  ink: number[] | null = null;
  with(ink: number[]) { this.ink = ink; return this; }

  tri(a: P3, b: P3, c: P3, m: Mat) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    if (m[2] === SWAY) { nx = nz = 0; ny = 1; } // blades are lit like the ground they stand on
    for (const p of [a, b, c]) { this.pos.push(...p); this.nor.push(nx, ny, nz); this.mat.push(m[0], m[1], m[2] ?? 0); if (this.ink) this.col.push(this.ink[0], this.ink[1], this.ink[2], this.ink[3] ?? 0); }
    return this;
  }
  quad(a: P3, b: P3, c: P3, d: P3, m: Mat) { return this.tri(a, b, c, m).tri(a, c, d, m); }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: Mat) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], m);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], m);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], m);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], m);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], m);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], m);
    return this;
  }

  /** Skins counter-clockwise outlines from the nearest to the farthest. */
  loft(rings: { z: number; pts: [number, number][] }[], m: Mat | ((y: number, side: number) => Mat), caps = true) {
    const mat = (side: number, ...p: P3[]): Mat => typeof m !== "function" ? m : m(p.reduce((a, q) => a + q[1], 0) / p.length, side); // side -1: a cap
    for (let r = 0; r + 1 < rings.length; r++) {
      const a = rings[r], b = rings[r + 1], n = a.pts.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const c: [P3, P3, P3, P3] = [[...a.pts[j], a.z], [...a.pts[i], a.z], [...b.pts[i], b.z], [...b.pts[j], b.z]];
        this.quad(...c, mat(i, ...c));
      }
    }
    if (caps) {
      for (const [ring, flip] of [[rings[0], false], [rings[rings.length - 1], true]] as const) {
        const c: P3 = [avg(ring.pts, 0), avg(ring.pts, 1), ring.z];
        ring.pts.forEach((p, i) => {
          const q = ring.pts[(i + 1) % ring.pts.length];
          const o: [P3, P3, P3] = flip ? [c, [...q, ring.z], [...p, ring.z]] : [c, [...p, ring.z], [...q, ring.z]];
          this.tri(...o, mat(-1, ...o));
        });
      }
    }
    return this;
  }

  /** A tapered limb hanging down from the origin, or any upright solid of ellipses. */
  tube(rings: { y: number; rx: number; rz: number; z?: number }[], m: Mat, sides = 10) {
    const at = (r: (typeof rings)[0], i: number): P3 => {
      const a = (i / sides) * Math.PI * 2;
      return [Math.cos(a) * r.rx, r.y, Math.sin(a) * r.rz + (r.z ?? 0)];
    };
    for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < sides; i++) {
      this.quad(at(rings[r], i), at(rings[r], i + 1), at(rings[r + 1], i + 1), at(rings[r + 1], i), m);
    }
    return this;
  }

  /** A ball, squeezed by `s` and dented by `dent`. */
  ball(c: P3, r: number, m: Mat, detail = 1, s: P3 = [1, 1, 1], dent?: (x: number, y: number, z: number) => number, soft?: P3) {
    const g = new THREE.IcosahedronGeometry(1, Math.max(0, detail - plain)), a = g.getAttribute("position");
    const at = (i: number): P3 => {
      const x = a.getX(i), y = a.getY(i), z = a.getZ(i), k = r * (dent ? dent(x, y, z) : 1);
      return [c[0] + x * k * s[0], c[1] + y * k * s[1], c[2] + z * k * s[2]];
    };
    for (let i = 0; i < a.count; i += 3) {
      const p = [at(i), at(i + 1), at(i + 2)] as const;
      this.tri(...p, m);
      if (soft) p.forEach((v, k) => { // round, and part of a bigger round thing about `soft`
        const o = [0, 1, 2].map((j) => (v[j] - c[j]) / r), w = [0, 1, 2].map((j) => v[j] - soft[j]), l = Math.hypot(...w) || 1, n = o.map((x, j) => x * 0.55 + (w[j] / l) * 0.6), d = Math.hypot(...n) || 1;
        this.nor.splice(this.nor.length - 9 + k * 3, 3, n[0] / d, n[1] / d, n[2] / d);
      });
    }
    return this;
  }

  /** Averages normals of touching corners whose faces are nearly in line. */
  smooth(limit = 0.5) {
    const at = new Map<string, number[]>();
    const n = this.pos.length / 3, out = this.nor.slice();
    const key = (i: number) => `${this.pos[i * 3].toFixed(3)},${this.pos[i * 3 + 1].toFixed(3)},${this.pos[i * 3 + 2].toFixed(3)}`;
    for (let i = 0; i < n; i++) { const k = key(i); (at.get(k) ?? at.set(k, []).get(k)!).push(i); }
    for (const same of at.values()) for (const i of same) {
      let x = 0, y = 0, z = 0;
      for (const j of same) {
        const a = this.nor, d = a[i * 3] * a[j * 3] + a[i * 3 + 1] * a[j * 3 + 1] + a[i * 3 + 2] * a[j * 3 + 2];
        if (d > limit) { x += a[j * 3]; y += a[j * 3 + 1]; z += a[j * 3 + 2]; }
      }
      const l = Math.hypot(x, y, z) || 1;
      out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
    }
    this.nor = out;
    return this;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("aM", new THREE.Float32BufferAttribute(this.mat, 3));
    if (this.col.length) g.setAttribute("aC", new THREE.Float32BufferAttribute(this.col, 4));
    return g;
  }
}
const avg = (p: [number, number][], i: 0 | 1) => p.reduce((a, q) => a + q[i], 0) / p.length;

/** Rounded rectangle, counter-clockwise. */
export function round(x0: number, x1: number, y0: number, y1: number, r: number, n = 4): [number, number][] {
  const out: [number, number][] = [];
  const corners: [number, number, number][] = [[x1 - r, y0 + r, -Math.PI / 2], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, Math.PI / 2], [x0 + r, y0 + r, Math.PI]];
  for (const [cx, cy, a] of corners) for (let i = 0; i <= n; i++) {
    const t = a + (i / n) * (Math.PI / 2);
    out.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]);
  }
  return out;
}

const STEEL: Mat = [0.16, 0.75], DARK: Mat = [0.05, 0.4], STONE: Mat = [0.2, 0.55], RAIL: Mat = [0.5, 1.6];

/** One car, nose at z = 0, tail at z = -14, wheels on y = 0. */
export function car() {
  const g = new Geo(), plainer = far() > 0;
  const hull = (d: number) => round(-1.5 + d, 1.5 - d, 0.55 + d * 0.4, 3.4 - d, 0.55, plainer ? 1 : 4);
  const rings = [{ z: 0, pts: hull(0.28) }, { z: -0.12, pts: hull(0.1) }, { z: -0.45, pts: hull(0) }, { z: -13.55, pts: hull(0) }, { z: -13.88, pts: hull(0.1) }, { z: -14, pts: hull(0.28) }];
  g.loft(plainer ? [rings[0], rings[2], rings[3], rings[5]] : rings, STEEL).smooth(0.6);
  if (!plainer) for (const z of [-2.6, -11.4]) {
    g.box(-1.25, 1.25, 0.2, 0.6, z - 1.5, z + 1.5, DARK);
    for (const w of [-0.9, 0.9]) for (const x of [-0.95, 0.8]) g.box(x, x + 0.15, 0, 0.75, z + w - 0.36, z + w + 0.36, DARK);
  }
  if (plainer) g.box(-1.25, 1.25, 0.1, 0.6, -13, -1, DARK); // what it rolls on, in one piece
  else {
    g.box(-0.9, 0.9, 0.25, 0.6, -8.6, -5.4, DARK);
    g.box(-0.25, 0.25, 0.6, 1, -14.8, -13.9, DARK); // coupling
    g.box(-0.55, 0.55, 3.35, 3.56, -5.4, -2, STEEL).box(-0.55, 0.55, 3.35, 3.56, -12, -8.6, STEEL);
  }
  g.box(-0.7, 0.7, 0.9, 2.8, -15, -14, DARK);
  for (const x of [-1, 1]) {
    const out = x * 1.52;
    for (let i = 0; i < 4; i++) {
      const z = -1.1 - i * 3.22;
      pane(g, out, 1.65, 2.55, z - 1.9, z, [0.03, 1.4, WINDOW]);
      if (plainer) continue;
      pane(g, out, 0.75, 2.75, z - 2.32, z - 2.28, DARK);
      pane(g, out, 0.75, 2.75, z - 2.86, z - 2.82, DARK);
    }
    pane(g, out, 1.32, 1.42, -13.4, -0.6, [0.35, 0.8]);
  }
  return g.build();
}
export function pane(g: Geo, x: number, y0: number, y1: number, z0: number, z1: number, m: Mat) {
  if (x > 0) g.quad([x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], m);
  else g.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], m);
}

/** What makes a car's end a face: put at the car's nose, looking along +z. */
export function nose() {
  const g = new Geo(), n = far() ? 1 : 4;
  g.loft([{ z: 0.06, pts: round(-1.08, 1.08, 1.6, 2.72, 0.2, n) }, { z: -0.02, pts: round(-1.12, 1.12, 1.56, 2.76, 0.2, n) }], [0.01, 2]);
  g.box(-0.62, 0.62, 0.92, 1.02, 0, 0.06, [0.8, 1, LAMP]);
  for (const x of [-0.92, 0.92]) {
    g.loft([{ z: 0.1, pts: round(x - 0.2, x + 0.2, 0.8, 1.14, 0.15, n) }, { z: 0, pts: round(x - 0.24, x + 0.24, 0.76, 1.18, 0.15, n) }], [1, 1, LAMP]);
    g.box(x * 0.83 - 0.12, x * 0.83 + 0.12, 2.9, 2.99, -0.1, 0.05, [1, 1, ACCENT]);
  }
  return g.build();
}
export function tail() {
  const g = new Geo();
  g.loft([{ z: 0.05, pts: round(-0.5, 0.5, 0.8, 2.7, 0.1) }, { z: -0.02, pts: round(-0.54, 0.54, 0.76, 2.74, 0.1) }], [0.03, 1]);
  g.box(-0.3, 0.3, 1.75, 2.45, 0.05, 0.07, [0.1, 1, STRIP]);
  for (const x of [-0.95, 0.95]) g.box(x - 0.18, x + 0.18, 0.85, 1.05, 0, 0.07, [1, 1, ACCENT]);
  return g.build();
}

// A deck is put together from strips one track wide, so it can have one, two
// or three of them. Every piece is six metres long; u = 0 is the track, or the
// line where a strip ends.
const DECK = 6, DEEP = -5, RIM = 1.45;

/** One track on its slab, four metres across. */
export function strip() {
  const g = new Geo(), L = DECK;
  g.quad([-2, 0, 0], [2, 0, 0], [2, 0, -L], [-2, 0, -L], STONE);
  g.quad([-2, DEEP, -L], [2, DEEP, -L], [2, DEEP, 0], [-2, DEEP, 0], DARK);
  for (let i = 0; i < 7; i++) { const z = -0.43 - i * 0.857; g.box(-1.3, 1.3, 0, 0.11, z - 0.16, z + 0.16, [0.13, 0.35]); }
  for (const r of [-0.85, 0.85]) {
    g.box(r - 0.04, r + 0.04, 0.1, 0.3, -L, 0, RAIL);
    g.box(r - 0.11, r + 0.11, 0.1, 0.15, -L, 0, [0.2, 0.8]);
  }
  return g.build();
}
/** What lies between two tracks. */
export function joint(variant: 0 | 1 | 2) {
  const g = new Geo(), L = DECK;
  if (variant === 0) g.box(-0.35, 0.35, 0, 0.05, -L + 0.3, -0.3, DARK);
  if (variant === 1) {
    g.box(-0.42, 0.42, 0, 0.08, -L + 0.5, -0.5, STEEL);
    g.quad([-0.3, 0.09, -0.7], [0.3, 0.09, -0.7], [0.3, 0.09, -L + 0.7], [-0.3, 0.09, -L + 0.7], [0.03, 1.6, WINDOW]);
  }
  if (variant === 2) for (let i = 0; i < 6; i++) g.box(-0.4, 0.4, 0, 0.1, -0.9 - i * 0.8, -0.6 - i * 0.8, [0.1, 0.5]);
  return g.build();
}
/** The edge of a deck, reaching out along +x from its last strip. */
export function rim(lamp: boolean) {
  const g = new Geo(), L = DECK, a = RIM - 0.45, b = RIM;
  g.quad([0, 0, 0], [a, 0, 0], [a, 0, -L], [0, 0, -L], STONE);
  g.quad([a, 0, 0], [b, -0.8, 0], [b, -0.8, -L], [a, 0, -L], STEEL);
  g.quad([b, -0.8, 0], [b, DEEP, 0], [b, DEEP, -L], [b, -0.8, -L], STEEL);
  g.quad([0, DEEP, -L], [b, DEEP, -L], [b, DEEP, 0], [0, DEEP, 0], DARK);
  g.box(0.35, 0.8, 0, 0.34, -L, 0, [0.12, 0.6]).box(0, 0.15, 0.05, 0.2, -L, 0, DARK);
  g.box(b - 0.05, b + 0.45, -4.2, -1.6, -L + 0.4, -0.4, DARK);
  if (lamp) g.box(0.48, 0.72, 0.34, 0.42, -3.6, -2.4, [1, 1, ACCENT]);
  return g.build();
}
/** Where a strip or a rim begins, facing the runner across a gap. */
export function stripEnd() {
  const g = new Geo();
  g.quad([-2, DEEP, 0], [2, DEEP, 0], [2, 0, 0], [-2, 0, 0], STEEL);
  g.box(-1.3, 1.3, -4.2, -1.4, 0, 0.25, [0.03, 1.5]).box(-0.6, 0.6, -3.4, -2.2, 0.25, 1.5, DARK);
  g.box(-2, 2, -0.42, -0.26, 0, 0.1, [1, 1, STRIP]);
  return g.build();
}
export function rimEnd(side: 1 | -1) {
  const g = new Geo(), a = side * (RIM - 0.45), b = side * RIM;
  g.quad([0, DEEP, 0], [b, DEEP, 0], [b, -0.8, 0], [0, -0.8, 0], STEEL).quad([0, -0.8, 0], [b, -0.8, 0], [a, 0, 0], [0, 0, 0], STEEL);
  g.box(Math.min(0, a * 0.9), Math.max(0, a * 0.9), -0.42, -0.26, 0, 0.1, [1, 1, STRIP]);
  return g.build();
}
/** Warning lamps on the last metres before a gap. */
export function stripBrink() { return new Geo().box(-0.9, 0.9, 0.12, 0.24, -5.95, -5.7, [1, 1, CHASE]).build(); }
export function rimBrink() {
  const g = new Geo();
  for (const z of [-1, -2.6, -4.2]) g.box(0.44, 0.72, 0.3, 0.55, z - 0.35, z + 0.35, [1, 1, CHASE]);
  return g.build();
}

export function lowBarrier() {
  const g = new Geo();
  g.box(-1.6, 1.6, 0, 0.72, -0.5, 0, [0.24, 0.5]).box(-1.6, 1.6, 0.9, 1.1, -0.36, -0.14, STEEL);
  for (const x of [-1.45, 0, 1.45]) g.box(x - 0.1, x + 0.1, 0.7, 0.95, -0.35, -0.15, DARK);
  for (let i = 0; i < 5; i++) g.quad([-1.5 + i * 0.62, 0.12, 0.02], [-1.22 + i * 0.62, 0.12, 0.02], [-0.98 + i * 0.62, 0.62, 0.02], [-1.26 + i * 0.62, 0.62, 0.02], [1, 1, STRIP]);
  g.box(-1.5, 1.5, 0.94, 1.06, -0.14, -0.1, [1, 1, ACCENT]);
  return g.build();
}
export function highBarrier() {
  const g = new Geo();
  for (const x of [-1.75, 1.6]) g.box(x, x + 0.15, 0, 4.2, -0.4, -0.1, STEEL);
  g.box(-1.6, 1.6, 1.4, 4.1, -0.42, -0.08, [0.1, 0.8]);
  for (let i = 0; i < 6; i++) g.box(-1.5, 1.5, 1.75 + i * 0.38, 1.9 + i * 0.38, -0.08, 0, DARK);
  g.box(-1.55, 1.55, 1.26, 1.4, -0.4, 0.02, [1, 1, LAMP]);
  g.box(-0.5, 0.5, 4.1, 4.3, -0.3, 0, [1, 1, ACCENT]);
  return g.build();
}
export function rampMesh() {
  const g = new Geo(), L = -10, y = 3.4;
  g.quad([-1.5, 0.03, 0], [1.5, 0.03, 0], [1.5, y, L], [-1.5, y, L], [0.22, 0.7]);
  g.tri([1.5, 0, 0], [1.5, 0, L], [1.5, y, L], STEEL).tri([-1.5, 0, L], [-1.5, 0, 0], [-1.5, y, L], STEEL);
  for (let i = 0; i < 5; i++) {
    const a = 0.12 + i * 0.17, b = a + 0.045, p = (x: number, t: number): P3 => [x, y * t + 0.07, L * t];
    g.quad(p(-1.1, a - 0.05), p(0, a), p(0, b), p(-1.1, b - 0.05), [1, 1, STRIP]);
    g.quad(p(0, a), p(1.1, a - 0.05), p(1.1, b - 0.05), p(0, b), [1, 1, STRIP]);
  }
  return g.build();
}

/** Mouth in a wall for a crossing train; lies on a face, centred on the origin. */
export function portal() {
  const g = new Geo(), w = 2.05, t = 0.45;
  g.box(-w - t, w + t, 0, 0.75, -w - t, -w, STEEL).box(-w - t, w + t, 0, 0.75, w, w + t, STEEL);
  g.box(-w - t, -w, 0, 0.75, -w, w, STEEL).box(w, w + t, 0, 0.75, -w, w, STEEL);
  g.quad([-w, 0.36, w], [w, 0.36, w], [w, 0.36, -w], [-w, 0.36, -w], [0, 0, HOLE]);
  for (const s of [-1, 1]) {
    g.box(-w, w, 0.75, 0.82, s * (w + 0.22) - 0.07, s * (w + 0.22) + 0.07, [1, 1, CHASE]);
    g.box(s * (w + 0.22) - 0.07, s * (w + 0.22) + 0.07, 0.75, 0.82, -w, w, [1, 1, CHASE]);
  }
  return g.build();
}

export function shard() {
  const g = new Geo(), n = 4, r = 0.3;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    const p: P3 = [Math.cos(a) * r, 0.1, Math.sin(a) * r], q: P3 = [Math.cos(b) * r, 0.1, Math.sin(b) * r];
    g.tri(q, p, [0, 0.55, 0], [1, 1, ACCENT]).tri(p, q, [0, -0.55, 0], [1, 1, STRIP]);
  }
  return g.build();
}

export function rock() {
  const g = new Geo(), p: P3[] = [[0, 1, 0], [0.9, 0.2, 0.3], [0.1, 0.3, 0.8], [-0.8, 0.1, 0.4], [-0.6, 0.3, -0.7], [0.5, 0, -0.9], [0.1, -0.9, 0.1]];
  for (let i = 1; i <= 5; i++) { const j = (i % 5) + 1; g.tri(p[0], p[j], p[i], [0.16, 0.5]).tri(p[6], p[i], p[j], [0.12, 0.4]); }
  return g.build();
}
