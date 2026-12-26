import { BASS, type Hit, LEAD, type Move, type Music, PAD, pitch, STEP } from "./music/score";

/** One voice that sings a note at a time: oscillators that never stop, a filter and a loudness to play them with. */
interface Mono { oscs: [OscillatorNode, number][]; filter: BiquadFilterNode; amp: GainNode }
type Shape = [type: OscillatorType, ratio: number, level: number, detune: number];

/**
 * Everything heard is synthesised. The music is written in `music/score.ts`; here it is played, a
 * sixteenth at a time, a little ahead of the run. Its clock is the run's own, so that when the run
 * slows down for a moment the music slows down with it and stays on the track's beat.
 */
export class Sound {
  muted = false;
  /** Whether the music is the game's own. Over somebody's recording only the runner's moves and the city are heard, and nothing that has a pitch. */
  own = true;
  private owned = true;
  private ctx: BaseAudioContext | null = null;
  private out!: GainNode;
  private bus!: GainNode; // all the music
  private tone!: BiquadFilterNode; // closes when the runner is out of time, opens when in
  private duck!: GainNode; // what makes room for the kick
  private echo!: GainNode;
  private room!: GainNode;
  private noise!: AudioBuffer;
  private bass!: Mono;
  private arp!: Mono;
  private lead!: Mono;
  private pad!: { oscs: OscillatorNode[]; filter: BiquadFilterNode; gate: GainNode; level: GainNode };
  private rain!: GainNode;
  private hover!: GainNode;
  private cursor = 0;
  private open = 0; // how far the tone filter is open, 0 to 1
  private dull = 0; // seconds it stays shut after a move out of time
  private state = 0; // 1 after a blow, 2 when the run is over

  constructor(private music: Music) {}

  /** What everything sounds through, once there is sound. */
  get context() { return this.ctx; }

  /** Seconds between asking for a sound and hearing it; a move is judged by what was heard. */
  get latency() {
    const c = this.ctx as AudioContext | null;
    return c ? Math.min(0.2, (c.outputLatency || 0) + (c.baseLatency || 0)) : 0;
  }

  /** Starts sound on the first key or touch; `into` is for rendering a stretch of music to a file. */
  wake(into?: BaseAudioContext) {
    if (this.ctx) { void (this.ctx as AudioContext).resume?.(); return; }
    const c = (this.ctx = into ?? new AudioContext()), gain = (v: number, to?: AudioNode) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -15; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.18;
    comp.connect(c.destination);
    this.out = gain(this.muted ? 0 : 0.85, comp);
    this.tone = c.createBiquadFilter();
    this.tone.type = "lowpass"; this.tone.frequency.value = 6000; this.tone.Q.value = 0.6;
    this.tone.connect(gain(0.6, this.out));
    this.bus = gain(1, this.tone);
    this.duck = gain(1, this.bus);

    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // an echo three sixteenths long, and a room
    this.echo = gain(1);
    const delay = c.createDelay(1), back = gain(0.36), damp = c.createBiquadFilter();
    delay.delayTime.value = STEP * 3; damp.type = "lowpass"; damp.frequency.value = 2600;
    this.echo.connect(delay); delay.connect(damp).connect(back).connect(delay); damp.connect(gain(0.5, this.bus));
    this.room = gain(1);
    const hall = c.createConvolver(), len = Math.floor(c.sampleRate * 1.5), ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); for (let i = 0; i < len; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
    hall.buffer = ir;
    this.room.connect(hall).connect(gain(0.32, this.bus));

    this.bass = this.mono([["sawtooth", 1, 0.5, 0], ["square", 0.5, 0.42, 0], ["sine", 1, 0.5, 0]], gain(0.5, this.duck), 3);
    this.arp = this.mono([["sawtooth", 1, 0.4, -6], ["triangle", 1, 0.7, 5]], gain(0.2, this.duck), 2);
    this.arp.amp.connect(gain(0.1, this.echo));
    this.lead = this.mono([["square", 1, 0.3, 0], ["sawtooth", 1, 0.3, 7], ["triangle", 2, 0.15, 0]], gain(0.17, this.bus), 1.5);
    this.lead.amp.connect(gain(0.08, this.echo)); this.lead.amp.connect(gain(0.1, this.room));
    const wobble = c.createOscillator(), depth = gain(5);
    wobble.frequency.value = 5.3; wobble.connect(depth); wobble.start();
    for (const [o] of this.lead.oscs) depth.connect(o.detune);

    const filter = c.createBiquadFilter(), gate = gain(1), level = gain(0.05, this.duck);
    filter.type = "lowpass"; filter.frequency.value = 500; filter.Q.value = 1.2;
    filter.connect(gate).connect(level); level.connect(gain(0.6, this.room));
    this.pad = { oscs: [-7, 6, -4, 5].map((det, i) => { const o = c.createOscillator(); o.type = i % 2 ? "sawtooth" : "triangle"; o.detune.value = det; o.frequency.value = 110; o.connect(filter); o.start(); return o; }), filter, gate, level };

    // rain on the roofs, and the hum of a board
    const drops = c.createBufferSource(), wide = c.createBiquadFilter();
    drops.buffer = this.noise; drops.loop = true; wide.type = "bandpass"; wide.frequency.value = 1900; wide.Q.value = 0.35;
    this.rain = gain(0, this.out);
    drops.connect(wide).connect(this.rain); drops.start();
    const hum = c.createOscillator(), hum2 = c.createOscillator(), low = c.createBiquadFilter(), sway = c.createOscillator(), swing = gain(0.3);
    hum.type = "sawtooth"; hum.frequency.value = 82; hum2.type = "sawtooth"; hum2.frequency.value = 123.5; low.type = "lowpass"; low.frequency.value = 420; low.Q.value = 4;
    this.hover = gain(0, this.out);
    const trem = gain(0.7, this.hover);
    sway.frequency.value = 6.02; sway.connect(swing).connect(trem.gain);
    hum.connect(low); hum2.connect(low); low.connect(trem);
    for (const o of [hum, hum2, sway]) o.start();
  }

  private mono(shapes: Shape[], dest: AudioNode, q: number): Mono {
    const c = this.ctx!, filter = c.createBiquadFilter(), amp = c.createGain();
    filter.type = "lowpass"; filter.frequency.value = 800; filter.Q.value = q;
    amp.gain.value = 0;
    filter.connect(amp).connect(dest);
    const oscs = shapes.map(([type, ratio, level, detune]): [OscillatorNode, number] => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.detune.value = detune; g.gain.value = level;
      o.connect(g).connect(filter); o.start();
      return [o, ratio];
    });
    return { oscs, filter, amp };
  }

  private sing(v: Mono, f: number, at: number, len: number, vol: number, bright: number, glide = 0) {
    for (const [o, ratio] of v.oscs) {
      o.frequency.cancelScheduledValues(at);
      if (glide) o.frequency.setTargetAtTime(f * ratio, at, glide); else o.frequency.setValueAtTime(f * ratio, at);
    }
    v.amp.gain.cancelScheduledValues(at);
    v.amp.gain.setTargetAtTime(vol, at, 0.005);
    v.amp.gain.setTargetAtTime(0, at + len, 0.04);
    v.filter.frequency.cancelScheduledValues(at);
    v.filter.frequency.setTargetAtTime(bright, at, 0.004);
    v.filter.frequency.setTargetAtTime(Math.max(120, bright * 0.3), at + 0.03, Math.max(0.05, len * 0.6));
  }

  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05); }
  sleep() { void (this.ctx as AudioContext | null)?.suspend?.(); }

  private blip(type: OscillatorType, from: number, to: number, len: number, vol: number, at = 0, dest: AudioNode = this.out, pan = 0) {
    const c = this.ctx; if (!c) return;
    const t = Math.max(c.currentTime, at), o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; o.connect(g).connect(p).connect(dest); } else o.connect(g).connect(dest);
    o.start(t); o.stop(t + len + 0.02);
  }
  private hiss(type: BiquadFilterType, from: number, to: number, len: number, vol: number, o: { at?: number; attack?: number; pan?: number; q?: number; dest?: AudioNode } = {}) {
    const c = this.ctx; if (!c) return;
    const t = Math.max(c.currentTime, o.at ?? 0), src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner();
    src.buffer = this.noise; src.loop = true;
    f.type = type; f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (o.attack ?? 0.003));
    g.gain.exponentialRampToValueAtTime(0.0006, t + len);
    p.pan.value = o.pan ?? 0;
    src.connect(f).connect(g).connect(p).connect(o.dest ?? this.out);
    src.start(t, Math.random()); src.stop(t + len + 0.02);
  }
  /** A struck bell: one sine bent by another. */
  private bell(f: number, at: number, len: number, vol: number, pan: number) {
    const c = this.ctx!, car = c.createOscillator(), bend = c.createOscillator(), index = c.createGain(), g = c.createGain(), p = c.createStereoPanner();
    car.frequency.value = f; bend.frequency.value = f * 3.5;
    index.gain.setValueAtTime(f * 1.8, at); index.gain.exponentialRampToValueAtTime(f * 0.05, at + len * 0.5);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.003); g.gain.exponentialRampToValueAtTime(0.0008, at + len);
    p.pan.value = pan;
    bend.connect(index).connect(car.frequency);
    car.connect(g).connect(p); p.connect(this.bus); p.connect(this.room); p.connect(this.echo);
    car.start(at); bend.start(at); car.stop(at + len + 0.02); bend.stop(at + len + 0.02);
  }

  // --- drums ---

  private kick(at: number, vel: number) {
    this.blip("sine", 165, 44, 0.3, 0.95 * vel, at, this.bus);
    this.hiss("highpass", 2500, 1500, 0.015, 0.1 * vel, { at, dest: this.bus });
    const d = this.duck.gain;
    d.cancelScheduledValues(at); d.setTargetAtTime(0.45, at, 0.005); d.setTargetAtTime(1, at + 0.05, 0.09);
  }
  private drum(voice: Move, at: number, vel: number, pan: number, dest: AudioNode = this.bus) {
    switch (voice) {
      case "snare":
        this.hiss("bandpass", 2400, 1500, 0.19, 0.5 * vel, { at, q: 0.7, pan, dest });
        this.hiss("highpass", 6000, 5000, 0.11, 0.2 * vel, { at, pan, dest });
        this.blip("triangle", 210, 150, 0.1, 0.4 * vel, at, dest, pan);
        break;
      case "shh": this.hiss("bandpass", 5200, 1100, 0.36, 0.34 * vel, { at, q: 1.6, attack: 0.02, pan, dest }); break;
      case "tick":
        this.blip("sine", pan < 0 ? 620 : 830, pan < 0 ? 560 : 760, 0.07, 0.42 * vel, at, dest, pan);
        this.hiss("bandpass", 3800, 3000, 0.03, 0.2 * vel, { at, q: 3, pan, dest });
        break;
      case "tom":
        this.blip("sine", 150, 62, 0.42, 0.75 * vel, at, dest, pan);
        this.blip("triangle", 300, 124, 0.2, 0.2 * vel, at, dest, pan);
        break;
    }
  }

  // --- the music ---

  /** Plays what the score has on sixteenth `k` at the moment `at`. */
  schedule(k: number, at: number) {
    const m = this.music, lit = 0.35 + 0.65 * this.open;
    for (const h of m.step(k)) this.play(h, at, lit);
  }

  private play(h: Hit, at: number, lit: number) {
    const f = pitch(h.midi), len = h.len * STEP, L = this.music.levels;
    switch (h.voice) {
      case "kick": return this.kick(at, h.vel);
      case "theme":
        this.blip("triangle", f, f, 0.55, 0.2 * h.vel, at, this.bus, h.pan);
        return this.blip("sine", f * 2, f * 2, 0.3, 0.06 * h.vel, at, this.echo, h.pan);
      case "bass": return this.sing(this.bass, f, at, len * 0.9, h.vel, (L[BASS] > 1 ? 900 : 520) * (0.6 + lit), 0.012);
      case "hat": return this.hiss("highpass", 8500, 7500, 0.045, 0.16 * h.vel, { at, pan: h.pan, dest: this.bus });
      case "open": return this.hiss("highpass", 7000, 6000, 0.3, 0.15 * h.vel, { at, pan: h.pan, dest: this.bus });
      case "arp": return this.sing(this.arp, f, at, len * 0.7, h.vel, 1500 + 2600 * lit);
      case "lead": return this.sing(this.lead, f, at, len * 0.92, h.vel, 1300 + 1900 * lit, L[LEAD] > 1 ? 0.025 : 0.008);
      case "bell": return this.bell(f, at, 0.5 + len, 0.085 * h.vel, h.pan);
      case "pad": {
        const p = this.pad, l = L[PAD];
        this.chord = h.chord!;
        h.chord!.forEach((n, i) => p.oscs[i].frequency.setTargetAtTime(pitch(n), at, 0.07));
        p.level.gain.setTargetAtTime([0.045, 0.085, 0.105, 0.14][l], at, 0.3);
        p.filter.frequency.setTargetAtTime([420, 800, 1300, 2100][l] * (0.5 + lit), at, 0.3);
        if (l < 3) p.gate.gain.setTargetAtTime(1, at, 0.05);
        return;
      }
      case "gate": return void this.pad.gate.gain.setTargetAtTime(h.vel, at, 0.012);
      default: return this.drum(h.voice, at, h.vel, h.pan);
    }
  }

  /**
   * Call every frame with the run's own time and how fast it passes. Sixteenths are handed to the
   * sound card a tenth of a second ahead; the rest follows how the run is going.
   */
  tick(t: number, rate: number, s: { live: boolean; dead: boolean; hunted: boolean; streak: number; rain: number; board: boolean; stride: boolean }, dt: number) {
    const c = this.ctx as AudioContext | null; if (!c || c.state !== "running") return;
    const now = c.currentTime;
    if (s.live && !s.dead && rate > 0.05) {
      if (this.cursor * STEP < t - 0.03 || this.cursor * STEP > t + 1) this.cursor = Math.ceil(t / STEP); // a run begins, or a frame took too long
      for (; this.cursor * STEP < t + 0.1 * rate; this.cursor++) {
        const at = Math.max(now, now + (this.cursor * STEP - t) / rate); // never before now: a step a frame late is played at once
        if (this.own) this.schedule(this.cursor, at);
        if (s.stride && !s.board) this.hiss("bandpass", 2600, 1500, 0.05, this.cursor % 2 ? 0.05 : 0.075, { at, q: 0.8, pan: this.cursor % 2 ? 0.15 : -0.15 }); // gravel underfoot, in time
      }
    }
    if (this.own !== this.owned) { this.owned = this.own; this.duck.gain.cancelScheduledValues(now); this.duck.gain.setTargetAtTime(this.own ? 1 : 0, now, 0.05); }
    // in time the music is bright, a move out of time shuts it for a moment, a blow for as long as it hurts
    this.dull = Math.max(0, this.dull - dt);
    this.open += (Math.min(1, s.streak / 4) - this.open) * (1 - Math.exp(-dt * 3));
    const cut = s.dead ? 180 : !s.live ? 500 : s.hunted ? 650 : this.dull > 0 ? 800 : 3600 + 12000 * this.open;
    this.tone.frequency.setTargetAtTime(cut, now, s.dead ? 0.5 : this.dull > 0 || s.hunted ? 0.03 : 0.25);
    this.bus.gain.setTargetAtTime(s.live ? 1 : 0.5, now, 0.4);
    const state = s.dead ? 2 : s.hunted ? 1 : 0;
    if (state !== this.state) this.tape([0, -40, -1700][state], state === 2 ? 0.7 : 0.1);
    this.state = state;
    if (!s.live || s.dead) this.pad.gate.gain.setTargetAtTime(1, now, 0.1);
    this.rain.gain.setTargetAtTime((this.own ? 0.022 : 0.012) * s.rain * (0.8 + 0.2 * Math.sin(now * 0.5)), now, 0.5); // far under the music: it is seen more than heard, and the music is as loud in the rain as out of it
    this.hover.gain.setTargetAtTime(s.board && s.live && !s.dead ? (this.own ? 0.05 : 0.025) : 0, now, 0.15);
  }

  /** The tape slows: everything that is held sinks by so many hundredths of a semitone. */
  private tape(cents: number, over: number) {
    const now = this.ctx!.currentTime;
    for (const o of [...this.bass.oscs, ...this.arp.oscs].map((x) => x[0])) o.detune.setTargetAtTime(cents, now, over);
    this.pad.oscs.forEach((o, i) => o.detune.setTargetAtTime(cents + [-7, 6, -4, 5][i], now, over));
  }

  /** A run starts: the music goes back to its first bars. */
  reset() {
    if (!this.ctx) return;
    this.cursor = 0; this.open = 0; this.dull = 0; this.state = 0; this.run = 0;
    this.tape(0, 0.02);
    for (const v of [this.bass, this.arp, this.lead]) { v.amp.gain.cancelScheduledValues(0); v.amp.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02); }
    this.riser(1.3);
  }

  // --- what the runner does ---

  /**
   * A move, heard at once. In time it is a drum, and the score keeps it; out of time it is a thud
   * and the music ducks; `null` is a move nobody timed.
   */
  move(voice: Move, on: boolean | null, pan = 0) {
    const c = this.ctx; if (!c) return;
    if (on === false) {
      this.dull = 0.3;
      this.blip("sine", 120, 70, 0.09, 0.28, 0, this.out, pan);
      return this.hiss("lowpass", 700, 300, 0.08, 0.3, { pan });
    }
    this.drum(voice, c.currentTime, on ? (this.own ? 1 : 0.7) : 0.6, pan, on ? this.bus : this.out);
    if (on && this.own) this.bell(pitch(this.chord[[2, 0, 1, 3][this.run++ % 4]] + 24), c.currentTime, 0.3, 0.035, pan); // a note of the chord answers, the next one each time
  }

  /** A note picked up: its part answers with the chord, upwards, on the next sixteenths. */
  note(tone: number, t: number, rate: number) {
    const c = this.ctx; if (!c) return;
    const k = Math.ceil(t / STEP), at = c.currentTime + Math.max(0, (k * STEP - t) / Math.max(0.05, rate));
    const chord = this.chord;
    const up = tone === BASS ? -12 : tone === PAD ? 12 : 24;
    [chord[0], chord[2], chord[0] + 12, chord[1] + 12].forEach((n, i) => this.bell(pitch(n + up + 12), at + i * STEP, 0.9, 0.11 - i * 0.015, (i - 1.5) * 0.4));
    this.hiss("bandpass", 1200, 9000, 0.5, 0.16, { at, attack: 0.3, q: 1.5 });
  }
  private chord = [45, 52, 57, 60];
  private run = 0;

  private riser(len: number) { this.hiss("bandpass", 400, 6000, len, 0.22, { attack: len * 0.8, q: 1.2 }); }
  /** The light changes, and the key with it. */
  season() { this.riser(2.4); if (this.own) for (const [i, r] of [1, 1.5, 2].entries()) this.blip("triangle", 110 * r, 110 * r, 2.4, 0.07, (this.ctx?.currentTime ?? 0) + 2.2 + i * 0.06, this.room); }

  /** A coin rings; taken one after another they go up the chord the music is on. */
  coin(row: number) { const c = this.ctx; if (c) this.bell(pitch(this.chord[row % 4] + 36 + 12 * (Math.floor(row / 4) % 2)), c.currentTime, 0.28, 0.045, ((row % 4) - 1.5) * 0.25); }
  land() { this.blip("sine", 110, 48, 0.14, 0.36); this.hiss("lowpass", 900, 200, 0.1, 0.22); }
  denied() { this.blip("square", 92, 86, 0.16, 0.1); }
  /** The board comes under the runner's feet, or is spent. */
  board(on: boolean) {
    if (on) { this.blip("sawtooth", 80, 320, 0.5, 0.12); this.hiss("bandpass", 500, 5000, 0.5, 0.2, { attack: 0.35, q: 2 }); for (const [i, n] of [69, 76, 81].entries()) if (this.ctx && this.own) this.bell(pitch(n), this.ctx.currentTime + 0.3 + i * 0.08, 0.7, 0.07, 0); }
    else this.hiss("bandpass", 4000, 300, 0.6, 0.3, { q: 1.5 });
  }
  pass(pan: number, big: boolean) {
    this.hiss("bandpass", 900, 170, 0.75, big ? 0.5 : 0.28, { attack: 0.09, pan, q: 0.8 });
    if (big) for (const f of [277, 330, 415]) this.blip("sawtooth", f, f * 0.8, 0.6, 0.028);
  }
  stumble() { this.blip("square", 140, 50, 0.22, 0.3); this.hiss("lowpass", 2500, 300, 0.25, 0.5); for (const d of [0.3, 0.75]) this.blip("sawtooth", 98, 92, 0.35, 0.1, (this.ctx?.currentTime ?? 0) + d); }
  blast() { this.blip("sine", 320, 24, 1.4, 1); this.hiss("lowpass", 6000, 120, 1.2, 0.9); this.blip("triangle", 880, 220, 0.9, 0.12); }
  crash(empty: boolean) {
    if (empty) { this.blip("sine", 300, 26, 1.8, 0.8); this.hiss("bandpass", 1200, 120, 1.7, 0.4); return; }
    this.blip("sine", 130, 26, 1.1, 1); this.hiss("lowpass", 5000, 90, 1, 1); this.blip("sawtooth", 82, 40, 0.7, 0.35);
  }
}
