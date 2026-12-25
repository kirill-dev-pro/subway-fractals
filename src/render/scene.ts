import * as THREE from "three";
import { type Face, H, laneAt, laneU, MOD, mulberry, RIGHT, rollTo, TRAIN_H, UP } from "../sim/frame";
import { crossAt, near, type Obstacle } from "../sim/obstacle";
import { CHARGE, type Runner } from "../sim/runner";
import { type Track, TURN_LEN, VIEW } from "../sim/track";
import * as G from "./geo";
import { Hero, type Pose } from "./hero";
import { Post } from "./post";
import { ash, backdrop, beam, bend, bendRigid, flare, LIGHTS, PALETTES, solid, U } from "./shader";

/** Many copies of one mesh, listed anew every frame. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  private fx: THREE.InstancedBufferAttribute;
  private n = 0;
  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, private cap: number) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aFx", this.fx);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  add(m: THREE.Matrix4, seed = 0, lamps = 1, bright = 1) {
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

/** An endless train of a given size somewhere around the shaft. */
interface Chain { at: THREE.Vector3; dir: THREE.Vector3; up: THREE.Vector3; scale: number; speed: number; reach: number; deep: boolean; seed: number; along: boolean }

const PERIOD = 520; // the far scenery repeats after this many metres
const FACE_Q = [0, 1, 2, 3].map((f) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (f * Math.PI) / 2));
const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const mod = (a: number, b: number) => ((a % b) + b) % b;
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export interface View { track: Track; runner: Runner; s: number; phase: number; menu: number; deadFor: number }

export class Stage {
  readonly gl: THREE.WebGLRenderer;
  readonly post: Post;
  readonly hero = new Hero();
  shake = 0;
  pulse = 0;
  flash = 0;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1200);
  private pools: Record<string, Pool>;
  private chains: Chain[] = [];
  private rocks: { p: THREE.Vector3; r: number; seed: number }[] = [];
  private ashMat = ash();
  private roll = 0; // where the camera's up points, radians
  private rollTo = 0;
  private rollV = 0;
  private camPos = new THREE.Vector2(0, -3);
  private waveAge = 9;
  private palette = 0;
  private quality = 1;
  private slow = 0;
  private fall = new THREE.Vector3();
  private lift = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.post = new Post(this.gl);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), backdrop());
    (sky.material as THREE.Material).side = THREE.BackSide;
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    this.scene.add(sky, this.hero.root);
    const rigid = solid(false), curved = solid(true);
    const pool = (g: THREE.BufferGeometry, cap: number, m: THREE.Material = curved) => new Pool(this.scene, g, m, cap);
    const cone = new THREE.CylinderGeometry(0.75, 4.2, 26, 20, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 13);
    this.pools = {
      car: pool(G.car(), 3200, rigid), nose: pool(G.nose(), 400, rigid), tail: pool(G.tail(), 200, rigid),
      strip: pool(G.strip(), 760), rim: pool(G.rim(false), 460), rimLamp: pool(G.rim(true), 200),
      joint0: pool(G.joint(0), 300), joint1: pool(G.joint(1), 200), joint2: pool(G.joint(2), 200),
      stripEnd: pool(G.stripEnd(), 160), rimEndR: pool(G.rimEnd(1), 120), rimEndL: pool(G.rimEnd(-1), 120), stripBrink: pool(G.stripBrink(), 160), rimBrink: pool(G.rimBrink(), 160),
      low: pool(G.lowBarrier(), 120), high: pool(G.highBarrier(), 120), ramp: pool(G.rampMesh(), 30),
      portal: pool(G.portal(), 80), shard: pool(G.shard(), 260), rock: pool(G.rock(), 160, rigid),
      beam: pool(cone, 160, beam()), flare: pool(new THREE.PlaneGeometry(1, 1), 900, flare()),
    };
    this.pools.beam.mesh.renderOrder = 2;
    this.pools.flare.mesh.renderOrder = 3;
    this.addAsh();
    this.addScenery();
    this.setPalette(0, 1);
    this.resize();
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
    const lines = new THREE.LineSegments(g, this.ashMat);
    lines.frustumCulled = false;
    lines.renderOrder = 4;
    this.scene.add(lines);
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

  resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, 1.75) * this.quality;
    this.gl.setPixelRatio(1);
    this.gl.setSize(Math.round(w * dpr), Math.round(h * dpr), false);
    this.post.size(Math.round(w * dpr), Math.round(h * dpr));
    this.camera.aspect = w / h;
  }

  /** Gives up sharpness before it gives up smoothness. */
  private pace(dt: number) {
    this.slow += ((dt > 1 / 45 ? 1 : 0) - this.slow) * 0.02;
    if (this.slow > 0.6 && this.quality > 0.5) { this.quality -= 0.15; this.slow = 0; this.resize(); }
  }

  setPalette(i: number, k: number) {
    this.palette = i % PALETTES.length;
    const p = PALETTES[this.palette];
    const to = (u: { value: THREE.Color }, c: number[]) => u.value.lerp(new THREE.Color(c[0], c[1], c[2]), k);
    to(U.uDark, p.dark); to(U.uMid, p.mid); to(U.uGlow, p.glow); to(U.uAccent, p.accent);
  }

  /** Called when gravity turns; by = quarters. */
  shift(by: -1 | 1 | 2, runner: Runner) {
    const a = by === 2 ? (runner.u <= 0 ? Math.PI : -Math.PI) : (by * Math.PI) / 2;
    this.rollTo = rollTo(runner.face, this.rollTo, a);
    this.waveAge = 0;
    U.uWave.value.set(runner.x, runner.y, 0, 0);
    this.pulse = by === 2 ? 1 : 0.7;
  }
  wave(runner: Runner) { this.waveAge = 0; U.uWave.value.set(runner.x, runner.y, 0, 0); this.pulse = 1.6; }

  reset(runner: Runner) {
    this.roll = this.rollTo = (runner.face * Math.PI) / 2;
    this.rollV = this.shake = this.pulse = 0;
    this.camPos.set(runner.x, runner.y);
    this.fall.set(0, 0, 0);
    this.waveAge = 9;
  }

  die(cause: "crash" | "void", runner: Runner) {
    const n = UP[runner.face];
    this.fall.set(0, 0, 0);
    if (cause === "crash") { this.lift.set(n[0] * 9 + (Math.random() - 0.5) * 6, n[1] * 9, 9); this.shake = 1.4; this.pulse = 1.8; }
    else this.lift.set(-n[0] * 14, -n[1] * 14, -14);
  }

  render(v: View, dt: number, time: number) {
    this.pace(dt);
    const { runner, s } = v;
    U.uS.value = s;
    U.uTime.value = time;
    const calm = v.menu;
    U.uBend.value.set(Math.sin(s * 0.0031) * 0.0011 + Math.sin(s * 0.0083 + 2) * 0.0007, Math.sin(s * 0.0047 + 1) * 0.0010 + Math.cos(s * 0.0071) * 0.0006);
    U.uTwist.value = (Math.sin(s * 0.0038 + 0.6) * 0.0026 + Math.sin(s * 0.0013) * 0.0018) * Math.min(1, s / 260 + calm);

    const turn = v.track.turns.find((t) => s < t.s + TURN_LEN + 25) ?? v.track.turns.at(-1);
    if (turn) U.uTurn.value.set(Math.max(-900, s - turn.s), TURN_LEN, turn.dir[0], turn.dir[1]);
    else U.uTurn.value.x = -900;

    this.placeCamera(v, dt, time);
    this.placeHero(v, dt, time);
    this.waveAge += dt;
    U.uWave.value.w = this.waveAge * 85;
    U.uWavePower.value = Math.max(0, 1 - this.waveAge / 1.5);
    (this.ashMat.uniforms.uStreak as { value: number }).value = 0.25 + (runner.dead ? 0 : 1.5);

    this.decks(v.track, s);
    this.obstacles(v, time);
    this.shards(v.track, s, time);
    this.scenery(s, time);
    this.lights(v, time);
    for (const p of Object.values(this.pools)) p.flush();

    const sun = this.sun.clone().project(this.camera);
    this.pulse *= Math.exp(-dt * 3.2);
    this.flash *= Math.exp(-dt * 2.4);
    this.shake *= Math.exp(-dt * 5);
    const f = this.post.final.uniforms;
    f.time.value = time;
    f.pulse.value = this.pulse;
    f.flash.value = this.flash;
    f.red.value += ((runner.dead ? 0.9 : runner.hunted > 0 ? 0.45 + 0.2 * Math.sin(time * 9) : 0) - f.red.value) * ease(6, dt);
    f.dim.value += ((runner.dead ? 0.6 : 0) - f.dim.value) * ease(3, dt);
    this.post.glow.value.copy(U.uGlow.value);
    this.post.render(this.scene, this.camera, new THREE.Vector2(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5));
  }
  private sun = new THREE.Vector3();

  private placeCamera(v: View, dt: number, time: number) {
    const { runner } = v, r = RIGHT[runner.face], n = UP[runner.face];
    // a spring that arrives without swinging past
    const k = 95, c = 2 * Math.sqrt(k) * 0.92;
    this.rollV += ((this.rollTo - this.roll) * k - this.rollV * c) * dt;
    this.roll += this.rollV * dt;
    // follows the runner, hops only partly, and hangs over their head whichever way that is
    const u = runner.u * 0.8, hop = Math.max(-1, runner.h), h = (hop < 2.4 ? hop * 0.72 : hop - 0.67) - H;
    const tx = r[0] * u + n[0] * h, ty = r[1] * u + n[1] * h;
    const e = ease(runner.dead ? 2 : 17, dt);
    this.camPos.x += (tx - this.camPos.x) * e;
    this.camPos.y += (ty - this.camPos.y) * e;
    const up = new THREE.Vector3(-Math.sin(this.roll), Math.cos(this.roll), 0);
    const inside = (a: number) => Math.max(0.8 - H, Math.min(H - 0.8, a));
    const eyeX = inside(this.camPos.x + up.x * 3.5), eyeY = inside(this.camPos.y + up.y * 3.5);
    const right = new THREE.Vector3(up.y, -up.x, 0);
    const cam = this.camera, tall = Math.max(0, 1 - cam.aspect);
    const shake = this.shake * 0.35, t = time * 40;
    const orbit = v.menu * 0.9;
    cam.position.set(eyeX, eyeY, 7.4 + tall * 2.5);
    cam.position.addScaledVector(right, Math.sin(t) * shake + Math.sin(time * 0.21) * orbit * 2.2).addScaledVector(up, Math.cos(t * 1.3) * shake + tall * 1.4 + orbit * 0.5);
    cam.up.copy(up).applyAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(time * 0.17) * 0.3 * v.menu + Math.sin(time * 0.6) * 0.008);
    const look = new THREE.Vector3(eyeX, eyeY, -16).addScaledVector(up, -2.1);
    // glances round the corner
    const corner = bend(new THREE.Vector3(0, 0, -34));
    look.x += corner.x * 0.4;
    look.y += corner.y * 0.4;
    cam.lookAt(look);
    cam.fov = 66 + tall * 20 + this.pulse * 9 + Math.min(10, v.s / 700) * (1 - v.menu);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.sun.copy(bend(new THREE.Vector3(0, 0, -210)));
    U.uLightDir.value.copy(this.sun).sub(cam.position).normalize();
  }

  private placeHero(v: View, dt: number, time: number) {
    const { runner } = v, root = this.hero.root, n = UP[runner.face];
    // upright on the screen at all times: it is the world that turns
    const turning = Math.abs(this.rollTo - this.roll) > 0.5;
    const pose: Pose = runner.dead ? "fall" : runner.slide > 0 ? "slide" : runner.grounded ? "run" : turning ? "turn" : "air";
    const lean = (laneU(runner.lane) - runner.u) * -0.075;
    if (runner.dead) {
      this.lift.x -= n[0] * 16 * dt; this.lift.y -= n[1] * 16 * dt;
      this.fall.addScaledVector(this.lift, dt * 0.55);
    }
    const mid = 0.9;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.roll + lean);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), runner.dead ? v.deadFor * 5 : 0));
    const off = new THREE.Vector3(0, -mid, 0).applyQuaternion(q);
    root.position.set(runner.x + n[0] * mid, runner.y + n[1] * mid, 0).add(off).add(this.fall);
    root.quaternion.copy(q);
    root.scale.setScalar(1.08);
    this.hero.animate(dt, pose, 17 + v.s * 0.0008, runner.charge >= CHARGE, time);
    U.uFeet.value.set(runner.x, runner.y, 0).add(this.fall);
    U.uUp.value.set(n[0], n[1], 0);
  }

  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  /** A place on a face: u across, h above it, z towards the viewer. */
  private on(face: Face, u: number, h: number, z: number) {
    const r = RIGHT[face], n = UP[face];
    this.p.set(r[0] * u + n[0] * (h - H), r[1] * u + n[1] * (h - H), z);
    return this.m.compose(this.p, FACE_Q[face], this.one);
  }

  private decks(track: Track, s: number) {
    const back = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -MOD);
    // what stands on the line between two tracks: 0 nothing, 1 a joint, 2 a rim to the right, 3 to the left
    const line = (mask: number, i: number) => {
      const left = i > 0 && (mask >> (i - 1)) & 1, right = i < 3 && (mask >> i) & 1;
      return left && right ? 1 : left ? 2 : right ? 3 : 0;
    };
    for (let k = Math.floor((s - 13) / MOD); k < (s + VIEW) / MOD; k++) {
      for (let f = 0; f < 4; f++) {
        const face = f as Face, mask = track.tracks(face, k);
        if (!mask) continue;
        const h = hash(k * 4 + f), z = s - k * MOD, before = track.tracks(face, k - 1), after = track.tracks(face, k + 1);
        for (let lane = 0; lane < 3; lane++) {
          if (!((mask >> lane) & 1)) continue;
          this.on(face, laneU(lane), 0, z);
          this.pools.strip.add(this.m, hash(k * 4 + f + lane * 0.37), 0.6);
          if (!((before >> lane) & 1)) this.pools.stripEnd.add(this.m, h);
          if (!((after >> lane) & 1)) this.pools.stripBrink.add(this.m, h);
        }
        for (let i = 0; i < 4; i++) {
          const kind = line(mask, i);
          if (!kind) continue;
          this.on(face, i * 4 - 6, 0, z);
          if (kind === 1) { this.pools[h < 0.45 ? "joint0" : h < 0.75 ? "joint1" : "joint2"].add(this.m, h, 0.6); continue; }
          const starts = line(before, i) !== kind, ends = line(after, i) !== kind;
          if (starts) this.pools[kind === 2 ? "rimEndR" : "rimEndL"].add(this.m, h);
          if (kind === 3) this.m.multiply(back);
          this.pools[h < 0.75 ? "rim" : "rimLamp"].add(this.m, h);
          if (ends) this.pools.rimBrink.add(this.m, h);
        }
      }
    }
  }

  private flareAt(m: THREE.Matrix4, x: number, y: number, z: number, size: number, accent: number, power: number) {
    const p = new THREE.Vector3(x, y, z).applyMatrix4(m);
    this.pools.flare.add(new THREE.Matrix4().makeScale(size, size, size).setPosition(p), accent, power);
  }

  /** Cars from the nose back; m puts the nose at the origin looking along +z. Returns the first car as drawn. */
  private consist(m: THREE.Matrix4, cars: number, seed: number, lit: "head" | "tail" | "off"): THREE.Matrix4 {
    const step = new THREE.Matrix4().makeTranslation(0, 0, -15), at = m.clone();
    let first = m;
    for (let i = 0; i < cars; i++) {
      const car = bendRigid(at, -7);
      if (i === 0) first = car;
      this.pools.car.add(car, hash(seed + i), lit === "off" ? 0.25 : 1);
      at.multiply(step);
    }
    m = first;
    if (lit === "tail") {
      this.pools.tail.add(m, hash(seed));
      for (const x of [-0.95, 0.95]) this.flareAt(m, x, 0.95, 0.15, 1.4, 1, 0.8);
      return m;
    }
    this.pools.nose.add(m, hash(seed), lit === "head" ? 1 : 0.06);
    if (lit === "off") return m;
    for (const x of [-0.92, 0.92]) this.flareAt(m, x, 0.97, 0.2, 3.6, 0, 1.1);
    for (const x of [-0.76, 0.76]) this.flareAt(m, x, 2.94, 0.15, 0.9, 1, 0.9);
    const b = m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.95, 0.1));
    this.pools.beam.add(b, 0, 1);
    return m;
  }

  private lamps: { p: THREE.Vector3; d: THREE.Vector3 | null; reach: number; c: [number, number, number]; near: number }[] = [];

  private obstacles(v: View, time: number) {
    const { s, phase, track, runner } = v;
    this.lamps.length = 0;
    const head = (m: THREE.Matrix4) => {
      const p = new THREE.Vector3(0, 1.3, 0.6).applyMatrix4(m), d = new THREE.Vector3(0, -0.09, 1).transformDirection(m);
      if (p.z < 25 && p.length() < 230) this.lamps.push({ p, d, reach: 62, c: [5.2, 4.9, 4.3], near: Math.hypot(p.x, p.y, p.z + 15) });
    };
    for (const o of track.obstacles) {
      const z = s - near(o, phase);
      if (z < -VIEW || z > 40 + o.len) continue;
      if (o.kind === "cross") { this.crossing(o, v, head); continue; }
      const m = this.on(o.face, laneU(o.lane), 0, z).clone();
      if (o.blown) this.blow(m, o, runner);
      const seed = o.id * 7.3;
      switch (o.kind) {
        case "train": {
          const drawn = this.consist(m, o.cars, seed, o.rate > 0 ? "head" : o.rate < 0 ? "tail" : "off");
          if (o.rate > 0) head(drawn);
          break;
        }
        case "low": this.pools.low.add(m, hash(seed)); this.flareAt(bendRigid(m), 0, 1, 0.1, 2.2, 1, 0.35); break;
        case "high": this.pools.high.add(m, hash(seed)); break;
        case "ramp": this.pools.ramp.add(m, hash(seed), 0.8 + 0.5 * Math.sin(time * 6)); break;
      }
    }
  }

  private blow(m: THREE.Matrix4, o: Obstacle, runner: Runner) {
    const t = o.blown, p = new THREE.Vector3().setFromMatrixPosition(m);
    const out = new THREE.Vector3(p.x - runner.x, p.y - runner.y, 0);
    if (out.lengthSq() < 1) out.set(UP[runner.face][0], UP[runner.face][1], 0);
    out.normalize().multiplyScalar(70 * t + 30 * t * t).setZ(-60 * t);
    const spin = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(t * (hash(o.id) * 4 + 1), t * (hash(o.id + 1) - 0.5) * 6, t * 3));
    m.multiply(spin).setPosition(p.add(out));
  }

  private crossing(o: Obstacle, v: View, head: (m: THREE.Matrix4) => void) {
    const mid = (o.axis === "x" ? o.rect[2] + o.rect[3] : o.rect[0] + o.rect[1]) / 2;
    const z = v.s - o.m - o.len / 2, inward = mid > 0.1 ? -1 : 1;
    const up = o.axis === "x" ? new THREE.Vector3(0, inward, 0) : new THREE.Vector3(inward, 0, 0);
    const dir = o.axis === "x" ? new THREE.Vector3(o.dir, 0, 0) : new THREE.Vector3(0, o.dir, 0);
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, dir), up, dir);
    const c = crossAt(o, v.phase) + (o.dir * o.span) / 2;
    const base = mid - inward * (TRAIN_H / 2);
    m.setPosition(o.axis === "x" ? c : base, o.axis === "x" ? base : c, z);
    if (o.blown) this.blow(m, o, v.runner);
    // outside the shaft it is hidden by the decks, or simply flies past
    if (Math.abs(c) < 160) { const drawn = this.consist(m, o.cars, o.id * 3.1, "head"); if (Math.abs(c) < 30) head(drawn); }
    for (const f of (o.axis === "x" ? [1, 3] : [0, 2]) as Face[]) {
      const u = mid * (o.axis === "x" ? RIGHT[f][1] : RIGHT[f][0]);
      if (!v.track.hasTrack(f, laneAt(u), o.m + 1.5)) continue;
      this.pools.portal.add(this.on(f, u, 0, z), 0.5, 1);
    }
  }

  private shards(track: Track, s: number, time: number) {
    const q = new THREE.Quaternion(), m = new THREE.Matrix4(), axis = new THREE.Vector3(0.2, 1, 0).normalize();
    for (const c of track.coins) {
      if (c.taken || c.s < s - 1.5 || c.s > s + 190) continue;
      q.setFromAxisAngle(axis, time * 3 + c.s * 0.35);
      m.compose(this.p.set(c.x, c.y, s - c.s), q, this.one);
      this.pools.shard.add(m, 0, 0.8);
    }
  }

  private scenery(s: number, time: number) {
    const m = new THREE.Matrix4(), x = new THREE.Vector3(), p = new THREE.Vector3(), fwd = new THREE.Vector3();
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
        m.makeBasis(x, c.up, fwd).scale(this.p.setScalar(c.scale)).setPosition(p);
        bendRigid(m, -7, m, true);
        this.pools.car.add(m, hash(c.seed + i), c.scale > 6 ? 0.7 : 1.3, 0.35);
        if (c.deep && place === 5) {
          this.pools.nose.add(m, 0, 1);
          if (c.scale < 1.6) for (const e of [-0.92, 0.92]) this.flareAt(m, e, 0.97, 0.2, 3.4 * c.scale + 0.5, 0, 0.9);
        }
      }
    }
    const e = new THREE.Euler(), q = new THREE.Quaternion();
    for (const r of this.rocks) {
      const z = mod(r.p.z + s, 260) - 230;
      q.setFromEuler(e.set(time * 0.2 * (r.seed - 0.5) + r.seed * 9, time * 0.15 + r.seed * 20, 0));
      m.compose(bend(p.set(r.p.x, r.p.y + Math.sin(time * 0.4 + r.seed * 30) * 0.7, z), true), q, this.p.setScalar(r.r));
      this.pools.rock.add(m, r.seed);
    }
  }

  private lights(v: View, time: number) {
    const { runner } = v, n = UP[runner.face], a = U.uAccent.value;
    this.lamps.sort((x, y) => x.near - y.near);
    const list = this.lamps.slice(0, LIGHTS - 2);
    const glow = 0.45 + (runner.charge >= CHARGE ? 0.3 : 0) + this.pulse * 3;
    list.push({ p: new THREE.Vector3(runner.x + n[0] * 1.5, runner.y + n[1] * 1.5, 0.9), d: null, reach: 8, c: [a.r * glow, a.g * glow, a.b * glow], near: 0 });
    if (runner.hunted > 0) {
      const k = Math.min(1, runner.hunted) * (5 + 2 * Math.sin(time * 14));
      list.push({ p: new THREE.Vector3(runner.x + n[0] * 3, runner.y + n[1] * 3, 14), d: null, reach: 60, c: [k, k * 0.08, k * 0.04], near: 0 });
    }
    for (let i = 0; i < LIGHTS; i++) {
      const l = list[i];
      if (!l) { U.uLPos.value[i].w = 0; continue; }
      U.uLPos.value[i].set(l.p.x, l.p.y, l.p.z, l.reach);
      U.uLDir.value[i].set(l.d?.x ?? 0, l.d?.y ?? 0, l.d?.z ?? 0, l.d ? 1 : 0);
      U.uLCol.value[i].set(...l.c);
    }
  }
}
