/**
 * Phones and tablets draw the same picture from fewer samples: a small GPU pays for every one of them
 * with heat. `?lite=1` or `?lite=0` in the address asks for either way on any device.
 */
const query = new URLSearchParams(location.search), asked = query.get("lite");
export const LITE = asked ? asked === "1" : matchMedia("(pointer: coarse)").matches;
/**
 * How many pixels of the picture go to one point of the page, at most. A dense screen shows the
 * picture a little enlarged: every edge in it has been smoothed twice by then, and half as many
 * more pixels again are not seen, only paid for. `?dpr=2` asks for as many as the screen has.
 */
export const DENSITY = Number(query.get("dpr")) || (LITE ? 1.75 : 1.5);
