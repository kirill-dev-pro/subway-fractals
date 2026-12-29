import { DT, type Face, H, LANE, laneAt, laneU, MOD, mulberry, overlaps, type Rect, RIGHT, speedAt, TRAIN_H, turn, UP } from "./frame";
import * as Ob from "./obstacle";
import type { Obstacle } from "./obstacle";
import { AIR, BEAT, COIN, type Ground, HALF_BEAT, type Input, type Note, Runner, TONES } from "./runner";

/**
 * What a run is about. `notes`: notes lie on the way and build the music. `coins`: rows of coins
 * show the way. `beat`: one deck, few trains and three moves, each asked for on a beat of the music.
 */
export type Mode = "notes" | "coins" | "beat";

interface Sample { s: number; face: Face; rect: Rect; x: number; y: number }
export interface Action { s: number; t: number; input: Input; face: Face; lane: number; hint?: Hint }
export type Hint = "lane" | "jump" | "slide" | "side" | "flip";
type Move = "siding" | "run" | "lane" | "jump" | "slide" | "hop" | "side" | "flip" | "ramp";

/** A stretch where the whole shaft swings by a quarter towards one of its sides. */
export interface Turn { s: number; dir: readonly [number, number] }
export const TURN_LEN = 160;

/** How many decks run side by side, besides those the way itself needs. */
const decksAt = (s: number) => (s < 900 ? 2 : s < 3000 ? 3 : 4);

/** How far ahead of the runner the finished track reaches. */
export const VIEW = 330;
const SLAB_LAG = 130; // decks wait until the path past them is known
const FILL_LAG = 290; // trains wait until the decks they come from are known
const HOLE = 8;
const REACH = 10; // modules drafted beyond the one whose end is being checked
const SLACK = 0.13; // seconds a player may be early or late
const NEAR = 0.25; // seconds past its line that a barrier stands in a run by the beat: the move is made there, not ahead of it

/**
 * An endless track. A ghost runs first and leaves a path that is known to be
 * passable; decks, trains and barriers are then put wherever they do not touch
 * that path. The ghost makes its moves on the beat, so the way itself keeps
 * time, and now and then leaves a note on it.
 */
export class Track implements Ground {
  obstacles: Obstacle[] = [];
  notes: Note[] = [];
  actions: Action[] = [];
  turns: Turn[] = [];
  /** Where the runner is on each beat of the music and half-way between two, for whoever draws them. */
  beats: { s: number; half: boolean }[] = [];
  /** Where the way leaves a blocked deck for a lone track, for tests. */
  sidings: { face: Face; from: number; until: number }[] = [];
  /** Deck modules by face: a bit for every track that is there. */
  private deck: Uint8Array[] = [0, 1, 2, 3].map(() => new Uint8Array(4096));
  /** Tracks the way runs on, and HOLE where it jumps. */
  private need: Uint8Array[] = [0, 1, 2, 3].map(() => new Uint8Array(4096));
  private rng: () => number;
  private ghost: Runner;
  private path: Sample[] = [];
  private laid = 0; // modules drafted
  private slabTo = 0; // metres whose ends have been checked
  /** Runs off the ends of decks, kept clear like the way itself. */
  private exits: Sample[][] = [];
  private fillTo = 0;
  private runs = [0, 1, 2, 3].map((f) => ({ on: f === 0, left: f === 0 ? 20 : 4 + f * 6, age: 0, mask: f === 0 ? 7 : 0 }));
  private nextTurn = Infinity;
  private script: Move[] = ["run", "run", "lane", "run", "jump", "run", "slide", "run", "side", "run", "flip", "run", "lane", "siding"];
  private coinRun = { on: true, left: 10, at: 0 };
  private last: Move = "run";
  /** When the next note is due, in beats; how long the way has run straight; a note waiting for the way to run straight on. */
  private noteRun = { next: 5, steady: 0, held: null as { at: Sample; left: number } | null, count: 0, last: -1 };
  private wishes: { s: number; face: Face; lane: number; until?: number }[] = [];
  private spans: { face: Face; from: number; to: number; full: boolean }[] = [];

  /** `ends` is the second a run by the beat is over, where its music has an end: nothing is asked in its last two beats or after. */
  constructor(readonly seed: number, readonly mode: Mode = "notes", readonly ends = Infinity) {
    this.rng = mulberry(seed);
    if (mode === "beat") this.script = ["run", "jump", "slide", "lane", "lane", "jump", "lane", "slide"];
    this.ghost = new Runner({ hasTrack: () => true, around: (s) => this.around(s), quick: this.quick }, true);
    this.advance(18);
    this.extend(0);
  }

  // --- what a runner asks ---

  /** A run by the beat is made of quick moves. */
  get quick() { return this.mode === "beat"; }

  hasTrack(face: Face, lane: number, s: number) { return (this.tracks(face, Math.floor(s / MOD)) & (1 << lane)) !== 0; }
  hasDeck(face: Face, s: number) { return this.tracks(face, Math.floor(s / MOD)) !== 0; }
  /** Which tracks a module of a face has, as bits. */
  tracks(face: Face, k: number) { return k < 0 ? (face === 0 ? 7 : 0) : this.deck[face][k]; }

  private nearby: Obstacle[] = [];
  private nearbyAt = NaN;
  private nearbyCount = 0;
  around(s: number): readonly Obstacle[] {
    if (!(Math.abs(s - this.nearbyAt) < 2) || this.nearbyCount !== this.obstacles.length) {
      this.nearbyAt = s;
      this.nearbyCount = this.obstacles.length;
      this.nearby = this.obstacles.filter((o) => o.m < s + 60 && o.m + o.len > s - 60);
    }
    return this.nearby;
  }
  notesAround() { return this.notes; }

  /** Builds the track ahead and forgets what is behind. */
  extend(s: number) {
    while (this.ghost.s < s + VIEW + SLAB_LAG + (REACH + 1) * MOD + FILL_LAG) this.plan();
    this.layDecks(this.ghost.s - SLAB_LAG);
    this.fill(this.slabTo - FILL_LAG);
    if (this.obstacles[0]?.m < s - 120) {
      this.obstacles = this.obstacles.filter((o) => o.m + o.len > s - 60 || Ob.near(o, s) + o.len > s - 40);
    }
    if (this.notes[0]?.s < s - 30) this.notes = this.notes.filter((c) => c.s > s - 15 && !c.taken);
    if (this.turns[0]?.s < s - TURN_LEN - 200) this.turns.shift();
    this.exits = this.exits.filter((e) => e[e.length - 1].s > s - 30);
    if (this.path[0].s < s - 60) this.path = this.path.filter((p) => p.s > s - 30);
    if (this.actions[0]?.s < s - 60) this.actions = this.actions.filter((a) => a.s > s - 30);
    if (this.beats[0]?.s < s - 60) this.beats = this.beats.filter((b) => b.s > s - 30);
  }

  // --- the path ---

  private pick<T>(items: [T, number][]): T {
    let r = this.rng() * items.reduce((a, i) => a + i[1], 0);
    for (const [t, w] of items) if ((r -= w) <= 0) return t;
    return items[0][0];
  }

  /** One step of the ghost. */
  private walk() {
    const g = this.ghost;
    g.step();
    const n = UP[g.face];
    this.path.push({ s: g.s, face: g.face, rect: g.rect(), x: g.x + n[0] * 0.9, y: g.y + n[1] * 0.9 });
    if (this.mode === "coins") this.dropCoin();
    else if (this.mode === "notes") this.dropNote();
    else {
      const line = Math.floor(g.t / HALF_BEAT);
      if (line !== Math.floor((g.t - DT) / HALF_BEAT)) this.beats.push({ s: g.s, half: line % 2 > 0 });
    }
    if (g.grounded || g.h < 6) {
      const v = speedAt(g.s);
      for (let k = Math.floor((g.s - 0.2 * v) / MOD); k <= Math.floor((g.s + 0.14 * v) / MOD); k++) {
        if (k >= 0) this.need[g.face][this.grow(k)] |= (1 << laneAt(g.u - 1)) | (1 << laneAt(g.u + 1));
      }
    }
  }

  private advance(metres: number) {
    const g = this.ghost, end = g.s + metres;
    while (g.s < end) this.walk();
    g.events.length = 0;
  }

  /** Runs on to the next line of the beat, so that the move after it is made in time. */
  private sync(unit = HALF_BEAT) {
    const g = this.ghost, line = Math.ceil((g.t - DT) / unit) * unit;
    while (g.t < line - 1e-9) this.walk();
    g.events.length = 0;
  }

  private press(input: Input, hint?: Hint) {
    this.actions.push({ s: this.ghost.s, t: this.ghost.t, input, face: this.ghost.face, lane: this.ghost.lane, hint });
    this.ghost.press(input);
  }

  private settle() { while (!this.ghost.grounded) this.advance(1); }

  private plan() {
    const g = this.ghost, s = g.s, v = speedAt(s), hard = Math.min(1, s / 8000), beat = this.mode === "beat";
    if (beat && g.t > this.ends - 2 * BEAT - DT) {
      // the music is at its end: the way runs on, and asks for nothing more
      const line = (Math.round(g.t / BEAT) + 1) * BEAT;
      while (g.t < line - 1e-9) this.walk();
      g.events.length = 0;
      return;
    }
    const hint = this.script.length > 0;
    let move = this.script.shift();
    if (hint && !this.script.length) this.nextTurn = s + 150;
    if (s > this.nextTurn - v) {
      // never away from the deck underfoot: over that edge nothing would be seen
      const r = RIGHT[g.face];
      const dir = this.pick<readonly [number, number]>([[UP[g.face], 1], [r, 1], [[-r[0], -r[1]], 1]]);
      this.turns.push({ s: this.nextTurn, dir });
      this.nextTurn += 620 + this.rng() * 330;
    }
    const turning = this.turning(s + v) || this.turning(s);
    if (!move) {
      const w = (m: Move, n: number): [Move, number] => [m, this.last === m && m !== "lane" ? n * 0.3 : n];
      move = beat ? this.pick([w("lane", 3), w("jump", 2), w("slide", 1.7)]) : this.pick([
        w("run", turning ? 2 : 1.6 - hard), w("lane", 3), w("jump", 1.7), w("slide", 1.4),
        w("hop", turning ? 0 : 1), w("side", turning ? 0 : 1.8 + hard), w("flip", turning ? 0 : 1.3 + hard), w("siding", turning || s + 150 > this.nextTurn ? 0 : 2.4), w("ramp", turning ? 0 : 1),
      ]);
    }
    this.last = move;
    const at = g.t;
    switch (move) {
      case "run": this.advance(v * 0.6); break;
      case "lane": {
        const by = g.lane === 0 ? 1 : g.lane === 2 ? -1 : this.rng() < 0.5 ? 1 : -1;
        const from = g.lane;
        this.wishes.push({ s: s + v * 0.36, face: g.face, lane: from });
        this.press(by > 0 ? "right" : "left", hint ? "lane" : undefined);
        this.advance(v * 0.3);
        break;
      }
      case "jump":
      case "slide": {
        const lanes = hint || beat || this.rng() < 0.3 ? [0, 1, 2] : [g.lane];
        const make = move === "jump" ? Ob.low : Ob.high;
        for (const l of lanes) this.obstacles.push(make(s + v * (beat ? NEAR : move === "jump" ? AIR / 2 : 0.3), g.face, l));
        this.press(move === "jump" ? "up" : "down", hint ? move : undefined);
        if (!beat) this.advance(v * 0.66); // a quick runner need not come down first: her next move ends this one
        break;
      }
      case "hop": {
        // the gap is cut where a jump made on the beat clears it with room to spare at both ends
        const reach = v * AIR, room = 2.5;
        let mods = Math.max(1, Math.floor((reach - 5) / MOD)), from = 0;
        for (let wait = 0; ; wait++) {
          from = Math.ceil((g.s + room) / MOD);
          if (g.s + reach - (from + mods) * MOD >= room) break;
          if (wait === 7 && mods > 1) { mods--; wait = 0; continue; }
          if (wait === 7) { // no beat fits: the jump is made where the gap asks for it
            from = Math.ceil((g.s + (reach - mods * MOD) / 2 + 1) / MOD);
            this.advance(Math.max(0.1, from * MOD - (reach - mods * MOD) / 2 - g.s));
            break;
          }
          this.advance(1); this.sync();
        }
        for (let k = from; k < from + mods; k++) this.need[g.face][this.grow(k)] |= HOLE;
        this.press("up");
        this.advance(reach);
        break;
      }
      case "side": {
        const by = g.lane === 0 ? -1 : g.lane === 2 ? 1 : this.rng() < 0.5 ? 1 : -1;
        const key: Input = by > 0 ? "right" : "left";
        while (g.lane !== 1 + by) { this.press(key); this.advance(v * 0.32); this.sync(); }
        this.leave(g.face);
        this.press(key, hint ? "side" : undefined);
        this.advance(v * 0.4);
        break;
      }
      case "siding": {
        // the whole deck is blocked; a lone track beside it lets the runner by, then ends
        const by = g.lane === 0 ? -1 : g.lane === 2 ? 1 : this.rng() < 0.5 ? 1 : -1;
        const there: Input = by > 0 ? "right" : "left", back: Input = by > 0 ? "left" : "right";
        while (g.lane !== 1 + by) { this.press(there); this.advance(v * 0.32); this.sync(); }
        const main = g.face, from = g.s;
        this.press(there);
        this.advance(v * 0.42);
        this.settle();
        const side = g.face;
        this.advance(v * 0.35 + 14 + this.rng() * 20);
        if (!this.script.length && this.rng() < 0.5) {
          this.sync();
          this.obstacles.push(Ob.low(g.s + (v * AIR) / 2, side, g.lane));
          this.press("up");
          this.advance(v * 0.66);
          this.settle();
          this.advance(v * 0.35);
        }
        this.sync();
        const until = g.s;
        this.press(back);
        this.advance(v * 0.4);
        this.settle();
        this.spans.push({ face: main, from: from - 24, to: until + 100, full: true }, { face: side, from: from - 30, to: until + 40, full: false });
        this.sidings.push({ face: main, from, until });
        for (const lane of [0, 1, 2]) this.wishes.push({ s: from + v * 0.5 + this.rng() * 5, face: main, lane, until });
        break;
      }
      case "flip":
        this.leave(g.face);
        this.press("up", hint ? "flip" : undefined);
        this.advance(v * 0.22);
        this.sync();
        this.press("up");
        this.advance(v * 0.6);
        break;
      case "ramp": {
        const cars = 1 + Math.floor(this.rng() * 3), at = s + v * 0.2;
        this.obstacles.push(Ob.ramp(at, g.face, g.lane), Ob.train(at + Ob.RAMP_LEN, g.face, g.lane, cars, 0));
        this.advance(v * 0.2 + Ob.RAMP_LEN + cars * 15);
        break;
      }
    }
    if (beat) {
      // every move is asked for on a beat of the music, one at a time: the first few four beats apart, and from then on
      // every second beat, evenly, to the end. The line is counted in whole beats, so that no step of the ghost is carried over
      const line = (Math.round(at / BEAT) + (hint && this.script.length > 3 ? 4 : 2)) * BEAT;
      while (g.t < line - 1e-9) this.walk();
      g.events.length = 0;
      return;
    }
    this.settle();
    this.advance(v * (hint ? 1.1 : 0.45 - 0.15 * hard + this.rng() * 0.35));
    // the next move falls on a beat, later more and more often between two
    this.sync(hint || this.rng() > hard * 0.8 ? BEAT : HALF_BEAT);
  }

  /** Whether s lies in a turn, or so close before it that other decks have ended. */
  private turning(s: number) { return this.turns.some((t) => s > t.s - 14 && s < t.s + TURN_LEN - 24); }

  /** The deck the path has just left usually breaks off. */
  private leave(face: Face) {
    if (this.script.length || this.rng() < 0.7) this.broken.push({ face, k: Math.floor((this.ghost.s + 0.14 * speedAt(this.ghost.s)) / MOD) + 1 });
  }
  private broken: { face: Face; k: number }[] = [];

  /** Coins lie in rows along the way, jumps and all: whoever follows them is not hit. */
  private dropCoin() {
    const c = this.coinRun, p = this.path[this.path.length - 1];
    if (p.s < c.at || p.s < 30) return;
    c.at = p.s + 2.6;
    if (--c.left <= 0) { c.on = !c.on; c.left = c.on ? 8 + this.rng() * 14 : 5 + this.rng() * 12; }
    if (c.on) this.notes.push({ s: p.s, x: p.x, y: p.y, tone: COIN, taken: false });
  }

  /**
   * A note is left where the way crosses a beat and runs straight on for a third of a second before
   * and after: there it is met however the moves around it were timed.
   */
  private dropNote() {
    const g = this.ghost, c = this.noteRun, STRAIGHT = 40;
    const steady = g.grounded && g.slide <= 0 && Math.abs(g.u - laneU(g.lane)) < 1e-3;
    c.steady = steady ? c.steady + 1 : 0;
    if (c.held) {
      if (!steady) c.held = null;
      else if (--c.held.left <= 0) {
        // the first notes come one of each tone, after that never the same twice running
        let tone = c.count < TONES ? c.count : Math.floor(this.rng() * TONES);
        if (tone === c.last) tone = (tone + 1 + Math.floor(this.rng() * (TONES - 1))) % TONES;
        this.notes.push({ s: c.held.at.s, x: c.held.at.x, y: c.held.at.y, tone, taken: false });
        c.next = Math.floor(g.t / BEAT) + (c.count < TONES ? 6 : 8 + Math.floor(this.rng() * 6));
        c.count++; c.last = tone; c.held = null;
      }
      return;
    }
    const beat = Math.floor(g.t / BEAT);
    if (beat >= c.next && c.steady > STRAIGHT && beat !== Math.floor((g.t - DT) / BEAT)) c.held = { at: this.path[this.path.length - 1], left: STRAIGHT };
  }

  // --- the decks ---

  private grow(k: number) {
    if (k >= this.deck[0].length) {
      for (const set of [this.deck, this.need]) {
        for (let f = 0; f < 4; f++) { const a = new Uint8Array(set[f].length * 2); a.set(set[f]); set[f] = a; }
      }
    }
    return k;
  }

  private layDecks(to: number) {
    for (let k = this.laid; (k + 1) * MOD < to; k++) {
      this.grow(k + 24);
      const s = k * MOD, cap = decksAt(s), turning = this.turning(s) || this.turning(s + MOD);
      const ahead = (f: number, n: number) => { let m = 0; for (let i = 0; i <= n; i++) m |= this.need[f][k + i] & 7; return m; };
      const span = (f: number, full: boolean) => this.spans.some((p) => p.face === f && p.full === full && s + MOD > p.from && s < p.to);
      // a deck the way will need is seen well before it is stepped on
      const lead = turning ? 1 : 5;
      const wanted = [0, 1, 2, 3].map((f) => ahead(f, lead) !== 0 || span(f, true));
      let on = this.runs.filter((r, f) => r.on || wanted[f]).length;
      const first = Math.floor(this.rng() * 4);
      for (let i = 0; i < 4; i++) {
        const f = ((first + i) % 4) as Face, run = this.runs[f];
        const cut = this.broken.some((b) => b.face === f && b.k === k);
        const set = (to: boolean, left: number) => {
          if (run.on && !to) on--; else if (!run.on && to && !wanted[f]) on++;
          run.on = to; run.left = left; run.age = 0;
          if (to) run.mask = wanted[f] ? (this.rng() < 0.7 ? 7 : 0) : this.width(f, s);
        };
        run.age++;
        run.left--;
        if (cut) set(false, 6 + Math.floor(this.rng() * 8));
        else if (turning) { if (run.on && !wanted[f]) set(false, 0); if (!wanted[f]) run.left = Math.floor(this.rng() * 5); }
        else if (run.on && !wanted[f] && !ahead(f, 9) && (run.left <= 0 || !run.mask || (on > cap && run.age > 5))) set(false, 5 + Math.floor(this.rng() * 9));
        else if (!run.on && run.left <= 0 && on < cap) set(true, 10 + Math.floor(this.rng() * 14));
        if (wanted[f] && !run.on && !cut) set(true, 8 + Math.floor(this.rng() * 10));
        if (span(f, false)) run.mask = 0;
        else if (span(f, true) || (turning && run.on)) run.mask = 7;
        let mask = this.need[f][k] & 7;
        if (run.on) mask |= run.mask | ahead(f, lead);
        this.deck[f][k] = this.mode === "beat" ? (f === 0 ? 7 : 0) : this.need[f][k] & HOLE ? 0 : mask === 5 ? 7 : mask;
      }
      // barriers were set across the whole face before its width was known
      this.obstacles = this.obstacles.filter((o) => o.kind === "cross" || Math.floor(o.m / MOD) !== k || this.deck[o.face][k] & (1 << o.lane));
      this.broken = this.broken.filter((b) => b.k > k);
      this.spans = this.spans.filter((p) => p.to > s);
      this.laid = k + 1;
      if (k >= REACH) this.checkEnds(k - REACH);
      this.slabTo = Math.max(0, k - REACH) * MOD;
    }
  }

  /**
   * A track may only end where whoever is on it can get away in good time to
   * one that goes on. If there is no such place yet, it is built further.
   */
  private checkEnds(k: number) {
    for (const f of [0, 1, 2, 3] as const) {
      const mask = this.deck[f][k], ends = mask & ~this.deck[f][k + 1];
      if (!ends) continue;
      for (const group of ends === 5 ? [1, 4] : [ends]) {
        const beside = ((group << 1) | (group >> 1)) & mask & ~group;
        if ([0, 1, 2].some((l) => beside & (1 << l) && this.lasts(f, l, k - 2, 7))) continue; // step aside
        const far = Math.floor((speedAt(k * MOD) * AIR - 4) / MOD);
        const over = [0, 1, 2].some((l) => (group | beside) & (1 << l) && Array.from({ length: far }, (_, i) => k + 2 + i).some((j) => this.lasts(f, l, j, 4)));
        if (over) continue; // jump the gap
        if (this.leaves(f, k, group | beside)) continue;
        const on = this.deck[f][k + 1] | group;
        this.deck[f][k + 1] = on === 5 ? 7 : on;
      }
    }
  }

  private lasts(face: Face, lane: number, from: number, modules: number) {
    for (let k = from; k < from + modules; k++) if (!(this.tracks(face, k) & (1 << lane))) return false;
    return true;
  }

  /** Whether gravity can be turned off the last metres of a deck, with half a second to spare. */
  private leaves(f: Face, k: number, mask: number): boolean {
    const v = speedAt(k * MOD);
    const ways: { by: 1 | -1 | 2; from: number; lanes: number[]; after: number }[] = [];
    const right = mask & 4 ? 2 : mask & 2 ? 1 : 0, left = mask & 1 ? 0 : mask & 2 ? 1 : 2;
    if (right >= 1) ways.push({ by: 1, from: right, lanes: [0, 1], after: 0.4 });
    if (left <= 1) ways.push({ by: -1, from: left, lanes: [2, 1], after: 0.4 });
    for (const from of [1, 0, 2]) if (mask & (1 << from)) ways.push({ by: 2, from, lanes: from === 1 ? [1, 0, 2] : [2 - from, 1, from], after: 0.95 });
    for (const w of ways) {
      const to = turn(f, w.by);
      const good = (at: number) => {
        if (!this.lasts(f, w.from, Math.floor(at / MOD), 1)) return false;
        const m = Math.floor((at + v * w.after) / MOD);
        const lane = w.lanes.find((l) => this.lasts(to, l, m, 1));
        return lane !== undefined && this.lasts(to, lane, m, 5);
      };
      const end = (k + 1) * MOD - 1;
      if (!good(end - 0.1 * v) || !good(end - 0.35 * v) || !good(end - 0.6 * v)) continue;
      this.rehearse(f, w.from, w.by, end - 0.35 * v);
      return true;
    }
    return false;
  }

  /** Runs an exit once, so that nothing gets put in its way. */
  private rehearse(face: Face, lane: number, by: 1 | -1 | 2, at: number) {
    const r = new Runner({ hasTrack: (f, l, s) => this.hasTrack(f, l, s), around: () => [] }), v = speedAt(at);
    r.s = at - 0.7 * v; r.face = face; r.lane = lane; r.u = (lane - 1) * LANE;
    const run: Sample[] = [], go = (to: number) => { while (r.s < to && !r.dead) { r.step(); run.push({ s: r.s, face: r.face, rect: r.rect(), x: 0, y: 0 }); } };
    go(at);
    if (by === 2) { r.press("up"); go(at + 0.2 * v); r.press("up"); } else r.press(by > 0 ? "right" : "left");
    go(at + 1.7 * v);
    if (!r.dead) this.exits.push(run);
  }

  /** How many tracks a deck beside the way gets; a lone one lies within a step of it. */
  private width(f: Face, s: number): number {
    const from = (f - this.path[this.index(s)].face + 4) % 4, r = this.rng();
    const near = from === 1 ? 0 : from === 3 ? 2 : Math.floor(this.rng() * 3);
    return r < 0.45 ? 1 << near : r < 0.65 ? (near === 2 ? 6 : 3) : 7;
  }

  // --- trains and barriers around the path ---

  private fill(to: number) {
    for (; this.fillTo < to; this.fillTo += 8) {
      const s = this.fillTo, hard = Math.min(1, s / 8000);
      // a blockade is set before the trains that would drive through its place
      const due = (w: (typeof this.wishes)[0]) => w.s < s + (w.until ? 168 : 8);
      for (const w of this.wishes) if (due(w)) this.block(w.s, w.face, w.lane, w.until);
      this.wishes = this.wishes.filter((w) => !due(w));
      if (s < 60) continue;
      // in a run by the beat the trains are few: what there is to do is asked for, not sprung
      const tries = this.mode === "beat" ? (s > 330 && this.rng() < 0.1 + 0.1 * hard ? 1 : 0) : s < 330 ? 2 : (5 + 5 * hard) * (this.turning(s) ? 0.5 : 1);
      for (let i = 0; i < tries; i++) this.offer(this.random(s + this.rng() * 8, hard));
    }
  }

  private block(s: number, face: Face, lane: number, until?: number) {
    if (until) {
      const room = until - 0.4 * speedAt(s) - s; // gone by the time the runner is back
      for (const rate of [0.55, 0.4, 0.3, 0]) for (let late = 0; late < 16; late += 4) {
        const cars = Math.min(4, Math.floor(((room - late) * (1 + rate) + 1) / 15));
        if (cars > 0 && this.offer(Ob.train(s + late, face, lane, cars, rate))) return;
      }
    }
    const cars = 1 + Math.floor(this.rng() * 3);
    for (const o of [Ob.train(s, face, lane, cars, 0.35 + this.rng() * 0.4), Ob.train(s, face, lane, cars, 0), Ob.train(s, face, lane, 1, 0), Ob.low(s, face, lane)]) {
      if (this.offer(o)) return;
    }
  }

  private random(s: number, hard: number): Obstacle {
    const here = this.path[this.index(s)].face, beat = this.mode === "beat";
    const face = beat || this.rng() < 0.45 ? here : turn(here, 1 + Math.floor(this.rng() * 3));
    const lane = Math.floor(this.rng() * 3), cars = 1 + Math.floor(this.rng() * 4);
    const kind = this.pick<string>([["come", 9], ["go", 4], ["stand", 0.8], ["low", beat ? 0 : 0.5], ["high", beat ? 0 : 0.4], ["cross", beat || s < 500 || this.turning(s) || this.turning(s + 12) ? 0 : 0.33 + 0.28 * hard]]);
    switch (kind) {
      case "come": return Ob.train(s, face, lane, cars, 0.3 + this.rng() * 0.45);
      case "go": return Ob.train(s, face, lane, cars, -0.15 - this.rng() * 0.3);
      case "stand": return Ob.train(s, face, lane, cars, 0);
      case "low": return Ob.low(s, face, lane);
      case "high": return Ob.high(s, face, lane);
      default: {
        // of all the ways across, the first one that is open
        const wall = H - TRAIN_H / 2, offsets = [-wall, -LANE, 0, 0, LANE, wall], first = Math.floor(this.rng() * 12);
        const dir = this.rng() < 0.5 ? 1 : -1, phase = this.rng() < 0.6 ? 0 : (this.rng() - 0.5) * 60;
        let way = first;
        for (let i = 0; i < 12 && !this.opens(s, way < 6 ? "x" : "y", offsets[way % 6]); i++) way = (first + i + 1) % 12;
        return Ob.cross(s, way < 6 ? "x" : "y", offsets[way % 6], dir, phase);
      }
    }
  }

  /**
   * A crossing train goes through two faces of the shaft, and close to a third it lies along it. A deck it goes
   * through has an opening for it, cut round the middle of a track that is there for the opening's whole length.
   * A deck it would only graze, or lie on, has none: that way it may not go.
   */
  private opens(m: number, axis: "x" | "y", offset: number) {
    const decks = (f: Face) => {
      let all = 7, any = 0;
      for (let k = Math.floor((m - 2) / MOD); k <= Math.floor((m + Ob.CROSS_W + 2) / MOD); k++) { const t = this.tracks(f, k); all &= t; any |= t; }
      return { all, any };
    };
    for (const f of (axis === "x" ? [1, 3] : [0, 2]) as Face[]) {
      const u = offset * (axis === "x" ? RIGHT[f][1] : RIGHT[f][0]), lane = laneAt(u), { all, any } = decks(f);
      if (Math.abs(u - laneU(lane)) < 0.01 && all & (1 << lane)) continue;
      // nothing of the deck may be where it goes: no track, and no fence along the outermost one
      for (let l = 0; l < 3; l++) {
        if (!(any & (1 << l))) continue;
        const c = laneU(l), fence = (side: number) => (any & (1 << (l + side)) ? 0 : 1.7);
        if (u + TRAIN_H / 2 + 0.3 > c - LANE / 2 - fence(-1) && u - TRAIN_H / 2 - 0.3 < c + LANE / 2 + fence(1)) return false;
      }
    }
    if (Math.abs(offset) < LANE + 0.1) return true;
    return !decks(axis === "x" ? (offset < 0 ? 0 : 2) : offset < 0 ? 3 : 1).any;
  }

  private offer(o: Obstacle): boolean {
    if (!this.supported(o) || this.closes(o) || this.hitsPath(o) || this.obstacles.some((p) => this.clash(o, p))) return false;
    this.obstacles.push(o);
    return true;
  }

  /** A lone track is a way out: it may have a barrier on it, but not a train. */
  private closes(o: Obstacle) {
    if (o.kind !== "train") return false;
    const end = o.m + o.len / (1 + o.rate);
    for (let k = Math.floor(o.m / MOD); k <= Math.floor(end / MOD); k++) if (this.tracks(o.face, k) === 1 << o.lane) return true;
    return false;
  }

  private supported(o: Obstacle) {
    if (o.kind === "cross") return this.opens(o.m, o.axis, (o.axis === "x" ? o.rect[2] + o.rect[3] : o.rect[0] + o.rect[1]) / 2);
    const [a, b] = Ob.sweep(o);
    if (b > this.slabTo) return false;
    for (let k = Math.floor((a - 1) / MOD); k <= Math.floor((b + 1) / MOD); k++) if (!(this.tracks(o.face, k) & (1 << o.lane))) return false;
    return true;
  }

  private index(s: number, path = this.path) {
    let a = 0, b = path.length - 1;
    while (a < b) { const m = (a + b) >> 1; if (path[m].s < s) a = m + 1; else b = m; }
    return a;
  }

  private hitsPath(o: Obstacle) {
    // in a run by the beat she changes tracks at once, right behind a train: one that comes on closes with a player who is
    // early or late faster than the ground does
    const slack = SLACK * speedAt(o.m) * (this.mode === "beat" && o.kind === "train" ? 1 + Math.max(0, o.rate) : 1) + 0.35;
    const end = o.m + (o.kind === "train" ? o.len / (1 + o.rate) : o.len) + slack * 3;
    const touches = (path: Sample[]) => {
      for (let i = this.index(o.m - slack * 3, path); i < path.length && path[i].s < end; i++) {
        const p = path[i], z = Ob.near(o, p.s);
        if (p.s < z - slack || p.s > z + o.len + slack) continue;
        if (overlaps(p.rect, Ob.rectAt(o, p.s), 0.3)) return true;
      }
      return false;
    };
    return touches(this.path) || this.exits.some((e) => e[0].s < end && e[e.length - 1].s > o.m - slack * 3 && touches(e));
  }

  /** Two obstacles must not be seen passing through each other. */
  private clash(a: Obstacle, b: Obstacle) {
    if (b.m > a.m + 300 || b.m < a.m - 300) return false;
    if (!overlaps(a.rect, b.rect, 0.2)) return false;
    const last = Math.max(a.m, b.m) + 10;
    for (let s = Math.min(a.m, b.m) - 210; s <= last; s += 6) {
      const za = Ob.near(a, s), zb = Ob.near(b, s);
      if (za < zb + b.len + 5 && zb < za + a.len + 5) {
        const ra = [...Ob.rectAt(a, s)] as Rect;
        if (overlaps(ra, Ob.rectAt(b, s), 0.2)) return true;
      }
    }
    return false;
  }
}

/** Plays a track by the ghost's own moves. */
export class Pilot {
  private done = -1;
  private made = new WeakSet<Action>();
  constructor(private track: Track, private runner: Runner, private late: () => number = () => 0) {}
  private wait = 0;
  step() {
    for (const a of this.track.actions) {
      if (a.s < this.done || this.made.has(a)) continue;
      if (a.s + this.wait > this.runner.s) return;
      this.done = a.s;
      this.made.add(a);
      this.wait = this.late() * speedAt(a.s);
      this.runner.press(a.input);
    }
  }
}
