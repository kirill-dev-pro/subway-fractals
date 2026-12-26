import * as THREE from "three";
import { coarse } from "./geo";
import type { Hero } from "./hero";

const ball = new THREE.Sphere();

/** Many copies of one mesh, listed anew every frame. */
export class Pool {
  /** What the camera sees and where it is; the stage sets both before the frame is listed. */
  static readonly view = new THREE.Frustum();
  static readonly eye = new THREE.Vector3();
  readonly mesh: THREE.InstancedMesh;
  /** Copies out of sight are left out. Only for things placed as they are drawn, and that cast no shadow into the picture. */
  cull = false;
  /** A plainer twin for the copies that look smaller than `under`: their size over their distance. */
  far: Pool | null = null;
  under = 0;
  private fx: THREE.InstancedBufferAttribute;
  private n = 0;
  private size: THREE.Sphere;
  constructor(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, private cap: number, readonly curved = false, readonly casts = false) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aFx", this.fx);
    geo.computeBoundingSphere();
    this.size = geo.boundingSphere!;
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }
  /** Gives the pool a twin made of `geo` for what is far. */
  plain(geo: THREE.BufferGeometry, under: number) {
    this.far = new Pool(this.mesh.parent!, geo, this.mesh.material as THREE.Material, this.cap, this.curved);
    this.under = under;
    return this.far;
  }
  add(m: THREE.Matrix4, seed = 0, lamps = 1, bright = 1): void {
    if (this.cull || this.far) {
      const e = m.elements;
      ball.center.copy(this.size.center).applyMatrix4(m);
      ball.radius = this.size.radius * Math.hypot(e[0], e[1], e[2]);
      if (this.cull && !Pool.view.intersectsSphere(ball)) return;
      if (this.far && ball.radius < this.under * ball.center.distanceTo(Pool.eye)) return this.far.add(m, seed, lamps, bright);
    }
    if (this.n >= this.cap) return;
    m.toArray(this.mesh.instanceMatrix.array as Float32Array, this.n * 16);
    this.fx.setXYZ(this.n++, seed, lamps, bright);
  }
  flush() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.n * 16);
    this.fx.clearUpdateRanges();
    this.fx.addUpdateRange(0, this.n * 3);
    this.mesh.instanceMatrix.needsUpdate = this.fx.needsUpdate = true;
    this.n = 0;
  }
}

/** Every world has to bring these: the stage puts the track together from them. */
export const PARTS = {
  car: 3200, nose: 400, tail: 200, strip: 760, rim: 460, rimLamp: 200, joint0: 300, joint1: 200, joint2: 200,
  stripEnd: 160, rimEndR: 120, rimEndL: 120, stripBrink: 160, rimBrink: 160, low: 120, high: 120, ramp: 30, portal: 80, shard: 260,
};
export type Part = keyof typeof PARTS;
export type Kit = Record<Part, () => THREE.BufferGeometry>;
const RIGID: Part[] = ["car", "nose", "tail"];

/** The pools of a kit. `plain` names the parts that get a plainer twin when they look smaller than the number given. */
export function parts(parent: THREE.Object3D, kit: Kit, material: (curved: boolean) => THREE.Material, cars = PARTS.car, plain: Partial<Record<Part, number>> = {}): Record<Part, Pool> & Record<string, Pool> {
  const rigid = material(false), curved = material(true), out = {} as Record<string, Pool>;
  for (const name of Object.keys(PARTS) as Part[]) {
    const stiff = RIGID.includes(name);
    out[name] = new Pool(parent, kit[name](), stiff ? rigid : curved, name === "car" ? cars : PARTS[name], !stiff, true);
    if (plain[name]) out[`${name}Far`] = out[name].plain(coarse(kit[name]), plain[name]);
  }
  return out as Record<Part, Pool> & Record<string, Pool>;
}

export type Grade = "tunnel" | "wind" | "city";

/** All that a theme changes: what things are made of, what is around, and the light. */
export interface World {
  readonly group: THREE.Group;
  readonly pools: Record<Part | "beam" | "flare", Pool> & Record<string, Pool>;
  readonly hero: Hero;
  readonly grade: Grade;
  /** How strong halos and headlight cones are. */
  halo: number;
  /** How strongly the film is exposed, where there is one. */
  expo?: number;
  /** Where the sun stands when gravity points down the screen; the tunnel has none. */
  readonly sun: THREE.Vector3 | null;
  palette(depth: number, k: number): void;
  scenery(s: number, time: number, dt: number, roll: number): void;
}

export const PERIOD = 520; // the far scenery repeats after this many metres
export const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
export const mod = (a: number, b: number) => ((a % b) + b) % b;
export const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** A round glint at a place of a thing; accent 0 is white. */
export function flareAt(pool: Pool, m: THREE.Matrix4, x: number, y: number, z: number, size: number, accent: number, power: number) {
  const p = new THREE.Vector3(x, y, z).applyMatrix4(m);
  pool.add(new THREE.Matrix4().makeScale(size, size, size).setPosition(p), accent, power);
}
