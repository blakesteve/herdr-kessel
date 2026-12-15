// A space's logo for the toast and overlay, the one the sidebar shows.
//
// scruffyherdr's spaces list (kit-spaces, MIT) draws a repo's own icon as its
// space's avatar. kessel looks for it the same way, in the same order, and
// caches it under the same name, so the two always show the same picture and a
// copy either made is the other's too:
//   1. the file the config's `space_icons` map names for the repo;
//   2. favicon.svg, favicon.png, favicon.ico, icon.svg, apple-touch-icon.png,
//      each in public/, static/, app/, src/app/, web/, then the repo's root;
//   3. the best match among the files git tracks, skipping folders whose icons
//      belong to something else (node_modules, docs, tests, …).
// The copy goes to `favicons/<fnv(path)>-<mtime>` under Herdr's home, where
// image() can reach it: an SVG as is, anything else as a 64 px PNG.
// Without scruffyherdr this still works, from the same defaults it uses.

import { isLight } from "./look.js";

/** How often a repo's logo is looked for again (a changed file gets a new cached copy). */
export const LOGO_EVERY_MS = 5 * 60 * 1000;
/** The shared key the watcher publishes {handoff folder: cached logo} under. */
export const LOGOS_KEY = "kessel.logos";

export const FAVICON_NAMES = ["favicon.svg", "favicon.png", "favicon.ico", "icon.svg", "apple-touch-icon.png"];
export const FAVICON_DIRS = ["public", "static", "app", "src/app", "web", ""];

/**
 * Where to look for a repo's icon, in order: each name in each folder, the first hit wins.
 * @param {string} top @returns {string[]}
 */
export function faviconCandidates(top) {
  const root = String(top).replace(/\/+$/, "");
  return FAVICON_NAMES.flatMap((n) => FAVICON_DIRS.map((d) => (d ? `${root}/${d}/${n}` : `${root}/${n}`)));
}

// Any tracked file can be the icon when the folders above hold none. Best first; a tie goes to the shallower path.
const DEEP_NAMES = [
  ...FAVICON_NAMES.map((n) => new RegExp(`^${n.replace(/\./g, "\\.")}$`)),
  /^icon\.png$/,
  /^(apple-touch-icon|icon)-\d+(x\d+)?\.png$/,
];
const APP_ICON = /(^|\/)appicon\.appiconset\/[^/]+\.png$/;
// Folders whose icons belong to something other than the project itself.
const NOT_OURS = /(^|\/)(node_modules|vendor|vendored|third_party|tests?|__tests__|fixtures|templates|examples?|docs?|dist|build)\//;

/** The git pathspecs that list every file deepIcons could pick. */
export const ICON_PATHSPECS = ["favicon.*", "icon.*", "icon-*.png", "apple-touch-icon*.png", "AppIcon.appiconset/*.png"]
  .map((p) => `:(glob,icase)**/${p}`);

/**
 * A repo's tracked files (paths from its top) that look like its own icon, best first.
 * @param {string[]} files @returns {string[]}
 */
export function deepIcons(files) {
  /** @type {{ file: string, rank: number, depth: number }[]} */
  const ranked = [];
  for (const file of files) {
    const path = String(file).toLowerCase();
    if (!path || NOT_OURS.test(path)) continue;
    const name = /** @type {string} */ (path.split("/").pop());
    let rank = DEEP_NAMES.findIndex((re) => re.test(name));
    if (APP_ICON.test(path)) rank = DEEP_NAMES.length + (/dark|tinted/.test(name) ? 1 : 0);
    if (rank >= 0) ranked.push({ file, rank, depth: path.split("/").length });
  }
  return ranked.sort((a, b) => a.rank - b.rank || a.depth - b.depth || (a.file < b.file ? -1 : 1)).map((r) => r.file);
}

/** @param {string} path */
const trimmed = (path) => String(path).replace(/(.)\/+$/, "$1");
/** @param {string} path @param {string} home */
const underHome = (path, home) => (path === "~" || path.startsWith("~/") ? home + path.slice(1) : path);

/**
 * The `space_icons` file, read: {repo folder: icon file}. Either may start with `~/`; an icon
 * file may also be relative to the map's own folder. {} when the text isn't a JSON object.
 * @param {string} text @param {string} mapPath @param {string} home @returns {Record<string, string>}
 */
export function parseIconMap(text, mapPath, home) {
  let raw;
  try { raw = JSON.parse(text); } catch { return {}; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const dir = underHome(String(mapPath), home).replace(/\/[^/]*$/, "");
  /** @type {Record<string, string>} */
  const icons = {};
  for (const [repo, icon] of Object.entries(raw)) {
    if (!repo || typeof icon !== "string" || !icon) continue;
    const file = underHome(icon, home);
    icons[trimmed(underHome(repo, home))] = file.startsWith("/") ? file : `${dir}/${file}`;
  }
  return icons;
}

/**
 * `space_icons` as an absolute path, or null when it's empty or not a path from `/` or `~/`.
 * @param {unknown} value @param {string} home @returns {string | null}
 */
export function iconMapPath(value, home) {
  const path = typeof value === "string" ? underHome(value.trim(), home) : "";
  return path.startsWith("/") ? path : null;
}

/**
 * The mapped icon for a checkout: by its own folder, else (a worktree) by its main
 * checkout's, which holds `common`, the .git folder.
 * @param {Record<string, string>} icons @param {string} top @param {string | null} common
 * @returns {string | null}
 */
export function mappedIcon(icons, top, common) {
  const main = /\/(\.git|\.bare)$/.test(common ?? "") ? String(common).replace(/\/[^/]+$/, "") : null;
  for (const at of [trimmed(top), main]) if (at && Object.hasOwn(icons, at)) return icons[at];
  return null;
}

/**
 * A short stable hash of a string (FNV-1a, 32 bits), as 8 hex digits.
 * @param {string} text @returns {string}
 */
export function fnv(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    h ^= /** @type {number} */ (ch.codePointAt(0));
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * The cached copy's path under Herdr's home, keyed by the icon's path and mtime:
 * an SVG stays one, the rest become PNG.
 * @param {string} path @param {string | number} mtime @returns {string}
 */
export function faviconFile(path, mtime) {
  const ext = /\.svg$/i.test(path) ? "svg" : "png";
  return `favicons/${fnv(path)}-${mtime}.${ext}`;
}

/**
 * What the kit's config says about logos: on unless `favicons` is false (its
 * default, and kessel's without scruffyherdr), and the map file, if any.
 * Null when the file is there but isn't a JSON object (saved mid-edit, say):
 * keep the last settings that read, as the kit does.
 * @param {string | null} text ~/.config/herdr-kit/config.json, or null when absent
 * @param {string} home
 * @returns {{ on: boolean, map: string | null } | null}
 */
export function logoSettings(text, home) {
  if (text == null) return { on: true, map: null };
  let cfg = null;
  try { cfg = JSON.parse(text); } catch { return null; }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return null;
  return { on: cfg.favicons !== false, map: iconMapPath(cfg.space_icons, home) };
}

/**
 * The handoff folders whose logo is due a look: each distinct folder not looked
 * at within LOGO_EVERY_MS. Null and relative folders have none.
 * @param {(string | null | undefined)[]} cwds
 * @param {Record<string, number>} lookedAt folder -> when it was last looked at
 * @param {number} now
 * @returns {string[]}
 */
export function logosDue(cwds, lookedAt, now) {
  const due = new Set();
  for (const cwd of cwds) {
    if (typeof cwd !== "string" || !cwd.startsWith("/")) continue;
    const at = lookedAt[cwd];
    if (at == null || at > now || now - at >= LOGO_EVERY_MS) due.add(cwd);
  }
  return [...due];
}

/**
 * Whether two {folder: logo} maps say the same, in any key order.
 * @param {unknown} a @param {Record<string, string>} b
 */
export function sameLogos(a, b) {
  if (!a || typeof a !== "object") return Object.keys(b).length === 0;
  const x = /** @type {Record<string, unknown>} */ (a);
  return Object.keys(x).length === Object.keys(b).length && Object.keys(b).every((k) => x[k] === b[k]);
}

/**
 * The cached logo for a handoff's folder, or null for the letter tile: no
 * folder, none found, or anything else in the shared value.
 * @param {unknown} logos the shared LOGOS_KEY value
 * @param {string | null | undefined} cwd
 * @returns {string | null}
 */
export function logoFor(logos, cwd) {
  if (!cwd || !logos || typeof logos !== "object") return null;
  const file = /** @type {Record<string, unknown>} */ (logos)[cwd];
  return typeof file === "string" && /^favicons\/[0-9a-f]{8}-\d+\.(png|svg)$/.test(file) ? file : null;
}

/** The app name kessel's own handoffs carry (its HANDOFF banner), whose tile is kessel's mark. */
export const OWN_APP = "kessel";

/**
 * kessel's own mark, the variant that reads on `bg`: white strokes on a dark
 * background, navy on a light one. kessel's cards stay dark glass in both of
 * Herdr's appearances (look.js), so it's the background behind the mark that
 * decides, not the theme alone.
 * @param {string | undefined} bg `#rrggbb`
 * @returns {string} a path under Herdr's home, for image()
 */
export function ownMark(bg) {
  return `mods/kessel/art/kessel-mark-${isLight(bg) ? "light" : "dark"}.png`;
}

/**
 * The folders a handoff's logos come from: each app's the hook found, in the
 * banner's order (none for an app it didn't find), or for a record from
 * before it named apps, or a banner naming none, the session's folder.
 * @param {{ apps?: unknown, cwd?: string | null }} h @returns {string[]}
 */
export function logoFolders(h) {
  const apps = appsOf(h);
  if (apps) return apps.map((a) => a.folder).filter((f) => typeof f === "string");
  return typeof h?.cwd === "string" ? [h.cwd] : [];
}

/**
 * The apps a record names, each { name, folder }, or null when it names none
 * (written before apps were, or a banner without an app).
 * @param {{ apps?: unknown }} h @returns {{ name: string, folder: string | null }[] | null}
 */
function appsOf(h) {
  const apps = h?.apps;
  if (!Array.isArray(apps) || !apps.length) return null;
  const ok = apps.filter((a) => a && typeof a.name === "string" && a.name);
  return ok.length ? ok.map((a) => ({ name: a.name, folder: typeof a.folder === "string" ? a.folder : null })) : null;
}

/**
 * What a handoff's tiles show, one per app in the banner's order: { name, image },
 * the image kessel's mark for kessel itself, else the app's cached logo, else
 * null for the letter tile. One tile for a record that names no apps, from
 * the session's folder, as before.
 * @param {{ app: string, apps?: unknown, cwd?: string | null }} h @param {unknown} logos the shared LOGOS_KEY value
 * @param {string | undefined} bg the card behind it
 * @returns {{ name: string, image: string | null }[]}
 */
export function tileImages(h, logos, bg) {
  const apps = appsOf(h);
  if (!apps) return [{ name: h?.app ?? "", image: h?.app === OWN_APP ? ownMark(bg) : logoFor(logos, h?.cwd) }];
  return apps.map((a) => ({ name: a.name, image: a.name === OWN_APP ? ownMark(bg) : logoFor(logos, a.folder) }));
}

/**
 * What a handoff's first tile shows (tileImages).
 * @param {{ app: string, apps?: unknown, cwd?: string | null }} h @param {unknown} logos @param {string | undefined} bg
 * @returns {string | null}
 */
export function tileImage(h, logos, bg) {
  return tileImages(h, logos, bg)[0].image;
}

// The first of its arguments that is a file: its path and mtime, one per line. One exec per repo.
export const FIND_ICON = 'for p in "$@"; do if [ -f "$p" ] && [ -s "$p" ] && [ -r "$p" ]; then printf "%s\\n" "$p"; stat -f %m "$p" 2>/dev/null || stat -c %Y "$p"; exit 0; fi; done';
// Copies $1 to $2 under Herdr's home (an SVG as is, anything else as a 64px PNG through sips),
// drops the older copies of the same icon ($3*), and says ok once $2 is there.
export const COPY_ICON = [
  'src=$1; dest=$2; old=$3',
  'if [ ! -s "$dest" ]; then',
  '  mkdir -p "${dest%/*}" || exit 1',
  '  tmp="$dest.part"',
  '  case "$dest" in *.svg) cp "$src" "$tmp" ;; *) sips -s format png -Z 64 "$src" --out "$tmp" >/dev/null 2>&1 ;; esac',
  '  if [ -s "$tmp" ]; then mv -f "$tmp" "$dest"; else rm -f "$tmp"; exit 1; fi',
  '  for f in "$old"*; do [ "$f" = "$dest" ] || rm -f "$f"; done',
  'fi',
  'echo ok',
].join("\n");

/**
 * FIND_ICON's answer: { path, mtime }, or null.
 * @param {{ code: number, stdout: string }} r @returns {{ path: string, mtime: string } | null}
 */
export function foundIcon(r) {
  const [path, mtime] = String(r?.stdout ?? "").split("\n");
  return r?.code === 0 && path && /^\d+$/.test(mtime ?? "") ? { path, mtime } : null;
}

/**
 * The repo a folder is in, from `git rev-parse --path-format=absolute --show-toplevel --git-common-dir`.
 * @param {{ code: number, stdout: string }} r @returns {{ top: string, common: string | null } | null}
 */
export function repoOf(r) {
  if (r?.code !== 0) return null;
  const [top, common] = String(r.stdout).split("\n").map((s) => s.trim());
  return top && top.startsWith("/") ? { top, common: common || null } : null;
}

/**
 * @typedef {(command: string, args: string[], options?: { cwd?: string, timeout?: number }) =>
 *   Promise<{ code: number, stdout: string }>} Exec
 */

/**
 * A folder's logo, found and copied into Herdr's home: its path there, or null.
 * Never throws: a failure is no logo.
 * @param {string} cwd the handoff's folder
 * @param {{ exec: Exec, appHome: string, icons: Record<string, string> }} env
 * @returns {Promise<string | null>}
 */
export async function findLogo(cwd, { exec, appHome, icons }) {
  try {
    const repo = repoOf(await exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { cwd, timeout: 10000 }));
    if (!repo) return null;
    const own = mappedIcon(icons, repo.top, repo.common);
    const first = foundIcon(await exec("/bin/sh", ["-c", FIND_ICON, "sh", ...(own ? [own] : []), ...faviconCandidates(repo.top)]));
    const hit = first ?? await findDeep(repo.top, exec);
    if (!hit) return null;
    const file = faviconFile(hit.path, hit.mtime);
    const copy = await exec("/bin/sh", ["-c", COPY_ICON, "sh", hit.path, `${appHome}/${file}`, `${appHome}/favicons/${fnv(hit.path)}-`]);
    return copy.code === 0 && copy.stdout.trim() === "ok" ? file : null;
  } catch {
    return null;
  }
}

/**
 * The best icon anywhere in the repo, from git's index alone: no walk of the worktree.
 * @param {string} top @param {Exec} exec
 */
async function findDeep(top, exec) {
  const r = await exec("git", ["ls-files", "-z", "--", ...ICON_PATHSPECS], { cwd: top, timeout: 10000 });
  const files = r.code === 0 ? deepIcons(r.stdout.split("\0")).slice(0, 20) : [];
  return files.length ? foundIcon(await exec("/bin/sh", ["-c", FIND_ICON, "sh", ...files.map((f) => `${top}/${f}`)])) : null;
}
