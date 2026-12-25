/** Everything heard is synthesised: a slow machine that wakes up as you run. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private pad!: BiquadFilterNode;
  private pads: OscillatorNode[] = [];
  private next = 0;
  private stepNo = 0;
  private chain = 0;
  private lastCoin = 0;
  /** 0 menu, 1 run, grows with speed; -1 after a crash. */
  intensity = 0;
  sector = 0;
  muted = false;

  wake() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5;
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.8;
    this.out.connect(comp).connect(c.destination);
    this.music = c.createGain();
    this.music.gain.value = 0.55;
    this.music.connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.pad = c.createBiquadFilter();
    this.pad.type = "lowpass"; this.pad.frequency.value = 260; this.pad.Q.value = 3;
    const g = c.createGain(); g.gain.value = 0.11;
    this.pad.connect(g).connect(this.music);
    for (const [r, det] of [[1, -7], [1, 6], [1.5, 3], [2.4, -4]]) {
      const o = c.createOscillator();
      o.type = "sawtooth"; o.detune.value = det; o.frequency.value = 55 * r;
      (o as OscillatorNode & { ratio: number }).ratio = r;
      o.connect(this.pad); o.start(); this.pads.push(o);
    }
    this.next = c.currentTime + 0.1;
  }

  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05); }
  sleep() { void this.ctx?.suspend(); }

  private tone(type: OscillatorType, from: number, to: number, len: number, vol: number, at = 0, dest: AudioNode = this.out) {
    const c = this.ctx; if (!c) return;
    const t = Math.max(c.currentTime, at), o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(g).connect(dest); o.start(t); o.stop(t + len + 0.02);
  }
  private hiss(type: BiquadFilterType, from: number, to: number, len: number, vol: number, o: { at?: number; attack?: number; pan?: number; q?: number; dest?: AudioNode } = {}) {
    const c = this.ctx; if (!c) return;
    const t = Math.max(c.currentTime, o.at ?? 0), src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner();
    src.buffer = this.noise; src.loop = true;
    f.type = type; f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + len);
    const a = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0006, t + len);
    p.pan.value = o.pan ?? 0;
    src.connect(f).connect(g).connect(p).connect(o.dest ?? this.out);
    src.start(t, Math.random()); src.stop(t + len + 0.02);
  }

  /** Call every frame; keeps the beat scheduled a little ahead. */
  tick() {
    const c = this.ctx; if (!c || c.state !== "running") return;
    if (this.next < c.currentTime - 0.3) this.next = c.currentTime;
    const live = this.intensity > 0;
    this.pad.frequency.setTargetAtTime(this.intensity < 0 ? 110 : 240 + this.intensity * 260, c.currentTime, 0.6);
    const bpm = 122 + this.intensity * 6, roots = [55, 51.91, 46.25, 58.27];
    while (this.next < c.currentTime + 0.12) {
      const n = this.stepNo++, t = this.next, i = n % 16, bar = Math.floor(n / 16);
      const root = roots[this.sector % 4] * [1, 1, 0.8909, 1.0595][Math.floor(bar / 2) % 4];
      if (i === 0) for (const o of this.pads) o.frequency.setTargetAtTime(root * (o as OscillatorNode & { ratio: number }).ratio, t, 0.15);
      if (live) {
        if (i % 4 === 0) { this.tone("sine", 150, 42, 0.26, 0.75, t, this.music); this.hiss("highpass", 3000, 2000, 0.02, 0.12, { at: t, dest: this.music }); }
        const riff = [1, 0, 1, 2, 0, 1, 0, 1.5, 1, 0, 1, 0, 2.378, 0, 2, 0][i];
        if (riff && i % 4) this.tone("sawtooth", root * riff, root * riff * 0.98, 0.14, 0.2 + 0.05 * this.intensity, t, this.pad);
        if (this.intensity > 1.15 && i % 4 === 2) this.hiss("highpass", 8000, 7000, 0.05, 0.13, { at: t, dest: this.music });
        if (this.intensity > 1.4 && (i === 4 || i === 12)) this.hiss("bandpass", 1800, 900, 0.16, 0.3, { at: t, dest: this.music });
        if (bar % 4 === 3 && i === 12) this.tone("square", root * 8, root * 7.6, 0.5, 0.025, t, this.music);
      }
      this.next += 60 / bpm / 4;
    }
  }

  step() { this.hiss("bandpass", 420, 180, 0.06, 0.13, { q: 1.5 }); }
  jump() { this.hiss("bandpass", 500, 1500, 0.16, 0.14, { attack: 0.03 }); this.tone("sine", 180, 330, 0.14, 0.08); }
  land() { this.tone("sine", 110, 48, 0.14, 0.4); this.hiss("lowpass", 900, 200, 0.1, 0.25); }
  slide() { this.hiss("bandpass", 2600, 900, 0.5, 0.16, { q: 2 }); }
  denied() { this.tone("square", 92, 86, 0.16, 0.1); }
  shift(flip: boolean) {
    this.hiss("bandpass", 200, 3200, 0.32, 0.42, { attack: 0.26, q: 2.5 });
    this.tone("sine", flip ? 260 : 210, 28, flip ? 0.95 : 0.65, 0.75);
    this.tone("triangle", flip ? 330 : 392, flip ? 660 : 588, 0.4, 0.07);
  }
  coin() {
    const c = this.ctx; if (!c) return;
    this.chain = c.currentTime - this.lastCoin < 0.4 ? this.chain + 1 : 0;
    this.lastCoin = c.currentTime;
    const scale = [0, 3, 5, 7, 10], n = Math.min(this.chain, 14);
    const f = 440 * 2 ** ((scale[n % 5] + 12 * Math.floor(n / 5)) / 12);
    this.tone("triangle", f, f, 0.2, 0.1); this.tone("sine", f * 2, f * 2, 0.32, 0.045);
  }
  pass(pan: number, big: boolean) {
    this.hiss("bandpass", 900, 170, 0.75, big ? 0.55 : 0.3, { attack: 0.09, pan, q: 0.8 });
    if (big) for (const f of [277, 330, 415]) this.tone("sawtooth", f, f * 0.8, 0.6, 0.03);
  }
  stumble() { this.tone("square", 140, 50, 0.22, 0.3); this.hiss("lowpass", 2500, 300, 0.25, 0.5); for (const d of [0.3, 0.75]) this.tone("sawtooth", 98, 92, 0.35, 0.1, (this.ctx?.currentTime ?? 0) + d); }
  blast() { this.tone("sine", 320, 24, 1.4, 1); this.hiss("lowpass", 6000, 120, 1.2, 0.9); this.tone("triangle", 880, 220, 0.9, 0.12); }
  sectorUp() { for (const [i, r] of [1, 1.5, 2, 3].entries()) this.tone("triangle", 110 * r, 110 * r, 2.2, 0.12, (this.ctx?.currentTime ?? 0) + i * 0.07); this.hiss("bandpass", 300, 5000, 1.1, 0.35, { attack: 0.7 }); }
  crash(empty: boolean) {
    if (empty) { this.tone("sine", 300, 26, 1.8, 0.8); this.hiss("bandpass", 1200, 120, 1.7, 0.4); return; }
    this.tone("sine", 130, 26, 1.1, 1); this.hiss("lowpass", 5000, 90, 1, 1); this.tone("sawtooth", 82, 40, 0.7, 0.35);
  }
}
