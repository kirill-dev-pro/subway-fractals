import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

export type P3 = [number, number, number];
/** Surface: metres a picture covers, how metallic it is, and which kind of lamp it is (see the shader). */
export type Mat = [scale: number, metal: number, kind?: number];

export const LAMP = 1, ACCENT = 2, HOLE = 4, CHASE = 5, STRIP = 6, NEON = 7;
/** House fronts with windows, and panes with a lit room behind. */
export const FACADE = 16, GLASS = 17;

/** How much plainer things are being built: far copies leave out what cannot be seen from there. */
let plain = 0;
export const far = () => plain;
export function coarse<T>(build: () => T, by = 1): T { plain += by; try { return build(); } finally { plain -= by; } }
/**
 * Whether a thing is being built for the sun to look at, and not the eye. The sun stands anywhere, so
 * the shape is closed on every side; but all that tells one shape from another by less than a shadow
 * can show is left out.
 */
let sun = false;
export const sunward = () => sun;
export function shaded<T>(build: () => T): T { const was = sun; sun = true; try { return build(); } finally { sun = was; } }

/** Collects flat-shaded faces into one buffer. */
export class Geo {
  private pos: number[] = [];
  private nor: number[] = [];
  private mat: number[] = [];
  private col: number[] = [];
  /** Colour and texture layer of what is added next. */
  ink: number[] | null = null;
  with(ink: number[]) { this.ink = ink; return this; }

  tri(a: P3, b: P3, c: P3, m: Mat) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) { this.pos.push(...p); this.nor.push(nx, ny, nz); this.mat.push(m[0], m[1], m[2] ?? 0); if (this.ink) this.col.push(this.ink[0], this.ink[1], this.ink[2], this.ink[3] ?? 0); }
    return this;
  }
  quad(a: P3, b: P3, c: P3, d: P3, m: Mat) { return this.tri(a, b, c, m).tri(a, c, d, m); }

  /**
   * `open` names the sides left out, the ones nobody can ever see: those that lie against another
   * thing or under it. x, y, z stand for the low side along that axis, X, Y, Z for the high one.
   */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: Mat, open = "") {
    if (!open.includes("Z")) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], m);
    if (!open.includes("z")) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], m);
    if (!open.includes("X")) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], m);
    if (!open.includes("x")) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], m);
    if (!open.includes("Y")) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], m);
    if (!open.includes("y")) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], m);
    return this;
  }

  /**
   * Skins counter-clockwise outlines from the nearest to the farthest. `caps` closes both ends, or
   * only the near one where the far one lies against something; `open` lists the sides of the outline
   * that are left out, counted from its first point.
   */
  loft(rings: { z: number; pts: [number, number][] }[], m: Mat | ((y: number, side: number) => Mat), caps: boolean | "near" = true, open: number[] = []) {
    const mat = (side: number, ...p: P3[]): Mat => typeof m !== "function" ? m : m(p.reduce((a, q) => a + q[1], 0) / p.length, side); // side -1: a cap
    for (let r = 0; r + 1 < rings.length; r++) {
      const a = rings[r], b = rings[r + 1], n = a.pts.length;
      for (let i = 0; i < n; i++) {
        if (open.includes(i)) continue;
        const j = (i + 1) % n;
        const c: [P3, P3, P3, P3] = [[...a.pts[j], a.z], [...a.pts[i], a.z], [...b.pts[i], b.z], [...b.pts[j], b.z]];
        this.quad(...c, mat(i, ...c));
      }
    }
    if (caps) {
      for (const [ring, flip] of [[rings[0], false], [rings[rings.length - 1], true]] as const) {
        if (flip && caps === "near") continue;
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
  tube(rings: { y: number; rx: number; rz: number; z?: number; x?: number }[], m: Mat, sides = 10) {
    const at = (r: (typeof rings)[0], i: number): P3 => {
      const a = (i / sides) * Math.PI * 2;
      return [Math.cos(a) * r.rx + (r.x ?? 0), r.y, Math.sin(a) * r.rz + (r.z ?? 0)];
    };
    for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < sides; i++) {
      this.quad(at(rings[r], i), at(rings[r], i + 1), at(rings[r + 1], i + 1), at(rings[r + 1], i), m);
    }
    return this;
  }

  /** What `build` adds, moved by `m`. */
  put(m: THREE.Matrix4, build: (g: Geo) => void) {
    const g = new Geo(), n = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    g.ink = this.ink; build(g);
    const flip = m.determinant() < 0; // a mirror turns faces inside out: their corners are taken the other way round
    for (let t = 0; t < g.pos.length; t += 9) for (const k of flip ? [0, 2, 1] : [0, 1, 2]) {
      const i = t + k * 3, c = (i / 3) * 4;
      v.fromArray(g.pos, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z);
      v.fromArray(g.nor, i).applyMatrix3(n).normalize(); this.nor.push(v.x, v.y, v.z);
      this.mat.push(g.mat[i], g.mat[i + 1], g.mat[i + 2]);
      if (g.col.length) this.col.push(g.col[c], g.col[c + 1], g.col[c + 2], g.col[c + 3]);
    }
    return this;
  }

  /** A stone lying half in the ground: a ball without the faces that are under it. */
  stone(c: P3, r: number, m: Mat, s: P3) { return this.ball(c, r, m, 0, s, undefined, undefined, true); }

  /** A ball, squeezed by `s` and dented by `dent`. */
  ball(c: P3, r: number, m: Mat, detail = 1, s: P3 = [1, 1, 1], dent?: (x: number, y: number, z: number) => number, soft?: P3, sunk = false) {
    const g = new THREE.IcosahedronGeometry(1, Math.max(0, detail - plain)), a = g.getAttribute("position");
    const at = (i: number): P3 => {
      const x = a.getX(i), y = a.getY(i), z = a.getZ(i), k = r * (dent ? dent(x, y, z) : 1);
      return [c[0] + x * k * s[0], c[1] + y * k * s[1], c[2] + z * k * s[2]];
    };
    for (let i = 0; i < a.count; i += 3) {
      if (sunk && a.getY(i) < 1e-6 && a.getY(i + 1) < 1e-6 && a.getY(i + 2) < 1e-6) continue;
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
    // the two halves of a flat face share two corners, and a round one shares most: each corner is worked out once, not once for every face it is in
    return mergeVertices(g);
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
