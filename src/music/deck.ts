import { BEAT } from "../sim/runner";
import { store } from "../store";
import { analyse } from "./beats";

// A run to one's own music. The recordings are files picked from the device, or lie in the folder
// `tracks` beside the game where it is run from its sources; they are never part of it and never leave
// the device. Each is read once, its beats are found, and then it is played as a tape whose speed
// follows the run's clock, so that the beats of the tape fall on the beats of the run.

const FILES = import.meta.glob<string>("../../tracks/*.{mp3,m4a,aac,ogg,opus,flac,wav,MP3,M4A,AAC,OGG,OPUS,FLAC,WAV}", { eager: true, query: "?url", import: "default" });

let reader: OfflineAudioContext | null = null;
/** What every recording is played at, and how loud each is made on the whole (root mean square, before that). */
const LEVEL = 0.6, LOUD = 0.2;
/** A recording of fewer beats than this is not run to. */
const SHORT = 24;

/** One recording: what it is called, its sound once it is read, and where its beats are. */
export class Deck {
  readonly name: string;
  buffer: AudioBuffer | null = null;
  /** Seconds from the start of the recording. */
  beats: number[] = [];
  bpm = 0;
  /** Seconds between its beats, as a rule. */
  gap = 0.5;
  /** What its sound is multiplied by, so that a quiet recording and a loud one are heard alike. */
  level = 1;
  /** The beat it goes on from when its turn comes again. */
  at = 0;
  failed = false;
  private busy: Promise<void> | null = null;

  constructor(path: string, readonly url: string) {
    this.name = path.slice(path.lastIndexOf("/") + 1).replace(/\.\w+$/, "").normalize("NFC");
  }

  get ready() { return !!this.buffer && this.beats.length > 1; }

  /** Reads the recording and finds its beats; they are found once and kept. */
  load() { return (this.busy ??= this.read().catch((e) => { this.busy = null; this.failed = true; throw e; })); }

  private async read() {
    const bytes = await (await fetch(this.url)).arrayBuffer();
    const buffer = await (reader ??= new OfflineAudioContext(2, 1, 44100)).decodeAudioData(bytes);
    const key = `beats.3.${this.name}`;
    let found: { n: number; bpm: number; beats: number[]; level: number } | null = null;
    try { found = JSON.parse(store.get(key) ?? "null"); } catch { /* found again below */ }
    if (found?.n !== buffer.length || !(found.beats?.length > 1)) {
      const x = new Float32Array(buffer.length);
      let peak = 0, sq = 0;
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const d = buffer.getChannelData(ch);
        for (let i = 0; i < x.length; i++) { const v = d[i]; x[i] += v / buffer.numberOfChannels; sq += v * v; if (v > peak) peak = v; else if (-v > peak) peak = -v; }
      }
      // as loud as any other, as far as its peaks leave room
      const rms = Math.sqrt(sq / Math.max(1, x.length * buffer.numberOfChannels));
      const level = rms > 1e-4 ? Math.max(0.3, Math.min(LOUD / rms, 1 / (peak * LEVEL), 4)) : 1;
      found = { n: buffer.length, level: Math.round(level * 1000) / 1000, ...analyse(x, buffer.sampleRate) };
      store.set(key, JSON.stringify(found));
    }
    if (found.beats.length < SHORT) throw new Error("too short to run to");
    this.beats = found.beats; this.bpm = found.bpm; this.gap = 60 / found.bpm; this.level = found.level || 1;
    this.buffer = buffer;
  }

  /** Lets the sound go: a decoded recording is some ninety megabytes. Its beats stay. */
  drop() { this.buffer = null; this.busy = null; }

  /** The second of the recording at beat `f`, which may be between two beats or past either end. */
  time(f: number) {
    const b = this.beats, last = b.length - 1, i = Math.max(0, Math.min(last - 1, Math.floor(f)));
    return b[i] + (f - i) * (b[i + 1] - b[i]);
  }
  /** Seconds from beat to beat around beat `f`. */
  span(f: number) { const b = this.beats, i = Math.max(0, Math.min(b.length - 2, Math.floor(f))); return b[i + 1] - b[i]; }
  /** A beat to go on from: the first one again when the recording is at its end. */
  wrap(i: number) { return i < 0 || i > this.beats.length - 9 ? 0 : i; }
}

/** The recordings there are to run to, and which of them are played. */
export class Playlist {
  readonly decks = Object.entries(FILES).sort(([a], [b]) => a.localeCompare(b, "ru", { numeric: true })).map(([path, url]) => new Deck(path, url));
  private out = new Set<string>(JSON.parse(store.get("skipped") ?? "[]") as string[]);
  private current: Deck | null = null;

  /** Those that are played, in order: all of them when none is chosen. */
  get chosen() {
    const good = this.decks.filter((d) => !d.failed), picked = good.filter((d) => !this.out.has(d.name));
    return picked.length ? picked : good;
  }
  picked(d: Deck) { return this.chosen.includes(d); }
  /** Files picked from the device: these are played now, the first of them first, and the rest wait. */
  add(files: File[]) {
    const fresh = [...new Map(files.map((f) => [f.name, f])).values()].map((f) => new Deck(f.name, URL.createObjectURL(f)));
    // the same one picked again takes the place of what it was; one that could not be read is forgotten
    for (let i = this.decks.length - 1; i >= 0; i--) {
      const old = this.decks[i], mine = old.url.startsWith("blob:");
      if (!fresh.some((d) => d.name === old.name) && !(mine && old.failed)) continue;
      this.decks.splice(i, 1);
      if (mine) URL.revokeObjectURL(old.url);
    }
    this.out = new Set(this.decks.map((d) => d.name));
    this.decks.push(...fresh);
    store.set("skipped", JSON.stringify([...this.out]));
    this.current = fresh[0] ?? this.current;
  }
  /** Takes a recording in or out; the last one stays in. */
  pick(d: Deck, on: boolean) {
    if (this.decks.every((x) => this.out.has(x.name))) this.out.clear(); // none was left in, so all were played
    if (on) this.out.delete(d.name); else if (this.chosen.length > 1) this.out.add(d.name);
    store.set("skipped", JSON.stringify([...this.out]));
  }
  /** The one that plays, or plays first. */
  get now() { const c = this.chosen; return this.current && c.includes(this.current) ? this.current : (this.current = c[0] ?? null); }
  set now(d: Deck | null) { this.current = d; }
  /** The one whose turn is next; none where there is only one. */
  get next() { const c = this.chosen, d = c[(c.indexOf(this.now!) + 1) % c.length]; return d && d !== this.now ? d : null; }

  /** Reads the one that plays, then the next one behind the scenes; the rest let their sound go. */
  async prepare() {
    const now = this.now, next = this.next;
    for (const d of this.decks) if (d !== now && d !== next) d.drop();
    if (!now) return;
    await now.load();
    next?.load().catch(() => {});
  }
}

interface Voice { deck: Deck; off: number; src: AudioBufferSourceNode; gain: GainNode; pos: number; at: number; r: number; err: number; ends: number }

/** How far ahead of the sound card's clock a speed is set, seconds. */
const LEAD = 0.03;

/**
 * Plays decks as tapes. Beat `k` of the run is a beat of the tape, and every frame the tape's speed is
 * set to what the run's clock asks for, a little more or less where the tape has fallen behind or run on.
 */
export class Player {
  private voices: Voice[] = [];
  private coming: { deck: Deck; k: number } | null = null;
  private tone: BiquadFilterNode; // shut only when the run is over: while it goes, the music is as loud and as bright as it was recorded
  private out: GainNode;
  private fallen = false;
  /** The clock's pace a frame ago, and when that was: where the pace is going is where the tape's speed is set. */
  private pace = 0;
  private seen = 0;

  constructor(private ctx: BaseAudioContext, muted = false) {
    this.out = ctx.createGain(); this.out.gain.value = muted ? 0 : LEVEL; this.out.connect(ctx.destination);
    this.tone = ctx.createBiquadFilter(); this.tone.type = "lowpass"; this.tone.frequency.value = 22000; this.tone.Q.value = 0.5;
    this.tone.connect(this.out);
  }

  mute(m: boolean) { this.out.gain.setTargetAtTime(m ? 0 : LEVEL, this.ctx.currentTime, 0.05); }
  /** The deck that is heard, or is about to be. */
  get deck() { return this.coming?.deck ?? this.voices.find((v) => !v.ends)?.deck ?? null; }
  /** From beat `k` of the run this deck plays, from where it stopped; what played before it is cut on that beat. */
  play(deck: Deck, k: number) { this.coming = { deck, k }; }
  /** A run starts: nothing of the last one is heard. With `t`, the second the last one was left at, what was playing remembers its place. */
  reset(t?: number) { this.hush(0, t); this.voices = []; this.coming = null; this.fallen = false; this.seen = 0; this.tone.frequency.cancelScheduledValues(0); this.tone.frequency.value = 22000; }

  private begin(deck: Deck, off: number, f: number, when: number, rate: number): Voice {
    const c = this.ctx, src = c.createBufferSource(), gain = c.createGain(), pos = Math.max(0, deck.time(f)), r = Math.max(0.01, (rate * deck.span(f)) / BEAT);
    src.buffer = deck.buffer; src.playbackRate.value = r;
    gain.gain.value = 0; gain.gain.setValueAtTime(0, when); gain.gain.linearRampToValueAtTime(deck.level, when + 0.015);
    src.connect(gain).connect(this.tone);
    src.start(when, pos);
    return { deck, off, src, gain, pos, at: when, r, err: 0, ends: 0 };
  }
  private end(v: Voice, when: number, over: number) {
    v.gain.gain.cancelScheduledValues(when); v.gain.gain.setTargetAtTime(0, when, Math.max(0.001, over));
    v.ends = when + over * 6 + 0.01;
    v.src.stop(v.ends);
  }
  /** Everything fades; with `t`, the second of the run, each deck remembers where it was. */
  private hush(over: number, t?: number) {
    for (const v of this.voices) if (!v.ends) { if (t !== undefined) v.deck.at = v.deck.wrap(Math.floor(t / BEAT + v.off)); this.end(v, this.ctx.currentTime, over); }
  }

  /** Call every frame with the run's own time and how fast it passes. */
  tick(t: number, rate: number, s: { live: boolean; dead: boolean }) {
    const c = this.ctx, now = c.currentTime;
    if (c instanceof AudioContext && c.state !== "running") return;
    this.voices = this.voices.filter((v) => !v.ends || now < v.ends);
    if (!s.live) { this.coming = null; return this.hush(0.12, t); }
    if (s.dead) {
      // the tape runs down
      if (!this.fallen) this.tone.frequency.setTargetAtTime(200, now, 0.4);
      if (!this.fallen) for (const v of this.voices) if (!v.ends) {
        v.deck.at = v.deck.wrap(Math.floor(t / BEAT + v.off));
        v.src.playbackRate.cancelScheduledValues(now); v.src.playbackRate.setTargetAtTime(0.001, now, 0.28);
        v.ends = now + 2; v.src.stop(v.ends);
      }
      this.fallen = true;
      return;
    }
    // a speed set now is heard a moment later, and the run's clock will have changed its pace by then: both are set for the pace it is coming to
    const frame = now - this.seen, bend = this.seen && frame > 0.002 && frame < 0.1 ? ((rate - this.pace) / frame) * (LEAD + frame) : 0;
    this.pace = rate; this.seen = now;
    rate = Math.max(0.01, rate + Math.max(-0.1 * rate, Math.min(0.1 * rate, bend)));
    const a = now + LEAD, x = (t + LEAD * (this.pace + rate) / 2) / BEAT, n = this.coming;
    if (n?.deck.buffer && (n.k - x) * BEAT < 0.035 * rate) { // no sooner: the clock may change its pace before the beat comes
      const when = a + Math.max(0, ((n.k - x) * BEAT) / rate);
      for (const v of this.voices) if (!v.ends) { v.deck.at = v.deck.wrap(Math.round(n.k + v.off)); this.end(v, when, 0.07); }
      this.coming = null;
      this.voices.push(this.begin(n.deck, n.deck.at - n.k, n.deck.at + Math.max(0, x - n.k), when, rate));
    }
    for (const v of this.voices) {
      if (v.ends || a <= v.at) continue;
      const f = x + v.off, want = v.deck.time(f), speed = (rate * v.deck.span(f)) / BEAT, lag = want - (v.pos + v.r * (a - v.at));
      if (Math.abs(lag) > 0.25) {
        // a frame that took too long: the tape is put where it should be
        v.src.stop(a);
        v.src = c.createBufferSource(); v.src.buffer = v.deck.buffer; v.src.playbackRate.value = v.r = Math.max(0.01, speed);
        v.src.connect(v.gain); v.src.start(a, Math.max(0, want));
        v.pos = Math.max(0, want); v.at = a; v.err = 0;
        continue;
      }
      // the lag is read against two clocks that tick apart, so it is taken slowly: the speed must not tremble.
      // Past a hundredth of a second it is a frame that was lost, and is made up for sooner
      v.err += (lag - v.err) * (1 - Math.exp(-(a - v.at) / 0.3));
      const far = Math.sign(v.err) * Math.max(0, Math.abs(v.err) - 0.01);
      const r = Math.min(4, Math.max(0.01, speed * (1 + Math.max(-0.1, Math.min(0.1, v.err * 0.7 + far * 2.5)))));
      v.src.playbackRate.setValueAtTime(r, a);
      v.pos += v.r * (a - v.at); v.at = a; v.r = r;
    }
  }
}
