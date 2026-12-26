/**
 * Phones and tablets draw the same picture from fewer samples: a small GPU pays for every one of them
 * with heat. `?lite=1` or `?lite=0` in the address asks for either way on any device.
 */
const asked = new URLSearchParams(location.search).get("lite");
export const LITE = asked ? asked === "1" : matchMedia("(pointer: coarse)").matches;
