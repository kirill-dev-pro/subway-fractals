import { expect, test } from "bun:test";
import { DT, type Face, H, LANE, laneAt, laneU, MOD, mulberry, RIGHT, TRAIN_H } from "./frame";
import { distinct, traps } from "./explore";
import { HALF_BEAT, type Note, Runner } from "./runner";
import { type Mode, Pilot, Track, TURN_LEN } from "./track";

function play(seed: number, metres: number, late?: () => number, mode: Mode = "notes") {
  const track = new Track(seed, mode), runner = new Runner(track), pilot = new Pilot(track, runner, late);
  const seen = { obstacles: 0, shifts: 0, stumbles: 0, ms: 0, notes: new Set<Note>(), moves: new Map<number, number>() };
  let next = 0;
  while (runner.s < metres && !runner.dead) {
    if (runner.s > next) {
      const t = performance.now(); track.extend(runner.s); seen.ms = Math.max(seen.ms, performance.now() - t); next += 10;
      for (const n of track.notes) seen.notes.add(n);
      for (const a of track.actions) seen.moves.set(a.s, a.t);
    }
    pilot.step();
    runner.step();
    for (const e of runner.events) { if (e.type === "shift") seen.shifts++; if (e.type === "stumble") seen.stumbles++; }
    runner.events.length = 0;
  }
  return { runner, track, seen };
}

test("every track can be run to the end", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { runner, seen } = play(seed, 6000);
    expect({ seed, dead: runner.dead, s: runner.dead ? runner.s : 0, stumbles: seen.stumbles }).toEqual({ seed, dead: false, s: 0, stumbles: 0 });
  }
});

test("a player who is up to a tenth of a second late survives", () => {
  let dead = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const r = mulberry(seed);
    if (play(seed, 4000, () => r() * 0.1).runner.dead) dead++;
  }
  expect(dead).toBeLessThanOrEqual(3);
});

test("the way keeps time: its moves fall on halves of a beat", () => {
  let on = 0, all = 0;
  for (let seed = 1; seed <= 20; seed++) {
    for (const t of play(seed, 5000).seen.moves.values()) { all++; if (Math.abs(t / HALF_BEAT - Math.round(t / HALF_BEAT)) * HALF_BEAT < DT * 1.01) on++; }
  }
  console.log({ moves: all, off: all - on });
  expect(all).toBeGreaterThan(20 * 130); // some 150 a track, a few more or fewer with every change to what else draws lots
  expect(on / all).toBeGreaterThan(0.99);
});

test("notes lie where the way goes: all are taken, and nearly all by a player who is late", () => {
  let laid = 0, taken = 0, late = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { runner, seen } = play(seed, 4000), r = mulberry(seed), slow = play(seed, 4000, () => r() * 0.1);
    const passed = [...seen.notes].filter((n) => n.s < runner.s - 5);
    laid += passed.length; taken += runner.notes;
    expect(new Set(passed.slice(0, 6).map((n) => n.tone)).size).toBe(6); // one of each first
    if (!slow.runner.dead) late += slow.runner.notes / passed.length / 20; else late += 1 / 20;
  }
  console.log({ laid, perKm: +(laid / 80).toFixed(1), late: +late.toFixed(3) });
  expect(taken).toBe(laid);
  expect(laid / 80).toBeGreaterThan(4);
  expect(late).toBeGreaterThan(0.95);
});

test("a run by the beat: one deck, three moves, each on a line of the music, and a player who is early or late lives", () => {
  let moves = 0, off = 0, dead = 0, early = 0, loose = 0, close = 0, uneven = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { runner, seen, track } = play(seed, 5000, undefined, "beat"), r = mulberry(seed);
    expect({ seed, dead: runner.dead, stumbles: seen.stumbles, shifts: seen.shifts }).toEqual({ seed, dead: false, stumbles: 0, shifts: 0 });
    expect(track.notes.length).toBe(0);
    const times = [...seen.moves.values()].sort((a, b) => a - b);
    for (const t of times) { moves++; if (Math.abs(t / HALF_BEAT - Math.round(t / HALF_BEAT)) * HALF_BEAT > DT * 1.01) off++; }
    for (let i = 1; i < times.length; i++) if (times[i] - times[i - 1] < HALF_BEAT * 3.9) close++;
    for (let i = 1; i < track.actions.length; i++) { const a = track.actions[i], gap = (a.t - track.actions[i - 1].t) / (2 * HALF_BEAT); if (a.s > 900 && Math.abs(gap - 2) > 0.01) uneven++; }
    if (play(seed, 4000, () => r() * 0.1, "beat").runner.dead) dead++;
    if (play(seed, 4000, () => -r() * 0.1, "beat").runner.dead) early++;
    if (play(seed, 4000, () => (r() - 0.5) * 0.24, "beat").runner.dead) loose++;
  }
  console.log({ moves, perKm: +(moves / 150).toFixed(1), off, close, uneven, dead, early, loose });
  expect(off).toBe(0);
  expect(moves / 150).toBeGreaterThan(18);
  expect(close).toBe(0); // no two moves closer than two beats
  expect(uneven).toBe(0); // and past the start they come one at a time, every second beat
  expect(dead).toBeLessThanOrEqual(1);
  expect(early).toBeLessThanOrEqual(1);
  expect(loose).toBeLessThanOrEqual(1);
});

test("a run by the beat to music that ends: its last two beats ask for nothing, and past them a runner left alone runs on", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const ends = 40 + seed * 3.7, track = new Track(seed, "beat", ends), runner = new Runner(track), pilot = new Pilot(track, runner);
    let last = 0, next = 0;
    while (runner.t < ends + 90 && !runner.dead) {
      if (runner.s > next) { track.extend(runner.s); next += 10; for (const a of track.actions) last = Math.max(last, a.t); }
      if (runner.t < ends) pilot.step();
      runner.step();
      runner.events.length = 0;
    }
    expect({ seed, dead: runner.dead }).toEqual({ seed, dead: false });
    expect(last).toBeLessThanOrEqual(ends - 4 * HALF_BEAT + DT);
    expect(last).toBeGreaterThan(ends - 8 * HALF_BEAT - DT); // and it asks to the last
  }
});

test("coins lie along the way: whoever runs it takes them all", () => {
  let laid = 0, taken = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { runner, seen } = play(seed, 3000, undefined, "coins");
    expect(runner.dead).toBe(false);
    laid += [...seen.notes].filter((n) => n.s < runner.s - 5).length; taken += runner.coins;
    expect(runner.notes).toBe(0);
  }
  console.log({ laid, perKm: +(laid / 60).toFixed(0) });
  expect(laid / 60).toBeGreaterThan(150);
  expect(taken / laid).toBeGreaterThan(0.995);
});

test("standing still on the controls does not get far", () => {
  let far = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const track = new Track(seed), runner = new Runner(track);
    while (runner.s < 3000 && !runner.dead) { track.extend(runner.s); runner.step(); }
    far = Math.max(far, runner.s);
  }
  expect(far).toBeLessThan(400);
});

test("gravity turns often", () => {
  expect(play(7, 5000).seen.shifts).toBeGreaterThan(18);
});

test("few decks at first, more later, and one to follow through a turn", () => {
  const count = (from: number, to: number, only?: (t: Track, s: number) => boolean) => {
    let sum = 0, n = 0, max = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const track = new Track(seed);
      for (let s = 0; s < to; s += 6) {
        track.extend(s);
        if (s < from || (only && !only(track, s))) continue;
        const on = [0, 1, 2, 3].filter((f) => track.hasDeck(f as 0 | 1 | 2 | 3, s + 1)).length;
        sum += on; n++; max = Math.max(max, on);
      }
    }
    return { avg: +(sum / n).toFixed(2), n, max };
  };
  const early = count(0, 800), late = count(4000, 5000);
  const inTurn = count(0, 4000, (t, s) => t.turns.some((u) => s > u.s && s < u.s + TURN_LEN - 40));
  console.log({ early, late, inTurn });
  expect(early.avg).toBeLessThan(2.2);
  expect(late.avg).toBeGreaterThan(early.avg + 0.4);
  expect(inTurn.avg).toBeLessThan(1.2); // one deck may run on into a turn for want of a way off it
});

test("turns come one at a time", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const track = new Track(seed), at = new Set<number>();
    for (let s = 0; s < 5000; s += 20) { track.extend(s); for (const t of track.turns) at.add(t.s); }
    const list = [...at].sort((a, b) => a - b);
    expect(list.length).toBeGreaterThan(4);
    for (let i = 1; i < list.length; i++) expect(list[i] - list[i - 1]).toBeGreaterThan(TURN_LEN + 400);
  }
});

test("lone tracks are common, and whole decks get blocked beside them", () => {
  let one = 0, two = 0, three = 0, blocked = 0, sidings = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const track = new Track(seed), seen = new Map<number, (typeof track.obstacles)[0]>();
    for (let s = 0; s < 4000; s += 6) {
      track.extend(s);
      for (const o of track.obstacles) if (o.kind === "train") seen.set(o.id, o);
      for (const f of [0, 1, 2, 3] as const) {
        const n = [0, 1, 2].filter((l) => track.hasTrack(f, l, s + 1)).length;
        if (n === 1) one++; else if (n === 2) two++; else if (n === 3) three++;
      }
    }
    const trains = [...seen.values()].sort((a, b) => a.m - b.m);
    const a = track.sidings.filter((x) => x.until < 4000);
    sidings += a.length;
    for (const x of a) {
      const lanes = new Set(trains.filter((t) => t.face === x.face && t.m > x.from && t.m < x.until).map((t) => t.lane));
      if (lanes.size === 3) blocked++;
    }
  }
  console.log({ one, two, three, sidings, blocked });
  expect(one).toBeGreaterThan(three * 0.2);
  expect(sidings).toBeGreaterThan(40);
  expect(blocked / sidings).toBeGreaterThan(0.75); // the rest got a barrier on one of the tracks instead of a train
});

test("a crossing train goes through a deck only where there is an opening for it", () => {
  const found: string[] = [];
  let all = 0, through = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const track = new Track(seed), seen = new Set<number>();
    for (let s = 0; s < 5000; s += 20) {
      track.extend(s);
      for (const o of track.obstacles) {
        if (o.kind !== "cross" || seen.has(o.id) || o.m < s || o.m > s + 150) continue;
        seen.add(o.id); all++;
        const mid = (o.axis === "x" ? o.rect[2] + o.rect[3] : o.rect[0] + o.rect[1]) / 2, where = `seed ${seed}, ${o.m.toFixed(0)} m, along ${o.axis} at ${mid.toFixed(1)}`;
        const decks = (f: Face, a: number, b: number) => { const list: number[] = []; for (let k = Math.floor(a / MOD); k <= Math.floor(b / MOD); k++) list.push(track.tracks(f, k)); return list; };
        for (const f of (o.axis === "x" ? [1, 3] : [0, 2]) as Face[]) {
          const u = mid * (o.axis === "x" ? RIGHT[f][1] : RIGHT[f][0]), lane = laneAt(u);
          // the opening and its collar lie on one track from end to end
          if (Math.abs(u - laneU(lane)) < 0.01 && decks(f, o.m - 1.05, o.m + 4.05).every((m) => m & (1 << lane))) { through++; continue; }
          // or the train meets neither a track nor the fence beside the outermost one
          for (const mask of decks(f, o.m, o.m + o.len)) for (let l = 0; l < 3; l++) {
            if (!(mask & (1 << l))) continue;
            const c = laneU(l), from = c - LANE / 2 - (mask & (1 << (l - 1)) ? 0 : 1.45), to = c + LANE / 2 + (mask & (1 << (l + 1)) ? 0 : 1.45);
            if (u + TRAIN_H / 2 > from && u - TRAIN_H / 2 < to) found.push(`${where}: through face ${f}`);
          }
        }
        // close to a face it lies along it: there is no deck there
        const beside = (o.axis === "x" ? (mid < 0 ? 0 : 2) : mid < 0 ? 3 : 1) as Face;
        if (Math.abs(mid) > H - TRAIN_H && decks(beside, o.m, o.m + o.len).some((m) => m)) found.push(`${where}: along face ${beside}`);
      }
    }
  }
  console.log({ crossings: all, perKm: +(all / 100).toFixed(1), openings: through });
  expect(found).toEqual([]);
  expect(all).toBeGreaterThan(20 * 5 * 3); // and they are still common
  expect(through).toBeGreaterThan(all * 0.5);
});

test("no deck ends without a way off it", () => {
  const found: string[] = [];
  let crashes = 0;
  for (let seed = 1; seed <= 14; seed++) for (const from of [300, 1500, 4000]) {
    for (const x of distinct(traps(new Track(seed), from, from + 400))) {
      if (x.cause === "crash") crashes++;
      else found.push(`seed ${seed}, ${x.s.toFixed(0)} m, face ${x.face}, track ${x.lane}: ${x.seconds.toFixed(1)} s to live`);
    }
  }
  expect(found).toEqual([]);
  expect(crashes).toBeLessThan(6);
}, 180_000); // 40–60 s on a CI runner, 15 s here
