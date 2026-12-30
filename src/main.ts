import { Sound } from "./audio";
import { type Deck, Player, Playlist } from "./music/deck";
import { judge, type Move, Music, PARTS, WINDOW } from "./music/score";
import { gauge } from "./gauge";
import { probe } from "./probe";
import { tell } from "./tell";
import { LITE, PROBE, STATS } from "./render/quality";
import { Stage, type View } from "./render/scene";
import { DT, speedAt } from "./sim/frame";
import { near } from "./sim/obstacle";
import { BEAT, CHARGE, type Input, Runner, type RunnerEvent } from "./sim/runner";
import { type Hint, type Mode, Pilot, Track } from "./sim/track";
import { store } from "./store";

type Screen = "menu" | "run" | "over" | "paused";
/** A kind of run. "list" is a run by the beat to one's own recordings: the same track and moves, another clock and another sound. */
type Play = Mode | "list";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const SECTOR = 1000;
/** Running alone brings the board in this many seconds; moves made in time bring it sooner. */
const BOARD_IN = 40;
const IN_TIME = 3; // charge for a move made on the beat
const MODES: Play[] = ["notes", "coins", "beat", "list"];
/** The order the parts of the music come in when the run itself brings them: bass, cymbals, chords, arpeggio, voice, bells. */
const ORDER = [0, 1, 3, 2, 4, 5];
const COINS_A_PART = 12;
/** In a run by the beat the clock itself goes slowly at first and quickens with the way: the music, the trains and the runner all with it. */
const tempoAt = (mode: Play, s: number) => (mode === "beat" ? 0.72 + 0.6 * (1 - Math.exp(-s / 2800)) : 1);
/** A recording starts this much slower than it was made, like a record put on, and is at its own speed in a couple of seconds. */
const SLOW = 0.8;
/** A blow takes this much of that back; it comes again as quickly. */
const BLOW = 0.6;

/** The city is four megabytes of pictures; until they are here there is nothing to show. */
async function load() {
  const button = $<HTMLButtonElement>("start"), note = $("note");
  for (;;) {
    try {
      button.disabled = true;
      const stage = await Stage.load($<HTMLCanvasElement>("view"));
      button.disabled = false; note.textContent = "";
      document.body.classList.remove("loading");
      return stage;
    } catch {
      note.textContent = "Город не загрузился. Проверь сеть и нажми ещё раз";
      button.disabled = false;
      await new Promise<void>((again) => { button.onclick = () => again(); });
      note.textContent = "Загружается…";
    }
  }
}
const stage = await load();
const music = new Music(), sound = new Sound(music);
const list = new Playlist();
let player: Player | null = null;
const touch = matchMedia("(pointer: coarse)").matches;

let screen: Screen = "menu";
let mode: Play = MODES.find((m) => m === store.get("mode") && (m !== "list" || list.decks.length > 0)) ?? "notes";
/** A run where moves are quick and the music is what the runner earns. */
const byBeat = () => mode === "beat" || mode === "list";
/** The recording's own pace against the run's beat, and how near its own speed it plays, 0 to 1. */
let pace = 1, spun = 0;
/** How fast the run's clock goes against the wall's; how many parts and steps of parts the runner has earned by the beat; coins taken one after another. */
let tempo = 1, layers = 0, row = 0, rowAt = 0;
let track!: Track, runner!: Runner, pilot: Pilot | null = null;
let sector = 0, heralded = 0, time = 0, bank = 0, phase = 0, deadFor = 0, slowmo = 1, menu = 1, built = 0;
let learned = store.get("learned") === "1";
/** Moves in time running, in time in all, made in all; and the last key, until its move is heard. */
let streak = 0, hits = 0, moves = 0, riding = false;
let timed: { on: boolean; off: number; step: number; until: number; key: Input } | null = null;
/** The second of the run its recording ends at, and whether she has run to it; the beat of the recording the run began at. */
let ends = Infinity, won = false, cued = 0;
/** What a recording has brought so far, over every run it took to get through it: it is counted up at its end. */
let sum = { deck: null as Deck | null, score: 0, hits: 0, moves: 0, m: 0, falls: 0 };

function show(s: Screen) { if (s === "over" && screen === "run") report(); screen = s; document.body.dataset.screen = s; }

function begin(demo: boolean, seed = (Math.random() * 2 ** 31) | 0) {
  player?.reset(runner ? runner.t + bank : undefined); // a recording that was playing goes on from here when its turn comes
  const deck = !demo && mode === "list" && list.now?.ready ? list.now : null;
  // a run to a recording is as long as what is left of it
  cued = deck?.at ?? 0; ends = deck ? (deck.beats.length - 1 - cued) * BEAT : Infinity; won = false;
  if (deck && (sum.deck !== deck || !cued)) sum = { deck, score: 0, hits: 0, moves: 0, m: 0, falls: 0 };
  track = new Track(seed, mode === "list" ? "beat" : mode, ends);
  runner = new Runner(track);
  layers = row = 0; spun = 0;
  pace = mode === "list" && list.now?.ready ? BEAT / list.now.gap : 1;
  tempo = mode === "list" ? pace * SLOW : tempoAt(mode, 0);
  sound.own = mode !== "list";
  if (deck) player?.play(deck, 0);
  pilot = demo ? new Pilot(track, runner) : null;
  sector = heralded = 0; bank = 0; phase = 0; deadFor = 0; slowmo = 1; built = 0;
  streak = hits = moves = 0; timed = null; riding = false;
  music.reset();
  stage.reset(runner);
  parts();
  groove();
}

function start() {
  if (screen === "run") return;
  if (mode === "list" && !list.now?.ready) return; // its beats are still being found
  sound.wake();
  if (mode === "list") player ??= new Player(sound.context!, sound.muted);
  begin(false);
  sound.reset();
  ran.n = ran.ms = ran.late = 0; before = performance.now();
  show("run");
  stage.flash = 0.7;
}
function pause() { if (screen === "run") { show("paused"); sound.sleep(); $("resume").focus(); } }
function resume() { if (screen === "paused") { show("run"); sound.wake(); last = before = performance.now(); } }

/** Back to where the kind of run is chosen. */
function leave() {
  if (screen === "menu") return;
  show("menu");
  begin(true);
  songs(); // what is run to next may still be being read
  $<HTMLInputElement>(`mode-${mode}`).focus({ preventScroll: true });
}

const AGAIN = $<HTMLButtonElement>("again");
function finish(cause: "crash" | "void") {
  $("cause").textContent = cause === "void" ? "Обрыв" : "Удар";
  AGAIN.textContent = "Ещё раз"; AGAIN.disabled = false;
  if (mode === "list" && sum.deck) {
    // a recording is not over with a fall: the next run goes on from here, and so does the count
    tally(); sum.falls++;
    const on = sum.deck.wrap(Math.floor((runner.t + bank) / BEAT + cued)) > 0;
    $("total").textContent = number.format(Math.round(sum.score));
    $("stats").textContent = `${number.format(sum.m)} м, в такт ${sum.hits} из ${sum.moves}. ` + (on ? "Трек продолжится с этого места" : "Трек начнётся сначала");
  } else {
    const key = mode === "notes" ? "best" : `best.${mode}`;
    const total = Math.round(runner.score), best = Number(store.get(key) ?? 0);
    $("total").textContent = number.format(total);
    const made = mode === "coins" ? `монет ${number.format(runner.coins)}` : `в такт ${hits} из ${moves}` + (mode === "beat" ? `, темп ${bpm()}` : `, нот ${runner.notes}`);
    $("stats").textContent = `${number.format(runner.s)} м, ${made}. ` + (total > best ? "Это рекорд" : `Рекорд ${number.format(best)}`);
    if (total > best) store.set(key, String(total));
  }
  if (runner.s > 420) { learned = true; store.set("learned", "1"); }
  setTimeout(() => { if (runner.dead && screen === "run") { show("over"); AGAIN.focus({ preventScroll: true }); } }, 900);
}

/** What this run made is added to what its recording has brought. */
function tally() { sum.score += runner.score; sum.hits += hits; sum.moves += moves; sum.m += runner.s; }

/** The recording is at its end: the run is over and counted up. She runs on behind the count, on a way that asks for nothing. */
function win() {
  const deck = sum.deck!;
  won = true;
  tally();
  deck.at = 0;
  const key = `best.list.${deck.name}`, total = Math.round(sum.score), best = Number(store.get(key) ?? 0);
  $("cause").textContent = "Трек пройден";
  $("total").textContent = number.format(total);
  $("stats").textContent = `${deck.name}: ${number.format(sum.m)} м, в такт ${sum.hits} из ${sum.moves}, ${sum.falls ? `падений ${sum.falls}` : "без падений"}. ` + (total > best ? "Это рекорд трека" : `Рекорд трека ${number.format(best)}`);
  if (total > best) store.set(key, String(total));
  learned = true; store.set("learned", "1");
  sum.deck = null;
  // where several are chosen the next one is run to next
  const next = list.next;
  AGAIN.textContent = next ? "Следующий трек" : "Ещё раз";
  if (next) { list.now = next; void cue(); }
  stage.flash = 0.5;
  show("over");
  AGAIN.focus({ preventScroll: true });
}

/** The run to the next recording waits until it is read; one that cannot be read gives way to the one after it. */
async function cue() {
  AGAIN.disabled = true;
  while (list.now && !list.now.ready) await list.prepare().catch(() => {});
  AGAIN.disabled = !list.now;
}

/** A key or a swipe. When it was made is kept until the runner's move is heard, and is judged against the beat then. */
function press(key: Input) {
  if (screen !== "run" || runner.dead) return;
  const heard = runner.t + bank + ((performance.now() - last) / 1000 - sound.latency) * slowmo * tempo;
  timed = { ...judge(heard), until: performance.now() + 250, key };
  runner.press(key);
  drain(); // the move is heard at once, not a frame later
}

/** The runner made a move. In time, it is a drum that stays in the music; out of time, a thud. */
function beat(voice: Move, pan = 0) {
  const made = timed && performance.now() < timed.until ? timed : null;
  timed = null;
  if (pilot) return;
  if (!made || mode === "coins") return sound.move(voice, null, pan); // a run for coins is not judged
  moves++;
  if (made.on) {
    streak++; hits++;
    runner.gain(IN_TIME, 10 + 5 * Math.min(streak, 8));
    if (byBeat() && made.step % 4 === 0) {
      // the move the track asked for on this beat, if this is the one: its sign flares, the brighter the nearer the beat
      const reach = speedAt(runner.s) * BEAT * 0.5, asked = track.actions.find((a) => a.input === made.key && Math.abs(a.s - runner.s) < reach);
      if (asked) stage.hit(asked, 1 - Math.abs(made.off) / WINDOW);
    }
    if (mode !== "list") music.keep(voice, made.step, pan);
    if (byBeat() && streak % 3 === 0) layer(1);
  } else { streak = 0; if (byBeat()) layer(-2); }
  stage.beat(made.on);
  sound.move(voice, made.on, pan);
  groove(made.on);
}

/**
 * In a run by the beat the music is what the runner has earned: every third move in time brings a part
 * in or on, a move out of time takes two steps away. When all is in, the parts change their tunes.
 * A recording has no parts to bring and is never made quieter or duller: there the steps are only seen.
 */
function layer(by: number) {
  const to = Math.max(0, Math.min(ORDER.length * 3, layers + by));
  if (by > 0) { const tone = ORDER[(to === layers ? streak / 3 : to - 1) % ORDER.length | 0]; if (to === layers) music.take(tone); stage.took(tone); }
  layers = to;
  ORDER.forEach((tone, i) => { music.levels[tone] = Math.max(0, Math.ceil((layers - i) / ORDER.length)); });
  parts();
}

function hear(e: RunnerEvent) {
  switch (e.type) {
    case "jump": if (runner.quick) stage.moved("jump"); beat("snare"); break;
    case "slide": if (runner.quick) stage.moved("slide"); beat("shh"); break;
    case "dive": beat("tick"); break;
    case "lane": beat("tick", e.by * 0.6); break;
    case "shift": stage.shift(e.by, runner); slowmo = 0.62; beat("tom", e.by === 2 ? 0 : e.by * 0.5); break;
    case "note": music.take(e.tone); stage.took(e.tone); parts(); if (!pilot) sound.note(e.tone, runner.t + bank, slowmo * tempo); break;
    case "coin": {
      // coins taken one after another ring up a chord; every dozen brings the music a part
      row = time - rowAt < 0.5 ? row + 1 : 0; rowAt = time;
      if (!pilot) sound.coin(row);
      if (runner.coins % COINS_A_PART === 0) { const tone = ORDER[(runner.coins / COINS_A_PART - 1) % ORDER.length]; music.take(tone); stage.took(tone); parts(); }
      break;
    }
    case "land": stage.shake = Math.max(stage.shake, 0.12); if (!pilot) sound.land(); break;
    case "denied": timed = null; if (!pilot) sound.denied(); break;
    case "stumble": stage.shake = 0.8; streak = 0; groove(false); if (byBeat() && !pilot) layer(-2); if (mode === "list") spun = Math.max(0, spun - BLOW); if (!pilot) sound.stumble(); break;
    case "blast": stage.wave(runner); stage.flash = 0.14; stage.shake = 1.2; slowmo = 0.3; if (!pilot) sound.blast(); break;
    case "die": stage.die(e.cause, runner); if (pilot) begin(true); else { sound.crash(e.cause === "void"); finish(e.cause); } break;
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
function hint() {
  let text = "", key = "";
  if (screen === "run" && !runner.dead && !learned) {
    const a = track.actions.find((a) => a.hint && a.s > runner.s - 1 && a.s < runner.s + speedAt(runner.s) * 1.1);
    if (a?.hint && a.face === runner.face && (a.hint === "jump" || a.hint === "slide" || a.hint === "flip" || a.lane === runner.lane)) {
      key = ARROW[a.input] + (a.hint === "flip" ? " ↑" : "");
      text = HINTS[a.hint];
    }
  }
  if (key + text === hinted) return;
  hinted = key + text;
  $("hint").classList.toggle("on", !!key);
  if (key) { $("hint").children[0].textContent = key; $("hint").children[1].textContent = text; }
}

const hud = { score: $("score"), mult: $("mult"), charge: $("charge"), groove: $("groove"), parts: $("parts"), coins: $("coins"), pips: $("pips"), tempo: $("tempo") };
/** Beats a minute, as they are heard. */
const bpm = () => Math.round((60 / BEAT) * tempo);
let shown = "", counted = -1;
for (let i = 0; i < COINS_A_PART; i++) hud.pips.append(document.createElement("i"));
for (const p of PARTS) { const i = document.createElement("i"); i.style.setProperty("--c", p.hex); i.title = p.name; hud.parts.append(i); }
/**
 * What is written over the picture is drawn by the page, and every time a word of it changes the page
 * draws it again with the shadow it stands in: measured on a phone, a score that changed with every
 * picture took a twentieth of all the chip did. So the numbers are written fifteen times a second, and
 * only those that are other than they were; the dot that beats is moved, not drawn again.
 */
let painted = 0;
const put = (el: Element, text: string) => { if (el.textContent !== text) el.textContent = text; };
function paint() {
  hud.groove.style.setProperty("--b", Math.exp(-(((runner.t + bank) / BEAT) % 1) * 5).toFixed(2));
  if (painted++ % 4) return;
  put(hud.score, number.format(runner.score));
  hud.mult.classList.toggle("on", runner.mult > 1);
  put(hud.mult.children[0], `×${runner.mult}`);
  hud.mult.style.setProperty("--v", Math.min(1, runner.multT / 7).toFixed(2));
  hud.charge.style.setProperty("--v", (runner.charge / CHARGE).toFixed(2));
  const full = runner.charge >= CHARGE;
  if (hud.charge.parentElement!.classList.toggle("full", full) === full) put($("charge-label"), full ? "Доска: спасёт один раз" : "До доски");
  const more = mode === "coins" ? number.format(runner.coins) : mode === "beat" ? `${bpm()} уд/мин` : mode === "list" ? ((player?.deck ?? list.now)?.name ?? "") : "";
  if (more !== shown) { shown = more; (mode === "coins" ? hud.coins.children[0] : hud.tempo).textContent = more; }
  if (mode === "coins" && runner.coins !== counted) {
    // of the dozen that brings the music its next part, how many are taken; the dozen that is full goes out in the colour of the part it brought
    const n = runner.coins % COINS_A_PART, part = Math.floor(runner.coins / COINS_A_PART), hex = (i: number) => PARTS[ORDER[i % ORDER.length]].hex;
    const full = n === 0 && runner.coins > counted && part > 0;
    counted = runner.coins;
    hud.pips.style.setProperty("--c", hex(part));
    [...hud.pips.children].forEach((el, i) => el.classList.toggle("on", i < n));
    if (full) { hud.pips.style.setProperty("--was", hex(part - 1)); hud.pips.classList.remove("go"); void hud.pips.offsetWidth; hud.pips.classList.add("go"); }
  }
}
/** Which parts of the music are in, and how far. */
function parts() { [...hud.parts.children].forEach((el, i) => { (el as HTMLElement).dataset.l = String(music.levels[i]); }); }
/** How many moves in a row were in time; `hit` is how the last one went. */
function groove(hit?: boolean) {
  const el = hud.groove;
  el.textContent = hit === false ? "мимо" : streak > 1 ? `в такт ×${streak}` : "в такт";
  el.className = hit === undefined ? "" : hit ? "on" : "miss";
  if (hit !== undefined) { void el.offsetWidth; el.classList.add("go"); }
}

/** `?fps=all` in the address draws a picture for every one the screen can show. */
const EVERY = new URLSearchParams(location.search).get("fps") === "all";
let last = performance.now(), unseen = 0;
/** `?stats=1`: what the picture costs, said twice a second in a corner. */
const meter = STATS ? document.body.appendChild(Object.assign(document.createElement("pre"), { id: "cost" })) : null;
let said = last, before = last, drawn = 0, worst = 0;
/**
 * The run that is on, or the last one: how many pictures it had, in how long, how many of them came
 * later than the screen could have shown them, and between which densities. It stays in the corner
 * after the run, where it can be read at leisure.
 */
const ran = { n: 0, ms: 0, late: 0, low: 0, high: 0 };
/** How often the screen asks for a picture: the shortest it has been seen to wait, a few odd ones aside. */
let tick = Infinity, asked = last;
const waits: number[] = [];
function vsync(now: number) {
  waits.push(now - asked); asked = now;
  if (waits.length < 40) return;
  tick = Math.min(tick, waits.sort((a, b) => a - b)[10]);
  waits.length = 0;
}
/** A run is over: how its pictures came is told to the site's counter, with what the device is. */
function report() {
  if (pilot || ran.n < 120) return;
  const c = stage.cost, round = (v: number, to: number) => Number((Math.round(v / to) * to).toFixed(2));
  tell("run", {
    mode, metres: round(runner.s, 100), seconds: round(ran.ms / 1000, 5), fps: Math.round((ran.n * 1000) / ran.ms), late: Math.round((ran.late * 100) / ran.n),
    low: round(ran.low, 0.05), high: round(ran.high, 0.05), top: round(c.top, 0.05), whole: round(c.whole, 0.05), msaa: c.edges,
    hz: tick < Infinity ? Math.round(1000 / tick) : 0, page: `${innerWidth}x${innerHeight}`, phone: LITE ? 1 : 0, chip: stage.chip,
    ...(c.price.length ? { cheap: round(c.price[0], 0.5), dear: round(c.price[1], 0.5) } : {}), native: c.native ? 1 : 0, film: c.direct ? 0 : 1,
  });
}
function measure(now: number) {
  const took = now - before, c = stage.cost;
  drawn++; worst = Math.max(worst, took); before = now;
  if (screen === "run" && took < 250) {
    // a picture is given the screen's first turn that the game takes: every one, or every second on a fast screen
    const each = tick < Infinity ? tick : 1000 / 60, turn = Math.ceil(10.5 / each - 0.05) * each;
    ran.low = ran.n ? Math.min(ran.low, c.density) : c.density; ran.high = ran.n ? Math.max(ran.high, c.density) : c.density;
    ran.n++; ran.ms += took; if (took > turn * 1.4) ran.late++;
  }
  if (!meter || now - said < 500) return;
  const hz = tick < Infinity ? ` · экран ${Math.round(1000 / tick)} Гц` : "";
  const run = ran.n > 30 ? `\nзабег: ${Math.round((ran.n * 1000) / ran.ms)} к/с · опоздало ${Math.round((ran.late * 100) / ran.n)} % кадров\nплотность в забеге ${ran.low.toFixed(2)}–${ran.high.toFixed(2)}` : "";
  const price = c.price.length ? `\nкадр стоит ${c.price[0].toFixed(1)}–${c.price[1].toFixed(1)} мс${c.top < c.whole ? ` · экран даёт ${c.whole.toFixed(2)}` : ""}` : "";
  meter.textContent = `${Math.round((drawn * 1000) / (now - said))} к/с · худший кадр ${Math.round(worst)} мс${hz}\n${c.width}×${c.height} · плотность ${c.density.toFixed(2)} из ${c.top.toFixed(2)}${c.edges ? " · MSAA" : ""}${c.direct ? " · без постобработки" : ""}${c.top < c.whole ? (c.native && !c.direct ? " · растянут игрой" : " · растянут браузером") : ""}${price}\n${Math.round(c.triangles / 1000)} тыс. треугольников · ${c.calls} вызовов${run}`;
  said = now; drawn = 0; worst = 0;
}
/** The probe makes its own pictures, one after another, and the screen's turn is passed over meanwhile. */
let probing = PROBE;
/** What the last picture was made of. */
let seen: View | null = null;
/** Runs to a place of a given track by itself: for looking at it, and for timing the same picture every time. */
function jump(seed: number, metres: number, to: Screen = "run") {
  begin(true, seed); show(to);
  while (runner.s < metres && !runner.dead) {
    if (runner.s >= built) { track.extend(runner.s); built = runner.s + 8; }
    pilot!.step(); runner.step(); if (mode !== "coins") runner.gain((CHARGE / BOARD_IN) * DT, 0);
    for (const e of runner.events) if (e.type === "note") music.take(e.tone);
    runner.events = [];
  }
  sector = Math.floor(runner.s / SECTOR); stage.reset(runner); parts();
}
function frame(now: number) {
  requestAnimationFrame(frame);
  vsync(now);
  if (!probing) step(now);
}
function step(now: number) {
  // a screen that shows 120 pictures a second gets every second one: the same run for half the heat. Behind a menu thirty are enough
  if (!EVERY && now - last < (screen === "run" ? 10.5 : 27)) return;
  // and none at all while the window is not the one in use: the picture behind the menu stands still until it is
  if (screen !== "run" && !PROBE && !document.hasFocus() && ++unseen > 3) { last = now; return; }
  if (screen === "run" || document.hasFocus()) unseen = 0;
  const real = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (screen === "paused") return;
  time += real;
  hint();
  slowmo += (1 - slowmo) * (1 - Math.exp(-real * 5));
  if (mode === "list") {
    // the clock goes at the recording's pace; another recording's pace is come to, not jumped to
    const deck = (!pilot && player?.deck) || list.now;
    pace += ((deck?.ready ? BEAT / deck.gap : 1) - pace) * (1 - Math.exp(-real / 0.3));
    spun += (1 - spun) * (1 - Math.exp(-real * 1.2));
    tempo = pace * (SLOW + (1 - SLOW) * spun);
  } else tempo = tempoAt(mode, runner.s);
  const rate = slowmo * tempo, dt = real * (runner.dead ? 0.35 : rate);

  if (runner.s >= built) { track.extend(runner.s); built = runner.s + 8; }
  drain(); // keys act at once, and a fast screen may draw before the next step
  if (!runner.dead) {
    bank += dt;
    while (bank >= DT && !runner.dead) {
      bank -= DT;
      pilot?.step();
      runner.step();
      if (mode !== "coins") runner.gain((CHARGE / BOARD_IN) * DT, 0); // for coins the board is bought with them alone
      drain();
    }
    phase = runner.s;
  } else {
    deadFor += dt;
    phase += speedAt(runner.s) * dt * Math.max(0, 1 - deadFor * 5);
  }
  for (const o of track.around(runner.s)) if (o.blown) o.blown += dt;
  const alone = !!pilot || won; // nobody is at the keys, and nothing of the run is heard
  if (!alone && !runner.dead) passing();

  const board = runner.charge >= CHARGE && !runner.dead;
  if (board !== riding) { riding = board; if (!alone && !runner.dead) sound.board(board); }

  const depth = Math.floor(runner.s / SECTOR), t = runner.t + bank;
  if (!alone && Math.floor((runner.s + speedAt(runner.s) * 2.4) / SECTOR) > heralded) { heralded++; sound.season(); } // heard coming
  // a recording plays to its end, whatever the light, and the run is as long as it is
  if (!alone && !runner.dead && screen === "run" && t >= ends) win();
  sector = Math.max(sector, depth); // the light changes by itself and is heard coming: no word is put over the picture
  stage.setLight(runner.s / SECTOR, 1 - Math.exp(-real * 5));
  menu += ((screen === "menu" ? 1 : 0) - menu) * (1 - Math.exp(-real * 3));
  music.season(sector, t);
  music.follow(t);
  const live = screen === "run";
  sound.tick(t, rate, { live, dead: runner.dead, hunted: runner.hunted > 0, streak, rain: stage.rain, board, stride: runner.grounded && runner.slide <= 0 }, real);
  player?.tick(t, rate, { live: (live || won) && mode === "list" && !pilot, dead: runner.dead }); // behind the count its last sound dies away by itself
  const s = runner.dead ? runner.s : runner.s + speedAt(runner.s) * bank;
  stage.render(seen = { track, runner, music, s, t, phase: runner.dead ? phase : s, menu, deadFor }, dt || real, time, screen === "run" ? real : 0);
  measure(now);
  if (screen === "run") paint();
}

// --- controls ---

const KEYS: Record<string, Input> = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "up", KeyW: "up", Space: "up", ArrowDown: "down", KeyS: "down",
};
window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target instanceof HTMLInputElement && e.target.type === "file") return; // Enter and Space open it
  if (e.code === "KeyM") return mute();
  if (e.code === "Escape" || e.code === "KeyP") return screen === "paused" ? resume() : pause();
  const key = KEYS[e.code];
  if (screen === "run") {
    if (!key) return;
    e.preventDefault();
    if (!e.repeat) press(key);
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
  const dx = e.clientX - from.x, dy = e.clientY - from.y, ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) < 26) return;
  const aside: Input = dx > 0 ? "right" : "left", along: Input = dy > 0 ? "down" : "up";
  press(ax > ay ? aside : along); // one swipe, one move
  from = null;
});
window.addEventListener("pointerup", () => { from = null; });
window.addEventListener("pointercancel", () => { from = null; });

function mute() {
  sound.setMuted(!sound.muted);
  player?.mute(sound.muted);
  $("mute").setAttribute("aria-pressed", String(sound.muted));
  store.set("muted", sound.muted ? "1" : "");
}
for (const m of MODES) {
  const pick = $<HTMLInputElement>(`mode-${m}`);
  pick.checked = m === mode;
  pick.onchange = () => { if (screen !== "menu" || !pick.checked) return; mode = m; store.set("mode", m); document.body.dataset.mode = m; begin(true); songs(); };
}
document.body.dataset.mode = mode;

// --- one's own recordings ---

const SONGS = $("songs"), FILE = $<HTMLInputElement>("file"), ADD = FILE.closest("li")!;
FILE.onchange = () => {
  const files = [...(FILE.files ?? [])];
  FILE.value = ""; // the same file may be picked again
  if (!files.length || screen !== "menu") return;
  list.add(files);
  songs();
};
/** The recordings to choose from, each with its tempo once its beats are found, and the way to pick one from the device. */
function chips() {
  ADD.querySelector("span")!.textContent = list.decks.length ? "Другой файл…" : "Выбрать файл…";
  SONGS.replaceChildren(ADD, ...list.decks.map((d) => {
    const li = document.createElement("li"), label = document.createElement("label"), box = document.createElement("input"), name = document.createElement("span"), about = document.createElement("small");
    box.type = "checkbox"; box.checked = !d.failed && list.picked(d); box.disabled = d.failed;
    box.onchange = () => { list.pick(d, box.checked); songs(); };
    name.textContent = d.name;
    about.textContent = d.failed ? "не читается" : d.bpm ? `${Math.round(d.bpm)} уд/мин` : "";
    label.append(box, name, about); li.append(label);
    return li;
  }));
}
/** The one that plays first is read, and the run waits for it; the next one is read behind the menu. */
function songs() {
  const button = $<HTMLButtonElement>("start"), note = $("note");
  if (mode !== "list") { button.disabled = false; note.textContent = ""; return; }
  chips();
  const first = list.now, here = () => mode === "list" && screen === "menu";
  button.disabled = !first?.ready;
  note.textContent = !list.decks.length ? "Выбери трек с устройства: mp3, m4a, flac, ogg или wav. Файл никуда не отправляется" : !first ? "Файл не читается. Подойдёт mp3, m4a, flac, ogg или wav" : first.ready ? "" : `Ищу доли: ${first.name}…`;
  if (!first) return;
  const was = first.ready;
  list.prepare().then(
    () => {
      if (!here()) return;
      if (!was) { begin(true); songs(); } // the picture behind the menu goes at its pace now
      list.next?.load().then(() => { if (here()) chips(); }, () => { if (here()) chips(); });
    },
    () => { if (here()) songs(); }, // this one cannot be read: the next one is tried
  );
}
$("leave").onclick = leave;
$("leave-paused").onclick = leave;
$("start").onclick = start;
AGAIN.onclick = start;
$("resume").onclick = resume;
$("pause").onclick = pause;
$("mute").onclick = (e) => { mute(); (e.currentTarget as HTMLElement).blur(); };
if (store.get("muted")) mute();
if (touch) document.body.classList.add("touch");
window.addEventListener("resize", () => { stage.resize(); unseen = 0; });
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
window.addEventListener("blur", pause); // a run does not go on behind another window

begin(true);
songs();
{
  // the probe and the gauge time one picture of a run, the same every time
  const own = mode, home = () => { mode = own; begin(true); show("menu"); };
  const game = { step, place(metres: number) { mode = "notes"; jump(7, metres); }, again() { if (seen) stage.render(seen, 0, time); } };
  if (PROBE) void probe(stage, game).then(() => { home(); probing = false; });
  else { gauge(stage, game); home(); }
}
if (import.meta.env.DEV) {
  // for looking at a given place: __game.jump(seed, metres) runs there by itself
  Object.assign(window, { __game: {
    get runner() { return runner; }, get track() { return track; }, stage, music, sound, list,
    get player() { return player; }, get tempo() { return tempo; },
    /** The clock everything moves by, for taking the same picture twice. */
    set time(t: number) { time = t; },
    mode(m: Play) { mode = m; document.body.dataset.mode = m; },
    jump,
    /** The last picture once more with nothing in it moved, for timing what it costs. */
    again() { if (seen) stage.render(seen, 0, time); },
    step,
  } });
}
requestAnimationFrame(frame);
