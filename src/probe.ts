import { EDGES, TUNE } from "./render/quality";
import type { Stage } from "./render/scene";

/**
 * `?probe=1`: what every part of the picture costs on the device at hand. One picture of a run, the
 * same every time, is made over and over, each time with one part left out or put in, and each time
 * it is waited for until it is really there: the time that takes is the cost, whatever the screen's
 * own pace. The list stays on the screen to be read or sent on.
 *
 * `step` moves the game on by a picture, `place` runs to a place of a track, `again` makes the last
 * picture once more with nothing in it moved.
 */
export async function probe(stage: Stage, game: { step: (now: number) => void; place: (metres: number) => void; again: () => void }) {
  const out = document.body.appendChild(Object.assign(document.createElement("pre"), { id: "probe" }));
  const lines: string[] = [], say = (line: string) => { lines.push(line); out.textContent = lines.join("\n"); };
  const rest = (ms = 30) => new Promise<void>((done) => setTimeout(done, ms));
  let clock = performance.now();
  /** Pictures are asked for in a row and waited for together: milliseconds for one of them. */
  const batch = (n: number) => { const from = performance.now(); for (let i = 0; i < n; i++) game.again(); stage.finish(); return (performance.now() - from) / n; };
  /**
   * The best of the batches made in half a second, after a quarter of a second of the same work: a
   * chip that has been idle runs slowly at first, and a change of the picture's making costs its first
   * pictures more than the ones after.
   */
  const time = async () => {
    await rest();
    for (let from = performance.now(); performance.now() - from < 250;) batch(3);
    let best = Infinity;
    for (let from = performance.now(); performance.now() - from < 450;) best = Math.min(best, batch(6));
    return best;
  };
  const ms = (v: number) => v.toFixed(v < 5 ? 2 : 1).padStart(5);
  /** The picture made as `set` leaves `TUNE`, and `TUNE` put back. */
  const timed = async (set: () => void, density: number) => {
    const was = { ...TUNE };
    set(); stage.tune(density);
    const took = await time();
    Object.assign(TUNE, was); stage.tune(density);
    return took;
  };
  /**
   * A phone runs slower as it warms and faster as it cools, within the minute this takes: so a change
   * is timed right beside the picture as it is, and what is said of it is how the two differ.
   */
  const plain: number[] = [];
  const row = async (name: string, set: () => void, density: number) => {
    const with_ = await timed(set, density), without = await timed(() => {}, density);
    plain.push(without);
    const by = Math.round((with_ / without - 1) * 100);
    say(`  ${ms(with_)} мс  ${ms(without)}  ${(by > 0 ? "+" : by < 0 ? "−" : " ") + String(Math.abs(by)).padStart(2)} %  ${name}`);
  };

  // how often the screen itself asks for a picture
  const beats: number[] = [];
  await new Promise<void>((done) => { const beat = (t: number) => { beats.push(t); if (beats.length < 24) requestAnimationFrame(beat); else done(); }; requestAnimationFrame(beat); });
  const gaps = beats.slice(1).map((t, i) => t - beats[i]).sort((a, b) => a - b), hz = Math.round(1000 / gaps[gaps.length >> 1]); // the middle one: a page that has just opened misses some
  const full = devicePixelRatio, start = stage.cost.density, mid = Math.min(full, 1.5);
  say(`Замер · ${stage.chip}`);
  say(`страница ${innerWidth}×${innerHeight} · точек на пиксель ${full.toFixed(2)} · экран ${hz} Гц`);
  say("");
  const edges = TUNE.samples;
  TUNE.samples = 0; // "as it is" has no smoothed edges here, whatever the phone has got to: the list is the same on every phone
  // a busy place a mile into a run; she runs there for a second, and the camera comes to rest behind her
  game.place(1600);
  for (let i = 0; i < 60; i++) game.step(clock += 17);
  // the script's own share, before anything is changed: the same pictures, not waited for
  stage.tune(1.1);
  await rest();
  for (let from = performance.now(); performance.now() - from < 250;) batch(3);
  const from = performance.now();
  for (let i = 0; i < 16; i++) game.again();
  say(`  ${ms((performance.now() - from) / 16)} мс  только скрипт, без ожидания видеокарты`);
  stage.finish();
  say("");
  say("Плотность: без сглаживания краёв (MSAA) / с ним");
  for (const d of [...new Set([1.1, 1.5, 2, full].map((d) => Math.min(d, full)))]) {
    const a = await timed(() => {}, d), { width, height } = stage.cost, b = await timed(() => { TUNE.samples = EDGES; }, d);
    say(`  ${d.toFixed(2)}  ${`${width}×${height}`.padEnd(9)}  ${ms(a)} мс / ${ms(b)} мс${d === full ? "  полная" : ""}`);
  }
  say("");
  say(`Что сколько стоит при плотности ${mid.toFixed(2)}.`);
  say("Время, рядом как сейчас в ту же секунду, разница:");
  await row("со сглаживанием краёв (MSAA)", () => { TUNE.samples = EDGES; }, mid);
  await row("без прохода глубины", () => { TUNE.pre = false; }, mid);
  await row(TUNE.native ? "картинку растягивает браузер" : "картинку растягивает игра", () => { TUNE.native = !TUNE.native; }, mid);
  await row("сцена сразу на экран, без постобработки", () => { TUNE.post = false; }, mid);
  await row("без теней в углах", () => { TUNE.ao = false; }, mid);
  await row("без последнего сглаживания", () => { TUNE.smooth = false; }, mid);
  await row("без карты теней", () => { TUNE.shadow = false; }, mid);
  await row("поверхности одним цветом", () => { TUNE.plain = true; }, mid);
  await row("без путей, поездов и домов", () => { TUNE.things = false; }, mid);
  say("");
  say("Из чего складывается поверхность:");
  await row("небо в отражении попроще", () => { TUNE.cut = ["gloss"]; }, mid);
  await row("тень солнца в один взгляд", () => { TUNE.cut = ["taps"]; }, mid);
  await row("без ламп", () => { TUNE.cut = ["lamps"]; }, mid);
  await row("без пятен", () => { TUNE.cut = ["stain"]; }, mid);
  await row("без рельефа", () => { TUNE.cut = ["relief"]; }, mid);
  await row("картинки сбоку в один взгляд", () => { TUNE.slant = 1; }, mid);
  await row("всё это сразу", () => { TUNE.cut = ["gloss", "taps", "lamps", "stain", "relief"]; TUNE.slant = 1; }, mid);
  const low = Math.min(...plain), high = Math.max(...plain);
  say("");
  say(`Как сейчас за время замера: от ${ms(low).trim()} до ${ms(high).trim()} мс.`);
  if (high > low * 1.25) say("Телефон менял скорость: верь разнице, а не\nмиллисекундам. Точнее выйдет на остывшем.");
  TUNE.samples = edges;
  stage.tune(start);
  say("");
  say("Готово. Пришли снимок этого экрана.");
}
