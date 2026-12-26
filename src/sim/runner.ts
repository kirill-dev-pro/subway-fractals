import {
  BODY, DT, type Face, H, laneAt, laneU, overlaps, type Rect, rectOn, RIGHT, speedAt, topOver, TRAIN_H, turn, UP,
} from "./frame";
import { near, type Obstacle, RAMP_LEN, rectAt } from "./obstacle";

export type Input = "left" | "right" | "up" | "down";
export type RunnerEvent =
  | { type: "jump" | "land" | "slide" | "dive" | "denied" | "stumble" | "blast" | "coin" }
  | { type: "lane"; by: -1 | 1 }
  | { type: "shift"; by: -1 | 1 | 2 }
  | { type: "note"; tone: number }
  | { type: "die"; cause: "crash" | "void" };

/** A note lies on the way; its tone says which part of the music it brings. */
export interface Note { s: number; x: number; y: number; tone: number; taken: boolean }
export const TONES = 6;
/** Not a note at all: a coin, one of a row that shows the way. */
export const COIN = TONES;

/** What the runner needs to know about the track. */
export interface Ground {
  /** A face need not have all three of its tracks. */
  hasTrack(face: Face, lane: number, s: number): boolean;
  around(s: number): readonly Obstacle[];
  notesAround?(s: number): readonly Note[];
  /**
   * Moves are made at once, and each one ends the one before it: a jump is a low hop that clears a
   * barrier within hundredths of a second, hangs and comes down on the next beat; a second jump or a
   * slide can be made in the air, a step aside is over in a tenth of a second. Gravity does not turn
   * in such a run.
   */
  quick?: boolean;
}

export const GRAVITY = 44;
export const JUMP = 14.6;
export const AIR = (2 * JUMP) / GRAVITY;
/** How high a jump goes. */
export const APEX = (JUMP * JUMP) / (2 * GRAVITY);
/** The music's beat is as long as a jump: whoever leaves the ground on one comes down on the next. */
export const BEAT = AIR;
/** Moves are made on halves of a beat. */
export const HALF_BEAT = BEAT / 2;
export const SLIDE = 0.62;
export const CHARGE = 80;
const NOTE_CHARGE = 12;
const LANE_SPEED = 23;
// a quick runner: metres a second aside, the time a jump takes to cover most of its height, and how fast a slide comes down from the air
const DASH = 45, RISE = 0.035, SLAM = 70;
/** How high a quick jump goes: over a barrier and little more. She draws her legs up; she does not fly. */
export const HOP = 1.3;
const HALF = 0.4;
const STEP = 0.75;

export class Runner {
  s = 0;
  /** Seconds run. The beat is counted from them, so it falls on the same places of a track every time. */
  t = 0;
  face: Face = 0;
  lane = 1;
  u = 0;
  h = 0;
  vh = 0;
  grounded = true;
  slide = 0;
  /** Seconds left of being hunted after a stumble. */
  hunted = 0;
  dead = false;
  charge = 0;
  notes = 0;
  coins = 0;
  score = 0;
  mult = 1;
  multT = 0;
  events: RunnerEvent[] = [];
  private fromLane = 1;
  private shifted = false;
  private coyote = 0;
  private queued: Input | null = null;
  private queuedT = 0;
  private dive = false;
  /** A quick jump: metres still to rise, the height it started from, and seconds since. */
  private rise = 0;
  private base = 0;
  private aloft = 0;
  /** A quick jump on its way down: how fast its fall quickens, and seconds since its top. It hangs, then comes down. */
  private drop = 0;
  private sunk = 0;

  constructor(private ground: Ground, private ghost = false) {}

  get quick() { return !!this.ground.quick; }

  /** Gravity turns once between two landings. */
  get canTurn() { return !this.shifted; }
  get height() { return this.slide > 0 ? 0.85 : BODY; }
  get x() { return RIGHT[this.face][0] * this.u + UP[this.face][0] * (this.h - H); }
  get y() { return RIGHT[this.face][1] * this.u + UP[this.face][1] * (this.h - H); }

  rect(u = this.u, h = this.h): Rect {
    return rectOn(this.face, u - HALF, u + HALF, h, h + this.height);
  }

  press(i: Input) {
    if (this.dead) return;
    if (!this.act(i)) { this.queued = i; this.queuedT = 0.14; }
  }

  private act(i: Input): boolean {
    if (i === "up") {
      if (this.quick) {
        // from wherever she is, running, sliding or in the air, to the height of a jump over what is under her
        const floor = this.grounded || this.coyote > 0 ? this.h : this.surface(this.ground.around(this.s));
        this.base = floor > -1 ? floor : this.h;
        this.rise = Math.max(0, this.base + HOP - this.h);
        this.aloft = 0;
        this.grounded = false;
        if (this.rise <= 0) this.sink(DT);
        this.coyote = 0;
        this.slide = 0;
        this.events.push({ type: "jump" });
        return true;
      }
      if (this.grounded || this.coyote > 0) {
        this.vh = JUMP;
        this.grounded = false;
        this.coyote = 0;
        this.slide = 0;
        this.events.push({ type: "jump" });
        return true;
      }
      return this.shift(2);
    }
    if (i === "down") {
      if (this.quick) {
        // the slide begins now; from the air she is on the ground a moment later
        if (!this.grounded) { this.rise = this.drop = 0; this.vh = -SLAM; }
        this.slide = SLIDE;
        this.events.push({ type: "slide" });
        return true;
      }
      if (!this.grounded) { this.vh = Math.min(this.vh, -30); if (!this.dive) this.events.push({ type: "dive" }); this.dive = true; return true; }
      this.slide = SLIDE;
      this.events.push({ type: "slide" });
      return true;
    }
    const by = i === "right" ? 1 : -1;
    const next = this.lane + by;
    if (next < 0 || next > 2) return this.shift(by);
    if (!this.reaches(this.face, next, 0) && !this.reaches(this.face, next, 0.17) && !this.reaches(this.face, next, 0.5)) {
      // no track that way: on to the next face, unless it is two tracks away
      if (this.lane === 1) return this.shift(by);
      this.events.push({ type: "denied" });
      return true;
    }
    this.fromLane = this.lane;
    this.lane = next;
    this.events.push({ type: "lane", by });
    return true;
  }

  /**
   * From the top of a quick jump she comes down a jump's time after she left the ground: on the next
   * beat. Her fall quickens from nothing, so half-way there she has lost an eighth of her height.
   */
  private sink(dt: number) {
    const left = Math.max(0.2, AIR - this.aloft);
    this.vh = 0;
    this.sunk = 0;
    this.drop = Math.max(1, (6 * (this.h - this.base)) / (left * (left + dt) * (left + 2 * dt)));
  }

  /** Gravity turns by a quarter to a side, or flips over. */
  private shift(by: -1 | 1 | 2): boolean {
    if (this.shifted) return false;
    const to = turn(this.face, by);
    const lane = this.landing(to, by, by === 2 ? 0.75 : 0.4);
    if (lane === undefined) {
      this.events.push({ type: "denied" });
      return true;
    }
    this.turnTo(to, by, lane);
    return true;
  }

  /** Whether there is a track in so many seconds. */
  private reaches(face: Face, lane: number, after: number, slack = 0) {
    const s = this.s + speedAt(this.s) * after;
    return this.ghost || this.ground.hasTrack(face, lane, s) || (slack > 0 && this.ground.hasTrack(face, lane, s + slack));
  }

  /** The nearest track to come down on after a turn of gravity. */
  private landing(to: Face, by: -1 | 1 | 2, after: number): number | undefined {
    const over = 2 - this.lane;
    const lanes = by === 1 ? [0, 1] : by === -1 ? [2, 1] : over === 1 ? [1, 0, 2] : [over, 1, 2 - over];
    return lanes.find((l) => this.reaches(to, l, after, 5));
  }

  private turnTo(to: Face, by: -1 | 1 | 2, lane: number) {
    const mid = BODY / 2;
    const r = RIGHT[this.face], n = UP[this.face];
    const cx = r[0] * this.u + n[0] * (this.h - H + mid);
    const cy = r[1] * this.u + n[1] * (this.h - H + mid);
    this.face = to;
    this.u = cx * RIGHT[to][0] + cy * RIGHT[to][1];
    this.h = cx * UP[to][0] + cy * UP[to][1] + H - mid;
    this.vh = by === 2 ? -Math.max(this.vh, 0) : 3;
    this.lane = lane;
    this.fromLane = this.lane;
    this.grounded = false;
    this.shifted = true;
    this.slide = 0;
    this.coyote = 0;
    this.rise = this.drop = 0;
    this.mult = Math.min(9, this.mult + 1);
    this.multT = 7;
    this.events.push({ type: "shift", by });
  }

  step(dt = DT) {
    if (this.dead) return;
    const v = speedAt(this.s);
    this.s += v * dt;
    this.t += dt;
    this.score += v * dt * this.mult;
    this.hunted = Math.max(0, this.hunted - dt);
    this.slide = Math.max(0, this.slide - dt);
    this.coyote = Math.max(0, this.coyote - dt);
    if (this.mult > 1 && (this.multT -= dt) <= 0) { this.mult--; this.multT = 1.4; }

    if (this.queued) {
      const q = this.queued;
      this.queued = null;
      if ((this.queuedT -= dt) > 0 && !this.act(q)) this.queued = q;
    }

    const u0 = this.u, h0 = this.h;
    const want = laneU(this.lane), move = (this.quick ? DASH : LANE_SPEED) * dt;
    this.u = Math.abs(want - this.u) <= move ? want : this.u + Math.sign(want - this.u) * move;

    const near = this.ground.around(this.s);
    const floor = this.surface(near);
    if (this.grounded) {
      if (floor > this.h - 0.35) this.h = Math.max(floor, 0);
      else { this.grounded = false; this.vh = 0; this.coyote = 0.1; this.drop = 0; }
    }
    if (!this.grounded && this.rise > 0) {
      // most of the way up in the first hundredths of a second, the rest more and more slowly
      const by = Math.min(this.rise, Math.max(this.rise * (1 - Math.exp(-dt / RISE)), 3 * dt));
      this.h += by;
      this.rise -= by;
      this.vh = by / dt;
      this.aloft += dt;
      if (this.rise <= 0) this.sink(dt);
    } else if (!this.grounded) {
      this.vh -= (this.drop ? this.drop * (this.sunk += dt) : GRAVITY) * dt;
      this.h += this.vh * dt;
      if (this.vh <= 0 && this.h <= floor && h0 >= floor - STEP) {
        this.h = floor;
        this.vh = 0;
        this.drop = 0;
        this.grounded = true;
        this.shifted = false;
        this.events.push({ type: "land" });
        if (this.dive) { this.dive = false; this.act("down"); }
      }
    }
    if (this.h < -0.9 && this.deck()) return this.fail("crash");
    if (this.h < -4) return this.fail("void");
    if (!this.ghost) {
      this.collide(near, u0, h0);
      this.collect();
    }
  }

  private deck() { return this.ghost || this.ground.hasTrack(this.face, laneAt(this.u), this.s); }

  /** The highest thing underfoot that is not above the knee. */
  private surface(obs: readonly Obstacle[]): number {
    let best = this.deck() ? 0 : -Infinity;
    const me = this.rect();
    for (const o of obs) {
      if (o.blown || o.kind === "high") continue;
      const z = near(o, this.s);
      if (this.s < z - 0.2 || this.s > z + o.len + 0.2) continue;
      const r = rectAt(o, this.s);
      const aside = this.face % 2 === 0 ? me[0] < r[1] && r[0] < me[1] : me[2] < r[3] && r[2] < me[3];
      if (!aside) continue;
      const top = this.top(o, r);
      if (top <= this.h + STEP && top > best) best = top;
    }
    return best;
  }

  private top(o: Obstacle, r: Rect) {
    if (o.kind === "ramp" && o.face === this.face) {
      return TRAIN_H * Math.min(1, Math.max(0, (this.s - o.m) / RAMP_LEN));
    }
    return topOver(this.face, r);
  }

  private collide(obs: readonly Obstacle[], u0: number, h0: number) {
    for (const o of obs) {
      if (o.blown) continue;
      const z = near(o, this.s);
      if (this.s + 0.3 < z || this.s - 0.3 > z + o.len) continue;
      const r = rectAt(o, this.s);
      if (!overlaps(this.rect(), r)) continue;
      const top = this.top(o, r);
      if (top <= this.h + (this.vh <= 0 ? STEP : 0.1)) continue; // standing on it
      if (!overlaps(this.rect(u0, h0), r)) {
        if (overlaps(this.rect(this.u, h0), r)) { this.bounce(u0); if (this.dead) return; continue; }
        if (this.vh > 0) { this.h = h0; this.vh = 0; this.rise = this.drop = 0; continue; } // a bump of the head
      }
      return this.fail("crash");
    }
  }

  /** Swerving into the side of something: back to the lane, and trouble follows. */
  private bounce(u0: number) {
    if (this.hunted > 0) return this.fail("crash");
    this.u = u0;
    this.lane = this.fromLane;
    this.hunted = 5;
    this.mult = 1;
    this.events.push({ type: "stumble" });
  }

  private fail(cause: "crash" | "void") {
    if (this.charge >= CHARGE && this.rescue(cause)) {
      this.charge = 0;
      this.events.push({ type: "blast" });
      return;
    }
    this.dead = true;
    this.events.push({ type: "die", cause });
  }

  private rescue(cause: "crash" | "void"): boolean {
    for (const o of this.ground.around(this.s)) {
      const z = near(o, this.s);
      if (z < this.s + 55 && z + o.len > this.s - 5) o.blown ||= 1e-3;
    }
    if (cause === "crash" && this.h > -0.9) return true;
    for (const by of [2, 1, -1] as const) {
      const to = turn(this.face, by);
      const lane = this.landing(to, by, 0.7);
      if (lane === undefined) continue;
      this.h = Math.max(this.h, 0.5);
      this.turnTo(to, by, lane);
      this.shifted = false;
      return true;
    }
    return false;
  }

  /** What a move made on the beat is worth. */
  gain(charge: number, score: number) {
    this.charge = Math.min(CHARGE, this.charge + charge);
    this.score += score * this.mult;
  }

  private collect() {
    const notes = this.ground.notesAround?.(this.s);
    if (!notes) return;
    const n = UP[this.face], cx = this.x + n[0] * 0.9, cy = this.y + n[1] * 0.9;
    for (const c of notes) {
      if (c.taken || Math.abs(c.s - this.s) > 1.1) continue;
      if (Math.abs(c.x - cx) > 1.5 || Math.abs(c.y - cy) > 1.5) continue;
      c.taken = true;
      if (c.tone === COIN) { this.coins++; this.gain(1, 10); this.events.push({ type: "coin" }); continue; }
      this.notes++;
      this.gain(NOTE_CHARGE, 50);
      this.events.push({ type: "note", tone: c.tone });
    }
  }
}
