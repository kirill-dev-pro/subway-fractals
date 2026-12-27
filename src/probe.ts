import { TUNE } from "./render/quality";
import type { Stage } from "./render/scene";

/**
 * `?probe=1`: what every part of the picture costs on the device at hand. The picture behind the menu
 * is made over and over, each time with one part left out or put in, and each time it is waited for
 * until it is really there: the time that takes is the cost, whatever the screen's own pace. The list
 * stays on the screen to be read or sent on.
 */
export async function probe(stage: Stage, step: (now: number) => void) {
  const out = document.body.appendChild(Object.assign(document.createElement("pre"), { id: "probe" }));
  const lines: string[] = [], say = (line: string) => { lines.push(line); out.textContent = lines.join("\n"); };
  const rest = (ms = 30) => new Promise<void>((done) => setTimeout(done, ms));
  let clock = performance.now();
  /** Pictures are asked for in a row and waited for together: milliseconds for one of them. */
  const batch = (n: number) => { const from = performance.now(); for (let i = 0; i < n; i++) { clock += 40; step(clock); } stage.finish(); return (performance.now() - from) / n; };
  /**
   * The best of the batches made in most of a second, after a third of a second of the same work: a
   * chip that has been idle runs slowly at first, and a change of the picture's making costs its first
   * pictures more than the ones after.
   */
  const time = async () => {
    await rest();
    for (let from = performance.now(); performance.now() - from < 300;) batch(3);
    let best = Infinity;
    for (let from = performance.now(); performance.now() - from < 700;) best = Math.min(best, batch(6));
    return best;
  };
  const row = async (name: string, set: () => void, density: number) => {
    const was = { ...TUNE };
    set(); stage.tune(density);
    const ms = await time(), { width, height } = stage.cost;
    say(`${ms.toFixed(ms < 5 ? 2 : 1).padStart(6)} мс  ${name}  ${width}×${height}`);
    Object.assign(TUNE, was); stage.tune(density);
    return ms;
  };

  // how often the screen itself asks for a picture
  const beats: number[] = [];
  await new Promise<void>((done) => { const beat = (t: number) => { beats.push(t); if (beats.length < 24) requestAnimationFrame(beat); else done(); }; requestAnimationFrame(beat); });
  const hz = Math.round(1000 / ((beats[23] - beats[3]) / 20));
  const full = devicePixelRatio, start = stage.cost.density, mid = Math.min(full, 1.5);
  say(`Замер · ${stage.chip}`);
  say(`страница ${innerWidth}×${innerHeight} · точек на пиксель ${full.toFixed(2)} · экран ${hz} Гц`);
  say("");
  say("Как сейчас, при разной плотности:");
  for (const d of [...new Set([1.1, 1.5, 2, full].map((d) => Math.min(d, full)))]) await row(`плотность ${d.toFixed(2)}${d === full ? " (полная)" : ""}`, () => {}, d);
  say("");
  say(`Что сколько стоит, плотность ${mid.toFixed(2)}:`);
  await row("как сейчас", () => {}, mid);
  await row("без сглаживания краёв (MSAA)", () => { TUNE.samples = 0; }, mid);
  await row("без теней в углах", () => { TUNE.ao = false; }, mid);
  await row("без последнего сглаживания", () => { TUNE.smooth = false; }, mid);
  await row("без всего трёх сразу", () => { TUNE.samples = 0; TUNE.ao = false; TUNE.smooth = false; }, mid);
  await row("без постобработки совсем", () => { TUNE.post = false; }, mid);
  await row("без карты теней", () => { TUNE.shadow = false; }, mid);
  await row("поверхности одним цветом", () => { TUNE.plain = true; }, mid);
  await row("без путей, поездов и домов", () => { TUNE.things = false; }, mid);
  await row("в порядке списка, а не от ближнего", () => { TUNE.order = false; }, mid);
  await row("глубина отдельным проходом", () => { TUNE.pre = true; }, mid);
  await row("вывод в полном разрешении экрана", () => { TUNE.native = true; }, mid);
  stage.tune(mid); batch(2);
  say(`       глубина отдельным проходом меняет ${(stage.differs() * 100).toFixed(2)} % пикселей`);
  // the script's own share: the same pictures, not waited for
  stage.tune(1.1);
  await rest();
  const from = performance.now();
  for (let i = 0; i < 16; i++) { clock += 40; step(clock); }
  say(`${((performance.now() - from) / 16).toFixed(1).padStart(6)} мс  только скрипт, без ожидания видеокарты`);
  stage.finish();
  stage.tune(start);
  say("");
  say("Готово. Пришли снимок этого экрана.");
}
