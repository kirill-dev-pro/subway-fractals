import * as THREE from "three";
import { ACCENT, Geo, LAMP, type Mat, STRIP } from "./geo";
import { solid } from "./shader";

const COAT: Mat = [0.07, 0.55], CLOTH: Mat = [0.045, 0.3], SKIN: Mat = [0.42, 0.3], HAIR: Mat = [0.03, 0.8], SHIRT: Mat = [0.3, 0.3];

export type Pose = "run" | "air" | "slide" | "turn" | "fall";

/** The runner: a jointed figure in a long coat with a device on the back. */
export class Hero {
  readonly root = new THREE.Group();
  /** Lamp of the device: seed, on, brightness. */
  readonly fx = new THREE.Vector3(0.2, 1, 1);
  private hips = new THREE.Group();
  private chest = new THREE.Group();
  private head = new THREE.Group();
  private device: THREE.Group;
  private arms: Limb[];
  private legs: Limb[];
  private tails: THREE.Group[] = [];
  private phase = 0;
  private blend: Record<Pose, number> = { run: 1, air: 0, slide: 0, turn: 0, fall: 0 };

  constructor() {
    const mat = solid(false, this.fx);
    const mesh = (g: Geo) => new THREE.Mesh(g.build(), mat);
    const body = new THREE.Group();
    this.root.add(body);
    body.add(this.hips);
    this.hips.add(this.chest);
    this.chest.add(mesh(new Geo().tube([
      { y: 0.52, rx: 0.07, rz: 0.07 }, { y: 0.49, rx: 0.17, rz: 0.1 }, { y: 0.42, rx: 0.24, rz: 0.13 }, { y: 0.25, rx: 0.22, rz: 0.14 },
      { y: 0.05, rx: 0.17, rz: 0.12 }, { y: -0.08, rx: 0.19, rz: 0.13 },
    ], COAT, 14).smooth()));
    // collar and hood
    this.chest.add(mesh(new Geo().tube([{ y: 0.58, rx: 0.1, rz: 0.1, z: 0.02 }, { y: 0.46, rx: 0.15, rz: 0.13, z: 0.03 }], SHIRT, 10).smooth()));
    this.device = new THREE.Group();
    this.device.position.set(0, 0.28, 0.18);
    this.device.add(mesh(new Geo().box(-0.1, 0.1, -0.15, 0.14, -0.05, 0.05, [0.1, 1]).box(-0.03, 0.03, -0.11, 0.1, 0.05, 0.075, [1, 1, ACCENT]).box(-0.08, 0.08, 0.14, 0.17, -0.03, 0.03, [1, 1, STRIP])));
    this.chest.add(this.device);
    this.head.position.y = 0.55;
    this.head.add(mesh(new Geo().tube([{ y: 0.1, rx: 0.05, rz: 0.05 }, { y: -0.04, rx: 0.055, rz: 0.055 }], SKIN, 8).smooth()));
    this.head.add(mesh(new Geo().tube([
      { y: 0.29, rx: 0.02, rz: 0.02 }, { y: 0.27, rx: 0.07, rz: 0.08 }, { y: 0.2, rx: 0.1, rz: 0.115 }, { y: 0.12, rx: 0.095, rz: 0.11 }, { y: 0.04, rx: 0.06, rz: 0.08, z: -0.02 },
    ], SKIN, 12).smooth()));
    this.head.add(mesh(new Geo().tube([
      { y: 0.32, rx: 0.02, rz: 0.02, z: 0.01 }, { y: 0.29, rx: 0.09, rz: 0.1, z: 0.01 }, { y: 0.2, rx: 0.118, rz: 0.125, z: 0.022 }, { y: 0.08, rx: 0.108, rz: 0.1, z: 0.045 }, { y: 0.0, rx: 0.06, rz: 0.05, z: 0.06 },
    ], HAIR, 12).smooth()));
    this.chest.add(this.head);
    for (const x of [-1, 1]) {
      const t = new THREE.Group();
      t.position.set(x * 0.09, -0.02, 0.05);
      t.add(mesh(new Geo().tube([{ y: 0, rx: 0.12, rz: 0.1, z: -0.02 }, { y: -0.3, rx: 0.14, rz: 0.05, z: 0.03 }, { y: -0.62, rx: 0.15, rz: 0.02, z: 0.05 }], COAT, 10).smooth()));
      this.hips.add(t);
      this.tails.push(t);
    }
    const limb = (x: number, y: number, parent: THREE.Object3D, r: number, a: number, b: number, m1: Mat, m2: Mat, end: Geo) => {
      const upper = new THREE.Group(), lower = new THREE.Group();
      upper.position.set(x, y, 0);
      lower.position.y = -a;
      upper.add(mesh(new Geo().tube([{ y: 0.04, rx: r * 0.7, rz: r * 0.7 }, { y: 0, rx: r, rz: r }, { y: -a, rx: r * 0.72, rz: r * 0.74 }], m1, 9).smooth()), lower);
      lower.add(mesh(new Geo().tube([{ y: 0.03, rx: r * 0.72, rz: r * 0.74 }, { y: -b * 0.3, rx: r * 0.7, rz: r * 0.8 }, { y: -b, rx: r * 0.42, rz: r * 0.45 }], m2, 9).smooth()), mesh(end));
      parent.add(upper);
      return { upper, lower };
    };
    const hand = () => new Geo().box(-0.03, 0.03, -0.36, -0.25, -0.04, 0.04, SKIN);
    const shoe = () => new Geo().box(-0.05, 0.05, -0.47, -0.39, -0.17, 0.07, [0.4, 0.4]).box(-0.045, 0.045, -0.45, -0.41, 0.07, 0.085, [1, 1, LAMP]);
    this.arms = [-1, 1].map((x) => limb(x * 0.25, 0.42, this.chest, 0.068, 0.28, 0.27, COAT, COAT, hand()));
    this.legs = [-1, 1].map((x) => limb(x * 0.095, 0, this.hips, 0.09, 0.44, 0.41, CLOTH, CLOTH, shoe()));
    this.root.traverse((o) => { o.frustumCulled = false; });
  }

  animate(dt: number, pose: Pose, pace: number, charged: boolean, time: number) {
    for (const p of Object.keys(this.blend) as Pose[]) {
      this.blend[p] += ((p === pose ? 1 : 0) - this.blend[p]) * Math.min(1, dt * 16);
    }
    const { run, air, slide, turn, fall } = this.blend;
    this.phase += dt * pace;
    const p = this.phase, sin = Math.sin, cos = Math.cos;
    this.hips.position.y = 0.88 + run * (0.05 * Math.abs(sin(p)) - 0.03) - slide * 0.6 + turn * 0.02;
    this.hips.position.z = slide * 0.1;
    this.hips.rotation.set(-0.1 * run + slide * 1.15 - turn * 0.5 + fall * 0.4, run * 0.12 * sin(p), run * 0.05 * cos(p));
    this.chest.rotation.set(-0.16 * run + slide * 0.12 - turn * 0.5 - air * 0.05, -run * 0.28 * sin(p), 0);
    this.head.rotation.set(0.18 * run - slide * 0.9 + turn * 0.3, run * 0.1 * sin(p), 0);
    [-1, 1].forEach((side, i) => {
      const a = p + (i ? Math.PI : 0), leg = this.legs[i], arm = this.arms[i];
      const flail = sin(time * 13 + i * 2.4);
      leg.upper.rotation.x = run * (sin(a) * 1.0 + 0.32) + air * (i ? 1.25 : -0.35) + slide * (i ? 0.55 : 0.15) + turn * (i ? 1.9 : 1.5) + fall * flail * 0.9;
      leg.lower.rotation.x = run * -(0.35 + 1.15 * Math.max(0, cos(a + 0.35))) - air * (i ? 1.5 : 0.7) - slide * (i ? 1.1 : 0.1) - turn * 2 - fall * (0.8 + flail * 0.4);
      arm.upper.rotation.x = run * (-sin(a) * 1.0 - 0.1) + air * (i ? -1.1 : 0.7) - slide * (i ? 1.1 : 0.2) + turn * 1.1 + fall * (2.6 + flail);
      arm.upper.rotation.z = side * (0.12 * run + 0.75 * air + 0.55 * slide + 0.35 * turn + 0.9 * fall);
      arm.lower.rotation.x = run * 1.55 + air * 0.6 + slide * 0.4 + turn * 1.7 + fall * 0.3;
      this.tails[i].rotation.x = -(run * (0.62 + 0.18 * sin(p * 2 + i)) + air * 1.0 + slide * 0.1 + turn * 0.9 + fall * 1.4) - 0.08 * sin(time * 17 + i * 2);
      this.tails[i].rotation.z = side * (0.06 + 0.1 * air);
    });
    this.device.position.y = 0.28 + (charged ? 0.02 * sin(time * 9) : 0);
    this.fx.y = charged ? 1.6 + 0.7 * sin(time * 9) : 0.55;
  }
}
interface Limb { upper: THREE.Group; lower: THREE.Group }
