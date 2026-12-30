import * as THREE from "three";
import { type Music, PARTS } from "../music/score";
import { BEAT } from "../sim/runner";
import { Geo, type Mat, NEON, type P3 } from "./geo";
import { SKY } from "./lit";
import { bendRigid, END, FILM, PACK, screened, U } from "./shader";

/** The colours of the six parts, and white after them. */
export const TONES = PARTS.map((p) => new THREE.Color(p.hex));
const uTones = { value: [...TONES, new THREE.Color(1, 1, 1)] };

/** A note on the way: a hoop of light to run through, with a crystal in the middle. */
export function note(tone: number) {
  const c = TONES[tone], g = new Geo().with([c.r, c.g, c.b, 0]), m: Mat = [1, 0, NEON], n = 40, k = 6, R = 0.68, w = 0.032;
  const at = (i: number, j: number): P3 => { const a = (i / n) * 6.2832, b = (j / k) * 6.2832, r = R + Math.cos(b) * w; return [Math.cos(a) * r, Math.sin(a) * r, Math.sin(b) * w]; };
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) g.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), m);
  g.ball([0, 0, 0], 1, m, 0, [0.15, 0.25, 0.15]);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.2832 + 0.52, x = Math.cos(a), y = Math.sin(a); g.ball([x * 0.43, y * 0.43, 0], 1, m, 0, [0.035, 0.035, 0.035]); }
  return g.build();
}

/**
 * What a run by the beat asks for, hung over the track where the move is to be made: a hoop with two
 * chevrons in it. They point up as built; turned, they point any way.
 */
export function cue(tone: number) {
  const c = TONES[tone], g = new Geo().with([c.r, c.g, c.b, 0]), m: Mat = [1, 0, NEON], n = 36, k = 5, R = 0.86, w = 0.026, d = 0.02;
  const at = (i: number, j: number): P3 => { const a = (i / n) * 6.2832, b = (j / k) * 6.2832, r = R + Math.cos(b) * w; return [Math.cos(a) * r, Math.sin(a) * r, Math.sin(b) * w]; };
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) g.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), m);
  for (const y of [0.1, -0.28]) for (const s of [-1, 1]) {
    // one arm of a chevron, seen from both sides
    const p: [number, number][] = [[0, y + 0.36], [s * 0.46, y], [s * 0.46, y - 0.17], [0, y + 0.19]];
    const q = (z: number) => p.map(([x, h]): P3 => [x, h, z]), f = q(d), b = q(-d);
    if (s > 0) g.quad(f[0], f[3], f[2], f[1], m).quad(b[0], b[1], b[2], b[3], m); else g.quad(f[0], f[1], f[2], f[3], m).quad(b[0], b[3], b[2], b[1], m);
  }
  return g.build();
}

/** A line of light across the deck where a beat of the music falls. */
export function line() {
  const g = new Geo().with([0.75, 0.95, 1, 0]), m: Mat = [1, 0, NEON];
  for (const x of [-4, 0, 4]) g.box(x - 1.3, x + 1.3, 0.37, 0.385, -0.045, 0.045, m);
  return g.build();
}

/**
 * Soft lights and rings that always face the camera, in the colour of a part.
 * Each is listed as: which colour (6 is white), how bright, and below zero a ring instead of a glow.
 */
export function glow() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, ...screened, uniforms: { ...U, uTones },
    vertexShader: /* glsl */ `attribute vec3 aFx; varying vec2 vUv; varying vec3 vFx; varying float vD;
      void main() {
        vec4 v = viewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
        vD = -v.z; v.xy += position.xy * length(instanceMatrix[0].xyz);
        vUv = uv * 2.0 - 1.0; vFx = aFx; gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vFx; varying float vD; uniform vec3 uTones[7]; ${PACK}
      void main() {
        float r = length(vUv), soft = max(0.0, 1.0 - r);
        float g = vFx.z < 0.0 ? smoothstep(0.16, 0.0, abs(r - 0.8)) + 0.2 * soft * soft : soft * soft * soft + 0.35 * smoothstep(0.2, 0.04, r);
        vec3 c = uTones[int(vFx.x + 0.5)];
        gl_FragColor = vec4(pack(mix(c, vec3(1.0), 0.25 * g) * g * vFx.y * exp(-vD * 0.003)), 1.0);
      }`,
  });
}

/** It stands where the track ends (`END`): the rails run into its middle and nothing of them lies behind it. */
const SIZE = 44;

/**
 * Where the music comes from: at the end of the way the city folds in on itself. Blocks repeat round
 * a bright middle and inside one another to it, the same at every size, and breathe with the beat.
 * Round it lie thin rings of lights, one for each part of the music: dim until its note is found,
 * in its colour after, and bright whenever that part sounds. The more of the music there is, the
 * wider the thing has grown.
 */
export class Disc {
  readonly mesh: THREE.Mesh;
  private since = new Float32Array(7).fill(9);
  private level = new Float32Array(6);
  private burst = new Float32Array(6);
  private u = {
    uSince: { value: this.since }, uLevel: { value: this.level }, uBurst: { value: this.burst }, uHit: { value: 0 }, uFade: { value: 1 }, uRate: { value: 1 / BEAT },
    uTones, uTime: U.uTime, uSunCol: SKY.uSunCol, uGlow: U.uGlow, uNight: SKY.uNight, ...FILM,
  };
  private m = new THREE.Matrix4();

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = position.xy; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `precision highp float; varying vec2 vUv;
        uniform float uSince[7], uLevel[6], uBurst[6], uHit, uFade, uRate, uTime, uNight; uniform vec3 uTones[7], uSunCol, uGlow; ${PACK}
        vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
        // How high the carving stands at a place: x counts inwards, y round, and both repeat. Folded over and over, blocks on blocks.
        float carved(vec2 q, float breath) {
          vec2 z = abs(fract(q) - 0.5) * 2.0; float h = 0.0, w = 0.5, s = 1.0;
          for (int i = 0; i < 5; i++) {
            z = turn(abs(z - 0.5) - vec2(0.27 + breath, 0.19), 0.48) * 1.72; s *= 1.72;
            vec2 b = abs(z) - vec2(0.34, 0.22);
            h += w * smoothstep(0.014, -0.014, max(b.x, b.y) / s); w *= 0.62;
          }
          return h;
        }
        void main() {
          vec2 p = vUv; float r = length(p);
          if (r > 1.0) discard;
          float px = fwidth(r), a = atan(p.y, p.x), kick = exp(-uSince[6] * 5.0), all = 0.0;
          for (int i = 0; i < 6; i++) all += uLevel[i];
          vec3 col = vec3(0.0); float alpha = 0.0;

          // the carving: eight mirrored wedges round, shell inside shell to the middle, slowly coming out of it
          float size = 0.28 + 0.013 * all + 0.011 * kick, k = 1.2732, e = 0.012;
          vec2 q = vec2(log(max(r, 1e-4) / size) * k + uTime * 0.035, a * k);
          float breath = 0.012 * sin(uTime * 0.45) + 0.022 * kick, h = carved(q, breath);
          float edge = size * (0.9 + 0.12 * h), rim = edge * 1.45;
          if (r < rim + px) {
            vec2 g = vec2(carved(q + vec2(e, 0.0), breath) - h, carved(q + vec2(0.0, e), breath) - h) / e, out_ = p / max(r, 1e-4);
            vec3 n = normalize(vec3(-(g.x * out_ + g.y * vec2(-out_.y, out_.x)) * 0.11, 1.0));
            float near = r / size, heart = 1.6 + 2.6 * kick + 1.6 * uNight;
            vec3 warm = vec3(1.0, 0.8, 0.5), stone = mix(vec3(0.3, 0.26, 0.23), vec3(0.74, 0.62, 0.47), h);
            vec3 light = uGlow * (0.55 + 0.45 * n.z) + uSunCol * 0.07 * max(0.0, dot(n, normalize(vec3(0.5, 0.6, 0.62))));
            light += warm * heart * max(0.0, dot(n, normalize(vec3(-out_ * 1.2, 0.5)))) / (1.0 + near * near * 5.0); // lit from its own middle
            col = stone * light * (0.22 + 0.78 * smoothstep(0.05, 0.85, h));
            int part = int(mod(floor(a / 1.0472 + 6.5), 6.0));
            col += uTones[part] * (exp(-uSince[part] * 4.0) * min(1.0, uLevel[part]) * 0.1 + uBurst[part] * 0.55) * h * h;
            col = mix(col, warm * (3.0 + 5.0 * kick), smoothstep(0.34, 0.0, near) * 0.9 + 0.1 * exp(-near * 3.0));
            col = mix(uGlow * 0.7, col, 0.35 + 0.65 * uFade);
            // and one more shell round it, thin as glass: the carving goes on, and the sky shows through
            float shell = clamp((r - edge) / (rim - edge), 0.0, 1.0);
            float glass = smoothstep(rim + px, rim - px, r) * (0.24 + 0.4 * smoothstep(0.1, 0.8, h)) * (1.0 - 0.35 * shell);
            col = mix(col, uGlow * (0.5 + 0.6 * h), 0.35 * smoothstep(0.0, 0.25, shell));
            alpha = max(smoothstep(edge + px, edge - px, r), glass);
          }

          // the rings of lights
          for (int j = 0; j < 6; j++) {
            float rj = 0.57 + 0.073 * float(j) + 0.013 * all * (1.0 - float(j) / 9.0), d = r - rj;
            if (abs(d) > 0.03) continue;
            float count = floor(64.0 + 20.0 * float(j)), cell = (a / 6.2832 + 0.5) * count + uTime * (mod(float(j), 2.0) - 0.5) * 0.35;
            float along = (fract(cell) - 0.5) * 6.2832 * rj / count, dot_ = length(vec2(along, d));
            float on = min(1.0, uLevel[j]), sing = exp(-uSince[j] * 4.0) * on, wave = exp(-pow((rj - uSince[6] * uRate * 0.8) * 9.0, 2.0));
            float twinkle = 0.75 + 0.25 * sin(floor(cell) * 12.9898 + uTime * 2.0);
            float lit = (0.1 + 0.3 * on + 0.12 * uLevel[j] + 1.7 * sing + 0.5 * wave + 1.5 * uBurst[j]) * twinkle * (1.0 + max(uHit, 0.0));
            float spot = smoothstep(0.0055 + px, 0.0018, dot_) + 0.35 * exp(-dot_ * dot_ * 9000.0) * (sing + uBurst[j]);
            vec3 c = mix(vec3(1.0, 0.95, 0.86), uTones[j], 0.7 * on);
            c = mix(c, vec3(1.0, 0.15, 0.08), clamp(-uHit, 0.0, 1.0) * 0.8);
            float s = clamp(spot * lit, 0.0, 1.0) * (0.3 + 0.7 * uFade);
            col = mix(col, c * (3.0 + 4.0 * lit), s * (1.0 - alpha)); alpha = max(alpha, s);
          }
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(pack(col), alpha);
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 2; this.mesh.userData.air = true;
  }

  /** `t` is the run's own clock; `hit` what the runner's last move was: above zero in time, below it not. */
  update(music: Music, t: number, dt: number, fog: number) {
    for (let i = 0; i < 7; i++) this.since[i] = Math.max(0, t - music.last[i]);
    for (let i = 0; i < 6; i++) { this.level[i] += (music.levels[i] - this.level[i]) * Math.min(1, dt * 4); this.burst[i] *= Math.exp(-dt * 2.2); }
    this.u.uHit.value *= Math.exp(-dt * 5);
    this.u.uFade.value = Math.exp(-((END * fog) ** 1.25) * 0.8);
    bendRigid(this.m.makeScale(SIZE, SIZE, 1).setPosition(0, 0, -END), 0, this.mesh.matrix, false, true);
    this.mesh.matrixWorld.copy(this.mesh.matrix);
  }
  took(tone: number) { this.burst[tone] = 1; }
  /** Metres from its middle to the edge of its outer shell. */
  get reach() { let all = 0; for (const l of this.level) all += l; return SIZE * (0.28 + 0.013 * all) * 1.02 * 1.45; }
  hit(on: boolean) { this.u.uHit.value = on ? 1 : -1; }
}

const MARKS = 80, LENGTH = 26;

/** The light a board leaves behind: a ribbon along where it has been, fading with the distance. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private pos = new THREE.BufferAttribute(new Float32Array(MARKS * 6), 3).setUsage(THREE.DynamicDrawUsage);
  private at = new THREE.BufferAttribute(new Float32Array(MARKS * 4), 2).setUsage(THREE.DynamicDrawUsage); // across, age
  private marks: { s: number; x: number; y: number; ax: number; ay: number; on: boolean }[] = [];

  constructor() {
    const g = new THREE.BufferGeometry(), index: number[] = [];
    for (let i = 0; i + 1 < MARKS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(index); g.setAttribute("position", this.pos); g.setAttribute("aAt", this.at);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, ...screened, uniforms: { ...FILM, uTones, uTime: U.uTime },
      vertexShader: /* glsl */ `attribute vec2 aAt; varying vec2 vAt; void main() { vAt = aAt; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `varying vec2 vAt; uniform vec3 uTones[7]; uniform float uTime; ${PACK}
        void main() {
          float x = abs(vAt.x), age = vAt.y, core = exp(-x * x * 24.0), body = smoothstep(1.0, 0.5, x);
          float gone = pow(max(0.0, 1.0 - age), 1.6), flow = 0.72 + 0.28 * sin(age * 70.0 - uTime * 16.0);
          vec3 c = mix(uTones[2], uTones[3], smoothstep(0.0, 0.55, age));
          gl_FragColor = vec4(pack((c * (0.5 * body * flow + 1.5 * core) + vec3(0.9) * core * (1.0 - age)) * gone * 1.5), 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.userData.air = true; this.mesh.visible = false;
  }

  /** `s` is how far the run is; while `on`, the board is at x, y, with `ax, ay` pointing across it. */
  update(s: number, x: number, y: number, ax: number, ay: number, on: boolean) {
    const m = this.marks, last = m[m.length - 1];
    if (last && s < last.s) m.length = 0;
    if (!last || s - last.s > 0.33 || last.on !== on) m.push({ s, x, y, ax, ay, on });
    while (m.length && (s - m[0].s > LENGTH || m.length >= MARKS)) m.shift();
    this.mesh.visible = on || m.some((k) => k.on);
    if (!this.mesh.visible) return;
    const here = { s, x, y, ax, ay, on };
    for (let i = 0; i < MARKS; i++) {
      const k = i === 0 ? here : m[m.length - i] ?? m[0] ?? here, seen = k.on && m.length - i >= 0, age = seen ? Math.min(1, (s - k.s) / LENGTH) : 1, w = 0.2 + 0.3 * age;
      this.pos.setXYZ(i * 2, k.x - k.ax * w, k.y - k.ay * w, s - k.s + 0.45);
      this.pos.setXYZ(i * 2 + 1, k.x + k.ax * w, k.y + k.ay * w, s - k.s + 0.45);
      this.at.setXY(i * 2, -1, age); this.at.setXY(i * 2 + 1, 1, age);
    }
    this.pos.needsUpdate = this.at.needsUpdate = true;
  }
}
