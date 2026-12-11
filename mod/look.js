// @ts-check
// kessel's look: glass cards on scruffyherdr's starry sky, a violet accent,
// Inter for words and JetBrains Mono for commands. Pure: the colors come in
// as arguments, so node can test it.
//
// kessel runs without scruffyherdr. When scruffyherdr is installed it
// publishes its scene's alert colors in Herdr's shared state ("kit.tones",
// written by its herdr-signals mod); kessel takes the scene's warm tone from
// there for the B (paste-it) accent, so the toast sits in the same scene as
// the rail. Without it, kessel's own palette below stands.

/** @typedef {`#${string}`} Hex `#rrggbb` or `#rrggbbaa`: gpui-kit's Color, spelled here so this file needs no Herdr types */

/** kessel's own palette, from the design (dark glass). */
export const PALETTE = /** @type {const} @satisfies {Record<string, Hex>} */ ({
  ink: "#ece9f7",
  soft: "#d9d4ea",
  muted: "#a7a1bd",
  dim: "#a39dbb",
  card: "#100e1cf7",
  cardSolid: "#100e1c",
  compact: "#161324f7",
  edge: "#8b7bff66",
  edgeQuiet: "#ffffff14",
  well: "#ffffff0a",
  wellEdge: "#ffffff14",
  row: "#ffffff06",
  rowEdge: "#ffffff12",
  hover: "#ffffff0f",
  accent: "#8b7bff",
  accentWash: "#8b7bff1f",
  accentInk: "#c9c0ff",
  button: "#7b68ff",
  buttonHover: "#8b7bff",
  chip: "#5b48e0",
  chipInk: "#e8e3ff",
  tile: "#6d5cf5",
  warm: "#f0a37f",
  warmInk: "#ffe3d6",
  warmWash: "#f0a37f1a",
  warmWashOn: "#f0a37f40",
  warmEdge: "#f0a37f80",
  good: "#7fd8a6",
  goodInk: "#cdeedd",
  goodFill: "#2f5d46",
  goodMark: "#a6f0c6",
  goodSolid: "#3aa37a",
  goodWash: "#7fd8a614",
  goodEdge: "#7fd8a640",
  track: "#ffffff12",
  kbd: "#3a3452",
});

/** @typedef {Record<keyof typeof PALETTE, Hex>} Palette */

/** Tile colors per app, cycling, so two agents' toasts tell apart at a glance. */
/** @type {Hex[]} */
const TILES = ["#6d5cf5", "#3aa37a", "#d4566b", "#5b8cff", "#c98a2e", "#b06ad8"];

/** A stable tile color for `app`.
 * @param {string} app
 * @returns {Hex} */
export function tileFor(app) {
  let h = 0;
  for (const ch of String(app ?? "")) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return TILES[h % TILES.length];
}

/** Whether a `#rrggbb` color is light.
 * @param {string | undefined} hex */
export function isLight(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex ?? "");
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
}

/** `#rrggbb` with an alpha byte: `alpha("#f0a37f", 0.25)` is `#f0a37f40`.
 * @param {Hex} hex
 * @param {number} a
 * @returns {Hex} */
export function alpha(hex, a) {
  const base = /^#[0-9a-f]{6}/i.exec(hex ?? "")?.[0];
  if (!base) return hex;
  return /** @type {Hex} */ (base + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0"));
}

/**
 * The palette for now: kessel's own, with scruffyherdr's scene tone laid
 * over the warm accent when it's there.
 * @param {Record<string, string> | null | undefined} theme Herdr's theme()
 * @param {any} kitTones shared("kit.tones"), or null without scruffyherdr
 * @returns {Palette}
 */
export function palette(theme, kitTones) {
  /** @type {Palette} */
  const p = { ...PALETTE };
  const mode = isLight(theme?.background) ? "light" : "dark";
  // The overlay stays dark glass in both appearances, so it takes the dark tone.
  const warm = kitTones?.dark?.orange ?? kitTones?.[mode]?.orange;
  if (typeof warm === "string" && /^#[0-9a-f]{6}$/i.test(warm)) {
    p.warm = /** @type {Hex} */ (warm);
    p.warmWash = alpha(p.warm, 0.1);
    p.warmWashOn = alpha(p.warm, 0.25);
    p.warmEdge = alpha(p.warm, 0.5);
  }
  return p;
}

/**
 * The fonts: Inter (shipped in the mod's fonts/ folder) when Herdr has loaded
 * it, else the person's UI font, else Geist (Herdr's own); JetBrains Mono for
 * commands (shipped with Herdr).
 * @param {string[]} installed Herdr's fonts()
 * @param {Record<string, unknown>} settings Herdr's settings()
 */
export function fontsFor(installed, settings) {
  const has = (/** @type {string} */ name) => installed.includes(name);
  const ui = has("Inter") ? "Inter" : typeof settings?.ui_font === "string" ? settings.ui_font : "Geist";
  const mono = has("JetBrains Mono") ? "JetBrains Mono" : typeof settings?.font === "string" ? settings.font : "JetBrains Mono";
  return { ui, mono };
}
