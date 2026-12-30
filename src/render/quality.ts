/**
 * Phones and tablets draw the same picture from fewer samples: a small GPU pays for every one of them
 * with heat. `?lite=1` or `?lite=0` in the address asks for either way on any device.
 */
const query = new URLSearchParams(location.search), asked = query.get("lite");
export const LITE = asked ? asked === "1" : matchMedia("(pointer: coarse)").matches;
/**
 * How many pixels of the picture go to one point of the page, at most. A dense desk screen shows the
 * picture a little enlarged: every edge in it has been smoothed by then, and the pixels beyond these
 * are not seen, only paid for. A phone is held near and its picture is small: enlarged it looks soft,
 * so a phone may have every pixel its screen has, as long as it keeps up. `?dpr=2` asks for another
 * limit.
 */
export const DENSITY = Number(query.get("dpr")) || (LITE ? 3 : 1.5);
/** The limit was asked for by hand: the picture starts at it, and what a slower day settled on is not remembered. */
export const ASKED = query.has("dpr");
/** `?stats=1` shows what the picture costs: how many a second, how large, how many triangles. */
export const STATS = query.get("stats") === "1";
/**
 * `?off=order,post` and `?on=pre` leave parts of the picture's making out or put them in, to find
 * what each of them costs on the device at hand. Nothing in the game asks for it.
 */
const off = new Set((query.get("off") ?? "").split(",")), on = new Set((query.get("on") ?? "").split(","));
/** Whether the film was asked for or refused by hand, with `?on=post` or `?off=post`: then the device is not asked. */
export const POSTED = off.has("post") || on.has("post");
/** `?probe=1` measures on the device at hand what every part of the picture costs, and shows the list. */
export const PROBE = query.get("probe") === "1";
/**
 * Parts of a surface's own reckoning that the probe leaves out one at a time, as `?off=gloss,taps` does:
 * the sky it mirrors, the looks at the sun's shadow, the lamps, the stains, the relief.
 */
export const CUTS = { gloss: "CUT_SKY", taps: "CUT_SUN", lamps: "CUT_LAMPS", stain: "CUT_STAIN", relief: "CUT_NRM" } as const;
export type Cut = keyof typeof CUTS;
/**
 * How many times an edge is looked at. On a phone this is the last thing the picture is given, after
 * every pixel the screen has: measured on one, a picture half again as dense without it costs what a
 * coarser one costs with it, and shows more. `?off=msaa` never gives it.
 */
export const EDGES = off.has("msaa") ? 0 : LITE ? 2 : 4;
/**
 * What the probe switches while it measures. `order`: the nearest is drawn first. `pre`: depth is drawn
 * before colour, so that a surface is worked out once for a pixel. `samples`: how many times an edge is
 * looked at. `plain`: surfaces in one colour. `things`: the track, the trains and the houses at all.
 * `native`: the last pass gives every pixel of the screen its own, whatever size the scene is made in.
 * `post`: the scene is made in a picture of its own and developed after: the film, the bloom, the shade in
 * corners, the last smoothing. Without it the scene is drawn straight to the screen and every surface
 * develops its own light: there is no bloom then, no shade in corners and no smoothing, and on a phone
 * a picture costs a fifth less, which is a third more pixels (`Stage.spare`).
 * `cut`: what is left out of a surface. `slant`: how many looks a picture seen from the side is given.
 *
 * A phone draws depth first: measured on one, that halves the time of a frame and changes no pixel.
 * It starts out showing its picture at the screen's own size; measured on the same one, that takes a
 * tenth of a frame, so a phone that cannot hold all its pixels may be better off without: the stage
 * decides that from what a picture is timed to cost (`Stage.spare`).
 */
export const TUNE = {
  order: !off.has("order"), pre: LITE ? !off.has("pre") : on.has("pre"), shadow: !off.has("shadow"), post: !off.has("post"),
  samples: LITE ? 0 : EDGES, ao: !off.has("ao"), smooth: !off.has("smooth"), plain: on.has("plain"), things: !off.has("things"),
  native: LITE ? !off.has("native") : on.has("native"), cut: (Object.keys(CUTS) as Cut[]).filter((c) => off.has(c)), slant: off.has("slant") ? 1 : LITE ? 4 : 8,
};
