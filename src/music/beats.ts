// Where the beats of a recording are. Nothing is known of it but the sound itself: how loud it gets in
// each band of pitch a hundred times a second gives the moments something begins; the gap those
// moments most often keep is the tempo; and the beats are the row of moments that keeps that gap best
// while it stays on what is heard. So a drummer who drifts is followed, and a pause is counted through.

export interface Beats {
  /** Beats a minute, as the game counts them: between 78 and 156. */
  bpm: number;
  /** Seconds from the start of the recording, from its first beat to its last. */
  beats: number[];
}

const N = 256, HALF = N / 2, BANDS = 20;
/** The game's beat is kept in this range, where a listener's foot taps: a faster tune is counted in halves, a slower one twice. */
const SLOWEST = 78, FASTEST = 156;
/** How many times over a gap must be kept to be the beat's: a gap of a beat and a half is kept only every second time. */
const TEETH = 6;
/** How dearly a beat is paid for when it does not keep the gap. */
const TIGHT = 100;
/** A frame tells of what begins this many frames before its middle: so drums that were measured come out where they were struck. */
const EARLY = 0.3;

const COS = new Float32Array(HALF), SIN = new Float32Array(HALF), HANN = new Float32Array(N), REV = new Uint16Array(N), BAND = new Uint8Array(HALF);
for (let i = 0; i < HALF; i++) {
  COS[i] = Math.cos((2 * Math.PI * i) / N); SIN[i] = Math.sin((2 * Math.PI * i) / N);
  BAND[i] = Math.min(BANDS - 1, Math.floor((BANDS * Math.log(1 + i / 3)) / Math.log(1 + HALF / 3)));
}
for (let i = 0; i < N; i++) {
  HANN[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  let r = 0;
  for (let b = 0; b < 8; b++) r |= ((i >> b) & 1) << (7 - b);
  REV[i] = r;
}

function fft(re: Float32Array, im: Float32Array) {
  for (let size = 2; size <= N; size *= 2) {
    const half = size / 2, step = N / size;
    for (let i = 0; i < N; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
      const a = i + j, b = a + half;
      const tr = re[b] * COS[k] + im[b] * SIN[k], ti = im[b] * COS[k] - re[b] * SIN[k];
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}

/**
 * How much begins at each moment, over the whole of the sound, and how loud the bass is at it.
 * Frame `i` is the moment `first + i / fps` seconds.
 */
export function onsets(x: Float32Array, rate: number) {
  const d = Math.max(1, Math.round(rate / 11025)), r = rate / d, hop = Math.round(r / 100), fps = r / hop, len = Math.floor(x.length / d);
  let y = x;
  if (d > 1) {
    y = new Float32Array(len);
    for (let i = 0, j = 0; i < len; i++) { let s = 0; for (let k = 0; k < d; k++) s += x[j++]; y[i] = s / d; }
  }
  const n = Math.max(0, Math.floor((len - N) / hop) + 1), all = new Float32Array(n), low = new Float32Array(n);
  const re = new Float32Array(N), im = new Float32Array(N), bass = Math.max(2, Math.ceil((160 * N) / r));
  // loudness by band, of this frame and the two before it: what begins is told two frames apart
  let now = new Float32Array(BANDS), one = new Float32Array(BANDS), two = new Float32Array(BANDS);
  for (let i = 0; i < n; i++) {
    const at = i * hop;
    for (let k = 0; k < N; k++) { re[REV[k]] = y[at + k] * HANN[k]; im[REV[k]] = 0; }
    fft(re, im);
    now.fill(0);
    for (let k = 1; k < HALF; k++) { const m = Math.hypot(re[k], im[k]); now[BAND[k]] += m; if (k < bass) low[i] += m; }
    let rise = 0;
    for (let b = 0; b < BANDS; b++) {
      now[b] = Math.log1p((100 * now[b]) / (N / 4));
      if (i > 1 && now[b] > two[b]) rise += now[b] - two[b];
    }
    all[i] = rise;
    const spare = two; two = one; one = now; now = spare;
  }
  return { all, low, fps, first: (N / 2 - hop * EARLY) / r };
}

/** What stands out of the second around it, in units of how much it usually does. */
export function sharpen(e: Float32Array, fps: number) {
  const n = e.length, w = Math.round(fps), out = new Float32Array(n);
  let sum = 0, from = 0, to = 0, sq = 0;
  for (let i = 0; i < n; i++) {
    while (to < Math.min(n, i + w + 1)) sum += e[to++];
    while (from < i - w) sum -= e[from++];
    const v = Math.max(0, e[i] - sum / (to - from));
    out[i] = v; sq += v * v;
  }
  const rms = Math.sqrt(sq / Math.max(1, n)) || 1;
  for (let i = 0; i < n; i++) out[i] /= rms;
  return out;
}

/** The gap between beats, in frames: the one the moments keep best, among those a tune may be counted in. */
export function tempo(e: Float32Array, fps: number) {
  const lo = Math.floor((fps * 60) / 210), hi = Math.ceil((fps * 60) / 50), top = hi * TEETH + 4, n = e.length;
  const ac = new Float32Array(top + 2);
  for (let l = 1; l <= top + 1 && l < n; l++) { let s = 0; for (let i = 0, m = n - l; i < m; i++) s += e[i] * e[i + l]; ac[l] = s / (n - l); }
  let best = lo, most = -Infinity;
  for (let l = lo; l <= hi; l++) {
    // a beat's gap is kept twice, three times and so on over as well, each time as surely; the count is not exact, so a frame or two either way will do
    let kept = 0;
    for (let k = 1; k <= TEETH; k++) { let m = 0; for (let d = -2; d <= 2; d++) m = Math.max(m, ac[k * l + d]); kept += m; }
    const score = kept * Math.exp(-0.5 * (Math.log2((60 * fps) / l / 110) / 0.7) ** 2);
    if (score > most) { most = score; best = l; }
  }
  // where something as often begins halfway, the beats are counted there: which half of them the game keeps is chosen later, by the bass
  const half = Math.round(best / 2);
  if (half >= lo && Math.max(ac[half - 1], ac[half], ac[half + 1]) >= 0.5 * ac[best]) best = ac[half - 1] > ac[half] ? half - 1 : ac[half + 1] > ac[half] ? half + 1 : half;
  // four gaps on, the same peak is told four times as finely
  let m = 4 * best;
  for (let l = 4 * best - 3; l <= 4 * best + 3; l++) if (ac[l] > ac[m]) m = l;
  const a = ac[m - 1], b = ac[m], c = ac[m + 1], bend = a - 2 * b + c;
  return (m + (bend < 0 ? (0.5 * (a - c)) / bend : 0)) / 4;
}

/** The frames of the beats: the row that keeps the gap and stands on what is heard. */
export function follow(e: Float32Array, period: number) {
  const n = e.length, sigma = period / 32, reach = Math.ceil(3 * sigma), local = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = -reach; k <= reach; k++) { const j = i + k; if (j >= 0 && j < n) s += e[j] * Math.exp(-0.5 * (k / sigma) ** 2); }
    local[i] = s;
  }
  const near = Math.max(1, Math.round(period / 2)), far = Math.round(period * 2), cost = new Float32Array(far + 1);
  for (let g = near; g <= far; g++) cost[g] = -TIGHT * Math.log(g / period) ** 2;
  const score = new Float32Array(n), back = new Int32Array(n).fill(-1);
  let loud = 0, begun = false;
  for (let i = 0; i < n; i++) loud = Math.max(loud, local[i]);
  for (let i = 0; i < n; i++) {
    let best = 0, arg = -1;
    for (let g = near; g <= far && g <= i; g++) { const s = score[i - g] + cost[g]; if (arg < 0 || s > best) { best = s; arg = i - g; } }
    // the row starts where the sound does: before anything is heard no beat owes anything to another,
    // and neither does one that an earlier beat would only cost
    if ((!begun && local[i] < 0.01 * loud) || best < 0) { score[i] = local[i]; continue; }
    begun = true;
    score[i] = local[i] + best; back[i] = arg;
  }
  let end = Math.max(0, n - 1);
  for (let i = Math.max(0, n - Math.round(period)); i < n; i++) if (score[i] > score[end]) end = i;
  const beats: number[] = [];
  for (let i = end; i >= 0; i = back[i]) {
    // between frames, where the peak it stands on is
    const a = local[i - 1] ?? 0, b = local[i], c = local[i + 1] ?? 0, bend = a - 2 * b + c;
    beats.push(i + (b >= a && b >= c && bend < 0 ? (0.5 * (a - c)) / bend : 0));
  }
  return beats.reverse();
}

/**
 * A row of beats at one unchanging gap, the one nearest `gap` that stands on what is heard best:
 * its gap and its first beat, in frames. A tune made to a click is such a row from end to end.
 */
export function steady(e: Float32Array, gap: number) {
  const n = e.length;
  const fold = (p: number) => {
    const bins = Math.round(p), h = new Float32Array(bins);
    for (let i = 0; i < n; i++) h[Math.min(bins - 1, Math.floor(((i / p) % 1) * bins))] += e[i];
    let most = 0, at = 0;
    for (let b = 0; b < bins; b++) { const v = h[b] + 0.5 * (h[(b + 1) % bins] + h[(b + bins - 1) % bins]); if (v > most) { most = v; at = b; } }
    return { most, mid: ((at + 0.5) * p) / bins };
  };
  // over minutes a gap wrong by one part in ten thousand is beats that have walked off: it is sought that finely, and ten times finer
  let p = gap, most = -1;
  for (let k = -200; k <= 200; k++) { const q = gap * (1 + k * 1e-4), v = fold(q).most; if (v > most) { most = v; p = q; } }
  const rough = p;
  for (let k = -10; k <= 10; k++) { const q = rough * (1 + k * 1e-5), v = fold(q).most; if (v > most) { most = v; p = q; } }
  // and where in the gap the beat is: the middle of what begins there
  const mid = fold(p).mid;
  let sum = 0, lean = 0;
  for (let i = 0; i < n; i++) { let d = (i % p) - mid; if (d > p / 2) d -= p; else if (d < -p / 2) d += p; if (Math.abs(d) <= 2) { sum += e[i]; lean += e[i] * d; } }
  return { gap: p, first: (((mid + (sum ? lean / sum : 0)) % p) + p) % p };
}

/** Each beat where a line through it and its neighbours puts it: the tempo may drift, a single beat may not jump. */
function even(b: number[], w = 4) {
  return b.map((_, j) => {
    const from = Math.max(0, j - w), to = Math.min(b.length - 1, j + w), m = to - from + 1;
    if (m < 3) return b[j];
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = from; i <= to; i++) { sx += i; sy += b[i]; sxx += i * i; sxy += i * b[i]; }
    const slope = (m * sxy - sx * sy) / (m * sxx - sx * sx);
    return (sy - slope * sx) / m + slope * j;
  });
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
const gaps = (b: number[]) => b.slice(1).map((t, i) => t - b[i]);

/** The beats of a recording: one channel of it, and how many samples a second it has. */
export function analyse(x: Float32Array, rate: number): Beats {
  const length = x.length / rate, o = onsets(x, rate);
  let beats: number[] = [];
  if (o.all.length > o.fps * 4 && o.all.some((v) => v > 0)) {
    const e = sharpen(o.all, o.fps), free = follow(e, tempo(e, o.fps));
    // how much begins at a row of beats, a beat
    const stands = (row: number[]) => row.reduce((s, f) => { const i = Math.round(f); return s + Math.max(e[i - 1] ?? 0, e[i] ?? 0, e[i + 1] ?? 0); }, 0) / Math.max(1, row.length);
    // a tune that keeps one tempo from end to end gets beats that keep it exactly; one that drifts keeps the beats that followed it
    const grid = steady(e, median(gaps(free))), row: number[] = [];
    for (let f = grid.first; f < e.length; f += grid.gap) row.push(f);
    const frames = free.length > 8 && stands(row) >= 0.9 * stands(free) ? row : null;
    beats = (frames ?? free).map((f) => o.first + f / o.fps);
    if (!frames) beats = even(beats);
  }
  if (beats.length < 8) { beats = []; for (let t = 0; t < Math.max(length, 8); t += 0.5) beats.push(t); } // nothing to hold on to: a plain 120
  let gap = median(gaps(beats));
  while (60 / gap >= FASTEST) {
    // every second beat, and of the two ways to take them the one the bass is on: the kick, as a rule
    const weight = [0, 0];
    beats.forEach((t, i) => { const f = Math.round((t - o.first) * o.fps); for (let k = 0; k <= 8; k++) weight[i % 2] += o.low[f + k] ?? 0; });
    const odd = weight[1] > weight[0] * 1.05 ? 1 : 0;
    beats = beats.filter((_, i) => i % 2 === odd);
    gap *= 2;
  }
  while (60 / gap < SLOWEST) {
    beats = beats.flatMap((t, i) => (i + 1 < beats.length ? [t, (t + beats[i + 1]) / 2] : [t]));
    gap /= 2;
  }
  // and on to both ends of the recording, at the pace it starts and ends with
  const head = median(gaps(beats.slice(0, 9))), tail = median(gaps(beats.slice(-9)));
  while (beats[0] < 0) beats.shift();
  while (beats[0] - head >= 0) beats.unshift(beats[0] - head);
  while (beats[beats.length - 1] + tail <= length) beats.push(beats[beats.length - 1] + tail);
  return { bpm: Math.round(600 / median(gaps(beats))) / 10, beats: beats.map((t) => Math.round(t * 1e4) / 1e4) };
}
