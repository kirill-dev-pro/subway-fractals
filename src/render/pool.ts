import * as THREE from "three";
import { coarse } from "./geo";

const ball = new THREE.Sphere();
/** How far from the eye a shadow can still fall into the picture: the sun's own view ends before that. */
const SHADOWS = 105;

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
  /** Metres over which the twin takes over. Both are drawn there, and their materials share the pixels between them. */
  blend = 0;
  /** How far from the eye a copy of the size it was made in goes over to the twin. */
  get edge() { return this.size.radius / this.under; }
  /**
   * Seen by the sun alone: the copies that are drawn plain but stand near enough to throw a shadow into
   * the picture. Without it a shadow would come with the fine copy, a piece at a time; and the plain
   * copies further off, which are most of them, are spared the sun's look altogether.
   */
  shade: Pool | null = null;
  unseen = false;
  private fx: THREE.InstancedBufferAttribute;
  private n = 0;
  private size: THREE.Sphere;
  constructor(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, private cap: number, readonly curved = false, readonly casts = false) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aFx", this.fx);
    geo.computeBoundingSphere();
    this.size = geo.boundingSphere!;
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }
  /**
   * Gives the pool a twin made of `geo` for what is far. As far as shadows are drawn, the twin's shape
   * throws one too: it differs from the fine one only in what is too small for a shadow. Where it does
   * not (`own`), the fine shape goes on throwing it.
   */
  plain(geo: THREE.BufferGeometry, under: number, own = false) {
    this.far = new Pool(this.mesh.parent!, geo, this.mesh.material as THREE.Material, this.cap, this.curved);
    this.under = under;
    if (this.casts) {
      this.shade = new Pool(this.mesh.parent!, (own ? this.mesh.geometry : geo).clone(), this.mesh.material as THREE.Material, this.cap, this.curved, true);
      this.shade.unseen = true; this.shade.mesh.visible = false;
    }
    return this.far;
  }
  /** `far` is how far along the track a thing that keeps its shape stands: what is laid along the track knows that at every point by itself. */
  add(m: THREE.Matrix4, seed = 0, lamps = 1, bright = 1, far = 0): void {
    if (this.cull || this.far) {
      const e = m.elements;
      ball.center.copy(this.size.center).applyMatrix4(m);
      ball.radius = this.size.radius * Math.hypot(e[0], e[1], e[2]);
      if (this.cull && !Pool.view.intersectsSphere(ball)) return;
      if (this.far) {
        const away = ball.center.distanceTo(Pool.eye), edge = ball.radius / this.under;
        if (away > edge + (this.blend ? ball.radius : 0)) {
          if (this.shade && away < SHADOWS + ball.radius) this.shade.add(m, seed, lamps, bright, far);
          return this.far.add(m, seed, lamps, bright, far);
        }
        if (this.blend && away > edge - this.blend - ball.radius) this.far.add(m, seed, lamps, bright, far);
      }
    }
    if (this.n >= this.cap) return;
    m.toArray(this.mesh.instanceMatrix.array as Float32Array, this.n * 16);
    this.fx.setXYZW(this.n++, seed, lamps, bright, far);
  }
  flush() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.n * 16);
    this.fx.clearUpdateRanges();
    this.fx.addUpdateRange(0, this.n * 4);
    this.mesh.instanceMatrix.needsUpdate = this.fx.needsUpdate = true;
    this.n = 0;
  }
}

/** What the track is put together from, and how many of each can be seen at once. */
export const PARTS = {
  car: 3200, nose: 400, tail: 200, strip: 760, rim: 460, rimLamp: 200, joint0: 300, joint1: 200, joint2: 200,
  stripEnd: 160, rimEndR: 120, rimEndL: 120, stripBrink: 160, rimBrink: 160, low: 120, high: 120, ramp: 30, portal: 80,
};
export type Part = keyof typeof PARTS;
export type Kit = Record<Part, () => THREE.BufferGeometry>;
const RIGID: Part[] = ["car", "nose", "tail"];
/** From afar the rails of a fence are drawn thicker, so that they do not break up: their shadow must not thicken with them. */
const OWN: Part[] = ["rim", "rimLamp"];

/** The pools of a kit. `plain` names the parts that get a plainer twin when they look smaller than the number given. */
export function parts(parent: THREE.Object3D, kit: Kit, material: (curved: boolean) => THREE.Material, cars = PARTS.car, plain: Partial<Record<Part, number>> = {}): Record<Part, Pool> & Record<string, Pool> {
  const rigid = material(false), curved = material(true), out = {} as Record<string, Pool>;
  for (const name of Object.keys(PARTS) as Part[]) {
    const stiff = RIGID.includes(name);
    out[name] = new Pool(parent, kit[name](), stiff ? rigid : curved, name === "car" ? cars : PARTS[name], !stiff, true);
    if (plain[name]) {
      out[`${name}Far`] = out[name].plain(coarse(kit[name]), plain[name], OWN.includes(name));
      out[`${name}Shade`] = out[name].shade!;
    }
  }
  return out as Record<Part, Pool> & Record<string, Pool>;
}

/** Everything the stage lists anew each frame. */
export type Pools = Record<Part | "beam" | "flare" | "glow", Pool> & Record<string, Pool>;

export const PERIOD = 520; // the far scenery repeats after this many metres
export const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
export const mod = (a: number, b: number) => ((a % b) + b) % b;
export const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** A round glint at a place of a thing; accent 0 is white. */
export function flareAt(pool: Pool, m: THREE.Matrix4, x: number, y: number, z: number, size: number, accent: number, power: number) {
  const p = new THREE.Vector3(x, y, z).applyMatrix4(m);
  pool.add(new THREE.Matrix4().makeScale(size, size, size).setPosition(p), accent, power);
}
