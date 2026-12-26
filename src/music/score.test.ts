import { expect, test } from "bun:test";
import { HALF_BEAT } from "../sim/runner";
import { type Hit, judge, LOOP, MOODS, Music, STEPS, WINDOW } from "./score";

const bars = (m: Music, from: number, n: number) => { const out: Hit[] = []; for (let k = from * STEPS; k < (from + n) * STEPS; k++) out.push(...m.step(k)); return out; };
const full = (mood = 0) => { const m = new Music(); m.reset(mood); for (let i = 0; i < 6; i++) for (let l = 0; l < 3; l++) m.take(i); return m; };

// The pad is there from the start, only quiet: its chord is what the other parts are tuned to.
const added = (h: Hit) => h.part >= 0 && h.voice !== "pad";

test("the music starts plain: a kick on every beat, four notes a bar, and a quiet chord under them", () => {
  const m = new Music();
  for (let bar = 0; bar < 8; bar++) {
    const hits = bars(m, bar, 1);
    expect(hits.filter((h) => h.voice === "kick").length).toBe(4);
    expect(hits.filter((h) => h.voice === "theme").length).toBe(4);
    expect(hits.some(added)).toBe(false);
    expect(hits.filter((h) => h.voice === "pad").map((h) => h.vel)).toEqual([0]);
  }
});

test("every note picked up brings its part in or changes it, and no other", () => {
  for (let part = 0; part < 6; part++) {
    const m = new Music(), count = () => bars(m, 0, 8).filter((h) => h.part === part && h.voice !== "gate" && (h.voice !== "pad" || h.vel > 0)).length;
    expect(count()).toBe(0);
    m.take(part);
    expect(bars(m, 0, 8).every((h) => !added(h) || h.part === part)).toBe(true);
    expect(count()).toBeGreaterThan(0);
    // each further note changes what the part plays: not always more notes, a full bass line is a broken one
    let was = JSON.stringify(bars(m, 0, 8));
    for (let l = 1; l < 3; l++) { m.take(part); const now = JSON.stringify(bars(m, 0, 8)); expect(now).not.toBe(was); expect(count()).toBeGreaterThan(0); was = now; }
    expect(m.levels[part]).toBe(3);
    m.take(part); // a whole part changes its tune instead of growing
    expect(m.levels[part]).toBe(3);
    expect(m.vary[part]).toBe(1);
  }
});

test("all of it stays in the key of its light", () => {
  MOODS.forEach((mood, i) => {
    const m = full(i), scale = new Set(mood.scale.map((d) => (mood.root + d) % 12));
    for (let turn = 0; turn < 3; turn++) {
      for (const h of bars(m, 0, 16)) {
        if (h.voice === "kick" || h.part === -2 || h.voice === "gate" || h.voice === "hat" || h.voice === "open") continue;
        for (const n of h.chord ?? [h.midi]) expect(scale.has(((n % 12) + 12) % 12)).toBe(true);
      }
      for (let p = 0; p < 6; p++) m.take(p);
    }
  });
});

test("it is the same music every time", () => {
  const a = full(1), b = full(1);
  expect(bars(a, 3, 12)).toEqual(bars(b, 3, 12));
});

test("the key changes with the light, at a bar line", () => {
  const m = full(0);
  m.season(1, 5.3 * STEPS * (HALF_BEAT / 2)); // in the middle of bar 5
  bars(m, 5, 1);
  expect(m.mood).toBe(0);
  bars(m, 6, 1);
  expect(m.mood).toBe(1);
});

test("a move made in time comes back in the next four turns of the loop, then is forgotten", () => {
  const m = new Music(), mine = (k: number) => m.step(k).filter((h) => h.part === -2);
  m.keep("snare", LOOP + 6, 0.3);
  expect(mine(LOOP + 6)).toEqual([]); // the move itself was heard as it was made
  for (let turn = 2; turn <= 5; turn++) expect(mine(turn * LOOP + 6).map((h) => h.voice)).toEqual(["snare"]);
  expect(mine(3 * LOOP + 7)).toEqual([]);
  expect(mine(6 * LOOP + 6)).toEqual([]);
});

test("a move is in time near a half beat and out of time between two", () => {
  for (let k = 0; k < 40; k++) {
    expect(judge(k * HALF_BEAT + WINDOW * 0.9).on).toBe(true);
    expect(judge(k * HALF_BEAT - WINDOW * 0.9).on).toBe(true);
    expect(judge(k * HALF_BEAT + HALF_BEAT / 2).on).toBe(false);
    expect(judge(k * HALF_BEAT + 0.01).step).toBe(k * 2);
  }
});
