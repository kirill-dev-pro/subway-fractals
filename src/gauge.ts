import { ASKED, LITE, TUNE } from "./render/quality";
import type { Stage } from "./render/scene";
import { store } from "./store";

/** Raised when a picture comes to cost something else: what was timed before is then timed anew. */
const VERSION = 2;
const DAY = 86_400_000;

/**
 * What a picture costs on this device, before the first one is shown: a busy place of a run is made
 * over and over with the fewest pixels and with all of them, each waited for until it is really
 * there. The stage takes its limit from the times. It takes a second or two, so the answer is
 * kept for a day, for a screen of the same size.
 *
 * `step` moves the game on by a picture, `place` runs to a place of a track, `again` makes the last
 * picture once more with nothing in it moved.
 */
export function gauge(stage: Stage, game: { step: (now: number) => void; place: (metres: number) => void; again: () => void }) {
  if (ASKED) return; // a density asked for by hand is the one given
  const screen = `${VERSION}:${innerWidth}x${innerHeight}@${devicePixelRatio}`, [fewest, all] = stage.span;
  let known = false; // whether this screen was timed before with a picture made as it is made now
  try {
    const kept = JSON.parse(store.get("price") ?? "null") as { screen: string; at: number; low: number; high: number; plain?: number; mid?: number; half?: number } | null;
    known = kept?.screen === screen;
    if (kept && known && Date.now() - kept.at < DAY && kept.low > 0 && kept.high > 0) return stage.spare(kept);
  } catch { /* not what was put there: timed anew */ }
  if (all - fewest < 0.2) return; // nothing to choose between
  const samples = TUNE.samples;
  if (LITE) TUNE.samples = 0; // a phone smooths its edges only once it has every pixel: that is not what is asked here
  game.place(1600);
  let clock = performance.now();
  for (let i = 0; i < 8; i++) game.step(clock += 17);
  const batch = (n: number) => { const from = performance.now(); for (let i = 0; i < n; i++) game.again(); stage.finish(); return (performance.now() - from) / n; };
  /** The best of the batches made in a third of a second, after a quarter of a second of the same work: an idle chip runs slowly at first. */
  const time = (density: number, warm = 250) => {
    stage.tune(density);
    for (let from = performance.now(), n = 0; n < 3 || performance.now() - from < warm; n++) batch(3);
    let best = Infinity;
    for (let from = performance.now(), n = 0; n < 2 || performance.now() - from < 300; n++) best = Math.min(best, batch(5));
    return best;
  };
  const low = time(fewest), high = time(all);
  // A device that cannot hold all its pixels is asked two things more: the fewest once again, handed to the browser to enlarge,
  // and a picture halfway between the fewest and all, made the way that came out cheaper. The chip is warm by now.
  const cost: Parameters<Stage["spare"]>[0] = { low, high };
  if (!stage.holds(high)) {
    const native = TUNE.native, half = Math.sqrt((fewest * fewest + all * all) / 2);
    if (native) { TUNE.native = false; cost.plain = time(fewest, 120); }
    TUNE.native = native && cost.plain! > low * 0.94;
    cost.mid = time(half, 120); cost.half = half;
    TUNE.native = native;
  }
  TUNE.samples = samples;
  store.set("price", JSON.stringify({ screen, at: Date.now(), ...cost }));
  if (!known) store.set("density", ""); // what a slower day settled on was settled for another picture
  stage.spare(cost);
}
