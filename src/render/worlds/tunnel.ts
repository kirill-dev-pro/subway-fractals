import * as THREE from "three";
import { mulberry } from "../../sim/frame";
import * as G from "../geo";
import { Hero } from "../hero";
import { flareAt, hash, type Kit, mod, parts, PERIOD, Pool, type World } from "../pool";
import { ash, backdrop, beam, behind, bend, bendRigid, flare, PALETTES, solid, U } from "../shader";

const KIT: Kit = {
  car: G.car, nose: G.nose, tail: G.tail, strip: G.strip, rim: () => G.rim(false), rimLamp: () => G.rim(true),
  joint0: () => G.joint(0), joint1: () => G.joint(1), joint2: () => G.joint(2),
  stripEnd: G.stripEnd, rimEndR: () => G.rimEnd(1), rimEndL: () => G.rimEnd(-1), stripBrink: G.stripBrink, rimBrink: G.rimBrink,
  low: G.lowBarrier, high: G.highBarrier, ramp: G.rampMesh, portal: G.portal, shard: G.shard,
};

/** An endless train of a given size somewhere around the shaft. */
interface Chain { at: THREE.Vector3; dir: THREE.Vector3; up: THREE.Vector3; scale: number; speed: number; reach: number; deep: boolean; seed: number; along: boolean }

/** The first world: a dark shaft among endless trains, one blaze at its end. */
export class Tunnel implements World {
  readonly group = new THREE.Group();
  readonly hero = new Hero((fx) => solid(false, fx));
  readonly pools: World["pools"];
  readonly grade = "tunnel";
  readonly sun = null;
  halo = 1;
  private chains: Chain[] = [];
  private rocks: { p: THREE.Vector3; r: number; seed: number }[] = [];

  constructor() {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), backdrop());
    (sky.material as THREE.Material).side = THREE.BackSide;
    this.group.add(behind(sky), this.hero.root);
    this.pools = {
      ...parts(this.group, KIT, (curved) => solid(curved), undefined, { car: 0.1, nose: 0.1 }),
      rock: new Pool(this.group, G.rock(), solid(false), 160),
      beam: new Pool(this.group, cone(), beam(), 160), flare: new Pool(this.group, new THREE.PlaneGeometry(1, 1), flare(), 900),
    };
    // nothing casts a shadow here, so what is out of sight need not be drawn
    for (const name of ["car", "nose", "tail", "rock"]) this.pools[name].cull = true;
    this.pools.beam.mesh.renderOrder = 2;
    this.pools.flare.mesh.renderOrder = 3;
    this.addAsh();
    this.addScenery();
  }

  palette(i: number, k: number) {
    const p = PALETTES[i % PALETTES.length];
    const to = (u: { value: THREE.Color }, c: number[]) => u.value.lerp(new THREE.Color(c[0], c[1], c[2]), k);
    to(U.uDark, p.dark); to(U.uMid, p.mid); to(U.uGlow, p.glow); to(U.uAccent, p.accent);
  }

  private addAsh() {
    const n = 420, pos = new Float32Array(n * 6), seed = new Float32Array(n * 8), r = mulberry(5);
    for (let i = 0; i < n; i++) {
      const p = [(r() - 0.5) * 34, (r() - 0.5) * 34, r() * 110], q = [r(), r(), r()];
      for (let e = 0; e < 2; e++) { pos.set(p, i * 6 + e * 3); seed.set([...q, e], i * 8 + e * 4); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
    const lines = new THREE.LineSegments(g, ash());
    lines.frustumCulled = false;
    lines.renderOrder = 4;
    this.group.add(lines);
  }

  /** The same thing at every size: a train runs on a train that runs on a train. */
  private addScenery() {
    const r = mulberry(11);
    const chain = (at: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3, scale: number, reach: number, along: boolean, depth: number) => {
      const speed = (r() < 0.5 ? -1 : 1) * (4 + scale * 0.5 + r() * 10);
      this.chains.push({ at, dir, up, scale, speed, reach, deep: depth === 0, seed: Math.floor(r() * 1000), along });
      if (depth === 0 || scale < 1.6) return;
      const side = new THREE.Vector3().crossVectors(up, dir);
      const small = scale / 4.6;
      const tracks: [number, THREE.Vector3, number][] = [[3.4, up, -0.75], [3.4, up, 0.75]];
      for (const [d, n, shift] of tracks) {
        const p = at.clone().addScaledVector(n, d * scale).addScaledVector(side, shift * scale);
        chain(p, dir, n, small, Math.min(reach, 90 + small * 60), along, depth - 1);
      }
      for (const s of [-1, 1]) {
        const n = side.clone().multiplyScalar(s);
        chain(at.clone().addScaledVector(n, 1.5 * scale).addScaledVector(up, 1.1 * scale), dir, n, small, Math.min(reach, 90 + small * 60), along, depth - 1);
      }
    };
    const pillar = (z: number, scale: number, gap: number, tilt: number, reach: number, depth: number) => {
      const horizontal = r() < 0.35, sign = r() < 0.5 ? -1 : 1, d = 13 + gap + 4.3 * scale;
      const c = Math.cos(tilt), s = Math.sin(tilt);
      const at = horizontal ? new THREE.Vector3(0, sign * d, z) : new THREE.Vector3(sign * d, 0, z);
      const up = horizontal ? new THREE.Vector3(0, -sign, 0) : new THREE.Vector3(-sign, 0, 0);
      const dir = horizontal ? new THREE.Vector3(c, 0, s) : new THREE.Vector3(0, c, s);
      chain(at, dir, up, scale, reach, false, depth);
    };
    for (let i = 0; i < 17; i++) pillar((i / 17) * PERIOD + r() * 16, 2.6 + r() * 3.6, r() * r() * 14, (r() - 0.5) * 0.7, 170, 1);
    for (let i = 0; i < 6; i++) pillar((i / 6) * PERIOD + 30 + r() * 30, 10 + r() * 8, 8 + r() * 30, (r() - 0.5) * 1.2, 330, 2);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2 + (r() - 0.5) * 0.5, d = 30 + r() * 26, scale = 1.6 + r() * 3.4;
      const up = new THREE.Vector3(-Math.cos(a), -Math.sin(a), 0);
      chain(up.clone().multiplyScalar(-d), new THREE.Vector3(0, 0, 1), up, scale, 330, true, 1);
    }
    for (let i = 0; i < 130; i++) {
      const a = r() * Math.PI * 2, d = 13.5 + r() * r() * 34;
      this.rocks.push({ p: new THREE.Vector3(Math.cos(a) * d * 1.1, Math.sin(a) * d * 1.1, r() * 260), r: 0.25 + r() * r() * 1.9, seed: r() });
    }
  }

  scenery(s: number, time: number) {
    const m = new THREE.Matrix4(), size = new THREE.Vector3(), x = new THREE.Vector3(), p = new THREE.Vector3(), fwd = new THREE.Vector3();
    for (const c of this.chains) {
      const pitch = 15 * c.scale, travel = time * c.speed + (c.along ? s : 0);
      const z0 = c.along ? -c.reach + 60 : mod(c.at.z + s, PERIOD) - PERIOD + 90;
      fwd.copy(c.dir).multiplyScalar(c.speed < 0 ? -1 : 1);
      x.crossVectors(c.up, fwd);
      const back = c.speed < 0 ? -1 : 1;
      for (let i = Math.ceil((-c.reach - travel) / pitch); i * pitch + travel < c.reach; i++) {
        const place = mod(i * back, 9);
        if (c.deep && place > 5) continue; // small trains have ends, big ones do not
        p.copy(c.at).setZ(c.along ? c.at.z : c.at.z * 0).addScaledVector(c.dir, i * pitch + travel);
        p.z += z0;
        if (p.z > 60 + pitch || p.z < -460) continue;
        m.makeBasis(x, c.up, fwd).scale(size.setScalar(c.scale)).setPosition(p);
        bendRigid(m, -7, m, true, !c.along); // a train across the shaft may reach past the centre of a turn
        this.pools.car.add(m, hash(c.seed + i), c.scale > 6 ? 0.7 : 1.3, 0.35);
        if (c.deep && place === 5) {
          this.pools.nose.add(m, 0, 1);
          if (c.scale < 1.6) for (const e of [-0.92, 0.92]) flareAt(this.pools.flare, m, e, 0.97, 0.2, 3.4 * c.scale + 0.5, 0, 0.9);
        }
      }
    }
    const e = new THREE.Euler(), q = new THREE.Quaternion();
    for (const r of this.rocks) {
      const z = mod(r.p.z + s, 260) - 230;
      q.setFromEuler(e.set(time * 0.2 * (r.seed - 0.5) + r.seed * 9, time * 0.15 + r.seed * 20, 0));
      m.compose(bend(p.set(r.p.x, r.p.y + Math.sin(time * 0.4 + r.seed * 30) * 0.7, z), true), q, size.setScalar(r.r));
      this.pools.rock.add(m, r.seed);
    }
  }
}

export const cone = () => new THREE.CylinderGeometry(0.75, 4.2, 26, 20, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 13);
