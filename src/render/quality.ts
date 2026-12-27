/**
 * Phones and tablets draw the same picture from fewer samples: a small GPU pays for every one of them
 * with heat. `?lite=1` or `?lite=0` in the address asks for either way on any device.
 */
const query = new URLSearchParams(location.search), asked = query.get("lite");
export const LITE = asked ? asked === "1" : matchMedia("(pointer: coarse)").matches;
/**
 * How many pixels of the picture go to one point of the page, at most. A dense screen shows the
 * picture a little enlarged: every edge in it has been smoothed by then, and the pixels beyond these
 * are not seen, only paid for. A phone is held nearer than a desk screen stands, and its picture is
 * small: it is given more of them. `?dpr=3` asks for another limit.
 */
export const DENSITY = Number(query.get("dpr")) || (LITE ? 2 : 1.5);
/** The limit was asked for by hand: the picture starts at it, and what a slower day settled on is not remembered. */
export const ASKED = query.has("dpr");
/** `?stats=1` shows what the picture costs: how many a second, how large, how many triangles. */
export const STATS = query.get("stats") === "1";
