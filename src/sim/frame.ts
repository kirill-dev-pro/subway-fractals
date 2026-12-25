// The run goes down a square shaft. Four faces, each with three tracks; every
// face can be "the floor", depending on where gravity points right now.

export const H = 8; // from the shaft's axis to a face
export const LANE = 4; // between tracks
export const MOD = 6; // length of one deck module along the run
export const TRAIN_W = 3;
export const TRAIN_H = 3.4;
export const CAR = 15; // from one car's nose to the next one's
export const BODY = 1.75; // height of the runner
export const DT = 1 / 120;

export type Face = 0 | 1 | 2 | 3; // floor, right wall, ceiling, left wall
export type Rect = [x0: number, x1: number, y0: number, y1: number];

/** Unit vectors of a face in the cross-section, seen looking down the run. */
export const RIGHT = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
export const UP = [[0, 1], [-1, 0], [0, -1], [1, 0]] as const;

export const turn = (face: Face, by: number): Face => ((((face + by) % 4) + 4) % 4) as Face;
export const laneU = (lane: number) => (lane - 1) * LANE;

/**
 * The angle at which a face is the floor, reached from `from` by turning about
 * `by` radians. Always a true angle of that face, so errors cannot add up.
 */
export function rollTo(face: Face, from: number, by: number): number {
  const angle = (face * Math.PI) / 2, full = Math.PI * 2;
  return angle + Math.round((from + by - angle) / full) * full;
}

/** The track under a place across a face. */
export const laneAt = (u: number) => Math.max(0, Math.min(2, Math.round(u / LANE + 1)));

/** Speed depends on the distance alone, so a track can be planned ahead of time. */
export const speedAt = (s: number) => 20 + 9 * (1 - Math.exp(-Math.max(0, s) / 6000));

/** A box standing on a face, as a rectangle of the cross-section. */
export function rectOn(face: Face, u0: number, u1: number, h0: number, h1: number): Rect {
  const r = RIGHT[face], n = UP[face];
  const ax = r[0] * u0 + n[0] * (h0 - H), bx = r[0] * u1 + n[0] * (h1 - H);
  const ay = r[1] * u0 + n[1] * (h0 - H), by = r[1] * u1 + n[1] * (h1 - H);
  return [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by)];
}

export const overlaps = (a: Rect, b: Rect, pad = 0) =>
  a[0] < b[1] + pad && b[0] < a[1] + pad && a[2] < b[3] + pad && b[2] < a[3] + pad;

/** How high a rectangle's far side stands above a face. */
export function topOver(face: Face, r: Rect): number {
  switch (face) {
    case 0: return r[3] + H;
    case 1: return H - r[0];
    case 2: return H - r[2];
    case 3: return r[1] + H;
  }
}

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
