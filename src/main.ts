import { Sound } from "./audio";
import { DT, speedAt } from "./sim/frame";
import { near } from "./sim/obstacle";
import { CHARGE, type Input, Runner, type RunnerEvent } from "./sim/runner";
import { type Hint, Pilot, Track } from "./sim/track";
import type { Grade } from "./render/pool";
import { LITE } from "./render/quality";
import { Stage } from "./render/scene";
import { THEMES } from "./theme";

type Screen = "menu" | "run" | "over" | "paused";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const store = {
  get: (k: string) => { try { return localStorage.getItem(`subway-fractals.${k}`); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`subway-fractals.${k}`, v); } catch { /* private window */ } },
};
const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const SECTOR = 1000;

const stage = new Stage($<HTMLCanvasElement>("view"));
const sound = new Sound();
const touch = matchMedia("(pointer: coarse)").matches;

let screen: Screen = "menu";
let track!: Track, runner!: Runner, pilot: Pilot | null = null;
let sector = 0, time = 0, bank = 0, phase = 0, deadFor = 0, slowmo = 1, menu = 1, stride = 0, built = 0;
let learned = store.get("learned") === "1";
let theme: Grade = "tunnel", wanted: Grade = "tunnel", ready: (() => void) | null = null; // worn, asked for, waiting for the run to end

function show(s: Screen) { screen = s; document.body.dataset.screen = s; if (s !== "run") ready?.(); }

function begin(demo: boolean, seed = (Math.random() * 2 ** 31) | 0) {
  track = new Track(seed);
  runner = new Runner(track);
  pilot = demo ? new Pilot(track, runner) : null;
  sector = 0; bank = 0; phase = 0; deadFor = 0; slowmo = 1; built = 0;
  stage.reset(runner);
}

function start() {
  if (screen === "run" || wanted !== theme) return;
  sound.wake();
  begin(false);
  show("run");
  stage.flash = 0.7;
  sound.sectorUp();
}
function pause() { if (screen === "run") { show("paused"); sound.sleep(); $("resume").focus(); } }
function resume() { if (screen === "paused") { show("run"); sound.wake(); last = performance.now(); } }

function finish(cause: "crash" | "void") {
  const total = Math.round(runner.score), best = Number(store.get("best") ?? 0);
  $("cause").textContent = THEMES[theme][cause];
  $("total").textContent = number.format(total);
  $("stats").textContent = `${number.format(runner.s)} м, ${THEMES[theme].coins} ${runner.coins}. ` + (total > best ? "Это рекорд" : `Рекорд ${number.format(best)}`);
  if (total > best) store.set("best", String(total));
  if (runner.s > 420) { learned = true; store.set("learned", "1"); }
  setTimeout(() => { if (runner.dead && screen === "run") { show("over"); $("again").focus({ preventScroll: true }); } }, 900);
}

function hear(e: RunnerEvent) {
  switch (e.type) {
    case "shift": stage.shift(e.by, runner); slowmo = 0.62; break;
    case "blast": stage.wave(runner); stage.flash = 0.14; stage.shake = 1.2; slowmo = 0.3; break;
    case "stumble": stage.shake = 0.8; break;
    case "land": stage.shake = Math.max(stage.shake, 0.12); stride = 0; break;
    case "die": stage.die(e.cause, runner); if (pilot) begin(true); else finish(e.cause); break;
  }
  if (pilot) return;
  switch (e.type) {
    case "shift": sound.shift(e.by === 2); break;
    case "die": sound.crash(e.cause === "void"); break;
    default: sound[e.type]();
  }
}

function drain() {
  const mine = runner, events = mine.events;
  if (!events.length) return;
  mine.events = [];
  for (const e of events) { hear(e); if (runner !== mine) return; }
}

/** Trains that go by are heard. */
function passing() {
  for (const o of track.around(runner.s)) {
    if (o.passed || (o.kind !== "train" && o.kind !== "cross") || near(o, runner.s) > runner.s) continue;
    o.passed = true;
    if (o.rate === 0 || o.blown) continue;
    const x = o.kind === "cross" ? 0 : (o.rect[0] + o.rect[1]) / 2 - runner.x, y = o.kind === "cross" ? 0 : (o.rect[2] + o.rect[3]) / 2 - runner.y;
    const close = Math.hypot(x, y);
    if (close < 13) sound.pass(Math.max(-1, Math.min(1, x / 8)), close < 6);
  }
}

const HINTS: Record<Hint, string> = { lane: "сменить путь", jump: "прыжок", slide: "подкат", side: "шагнуть на стену", flip: "два раза: на потолок" };
const ARROW: Record<Input, string> = { left: "←", right: "→", up: "↑", down: "↓" };
let hinted = "";
function hint(): boolean {
  let text = "", key = "";
  if (screen === "run" && !runner.dead && !learned) {
    const v = speedAt(runner.s);
    const a = track.actions.find((a) => a.hint && a.s > runner.s - 1 && a.s < runner.s + v * 0.8);
    if (a?.hint && a.face === runner.face && (a.hint === "jump" || a.hint === "slide" || a.hint === "flip" || a.lane === runner.lane)) {
      key = ARROW[a.input] + (a.hint === "flip" ? " ↑" : "");
      text = HINTS[a.hint];
    }
  }
  if (key + text !== hinted) {
    hinted = key + text;
    $("hint").classList.toggle("on", !!key);
    if (key) { $("hint").children[0].textContent = key; $("hint").children[1].textContent = text; }
  }
  return !!key;
}

const hud = { score: $("score"), mult: $("mult"), charge: $("charge") };
function paint() {
  hud.score.textContent = number.format(runner.score);
  hud.mult.classList.toggle("on", runner.mult > 1);
  hud.mult.children[0].textContent = `×${runner.mult}`;
  hud.mult.style.setProperty("--v", String(Math.min(1, runner.multT / 7)));
  hud.charge.style.setProperty("--v", String(runner.charge / CHARGE));
  const full = runner.charge >= CHARGE;
  if (hud.charge.parentElement!.classList.toggle("full", full) === full) $("charge-label").textContent = full ? THEMES[theme].full : "Заряд";
}

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  if (LITE && now - last < 10) return; // a phone with a 120 Hz screen draws every second frame: the same run for half the heat
  const real = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (screen === "paused") return;
  time += real;
  const teach = hint();
  slowmo += ((teach ? 0.55 : 1) - slowmo) * (1 - Math.exp(-real * (teach ? 12 : 5)));
  const dt = real * (runner.dead ? 0.35 : slowmo);

  if (runner.s >= built) { track.extend(runner.s); built = runner.s + 8; }
  drain(); // keys act at once, and a fast screen may draw before the next step
  if (!runner.dead) {
    bank += dt;
    while (bank >= DT && !runner.dead) {
      bank -= DT;
      pilot?.step();
      runner.step();
      drain();
    }
    phase = runner.s;
  } else {
    deadFor += dt;
    phase += speedAt(runner.s) * dt * Math.max(0, 1 - deadFor * 5);
  }
  for (const o of track.around(runner.s)) if (o.blown) o.blown += dt;

  if (!pilot && !runner.dead) {
    passing();
    if (runner.grounded && runner.slide <= 0 && (stride -= dt) <= 0) { stride = 0.18; sound.step(); }
  }
  const depth = Math.floor(runner.s / SECTOR);
  if (depth > sector) {
    sector = depth;
    stage.flash = 1.1;
    if (!pilot) {
      const el = $("depth");
      el.textContent = THEMES[theme].depth(sector + 1);
      el.classList.remove("on"); void el.offsetWidth; el.classList.add("on");
      sound.sectorUp();
    }
  }
  stage.setPalette(sector, 1 - Math.exp(-real * 5));
  menu += ((screen === "menu" ? 1 : 0) - menu) * (1 - Math.exp(-real * 3));
  sound.sector = sector;
  sound.intensity = screen === "menu" ? 0 : runner.dead ? -1 : 1 + Math.min(1, runner.s / 4000);
  sound.tick();
  const s = runner.dead ? runner.s : runner.s + speedAt(runner.s) * bank;
  stage.render({ track, runner, s, phase: runner.dead ? phase : s, menu, deadFor }, dt || real, time);
  if (screen === "run") paint();
}

// --- themes ---

function dress(id: Grade) { // everything outside the canvas
  const t = THEMES[id];
  theme = sound.grade = id;
  document.body.dataset.theme = id;
  $("about").textContent = t.about;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = t.bar;
}
function waiting(on: boolean, note = "") {
  document.body.classList.toggle("loading", on);
  if (!on) document.body.classList.remove("dressing");
  for (const id of ["start", "again"]) $<HTMLButtonElement>(id).disabled = on;
  $("themes-note").textContent = note;
}
/** The old world runs on until the new one can be shown. */
async function choose(id: Grade) {
  wanted = id; ready = null;
  $<HTMLInputElement>(`theme-${id}`).checked = true;
  if (id === theme) { waiting(false); return; }
  waiting(true, `${THEMES[id].name}: загружается…`);
  try {
    const change = await stage.wear(id);
    if (wanted !== id) return; // another one was picked meanwhile
    const now = () => {
      ready = null;
      change(); dress(id);
      stage.setPalette(sector, 1); stage.flash = 0.8; last = performance.now();
      store.set("theme", id);
      waiting(false);
    };
    if (screen === "run") ready = now; else now();
  } catch {
    if (wanted !== id) return;
    wanted = theme; dress(theme);
    $<HTMLInputElement>(`theme-${theme}`).checked = true;
    waiting(false, `«${THEMES[id].name}» не загрузился. Проверь сеть и\u00a0выбери ещё раз`);
  }
}
for (const [id, t] of Object.entries(THEMES) as [Grade, (typeof THEMES)[Grade]][]) {
  const label = document.createElement("label"), input = document.createElement("input"), img = document.createElement("img"), name = document.createElement("span");
  Object.assign(input, { type: "radio", name: "theme", id: `theme-${id}`, value: id, checked: id === theme });
  Object.assign(img, { src: t.thumb, alt: "", width: 144, height: 90 });
  name.textContent = t.name;
  input.onchange = () => void choose(id);
  label.append(input, img, name);
  $("themes-note").before(label);
}

// --- controls ---

const KEYS: Record<string, Input> = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "up", KeyW: "up", Space: "up", ArrowDown: "down", KeyS: "down",
};
window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === "KeyM") return mute();
  if (e.code === "Escape" || e.code === "KeyP") return screen === "paused" ? resume() : pause();
  const key = KEYS[e.code];
  if (screen === "run") {
    if (!key) return;
    e.preventDefault();
    if (!e.repeat) runner.press(key);
  } else if ((e.code === "Space" || e.code === "Enter") && !e.repeat) {
    e.preventDefault();
    if (screen === "paused") resume(); else start();
  }
});

let from: { x: number; y: number; id: number } | null = null;
const view = $("view");
view.addEventListener("pointerdown", (e) => { from = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
view.addEventListener("pointermove", (e) => {
  if (!from || from.id !== e.pointerId || screen !== "run") return;
  const dx = e.clientX - from.x, dy = e.clientY - from.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return;
  runner.press(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");
  from = null; // one swipe, one move
});
window.addEventListener("pointerup", () => { from = null; });
window.addEventListener("pointercancel", () => { from = null; });

function mute() {
  sound.setMuted(!sound.muted);
  $("mute").setAttribute("aria-pressed", String(sound.muted));
  store.set("muted", sound.muted ? "1" : "");
}
$("start").onclick = start;
$("again").onclick = start;
$("resume").onclick = resume;
$("pause").onclick = pause;
$("mute").onclick = (e) => { mute(); (e.currentTarget as HTMLElement).blur(); };
if (store.get("muted")) mute();
if (touch) document.body.classList.add("touch");
window.addEventListener("resize", () => stage.resize());
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });

begin(true);
const kept = store.get("theme");
if (kept && kept !== theme && Object.hasOwn(THEMES, kept)) { // nothing is shown before the chosen world is there
  dress(kept as Grade); theme = sound.grade = "tunnel";
  document.body.classList.add("dressing");
  void choose(kept as Grade);
}
if (import.meta.env.DEV) {
  // for looking at a given place: __game.jump(seed, metres) runs there by itself
  Object.assign(window, { __game: {
    get runner() { return runner; }, get track() { return track; }, stage,
    theme: choose,
    jump(seed: number, metres: number, screenName: Screen = "run") {
      begin(true, seed); show(screenName);
      while (runner.s < metres && !runner.dead) { if (runner.s >= built) { track.extend(runner.s); built = runner.s + 8; } pilot!.step(); runner.step(); runner.events = []; }
      sector = Math.floor(runner.s / SECTOR); stage.reset(runner);
    },
  } });
}
requestAnimationFrame(frame);
