import { expect, test } from "bun:test";
import { type Face, rollTo, turn } from "./frame";
import { high, LOW_H, low, train, type Obstacle } from "./obstacle";
import { AIR, CHARGE, HOP, type Input, Runner, SLIDE } from "./runner";

function run(track: (f: Face, s: number, lane: number) => boolean, obstacles: Obstacle[] = []) {
  const r = new Runner({ hasTrack: (f, lane, s) => track(f, s, lane), around: () => obstacles });
  const go = (seconds: number, press?: Input) => { if (press) r.press(press); for (let t = 0; t < seconds && !r.dead; t += 1 / 120) r.step(); return r; };
  return { r, go };
}
const all = () => true;

test("a step past the last track lands on the wall's first one", () => {
  const { r, go } = run(all);
  go(0.3, "right"); go(0.8, "right");
  expect([r.face, r.lane, r.grounded, r.x, r.y]).toEqual([1, 0, true, 8, -4]);
  go(0.3, "left"); // straight back over the same corner
  go(0.8);
  expect([r.face, r.lane, r.x, r.y]).toEqual([0, 2, 4, -8]);
});

test("jump twice to run on the ceiling, in the same place seen from above", () => {
  const { r, go } = run(all);
  go(0.3, "left"); go(0.2, "up"); go(1.2, "up");
  expect([r.face, r.lane, r.grounded, r.x, r.y]).toEqual([2, 2, true, -4, 8]);
});

test("gravity does not turn towards nothing", () => {
  const { r, go } = run((f) => f === 0);
  go(0.3, "right"); go(0.5, "right");
  expect([r.face, r.lane, r.dead]).toEqual([0, 2, false]);
});

test("a gap swallows the runner; a charge throws them to another face", () => {
  const gap = (f: Face, s: number) => f === 2 || s < 10;
  expect(run(gap).go(3).dead).toBe(true);
  const { r, go } = run(gap);
  r.charge = CHARGE;
  go(3);
  expect([r.dead, r.face, r.charge]).toEqual([false, 2, 0]);
});

test("the front of a train kills, its side only once", () => {
  expect(run(all, [train(12, 0, 1, 1, 0.5)]).go(2).dead).toBe(true);
  const { r, go } = run(all, [train(5, 0, 2, 3, 0)]);
  go(0.5); go(0.3, "right");
  expect([r.dead, r.lane, r.hunted > 0]).toEqual([false, 1, true]);
  go(0.3, "right");
  expect(r.dead).toBe(true);
});

test("the camera ends upright on any face, turning the short way it was asked", () => {
  let face: Face = 0, roll = 0;
  for (const by of [1, 1, 2, -1, 2, 2, 1, -1, -1, 1, 1, 1, 1, 2, -1] as const) {
    face = turn(face, by);
    const next = rollTo(face, roll, (by * Math.PI) / 2);
    expect(next - roll).toBeCloseTo((by * Math.PI) / 2);
    expect(Math.cos(next - (face * Math.PI) / 2)).toBeCloseTo(1);
    roll = next;
  }
  // a wrong start does not stay wrong
  expect(Math.cos(rollTo(1, 0.9, Math.PI / 2) - Math.PI / 2)).toBeCloseTo(1);
});

test("a lone track beside the deck: one step there, one step back, nowhere further", () => {
  const { r, go } = run((f, _s, lane) => f === 0 || (f === 1 && lane === 0));
  go(0.3, "right"); go(0.8, "right");
  expect([r.face, r.lane]).toEqual([1, 0]);
  go(0.5, "right"); // no second track, and the ceiling is too far
  expect([r.face, r.lane, r.grounded]).toEqual([1, 0, true]);
  go(0.8, "left");
  expect([r.face, r.lane, r.grounded, r.dead]).toEqual([0, 2, true, false]);
});

test("a lone track that ends drops whoever stays on it", () => {
  const { r, go } = run((f, s, lane) => f === 0 || (f === 1 && lane === 0 && s < 40));
  go(0.3, "right"); go(0.8, "right"); go(3);
  expect(r.dead).toBe(true);
});

test("over a missing track to the nearest one", () => {
  const { r, go } = run((f, _s, lane) => lane === 1 || (f === 2 && lane === 2));
  go(1, "right"); // from the middle straight to the middle of the wall
  expect([r.face, r.lane, r.grounded, r.u]).toEqual([1, 1, true, 0]);
});

function quick(obstacles: Obstacle[] = []) {
  const r = new Runner({ hasTrack: (f) => f === 0, around: () => obstacles, quick: true });
  const go = (seconds: number, press?: Input) => { if (press) r.press(press); for (let i = 0; i < Math.round(seconds * 120) && !r.dead; i++) r.step(); return r; };
  return { r, go };
}

test("a quick jump is a low hop: up at once, it hangs and is down on the next beat", () => {
  const { r, go } = quick();
  go(0.5); go(0.07, "up");
  expect(r.h).toBeGreaterThan(LOW_H); // over a barrier seven hundredths of a second after the key
  go(0.1);
  expect(r.h).toBeCloseTo(HOP, 1);
  go(AIR / 2 - 0.17);
  expect(r.h).toBeGreaterThan(LOW_H); // half-way through she is still over it
  let t = AIR / 2;
  while (!r.grounded && t < 2) { r.step(); t += 1 / 120; }
  expect(Math.abs(t - AIR)).toBeLessThan(2.5 / 120);
});

test("a quick move ends the one before it: a slide from the air, a jump from a slide, a jump from a jump", () => {
  const { r, go } = quick();
  go(0.2, "up"); go(0.05, "down");
  expect([r.grounded, r.slide > 0, r.h]).toEqual([true, true, 0]);
  go(0.07, "up");
  expect([r.grounded, r.slide, r.h > LOW_H]).toEqual([false, 0, true]);
  go(0.5); const low = r.h;
  go(0.15, "up");
  expect(low).toBeLessThan(HOP * 0.7);
  expect(r.h).toBeCloseTo(HOP, 1); // no higher than one jump
  go(0.3, "up"); go(0.3, "up"); go(AIR + 0.05);
  expect([r.grounded, r.face, r.dead]).toEqual([true, 0, false]); // and gravity stays where it is
  go(0.05, "right");
  expect(r.u).toBeGreaterThan(2); // a step aside is half made in a twentieth of a second
  go(SLIDE + 0.02, "down");
  expect(r.slide).toBe(0);
});

test("a quick runner passes a barrier she meets a quarter of a second after her move, early or late", () => {
  for (const [make, key] of [[low, "up"], [high, "down"]] as const) for (const off of [-0.13, 0, 0.13]) {
    const { r, go } = quick([make(1000, 0, 1)]);
    while (r.s < 1000 - (0.25 - off) * 20.5) r.step();
    go(1, key);
    expect({ key, off, dead: r.dead }).toEqual({ key, off, dead: false });
  }
});
