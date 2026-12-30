import * as THREE from "three";
import { coarse, shaded } from "./geo";
import { TUNE } from "./quality";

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
   * Seen by the sun alone: the copies that stand near enough to throw a shadow into the picture, in the
   * shape that throws it. What the eye is shown throws none itself: so a shadow never changes with the
   * copy that is drawn, and the copies further off, which are most of them, are spared the sun's look
   * altogether.
   */
  shade: Pool | null = null;
  unseen = false;
  /** Drawn for its depth before its colour: the order of its copies then spares nothing that is worth the sorting. */
  deep = false;
  /** How many copies there are to draw. */
  get count() { return this.mesh.count; }
  private fx: THREE.InstancedBufferAttribute;
  private n = 0;
  private size: THREE.Sphere;
  /** How far from the eye each copy was listed, and the order they are handed over in. */
  private away: Float32Array;
  private order: Uint16Array;
  private spare: Float32Array;
  constructor(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, private cap: number, readonly curved = false, readonly casts = false) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aFx", this.fx);
    geo.computeBoundingSphere();
    this.size = geo.boundingSphere!;
    this.away = new Float32Array(cap); this.order = new Uint16Array(cap); this.spare = new Float32Array(cap * 16);
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }
  /** Gives the pool a twin made of `geo` for what is far. */
  plain(geo: THREE.BufferGeometry, under: number) {
    this.far = new Pool(this.mesh.parent!, geo, this.mesh.material as THREE.Material, this.cap, this.curved);
    this.under = under;
    return this.far;
  }
  /** The shape its copies throw their shadows with. */
  shadow(geo: THREE.BufferGeometry) {
    this.shade = new Pool(this.mesh.parent!, geo, this.mesh.material as THREE.Material, this.cap, this.curved, true);
    this.shade.unseen = true; this.shade.mesh.visible = false;
    return this.shade;
  }
  /** `far` is how far along the track a thing that keeps its shape stands: what is laid along the track knows that at every point by itself. */
  add(m: THREE.Matrix4, seed = 0, lamps = 1, bright = 1, far = 0): void {
    if (this.cull || this.far || this.shade) {
      const e = m.elements;
      ball.center.copy(this.size.center).applyMatrix4(m);
      ball.radius = this.size.radius * Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
      if (this.cull && !Pool.view.intersectsSphere(ball)) return;
      const away = ball.center.distanceTo(Pool.eye);
      if (this.shade && away < SHADOWS + ball.radius) this.shade.add(m, seed, lamps, bright, far);
      if (this.far) {
        const edge = ball.radius / this.under;
        if (away > edge + (this.blend ? ball.radius : 0)) return this.far.add(m, seed, lamps, bright, far);
        if (this.blend && away > edge - this.blend - ball.radius) this.far.add(m, seed, lamps, bright, far);
      }
    }
    if (this.n >= this.cap) return;
    const at = m.elements, eye = Pool.eye, x = at[12] - eye.x, y = at[13] - eye.y, z = at[14] - eye.z;
    this.away[this.n] = Math.sqrt(x * x + y * y + z * z);
    m.toArray(this.mesh.instanceMatrix.array as Float32Array, this.n * 16);
    this.fx.setXYZW(this.n++, seed, lamps, bright, far);
  }
  /**
   * The nearest copies are drawn first, and the pool that has the nearest copy before the others: what
   * is drawn later behind them fails the test of depth before its surface is worked out. Listed as they
   * come, far before near, every pixel of the picture was worked out three times over.
   */
  private sort() {
    const n = this.n, away = this.away, order = this.order;
    if ((this.mesh.material as THREE.Material).transparent || !TUNE.order || this.unseen) return; // lights are laid over one another: their order is their own; and the sun asks for none
    let sorted = true, nearest = Infinity;
    for (let i = 0; i < n; i++) { if (i && away[i] < away[i - 1]) sorted = false; if (away[i] < nearest) nearest = away[i]; }
    this.mesh.renderOrder = n ? nearest : 0;
    if (sorted || (this.deep && TUNE.pre)) return;
    for (let i = 0; i < n; i++) order[i] = i;
    order.subarray(0, n).sort((a, b) => away[a] - away[b]);
    for (const [array, size] of [[this.mesh.instanceMatrix.array as Float32Array, 16], [this.fx.array as Float32Array, 4]] as const) {
      const spare = this.spare; spare.set(array.subarray(0, n * size));
      for (let i = 0; i < n; i++) { const from = order[i] * size, to = i * size; for (let k = 0; k < size; k++) array[to + k] = spare[from + k]; }
    }
  }
  flush() {
    this.sort();
    this.mesh.count = this.n;
    // a pool with nothing in it is not looked at: asked to draw no copies, it would still be made ready for each pass
    if (!this.unseen) this.mesh.visible = this.n > 0;
    if (!this.n) return;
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
/** The faces of a train lie flat against its first carriage, inside the shadow that one throws: they throw none of their own. */
const FLAT: Part[] = ["nose", "tail"];

/** The pools of a kit. `plain` names the parts that get a plainer twin when they look smaller than the number given. */
export function parts(parent: THREE.Object3D, kit: Kit, material: (curved: boolean) => THREE.Material, cars = PARTS.car, plain: Partial<Record<Part, number>> = {}): Record<Part, Pool> & Record<string, Pool> {
  const rigid = material(false), curved = material(true), out = {} as Record<string, Pool>;
  for (const name of Object.keys(PARTS) as Part[]) {
    const stiff = RIGID.includes(name);
    out[name] = new Pool(parent, kit[name](), stiff ? rigid : curved, name === "car" ? cars : PARTS[name], !stiff);
    if (plain[name]) out[`${name}Far`] = out[name].plain(coarse(kit[name]), plain[name]);
    if (!FLAT.includes(name)) out[`${name}Shade`] = out[name].shadow(shaded(kit[name]));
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
