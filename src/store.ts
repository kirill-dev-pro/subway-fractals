/** What is kept between visits: the kind of run, the best scores, the tracks chosen and their beats. */
export const store = {
  get: (k: string) => { try { return localStorage.getItem(`subway-fractals.${k}`); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`subway-fractals.${k}`, v); } catch { /* private window, or no room left */ } },
};
