import type { Grade } from "./render/pool";
import city from "./thumbs/city.webp";
import tunnel from "./thumbs/tunnel.webp";
import wind from "./thumbs/wind.webp";

/** What a theme says; how it looks is up to its world and style.css. */
export interface Theme {
  name: string; thumb: string; bar: string; about: string; coins: string; full: string;
  void: string; crash: string;
  /** What a new depth is called. */
  depth(n: number): string;
}
const cycle = (...names: string[]) => (n: number) => names[(n - 1) % names.length];

export const THEMES: Record<Grade, Theme> = {
  tunnel: {
    name: "Шахта", thumb: tunnel, bar: "#02070d", coins: "осколков", void: "Пустота", crash: "Удар", full: "Выброс готов: спасёт один раз",
    about: "Поезда идут по полу, стенам и\u00a0потолку. Низ там, где\u00a0ты\u00a0бежишь.", depth: (n) => `Глубина ${n}`,
  },
  wind: {
    name: "Ветер", thumb: wind, bar: "#3d86c6", coins: "желудей", void: "В облака", crash: "Ой!", full: "Порыв готов: спасёт один раз",
    about: "Поезда идут между летающими островами. Низ там, где\u00a0ты\u00a0бежишь.", depth: cycle("Полдень", "Закат", "Ночь", "Цветение"),
  },
  city: {
    name: "Город", thumb: city, bar: "#1b1e22", coins: "жетонов", void: "Обрыв", crash: "Удар", full: "Выброс готов: спасёт один раз",
    about: "Поезда идут по\u00a0городу, сложенному внутрь себя. Низ там, где\u00a0ты\u00a0бежишь.", depth: cycle("Утро", "Закат", "Ливень", "Ночь"),
  },
};
