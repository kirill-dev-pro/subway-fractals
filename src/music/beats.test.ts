import { describe, expect, test } from "bun:test";
import { mulberry } from "../sim/frame";
import { analyse } from "./beats";

const RATE = 22050;

/** A drum machine: a kick where `kick` says so, a snare on the other beats, cymbals between, a bass that holds. */
function song(bpm: (t: number) => number, seconds: number, o: { first?: number; kick?: (beat: number) => boolean } = {}) {
  const x = new Float32Array(Math.floor(seconds * RATE)), rnd = mulberry(7), beats: number[] = [];
  for (let t = o.first ?? 0.37; t < seconds - 0.3; t += 60 / bpm(t)) beats.push(t);
  const add = (at: number, len: number, f: (s: number) => number) => { const from = Math.round(at * RATE); for (let i = 0; i < len * RATE && from + i < x.length; i++) x[from + i] += f(i / RATE); };
  beats.forEach((t, k) => {
    const gap = (beats[k + 1] ?? t + 60 / bpm(t)) - t;
    if (o.kick?.(k) ?? true) add(t, 0.25, (s) => 0.8 * Math.exp(-s / 0.07) * Math.sin(2 * Math.PI * (45 * s + 9 * (1 - Math.exp(-s / 0.03)))));
    else add(t, 0.12, (s) => 0.3 * Math.exp(-s / 0.03) * (rnd() * 2 - 1));
    add(t + gap / 2, 0.03, (s) => 0.07 * Math.exp(-s / 0.008) * (rnd() * 2 - 1));
    add(t, gap, (s) => 0.05 * (((s * [55, 55, 65.4, 49][(k >> 2) % 4]) % 1) - 0.5));
  });
  return { x, beats };
}

/** How far each beat found is from the nearest one played, seconds. */
function off(found: number[], played: number[], from = 1, to = Infinity) {
  return found.filter((t) => t > from && t < to).map((t) => played.reduce((best, p) => (Math.abs(t - p) < Math.abs(best) ? t - p : best), Infinity));
}
const worst = (v: number[]) => Math.max(...v.map(Math.abs));
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

describe("beats of a recording", () => {
  test("a steady tune: its tempo, and its beats where they are played", () => {
    const { x, beats } = song(() => 128, 30);
    const got = analyse(x, RATE), d = off(got.beats, beats, 1, 29);
    expect(got.bpm).toBeCloseTo(128, 0);
    expect(d.length).toBeGreaterThan(55);
    expect(worst(d)).toBeLessThan(0.012);
    expect(Math.abs(mean(d))).toBeLessThan(0.006);
    expect(got.beats[0]).toBeLessThan(0.47); // counted back to the start
    expect(got.beats.at(-1)!).toBeGreaterThan(29.5);
  });

  test("a fast tune is counted in halves, on the kick", () => {
    const { x, beats } = song(() => 174, 30, { kick: (k) => k % 2 === 1 });
    const got = analyse(x, RATE), kicks = beats.filter((_, k) => k % 2 === 1);
    expect(got.bpm).toBeCloseTo(87, 0);
    expect(worst(off(got.beats, kicks, 1, 29))).toBeLessThan(0.015);
  });

  test("a slow tune is counted twice", () => {
    const { x, beats } = song(() => 62, 40);
    const got = analyse(x, RATE), twice = beats.flatMap((t, i) => (i + 1 < beats.length ? [t, (t + beats[i + 1]) / 2] : [t]));
    expect(got.bpm).toBeCloseTo(124, 0);
    expect(worst(off(got.beats, twice, 1, 38))).toBeLessThan(0.015);
  });

  test("a drummer who speeds up is followed", () => {
    const { x, beats } = song((t) => 96 + t * 0.25, 48);
    const got = analyse(x, RATE), d = off(got.beats, beats, 1, 46);
    expect(d.length).toBeGreaterThan(70);
    expect(worst(d)).toBeLessThan(0.02);
  });

  test("a steady tune is counted through a pause, and to the millisecond", () => {
    const { x, beats } = song(() => 122, 60);
    const from = Math.round(20 * RATE), to = Math.round(31 * RATE);
    x.fill(0, from, to);
    const got = analyse(x, RATE), d = off(got.beats, beats, 1, 58);
    expect(got.bpm).toBeCloseTo(122, 0);
    expect(worst(d)).toBeLessThan(0.006);
  });

  test("silence gets a plain count", () => {
    const got = analyse(new Float32Array(RATE * 10), RATE);
    expect(got.bpm).toBe(120);
    expect(got.beats.length).toBeGreaterThan(15);
  });
});
