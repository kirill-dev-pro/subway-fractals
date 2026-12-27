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
/** `?probe=1` measures on the device at hand what every part of the picture costs, and shows the list. */
export const PROBE = query.get("probe") === "1";
/**
 * What the probe switches while it measures. `order`: the nearest is drawn first. `pre`: depth is drawn
 * before colour, so that a surface is worked out once for a pixel. `samples`: how many times an edge is
 * looked at. `plain`: surfaces in one colour. `things`: the track, the trains and the houses at all.
 * `native`: the last pass gives every pixel of the screen its own, whatever size the scene is made in.
 */
export const TUNE = { order: !off.has("order"), pre: on.has("pre"), shadow: !off.has("shadow"), post: !off.has("post"), samples: off.has("msaa") ? 0 : LITE ? 2 : 4, ao: !off.has("ao"), smooth: !off.has("smooth"), plain: on.has("plain"), things: !off.has("things"), native: on.has("native") };
