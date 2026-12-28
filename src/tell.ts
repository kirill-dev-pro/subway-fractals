/**
 * Says what happened to the site's own counter, where the site has one: a name and a few numbers,
 * nothing of who played. Where the game is hosted without a counter nothing is sent at all.
 */
export function tell(name: string, facts: Record<string, string | number>) {
  try { (window as unknown as { umami?: { track: (name: string, facts: object) => void } }).umami?.track(name, facts); } catch { /* the counter's own trouble is not the game's */ }
}
