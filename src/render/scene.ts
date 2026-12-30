import * as THREE from "three";
import type { Music } from "../music/score";
import { type Face, H, laneAt, laneU, MOD, RIGHT, rollTo, TRAIN_H, UP } from "../sim/frame";
import { crossAt, near, type Obstacle } from "../sim/obstacle";
import { BEAT, CHARGE, COIN, type Input, type Runner } from "../sim/runner";
import { type Action, type Track, TURN_LEN } from "../sim/track";
import { City } from "./city";
import type { Pose } from "./hero";
import { Shadow, SKY } from "./lit";
import { TONES } from "./neon";
import { ease, flareAt, hash, Pool } from "./pool";
import { Post, SOLID } from "./post";
import { store } from "../store";
import { ASKED, CUTS, DENSITY, EDGES, LITE, STATS, TUNE } from "./quality";
import { bend, bendRigid, emerged, END, FILM, LIGHTS, U } from "./shader";

const LAMPS = LITE ? 5 : LIGHTS; // how many lights fall on a surface at once
const SPOT = 0.86; // the cosine of half a headlight's cone: outside it there is none of its light
const FACE_Q = [0, 1, 2, 3].map((f) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (f * Math.PI) / 2));
const Z = new THREE.Vector3(0, 0, 1);
const SPIN = new THREE.Vector3(0.2, 1, 0).normalize();
/** Which way the chevrons of a cue point for each key. */
const TURNED = Object.fromEntries((["up", "left", "down", "right"] as Input[]).map((k, i) => [k, new THREE.Matrix4().makeRotationZ((i * Math.PI) / 2)])) as Record<Input, THREE.Matrix4>;

/** `s` is how far the run is, `t` how long it has lasted by its own clock: the one the music is counted on. */
/** Seconds the light of a blink lasts. */
const BLINK = 0.22;
/** Seconds a sign flares for when its move is made in time. */
const FLARE = 0.32;
export interface View { track: Track; runner: Runner; music: Music; s: number; t: number; phase: number; menu: number; deadFor: number }

/** How much sharper or softer the picture gets at a time, in pixels to a point of the page. */
const STEP = 0.25;
/** Milliseconds between two pictures at sixty a second; a picture that takes nearly all of them is made in time, and one that takes two thirds leaves the chip room to cool. */
const SLOT = 1000 / 60, HOLD = SLOT * 0.93, COOL = (SLOT * 2) / 3;
/**
 * The same room to cool for a scene drawn straight to the screen. Its timing tells more of what it takes: beside the
 * film's own picture there is work in the phone that no timing of ours sees. Measured on one phone in watts, with
 * the game playing itself, three quarters of the slot drawn straight took no more than two thirds took with the film.
 */
const BARE = SLOT * 0.75;
export class Stage {
  readonly gl: THREE.WebGLRenderer;
  readonly post: Post;
  shake = 0;
  pulse = 0;
  flash = 0;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1200);
  private shadow = new Shadow();
  private roll = 0; // where the camera's up points, radians
  private rollTo = 0;
  private rollV = 0;
  /** What a quick move leaves behind it: a stretch or a squash, a lean, and the height the eye has got to. */
  private pop = 0;
  private tilt = 0;
  private hop = 0;
  /** A quick step aside is a blink: she is gone from one track and on the next. Where from and to, and how long ago. */
  private blinks: { x0: number; y0: number; x1: number; y1: number; age: number }[] = [];
  /** Signs whose moves were made in time: how near the beat, 0 to 1, and for how long each has flared. */
  private struck = new Map<Action, { near: number; age: number }>();
  private wasU = 0;
  private wasFace = -1;
  private skyRoll = 0; // the sky follows gravity too, only later
  private camPos = new THREE.Vector2(0, -3);
  private waveAge = 9;
  /** Pixels of the picture to one point of the page: the most the screen is given, the fewest, and how many now. */
  private whole = Math.min(devicePixelRatio, DENSITY); // all that the screen may be given
  private top = this.whole; // and what this device is given of it: see `spare`
  private bottom = Math.min(1.1, this.top * 0.64); // never so few that pixels show
  private price: number[] = []; // what a picture cost when it was timed: milliseconds at the fewest pixels and at all of them
  private density = ASKED ? this.top : Math.min(this.top, Math.max(this.bottom, Number(store.get("density")) || this.top));
  /** A phone's picture has its edges smoothed once it has all its pixels and time to spare: the last step up, and the first one down. */
  private edged = LITE && EDGES > 0 && !ASKED && this.density === this.top && store.get("edges") === "1";
  private slow = 0;
  private spent = 1 / 60; // how long a picture takes of late, seconds
  private calm = 0; // seconds since pictures last came late
  private tried = Infinity; // seconds since the picture was last made sharper
  private wait = 15; // how long it has to be calm before a sharper picture is tried
  private fall = new THREE.Vector3();
  /** For looking at her from anywhere: turn round her, tilt, distance, height of what is looked at. */
  spy: number[] | null = null;
  private lift = new THREE.Vector3();

  /** The city comes with four megabytes of pictures; nothing is shown before they are there. */
  static async load(canvas: HTMLCanvasElement) {
    const gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    return new Stage(gl, await City.load(gl));
  }

  private constructor(gl: THREE.WebGLRenderer, private world: City) {
    this.gl = gl;
    if (STATS) gl.info.autoReset = false;
    this.post = new Post(gl);
    this.scene.add(world.group);
    this.setLight(0, 1);
    const solid = Object.values(world.pools).filter((p) => !p.unseen && (p.mesh.material as THREE.ShaderMaterial).fragmentShader?.includes("DEPTH_ONLY"));
    for (const p of solid) { p.deep = true; p.mesh.layers.enable(SOLID); }
    this.solid = solid.map((p) => p.mesh);
    this.edges();
    this.tune();
  }

  resize() {
    const w = innerWidth, h = innerHeight, dpr = this.density, shown = TUNE.native && TUNE.post ? Math.max(dpr, devicePixelRatio) : dpr;
    this.gl.setPixelRatio(1);
    this.gl.setSize(Math.round(w * shown), Math.round(h * shown), false);
    this.post.size(this.made.x = Math.round(w * dpr), this.made.y = Math.round(h * dpr));
    // a phone's picture is enlarged whoever does it, the last pass or the browser: either way it is given back the edge that takes
    this.post.crisp.value = Math.min(1.2, ((LITE ? Math.max(dpr, devicePixelRatio) : shown) / dpr - 1) * 1.1);
    this.camera.aspect = w / h;
  }

  /**
   * Gives up sharpness before it gives up smoothness, and takes it back when there is time to spare.
   * `lag` is how long the last picture took, or 0 if it was held back on purpose. A picture that comes
   * in time says nothing of how much time was left, so the only way to know is to try: after a calm
   * while the picture is made a step sharper, and if it then comes late the step is taken back at once.
   * A step that did not hold for a minute is not tried again for twice as long.
   */
  private pace(lag: number) {
    if (!lag) return;
    this.slow += ((lag > 1 / 45 ? 1 : 0) - this.slow) * 0.02;
    this.spent += (lag - this.spent) * 0.1;
    this.calm = this.slow < 0.06 ? this.calm + lag : 0;
    this.tried += lag;
    if (this.tried >= 60 && this.tried - lag < 60) this.wait = Math.max(15, this.wait / 2); // it held
    if (this.slow > (this.tried < 8 ? 0.25 : 0.4) && (this.density > this.bottom || this.edged)) {
      if (this.tried < 60) { this.wait = Math.min(600, this.wait * 2); this.tried = Infinity; }
      this.sharpen(-STEP * (this.spent > 1 / 28 ? 3 : this.spent > 1 / 40 ? 2 : 1)); // far too slow: down by more than a step at once
    }
    else if (this.calm > this.wait && (this.density < this.top || (LITE && EDGES > 0 && TUNE.post && !this.edged && this.top === this.whole))) { this.sharpen(STEP); this.tried = 0; }
  }
  private sharpen(by: number) {
    if (by > 0 && this.density >= this.top) this.edged = true;
    else {
      if (this.edged) { this.edged = false; by += STEP; } // the edges go first
      this.density = Math.min(this.top, Math.max(this.bottom, this.density + by));
    }
    this.slow = this.calm = 0;
    if (!ASKED) { store.set("density", String(this.density)); store.set("edges", this.edged ? "1" : "0"); }
    this.edges();
    this.resize();
  }
  /**
   * A device that cannot make a picture of all its pixels in time is not driven to the most it can
   * just manage: that keeps its chip busy all the time, and a phone hot in the hand. It is given the
   * pixels that leave a third of the time between two pictures free. `low` and `high` are the
   * milliseconds a picture took with the fewest pixels and with all of them, timed one after another
   * with nothing waited for, which is the chip at its fastest: what a picture takes in a run says
   * nothing of the room left, since a chip with time to spare is slowed until its work fills it.
   * A device that makes the whole picture in time keeps all of it, and one that nearly does is
   * given nearly as long.
   *
   * A picture of fewer pixels than the screen has is enlarged: by the last pass, which works for
   * every pixel of the screen however few the scene has, or by the browser, for nothing. `plain` is
   * the fewest pixels timed the second way: where the last pass takes a good part of the time, that
   * time is spent on pixels of the scene itself instead, which show more than its finer enlarging.
   *
   * `mid` is the time at `half` pixels to a point, between the two: a picture does not get dearer
   * evenly with its pixels, and a line from the fewest to all of them gives up some that are there.
   *
   * `direct` says the times are those of a scene drawn straight to the screen, with no film developed
   * after it: a phone that cannot hold all its pixels with the film is timed that way and plays that
   * way. Measured on one, the film with its bloom, its shade in corners and its smoothing took a
   * fifth of the chip's work at any size, and the pixels that buys show more than they do.
   */
  spare(cost: { low: number; high: number; plain?: number; mid?: number; half?: number; direct?: boolean }) {
    if (cost.direct) TUNE.post = false;
    const { high, plain = 0, half = 0 } = cost;
    const byBrowser = plain > 0 && TUNE.native && high > HOLD && plain <= cost.low * 0.94;
    if (byBrowser) TUNE.native = false;
    const low = Math.min(high, byBrowser ? plain : cost.low), mid = Math.min(high, cost.mid ?? 0);
    // A phone that gave up the film for pixels works at its limit, and it was timed cold, a moment after the page opened:
    // it gets its cool share whatever it can just manage. Timed cold, one made all its pixels in time, and warm it did not.
    const hold = cost.direct ? BARE : HOLD, may = cost.direct ? BARE : COOL + (HOLD - COOL) * Math.max(0, 1 - (high - HOLD) / 4);
    // pixels against time, in steps from the fewest to all of them: the most pixels that still cost no more than may be spent
    const steps: [number, number][] = [[this.bottom ** 2, low], ...(mid > 0 && half > this.bottom && half < this.whole ? [[half ** 2, Math.max(mid, low)] as [number, number]] : []), [this.whole ** 2, high]];
    let most = this.whole ** 2;
    if (high > hold && cost.direct && steps.length === 3 && high > low) {
      // on a phone the three times scatter by a fifth from one page load to the next, the one in the middle most:
      // a straight line laid through all three is steadier than the two steps the answer falls between
      const mean = (low + mid + high) / 3, centre = (steps[0][0] + steps[1][0] + steps[2][0]) / 3, slope = (high - low) / (steps[2][0] - steps[0][0]);
      most = Math.min(most, Math.max(steps[0][0], centre + (may - mean) / slope));
    } else if (high > hold) {
      most = steps[0][0];
      for (let i = 0; i + 1 < steps.length; i++) {
        const [p0, t0] = steps[i], [p1, t1] = steps[i + 1];
        if (may >= t1) most = p1; else if (may > t0) { most = p0 + ((may - t0) / (t1 - t0)) * (p1 - p0); break; } else break;
      }
    }
    this.price = [low, high];
    this.top = Math.min(this.whole, Math.max(this.bottom, Math.sqrt(most)));
    if (this.top < this.whole || !TUNE.post) this.edged = false;
    this.density = ASKED ? this.top : Math.min(this.top, Math.max(this.bottom, Number(store.get("density")) || this.top));
    this.edges();
    this.tune();
  }
  /** Whether a picture that takes so many milliseconds with all its pixels is made in time. */
  holds(high: number) { return high <= HOLD; }
  /** The fewest pixels and all of them, for timing a picture at both. */
  get span() { return [this.bottom, this.whole]; }
  /** A phone's scene is made with as many looks at an edge as it has got to. */
  private edges() { if (LITE) { TUNE.samples = this.edged ? EDGES : 0; this.post.remake(); } }
  /** What the last picture cost, for `?stats=1`. */
  get cost() {
    const { render } = this.gl.info, size = this.made;
    return { width: size.x, height: size.y, density: this.density, top: this.top, whole: this.whole, price: this.price, triangles: render.triangles, calls: render.calls, edges: TUNE.samples, native: TUNE.native, direct: !TUNE.post };
  }

  /** The light of a place: `depth` counts kilometres, and towards the end of each the next light comes on. */
  setLight(depth: number, k: number) { this.world.light(depth, k); }

  /** Called when gravity turns; by = quarters. */
  shift(by: -1 | 1 | 2, runner: Runner) {
    const a = by === 2 ? (runner.u <= 0 ? Math.PI : -Math.PI) : (by * Math.PI) / 2;
    this.rollTo = rollTo(runner.face, this.rollTo, a);
    this.waveAge = 0;
    U.uWave.value.set(runner.x, runner.y, 0, 0);
    this.pulse = by === 2 ? 1 : 0.7;
  }
  /** The runner made a move: in time or not. */
  beat(on: boolean) { this.world.disc.hit(on); if (on) this.pulse = Math.max(this.pulse, 0.16); else this.shake = Math.max(this.shake, 0.3); }
  /** The move a sign asked for was made in time: the sign flares, the brighter the nearer the beat. `near` is 1 on the beat and 0 at the edge of what is in time. */
  hit(a: Action, near: number) { this.struck.set(a, { near: Math.max(0, Math.min(1, near)), age: 0 }); this.pulse = Math.max(this.pulse, 0.1 + 0.32 * near * near); }
  /** A quick move was made. It is over at once; what is seen after it is its inertia: she is stretched a little by a jump and pressed down by a slide. */
  moved(kind: "jump" | "slide") { this.pop = kind === "jump" ? 1 : -1; }
  /** A note was picked up. */
  took(tone: number) { this.world.disc.took(tone); this.bursts.push({ tone, age: 0 }); this.pulse = Math.max(this.pulse, 0.4); this.tone = tone; }
  /** How hard it rains, 0 to 1. */
  get rain() { return this.world.rainfall; }
  private bursts: { tone: number; age: number }[] = [];
  private tone = 2; // the colour of the last note taken
  wave(runner: Runner) { this.waveAge = 0; U.uWave.value.set(runner.x, runner.y, 0, 0); this.pulse = 1.6; }

  reset(runner: Runner) {
    this.roll = this.rollTo = this.skyRoll = (runner.face * Math.PI) / 2;
    this.rollV = this.shake = this.pulse = this.pop = this.tilt = this.hop = 0;
    this.blinks.length = 0; this.struck.clear(); this.wasFace = -1;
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

  render(v: View, dt: number, time: number, lag = 0) {
    this.pace(lag);
    if (STATS) this.gl.info.reset(); // counted over the whole picture, not over its last pass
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
    Pool.eye.copy(this.camera.position);
    Pool.view.setFromProjectionMatrix(this.m.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    this.placeHero(v, dt, time);
    this.waveAge += dt;
    U.uWave.value.w = this.waveAge * 85;
    U.uWavePower.value = Math.max(0, 1 - this.waveAge / 1.5);

    U.uHalo.value = this.world.halo;
    this.skyRoll += (this.roll - this.skyRoll) * ease(1.3, dt);
    SKY.uSky.value.setFromMatrix4(new THREE.Matrix4().makeRotationZ(-this.skyRoll));
    SKY.uSun.value.copy(this.world.sun).normalize().applyAxisAngle(Z, this.skyRoll);

    this.decks(v.track, s);
    this.obstacles(v, time);
    this.notes(v, dt);
    this.world.disc.update(v.music, v.t, dt, U.uFog.value);
    this.world.scenery(s, time);
    this.lights(v, time);
    const pools = Object.values(this.pools);
    for (const p of pools) p.flush();
    if (TUNE.shadow) this.shadow.render(this.gl, this.scene, pools, this.hero, this.world.group.children.filter((o) => o.userData.air));

    const heart = this.p.setFromMatrixPosition(this.world.disc.mesh.matrix).sub(this.camera.position), away = heart.length();
    U.uHeart.value.set(heart.x / away, heart.y / away, heart.z / away, this.world.disc.reach / away);
    const sun = this.p.copy(this.camera.position).addScaledVector(SKY.uSun.value, 500).project(this.camera);
    if (sun.z > 1) sun.set(-9, -9, 0); // behind the camera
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
    this.post.expo.value = this.world.expo;
    // a picture drawn straight to the screen is developed by its own surfaces: they are told what the last pass would have been
    FILM.uFilm.value.set(1 / this.made.x, 1 / this.made.y, this.world.expo, (time % 1) * 61);
    FILM.uMood.value.set(f.red.value, f.dim.value, this.flash, 0);
    FILM.uShine.value.copy(U.uGlow.value).multiplyScalar(0.8);
    this.post.rush.value += ((runner.dead ? 0 : 1 - calm * 0.7) - this.post.rush.value) * ease(5, dt);
    this.post.render(this.scene, this.camera, this.sunAt.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5), this.solid);
  }
  private sunAt = new THREE.Vector2();
  /** The size the scene is made in; the screen may be shown a larger picture of it. */
  private made = new THREE.Vector2();
  /** The track, the trains and the houses: all that hides what lies behind it. */
  private solid: THREE.Mesh[] = [];

  /** The picture is made as `TUNE` says now, with `density` pixels to a point of the page: for the probe, and when a device has been timed. */
  tune(density = this.density) {
    this.density = Math.min(devicePixelRatio, density);
    this.post.remake();
    const asked = new Set<string>([...TUNE.cut.map((c) => CUTS[c]), ...(TUNE.plain ? ["PLAIN"] : [])]);
    for (const m of this.solid) {
      const mat = m.material as THREE.ShaderMaterial;
      for (const name of ["PLAIN", ...Object.values(CUTS)]) if (!!mat.defines[name] !== asked.has(name)) { if (asked.has(name)) mat.defines[name] = 1; else delete mat.defines[name]; mat.needsUpdate = true; }
      m.layers.set(TUNE.things ? 0 : 2); if (TUNE.things) m.layers.enable(SOLID);
    }
    this.world.slant(TUNE.slant);
    // with no pass after it, every surface develops its own light: lights laid over the picture leave the flash and the grain to what is under them
    this.scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (!mat?.fragmentShader?.includes("vec3 pack(")) return;
      const want = TUNE.post ? undefined : mat.transparent ? 2 : 1;
      if (mat.defines.DIRECT !== want) { if (want) mat.defines.DIRECT = want; else delete mat.defines.DIRECT; mat.needsUpdate = true; }
    });
    this.resize();
  }
  /** For the probe: what draws the picture, as the browser names it. */
  get chip() {
    const c = this.gl.getContext(), names = c.getExtension("WEBGL_debug_renderer_info");
    return String(names ? c.getParameter(names.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER));
  }
  /** For the probe: waits until the picture is really made, and not only asked for. */
  finish() { const c = this.gl.getContext(); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, this.dot); }
  private dot = new Uint8Array(4);
  private get pools() { return this.world.pools; }
  private get hero() { return this.world.hero; }

  private placeCamera(v: View, dt: number, time: number) {
    const { runner } = v, r = RIGHT[runner.face], n = UP[runner.face];
    // a spring that arrives without swinging past
    const k = 95, c = 2 * Math.sqrt(k) * 0.92;
    this.rollV += ((this.rollTo - this.roll) * k - this.rollV * c) * dt;
    this.roll += this.rollV * dt;
    // follows the runner, hops only partly, and hangs over their head whichever way that is
    // quick moves are over in a moment: the eye goes less than half the way with them, and takes its time
    const quick = runner.quick && !runner.dead;
    this.hop += (Math.max(-1, runner.h) - this.hop) * (quick ? ease(7, dt) : 1);
    const u = runner.u * (quick ? 0.4 : 0.8), hop = this.hop, h = (hop < 2.4 ? hop * (quick ? 0.3 : 0.72) : hop - 0.67) - H;
    const tx = r[0] * u + n[0] * h, ty = r[1] * u + n[1] * h;
    const e = ease(runner.dead ? 2 : quick ? 8 : 17, dt);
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
    if (this.spy) {
      const [yaw, pitch, far, high] = this.spy, c = new THREE.Vector3(runner.x + n[0] * high, runner.y + n[1] * high, 0).add(this.fall);
      cam.position.copy(c).addScaledVector(right, Math.sin(yaw) * Math.cos(pitch) * far).addScaledVector(up, Math.sin(pitch) * far).addScaledVector(Z, Math.cos(yaw) * Math.cos(pitch) * far);
      cam.up.copy(up); cam.lookAt(c); cam.fov = 30;
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  private placeHero(v: View, dt: number, time: number) {
    const { runner } = v, hero = this.hero, root = hero.figure, n = UP[runner.face], across = RIGHT[runner.face];
    // upright on the screen at all times: it is the world that turns
    const turning = Math.abs(this.rollTo - this.roll) > 0.5;
    const pose: Pose = runner.dead ? "fall" : runner.slide > 0 ? "slide" : runner.grounded ? "run" : turning ? "turn" : runner.quick ? "tuck" : "air";
    let lean = (laneU(runner.lane) - runner.u) * -0.075 * (1 + 1.3 * hero.ride);
    if (runner.quick) {
      // she is on the next track between two pictures. What shows that she went: a streak of light from where she was, a flash where she is, and a lean she comes out of
      const by = runner.u - this.wasU;
      if (this.wasFace === runner.face && Math.abs(by) > 2 && !runner.dead) {
        const h = runner.h - H + 0.95, at = (u: number) => [across[0] * u + n[0] * h, across[1] * u + n[1] * h];
        const [x0, y0] = at(this.wasU), [x1, y1] = at(runner.u);
        this.blinks.push({ x0, y0, x1, y1, age: 0 });
        hero.carry(this.p.set(across[0] * by, across[1] * by, 0)); // her plait comes with her: it is not dragged across the tracks
        this.tilt = -0.2 * Math.sign(by);
      }
      this.tilt += (lean - this.tilt) * ease(8, dt);
      lean = this.tilt;
    }
    this.wasU = runner.u; this.wasFace = runner.face;
    this.pop *= Math.exp(-dt * 9);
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
    const pop = runner.dead ? 0 : this.pop;
    root.scale.set(1.05 * (1 - 0.04 * pop), 1.05 * (1 + (pop > 0 ? 0.06 : 0.1) * pop), 1.05);
    const since = (i: number) => Math.max(0, v.t - v.music.last[i]), board = runner.charge >= CHARGE && !runner.dead;
    hero.update({
      dt, time, pose, quick: runner.quick, step: v.t / BEAT, board, dead: runner.dead, up: this.up.set(-Math.sin(this.roll), Math.cos(this.roll), 0),
      glow: v.music.levels.map((l, i) => (l ? 0.3 + 0.2 * l + 1.3 * Math.exp(-since(i) * 5) : 0)),
      kick: Math.max(Math.exp(-since(6) * 6), ...this.blinks.map((b) => 1.2 * Math.exp(-b.age * 14))), // she arrives lit
    });
    this.world.trail.update(v.s, runner.x + n[0] * hero.hover, runner.y + n[1] * hero.hover, across[0], across[1], board && hero.ride > 0.7);
    U.uFeet.value.set(runner.x, runner.y, 0).add(this.fall);
    U.uUp.value.set(n[0], n[1], 0);
  }

  private m = new THREE.Matrix4();
  private up = new THREE.Vector3();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private size = new THREE.Vector3();
  private q = new THREE.Quaternion();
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
    // a lamp post would stand up into a train that crosses low over its deck: where one crosses, the fence has none
    const crossed = new Set<number>();
    for (const o of track.obstacles) {
      if (o.kind !== "cross") continue;
      const c = o.m + o.len / 2, k = Math.floor(c / MOD);
      if (Math.abs(c - (k + 0.5) * MOD) < o.len / 2 + 0.4) crossed.add(k);
    }
    for (let k = Math.floor((s - 13) / MOD); k < (s + END) / MOD; k++) {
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
          this.pools[h < 0.75 || crossed.has(k) ? "rim" : "rimLamp"].add(this.m, h);
          if (ends) this.pools.rimBrink.add(this.m, h);
        }
      }
    }
  }

  /** Cars from the nose back; m puts the nose at the origin looking along +z. Returns the first car as drawn. */
  private consist(m: THREE.Matrix4, cars: number, seed: number, lit: "head" | "tail" | "off"): THREE.Matrix4 {
    const step = new THREE.Matrix4().makeTranslation(0, 0, -15), at = m.clone();
    const front = -m.elements[14], seen = emerged(front); // its lights come on as the train itself comes out of the thing at the end of the track
    let first = m;
    for (let i = 0; i < cars; i++) {
      const far = -at.elements[14];
      if (far < END || i === 0) {
        const car = bendRigid(at, -7);
        if (i === 0) first = car;
        this.pools.car.add(car, hash(seed + i), lit === "off" ? 0.25 : 1, 1, far);
      }
      at.multiply(step);
    }
    m = first;
    if (lit === "tail") {
      this.pools.tail.add(m, hash(seed), 1, 1, front);
      for (const x of [-0.95, 0.95]) flareAt(this.pools.flare, m, x, 0.95, 0.15, 1.4, 1, 0.8 * seen);
      return m;
    }
    this.pools.nose.add(m, hash(seed), lit === "head" ? 1 : 0.06, 1, front);
    if (lit === "off") return m;
    for (const x of [-0.92, 0.92]) flareAt(this.pools.flare, m, x, 0.97, 0.2, 3.6, 0, 1.1 * seen);
    for (const x of [-0.76, 0.76]) flareAt(this.pools.flare, m, x, 2.94, 0.15, 0.9, 1, 0.9 * seen);
    const b = m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.95, 0.1));
    this.pools.beam.add(b, 0, seen);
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
      if (z < -END || z > 40 + o.len) continue;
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
        case "low": this.pools.low.add(m, hash(seed)); flareAt(this.pools.flare, bendRigid(m), 0, 1, 0.1, 2.2, 1, 0.35 * emerged(-z)); break;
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

  private notes(v: View, dt: number) {
    const { track, s, runner } = v, glow = this.pools.glow, m = this.m, kick = Math.exp(-Math.max(0, v.t - v.music.last[6]) * 6);
    const light = (x: number, y: number, z: number, size: number, tone: number, power: number, ring = 0) => {
      bend(this.p.set(x, y, z));
      glow.add(m.makeScale(size, size, size).setPosition(this.p), tone, power, ring);
    };
    // small things are not there all at once either: they grow out of a point over the first metres they are seen for
    const grown = (z: number, from: number) => { const k = Math.min(1, (z + from) / 45); return k * k * (3 - 2 * k); };
    for (const c of track.notes) {
      const z = s - c.s;
      if (c.taken || z > 2 || z < -240) continue;
      if (c.tone === COIN) {
        if (z > -190) { const k = grown(z, 190); this.pools.coin.add(m.compose(this.p.set(c.x, c.y, z), this.q.setFromAxisAngle(SPIN, v.t * 3 + c.s * 0.35), this.size.setScalar(k)), 0, 0.8); }
        continue;
      }
      const k = grown(z, 240);
      m.makeRotationZ(c.s * 0.7 + v.t * 0.5).scale(this.size.setScalar(k)).setPosition(c.x, c.y, z);
      this.pools[`note${c.tone}`].add(m, 0, (0.7 + 0.9 * kick) * k);
      light(c.x, c.y, z, 4.4, c.tone, (0.22 + 0.3 * kick) * k);
    }
    if (track.mode === "beat") { // the beats lie across the way as lines, and each move hangs over the place it is to be made at
      for (const b of track.beats) {
        const z = s - b.s;
        if (z < 1.5 && z > -150) this.pools.line.add(this.on(0, 0, 0, z), 0, (b.half ? 0.14 : 0.6 + 0.4 * kick) * grown(z, 150));
      }
      let lead: number | undefined;
      for (const a of track.actions) {
        const z = s - a.s;
        if (z > 0.6 || z < -170 || this.struck.has(a)) continue;
        const next = a.s === (lead ??= a.s); // two moves asked for at once are both the next one
        const kind = a.input === "up" ? 0 : a.input === "down" ? 1 : 2, tone = [2, 3, 1][kind];
        this.on(a.face, laneU(a.lane), 1.25, z);
        const { x, y } = this.p, k = grown(z, 170);
        this.pools[`cue${kind}`].add(this.m.multiply(TURNED[a.input]).scale(this.size.setScalar(k)), 0, (next ? 1.25 + 0.8 * kick : 0.55) * k);
        light(x, y, z, next ? 5 : 3.4, tone, (next ? 0.3 + 0.3 * kick : 0.14) * k);
      }
    }
    for (const [a, h] of this.struck) {
      // a sign whose move was made in time does not pass by: it opens out where she is, in a burst as bright as the move was exact
      if ((h.age += dt) >= FLARE) { this.struck.delete(a); continue; }
      const k = 1 - h.age / FLARE, p = 0.22 + 0.78 * h.near * h.near, z = Math.min(s - a.s, 0.3);
      const kind = a.input === "up" ? 0 : a.input === "down" ? 1 : 2, tone = [2, 3, 1][kind];
      this.on(a.face, laneU(a.lane), 1.25, z);
      const { x, y } = this.p;
      this.pools[`cue${kind}`].add(this.m.multiply(TURNED[a.input]).scale(this.size.setScalar(1 + (0.35 + 0.9 * p) * (1 - k * k))), 0, (1.4 + 5 * p) * k * k);
      light(x, y, z, 2.4 + 3.8 * p, 6, k * k * k * (0.3 + 1.5 * p));
      light(x, y, z, 1.4 + h.age * (12 + 30 * p), tone, k * k * (0.4 + 1.8 * p), -1);
      light(x, y, z, 4.5 + 5 * p, tone, k * (0.25 + 1.05 * p));
    }
    const n = UP[runner.face], x = runner.x + n[0] * 0.9, y = runner.y + n[1] * 0.9, ride = this.hero.ride;
    if (ride > 0.5 && !runner.dead) { // what drives the board
      light(runner.x + n[0] * 0.17, runner.y + n[1] * 0.17, 0.5, 1.7, this.tone, 0.5 * ride);
      light(runner.x + n[0] * 0.17, runner.y + n[1] * 0.17, 0.5, 0.6, 6, 0.5 * ride);
    }
    this.blinks = this.blinks.filter((b) => (b.age += dt) < BLINK);
    for (const b of this.blinks) {
      // the streak goes out from the end she left; the flash where she came is over first
      const k = 1 - b.age / BLINK;
      for (let i = 0; i <= 8; i++) {
        const f = i / 8, lit = Math.max(0, Math.min(1, k * 1.6 - (1 - f) * 0.6));
        if (lit > 0) light(b.x0 + (b.x1 - b.x0) * f, b.y0 + (b.y1 - b.y0) * f, 0.1, 1.1 + 0.5 * f, i % 2 ? 6 : 1, lit * lit * (0.8 + 0.6 * f));
      }
      light(b.x0, b.y0, 0.1, 2.4 * k, 6, k * k * 0.5);
      light(b.x1, b.y1, 0.1, 1.2 + b.age * 26, 1, k * k * 1.3, -1);
      light(b.x1, b.y1, 0.1, 3.2, 6, k * k * k * 1.1);
    }
    this.bursts = this.bursts.filter((b) => (b.age += dt) < 0.6);
    for (const b of this.bursts) {
      const k = 1 - b.age / 0.6;
      light(x, y, 0.2, 1.6 + b.age * 16, b.tone, k * k * 1.5, -1);
      light(x, y, 0.2, 5 * k + 1, b.tone, k * 0.8);
    }
  }

  private lights(v: View, time: number) {
    const { runner } = v, n = UP[runner.face], a = U.uAccent.value;
    this.lamps.sort((x, y) => x.near - y.near);
    // the runner's own glow first, then the nearest headlights: a small screen counts fewer of them
    const glow = 0.45 + (runner.charge >= CHARGE ? 0.3 : 0) + this.pulse * 3;
    const list: typeof this.lamps = [{ p: new THREE.Vector3(runner.x + n[0] * 1.5, runner.y + n[1] * 1.5, 0.9), d: null, reach: 8, c: [a.r * glow, a.g * glow, a.b * glow], near: 0 }];
    if (runner.hunted > 0) {
      const k = Math.min(1, runner.hunted) * (5 + 2 * Math.sin(time * 14));
      list.push({ p: new THREE.Vector3(runner.x + n[0] * 3, runner.y + n[1] * 3, 14), d: null, reach: 60, c: [k, k * 0.08, k * 0.04], near: 0 });
    }
    if (this.hero.ride > 0.3) { // the board lights what it flies over
      const c = TONES[this.tone], k = 2.4 * this.hero.ride;
      list.push({ p: new THREE.Vector3(runner.x + n[0] * 0.3, runner.y + n[1] * 0.3, 0.35), d: null, reach: 7, c: [c.r * k, c.g * k, c.b * k], near: 0 });
    }
    list.push(...this.lamps.slice(0, LAMPS - list.length));
    U.uLCount.value = Math.min(list.length, LIGHTS);
    for (let i = 0; i < LIGHTS; i++) {
      const l = list[i];
      if (!l) { U.uLPos.value[i].w = 0; continue; }
      U.uLPos.value[i].set(l.p.x, l.p.y, l.p.z, l.reach);
      // a headlight lights a cone: the ball round that is much smaller than the one round the lamp
      const r = l.d ? (l.reach / (2 * SPOT)) * 1.01 : l.reach;
      U.uLBall.value[i].set(l.p.x + (l.d ? l.d.x * r : 0), l.p.y + (l.d ? l.d.y * r : 0), l.p.z + (l.d ? l.d.z * r : 0), r * r);
      U.uLDir.value[i].set(l.d?.x ?? 0, l.d?.y ?? 0, l.d?.z ?? 0, l.d ? 1 : 0);
      U.uLCol.value[i].set(...l.c);
    }
  }
}
