import { mulberry } from "../sim/frame";
import { BEAT, HALF_BEAT } from "../sim/runner";

// The music is written here and only played elsewhere: for every sixteenth, what sounds on it.
// It starts as a kick and four notes a bar. Notes picked up on the way bring six more parts in,
// and the runner's own moves, when made in time, are kept as hits of a drum loop.

export const STEPS = 16; // sixteenths in a bar
export const STEP = BEAT / 4; // seconds
export const LOOP = 32; // the runner's own loop: two bars
/** How far from a half beat a move may be made and still be in time, seconds. */
export const WINDOW = 0.07;
const FULL = 3; // a part has this many stages

export const BASS = 0, HATS = 1, ARP = 2, PAD = 3, LEAD = 4, BELL = 5;
/** The parts in the order their notes first come; each has its colour, the same on the way, in the sky and on the screen. */
export const PARTS = [
  { name: "бас", hex: "#3f6bff" },
  { name: "тарелки", hex: "#b6ff2e" },
  { name: "арпеджио", hex: "#19e3ff" },
  { name: "аккорды", hex: "#ff2fd6" },
  { name: "голос", hex: "#ff7a1a" },
  { name: "колокольчики", hex: "#a45cff" },
] as const;

export type Voice = "kick" | "theme" | "bass" | "hat" | "open" | "arp" | "pad" | "gate" | "lead" | "bell" | Move;
/** What a move of the runner sounds like once it is in the loop. */
export type Move = "snare" | "shh" | "tick" | "tom";
export interface Hit {
  /** The part it belongs to; -1 what is always there, -2 the runner's own loop. */
  part: number;
  voice: Voice;
  /** Pitch as a MIDI number; a chord for the pad. */
  midi: number;
  chord?: number[];
  /** Length in sixteenths, loudness 0 to 1, where between the ears. */
  len: number; vel: number; pan: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10], PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];
/** A key, and four chords a bar each, as steps of its scale. One for each light of the city. */
export const MOODS = [
  { root: 57, scale: MINOR, chords: [0, 5, 2, 6] }, // morning: Am F C G
  { root: 50, scale: MINOR, chords: [0, 6, 5, 6] }, // sunset: Dm C B♭ C
  { root: 54, scale: MINOR, chords: [0, 3, 5, 4] }, // rain: F♯m Bm D C♯m
  { root: 52, scale: PHRYGIAN, chords: [0, 1, 0, 6] }, // night: Em F Em Dm
];

const mod = (a: number, b: number) => ((a % b) + b) % b;
export const pitch = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** The same note in the octave that starts at `from`. */
const fold = (midi: number, from: number) => from + mod(midi - from, 12);

// One letter a sixteenth. Bass: r the chord's root, f its fifth, o the root an octave up.
const BASS_LINES = [
  ["r.......r.......", "r.......r.....f.", "r.....r.r......."],
  ["r.r.r.o.r.r.r.o.", "r.o.r.o.r.o.r.o.", "r.r.f.r.r.r.o.f."],
  ["r..r..o.r..r..f.", "r.ro..r.r.fr..o.", "r...r.orr...f.or"],
];
// Cymbals: x soft, X loud, O open.
const HAT_LINES = [
  ["..x...x...x...x.", "..x...x...x..xx.", "..x...x.x.x...x."],
  ["x.X.x.X.x.X.x.O.", "x.X.x.Xxx.X.x.O.", "x.X.xxX.x.X.x.O."],
  ["xxXxxxXxxxXxxxOx", "x.XxxxX.x.XxxxOx", "xxXxx.XxxxXxO.Xx"],
];
// Arpeggio: rungs of a ladder of the chord's notes.
const ARP_LINES = [
  ["0.1.2.3.2.1.2.3.", "0.2.1.3.2.4.3.2.", "3.2.1.0.1.2.3.4."],
  ["0123432101234321", "0213243521324354", "4321012343210123"],
  ["0213243542312013", "0.12.34.5.43.21.", "0123456543210246"],
];
const GATES = ["X.xX.xX.X.xX.xX.", "X.X.X.X.X.X.X.X.", "XxxXxxX.XxxXxxX."];
/** Rhythms of a bar of the tune: where a note starts and how long it is held. */
const PHRASES: [number, number][][] = [
  [[0, 3], [3, 3], [6, 2], [8, 6]],
  [[2, 2], [4, 2], [6, 2], [8, 4], [12, 4]],
  [[0, 2], [3, 1], [4, 2], [7, 1], [8, 5]],
  [[0, 6], [6, 2], [8, 2], [10, 2], [12, 4]],
];
const BUSY: [number, number][][] = [
  [[0, 2], [2, 1], [3, 3], [6, 2], [8, 2], [10, 2], [12, 3]],
  [[0, 1], [2, 2], [4, 2], [6, 1], [7, 1], [8, 4], [12, 2], [14, 2]],
];

interface Kept { step: number; voice: Move; pan: number; born: number }

export class Music {
  /** How far each part has come in, 0 to 3, and which of its tunes it plays. */
  levels = [0, 0, 0, 0, 0, 0];
  vary = [0, 0, 0, 0, 0, 0];
  mood = 0;
  /** Moves kept in the loop. */
  kept: Kept[] = [];
  private next: { bar: number; mood: number } | null = null;
  private tunes = new Map<string, (readonly [number, number] | null)[][]>();
  private seen = -1;
  /** When each part last sounded, in seconds of the run; the kick is the last of them. */
  readonly last = [-9, -9, -9, -9, -9, -9, -9];

  reset(mood = 0) {
    this.levels.fill(0); this.vary.fill(0); this.last.fill(-9);
    this.kept = []; this.next = null; this.mood = mood; this.seen = -1;
  }

  /** A note was picked up: its part comes in, then grows, and when it is whole it changes its tune. */
  take(tone: number) { if (this.levels[tone] < FULL) this.levels[tone]++; else this.vary[tone]++; }

  /** The key changes with the light, at the next bar line. */
  season(mood: number, t: number) {
    mood = mod(mood, MOODS.length);
    if (mood !== this.mood) this.next = { bar: Math.floor(t / STEP / STEPS) + 1, mood };
  }

  /** A move made in time stays in the loop for four turns of it. */
  keep(voice: Move, step: number, pan = 0) {
    const at = mod(step, LOOP);
    this.kept = this.kept.filter((k) => k.step !== at || k.voice !== voice);
    this.kept.push({ step: at, voice, pan, born: Math.floor(step / LOOP) });
  }

  /** Follows the run and notes when each part sounds, for whoever draws the music. */
  follow(t: number) {
    const k = Math.floor(t / STEP);
    if (k < this.seen || k > this.seen + 64) this.seen = k - 1;
    for (let i = this.seen + 1; i <= k; i++) for (const h of this.step(i)) {
      if (h.voice === "kick") this.last[6] = i * STEP;
      else if (h.part >= 0 && h.voice !== "gate") this.last[h.part] = i * STEP;
    }
    this.seen = k;
  }

  /** Everything that sounds on sixteenth `k` of the run. */
  step(k: number): Hit[] {
    const bar = Math.floor(k / STEPS), s = k - bar * STEPS, out: Hit[] = [];
    if (this.next && bar >= this.next.bar) { this.mood = this.next.mood; this.next = null; }
    const m = MOODS[this.mood], c = m.chords[bar % 4], L = this.levels, V = this.vary;
    const tone = (d: number, oct = 0) => m.root + m.scale[mod(d, 7)] + 12 * Math.floor(d / 7) + 12 * oct;
    const add = (part: number, voice: Voice, midi: number, len: number, vel: number, pan = 0) => { out.push({ part, voice, midi, len, vel, pan }); };
    const line = (lines: string[][], part: number) => lines[L[part] - 1][V[part] % 3][s];
    const until = (text: string) => { let n = 1; while (s + n < STEPS && text[s + n] === ".") n++; return n; };

    // always there: the beat, and the chord a note at a time
    if (s % 4 === 0) {
      add(-1, "kick", 36, 1, s === 0 ? 1 : 0.86);
      add(-1, "theme", tone(c + [0, 4, 7, 4][s / 4], 1), 3, s === 0 ? 0.6 : 0.45, s % 8 ? 0.25 : -0.25);
    }

    if (L[BASS]) {
      const root = fold(tone(c), 28), ch = line(BASS_LINES, BASS);
      if (ch !== ".") add(BASS, "bass", ch === "r" ? root : ch === "f" ? root + 7 : root + 12, Math.min(until(BASS_LINES[L[BASS] - 1][V[BASS] % 3]), L[BASS] === 1 ? 6 : 3), ch === "o" ? 0.8 : 1);
    }
    if (L[HATS]) {
      const ch = line(HAT_LINES, HATS);
      if (ch === "O" && bar % 2) add(HATS, "open", 0, 3, 0.7, 0.2);
      else if (ch !== ".") add(HATS, "hat", 0, 1, ch === "x" ? 0.4 : 0.8, k % 2 ? 0.3 : -0.2);
    }
    if (L[ARP]) {
      const ch = line(ARP_LINES, ARP);
      if (ch !== ".") { const rung = Number(ch); add(ARP, "arp", tone(c + [0, 2, 4, 7, 9, 11, 14][rung], 1), L[ARP] === 1 ? 2 : 1, rung % 3 ? 0.6 : 0.8, ((s % 4) - 1.5) * 0.3); }
    }
    {
      const close = (d: number) => fold(tone(d), 50), l = L[PAD];
      if (s === 0) out.push({ part: PAD, voice: "pad", midi: 0, chord: [fold(tone(c), 38), l ? close(c + 2) : fold(tone(c + 4), 45), close(c + 4), l > 1 ? close(c + 6) : close(c)], len: STEPS, vel: l / FULL, pan: 0 });
      if (l === FULL) { const g = GATES[V[PAD] % 3][s]; add(PAD, "gate", 0, 1, g === "X" ? 1 : g === "x" ? 0.55 : 0.12); }
    }
    if (L[LEAD] && (L[LEAD] > 1 || bar % 2 === 0)) {
      const note = this.tune(L[LEAD] === FULL)[bar % 4][s];
      if (note) add(LEAD, "lead", note[0], note[1], 0.85);
    }
    if (L[BELL]) {
      const turn = V[BELL], high = (d: number) => fold(tone(d), 76);
      if (L[BELL] === 1) { if (s === 0) add(BELL, "bell", high(c + (mod(bar + turn, 2) ? 2 : 4)), 8, 0.8, 0.3); }
      else if (s % 3 === 0 && s < 15) add(BELL, "bell", high(c + [4, 0, 2, 0, 4][mod(s / 3 + turn, 5)]) + (s === 6 ? 12 : 0), 3, s ? 0.55 : 0.8, s % 2 ? -0.4 : 0.4);
      if (L[BELL] === FULL && s >= 14) add(BELL, "bell", high(c + (s === 14 ? 2 : 4)) + 12, 1, 0.45, 0);
    }

    const turn = Math.floor(k / LOOP);
    this.kept = this.kept.filter((h) => turn - h.born <= 4);
    for (const h of this.kept) if (h.step === k % LOOP && turn > h.born) add(-2, h.voice, 0, 1, 0.85 * (1 - (turn - h.born) / 5), h.pan);
    return out;
  }

  /** The tune of the lead: four bars over the four chords, made up once for a key and a turn of the part. */
  private tune(busy: boolean) {
    const key = `${this.mood},${this.vary[LEAD]},${busy}`;
    let bars = this.tunes.get(key);
    if (bars) return bars;
    const m = MOODS[this.mood], r = mulberry(1000 * this.mood + 37 * this.vary[LEAD] + 5), from = m.root + 12;
    const pool: number[] = []; // five notes of the scale that sit well over any of its chords, across an octave and a half
    for (let o = 0; o < 2; o++) for (const d of [0, 2, 3, 4, 6]) { const n = from + m.scale[d] + 12 * o; if (n <= from + 19) pool.push(n); }
    let at = 2 + Math.floor(r() * 3);
    bars = m.chords.map((c, bar) => {
      const notes: (readonly [number, number] | null)[] = Array(STEPS).fill(null);
      const rhythm = busy ? BUSY[(bar + this.vary[LEAD]) % 2] : PHRASES[Math.floor(r() * PHRASES.length)];
      const chord = [0, 2, 4].map((d) => m.root + m.scale[mod(c + d, 7)]);
      rhythm.forEach(([s, len], i) => {
        at = Math.max(0, Math.min(pool.length - 1, at + [-2, -1, -1, 1, 1, 2][Math.floor(r() * 6)]));
        let n = pool[at];
        if (i === rhythm.length - 1) { // a bar comes to rest on a note of its chord
          n = [n, n + 1, n - 1, n + 2, n - 2].find((x) => chord.some((ch) => mod(x - ch, 12) === 0)) ?? n;
          at = pool.reduce((best, p, j) => (Math.abs(p - n) < Math.abs(pool[best] - n) ? j : best), 0);
        }
        notes[s] = [n, len];
      });
      return notes;
    });
    this.tunes.set(key, bars);
    return bars;
  }
}

/** How well a move made at second `t` of the run sits on the beat. */
export function judge(t: number) {
  const half = Math.round(t / HALF_BEAT), off = t - half * HALF_BEAT;
  return { on: Math.abs(off) <= WINDOW, off, step: half * 2 };
}
