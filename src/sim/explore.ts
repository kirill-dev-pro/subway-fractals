import { type Face, speedAt } from "./frame";
import { type Input, Runner } from "./runner";
import { Pilot, type Track } from "./track";

const BEAT = 18; // steps between decisions: 0.15 s
const INPUTS: (Input | null)[] = [null, "left", "right", "up", "down"];

interface Node { r: Runner; kids: Node[]; cause: "crash" | "void" | null; saved: boolean; lasts: number }
export interface Trap { s: number; face: Face; lane: number; seconds: number; cause: "crash" | "void" }

const copy = (r: Runner): Runner => Object.assign(Object.create(Runner.prototype) as Runner, r, { events: [] });

/**
 * Plays a stretch in every way at once and returns the traps: places where a
 * runner still has `patience` seconds to live but nothing they do will help.
 */
export function traps(track: Track, from: number, to: number, patience = 1.5): Trap[] {
  const start = new Runner({ hasTrack: (f, l, s) => track.hasTrack(f, l, s), around: (s) => track.around(s) });
  const pilot = new Pilot(track, start);
  for (let built = 0; start.s < from; ) {
    if (start.s >= built) { track.extend(start.s); built = start.s + 8; }
    pilot.step();
    start.step();
    start.events.length = 0;
  }
  const node = (r: Runner): Node => ({ r, kids: [], cause: null, saved: false, lasts: 0 });
  const layers: Node[][] = [[node(start)]];
  while (layers[layers.length - 1][0]?.r.s < to) {
    const now = layers[layers.length - 1], seen = new Map<string, Node>();
    if (layers.length % 12 === 0) track.extend(now[0].r.s);
    for (const n of now) for (const input of INPUTS) {
      const r = copy(n.r);
      if (input) r.press(input);
      for (let i = 0; i < BEAT && !r.dead; i++) r.step();
      if (r.dead) { n.cause ??= (r.events.at(-1) as { cause: "crash" | "void" }).cause; continue; }
      if (r.hunted > 0) continue; // a stumble is not a way out
      r.events.length = 0;
      const key = [r.face, r.lane, Math.round(r.u), Math.round(r.h * 1.5), r.grounded ? "g" : Math.round(r.vh / 5), r.slide > 0 ? 1 : 0, r.canTurn ? 1 : 0].join();
      let k = seen.get(key);
      if (!k) seen.set(key, (k = node(r)));
      n.kids.push(k);
    }
    if (!seen.size) break;
    layers.push([...seen.values()]);
  }
  for (const n of layers[layers.length - 1]) n.saved = true;
  const out: Trap[] = [];
  for (let i = layers.length - 2; i >= 0; i--) for (const n of layers[i]) {
    n.saved = n.kids.some((k) => k.saved);
    if (n.saved) continue;
    let best: Node | null = null;
    for (const k of n.kids) if (!best || k.lasts > best.lasts) best = k;
    n.lasts = best ? best.lasts + BEAT / 120 : 0;
    if (best) n.cause = best.cause;
    if (n.lasts >= patience && n.r.grounded) out.push({ s: n.r.s, face: n.r.face, lane: n.r.lane, seconds: n.lasts, cause: n.cause ?? "crash" });
  }
  return out;
}

/** One line per trap: neighbouring moments on one track are the same trap. */
export function distinct(list: Trap[]): Trap[] {
  const out: Trap[] = [];
  for (const t of [...list].sort((a, b) => a.s - b.s)) {
    const same = out.find((o) => o.face === t.face && o.lane === t.lane && t.s - o.s < 3 * speedAt(t.s));
    if (!same) out.push(t); else same.seconds = Math.max(same.seconds, t.seconds);
  }
  return out;
}
