import { type Face, type Rect, laneU, rectOn, TRAIN_H, TRAIN_W } from "./frame";

export type Kind = "train" | "ramp" | "low" | "high" | "cross";

/**
 * Everything that moves is a function of how far the runner has got, not of
 * time: the same track always meets the runner the same way.
 */
export interface Obstacle {
  id: number;
  kind: Kind;
  /** Where the runner meets its near end. */
  m: number;
  /** Extent along the run. */
  len: number;
  /** Metres it moves per metre run: >0 comes at you, <0 goes ahead, 0 stands. */
  rate: number;
  face: Face;
  lane: number;
  cars: number;
  /** Cross-section; a crossing train only uses its fixed axis. */
  rect: Rect;
  /** Crossing trains: axis of travel, its direction, and a head start. */
  axis: "x" | "y";
  dir: 1 | -1;
  phase: number;
  span: number;
  /** Set when a blast threw it out of the way (seconds since). */
  blown: number;
  passed: boolean;
}

/** Beyond this distance a train on the track has not set off yet. */
export const AHEAD = 95;
export const RAMP_LEN = 10;
export const LOW_H = 1.1;
export const HIGH_H = 1.25;
export const CROSS_W = 3;

let ids = 0;
const base = (kind: Kind, m: number, len: number, face: Face, lane: number, rect: Rect): Obstacle => ({
  id: ++ids, kind, m, len, rate: 0, face, lane, cars: 0, rect,
  axis: "x", dir: 1, phase: 0, span: 0, blown: 0, passed: false,
});

export function train(m: number, face: Face, lane: number, cars: number, rate: number): Obstacle {
  const u = laneU(lane);
  const o = base("train", m, cars * 15 - 1, face, lane, rectOn(face, u - TRAIN_W / 2, u + TRAIN_W / 2, 0, TRAIN_H));
  o.cars = cars;
  o.rate = rate;
  return o;
}

export function ramp(m: number, face: Face, lane: number): Obstacle {
  const u = laneU(lane);
  return base("ramp", m, RAMP_LEN, face, lane, rectOn(face, u - TRAIN_W / 2, u + TRAIN_W / 2, 0, TRAIN_H));
}

export function low(m: number, face: Face, lane: number): Obstacle {
  const u = laneU(lane);
  return base("low", m, 0.5, face, lane, rectOn(face, u - 1.6, u + 1.6, 0, LOW_H));
}

export function high(m: number, face: Face, lane: number): Obstacle {
  const u = laneU(lane);
  return base("high", m, 0.5, face, lane, rectOn(face, u - 1.6, u + 1.6, HIGH_H, 4.2));
}

/** A train that shoots through the shaft from one wall into the opposite one. */
export function cross(m: number, axis: "x" | "y", offset: number, dir: 1 | -1, phase: number): Obstacle {
  const o = base("cross", m, CROSS_W, 0, 1, [0, 0, 0, 0]);
  const half = TRAIN_H / 2;
  o.axis = axis;
  o.dir = dir;
  o.phase = phase;
  o.cars = 4;
  o.span = 59;
  o.rate = 0.9;
  o.rect = axis === "x" ? [-1e3, 1e3, offset - half, offset + half] : [offset - half, offset + half, -1e3, 1e3];
  return o;
}

/** The middle of a crossing train on its own axis when the runner is at s. */
export const crossAt = (o: Obstacle, s: number) => o.dir * ((s - o.m) * o.rate + o.phase);

export function near(o: Obstacle, s: number): number {
  return o.kind === "train" && o.rate !== 0 ? o.m + Math.min(o.m - s, AHEAD) * o.rate : o.m;
}

const tmp: Rect = [0, 0, 0, 0];
/** Cross-section at a moment. The result is reused by the next call. */
export function rectAt(o: Obstacle, s: number): Rect {
  if (o.kind !== "cross") return o.rect;
  const c = crossAt(o, s), h = o.span / 2;
  const r = o.rect;
  if (o.axis === "x") { tmp[0] = c - h; tmp[1] = c + h; tmp[2] = r[2]; tmp[3] = r[3]; }
  else { tmp[0] = r[0]; tmp[1] = r[1]; tmp[2] = c - h; tmp[3] = c + h; }
  return tmp;
}

/** The stretch of track a train is seen on before the runner has passed it. */
export function sweep(o: Obstacle): [number, number] {
  if (o.kind !== "train" || o.rate === 0) return [o.m, o.m + o.len];
  return o.rate > 0
    ? [o.m, o.m + AHEAD * o.rate + o.len]
    : [o.m + AHEAD * o.rate, o.m + o.len / (1 + o.rate) + 4];
}
