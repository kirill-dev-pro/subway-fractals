import { expect, test } from "bun:test";
import { mulberry } from "./frame";
import { distinct, traps } from "./explore";
import { Runner } from "./runner";
import { Pilot, Track, TURN_LEN } from "./track";

function play(seed: number, metres: number, late?: () => number) {
  const track = new Track(seed), runner = new Runner(track), pilot = new Pilot(track, runner, late);
  const seen = { obstacles: 0, shifts: 0, stumbles: 0, ms: 0 };
  let next = 0;
  while (runner.s < metres && !runner.dead) {
    if (runner.s > next) { const t = performance.now(); track.extend(runner.s); seen.ms = Math.max(seen.ms, performance.now() - t); next += 10; }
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
  expect(blocked / sidings).toBeGreaterThan(0.8);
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
