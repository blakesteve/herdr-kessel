// @ts-check
// What kessel's views decide, apart from Herdr: main.js asks here what to
// open, at what size, what the toast and overlay show, what a palette
// command or an update-dialog button does, and does it. No Herdr import, so
// node tests every rule here; main.js keeps only the calls into Herdr.

import { OVERLAY, doneCount, handoffId, noteClipped, overlayHeight, shownKey, toastFrame, toastHeight } from "./data.js";
import { withRanClean } from "./runcards.js";

/** @typedef {import("./data.js").Handoff} Handoff */
/** @typedef {import("./data.js").Progress} Progress */
/** @typedef {{ width: number, height: number }} Size */

/** The overlay's height with nothing to show. */
export const EMPTY_HEIGHT = 180;

/** The app's zoom from Herdr's settings: overlay sizes are window px, the mod's own px scale with it. @param {unknown} settings */
export function zoomOf(settings) {
  const z = Number(/** @type {any} */ (settings)?.zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

/**
 * A dialog's size in window px: its natural size at the zoom, kept 16 px
 * inside the window's sides and within 90% of its height.
 * @param {number} width @param {number} height mod px @param {number} z @param {Size} vp
 * @returns {Size}
 */
export function dialogSize(width, height, z, vp) {
  return { width: Math.min(width * z, vp.width - 32), height: Math.min(height * z, vp.height * 0.9) };
}

/** The overlay's progress bar width in mod px: the dialog's width less its padding and 1 px border. @param {number} z @param {Size} vp */
export function barWidthFor(z, vp) {
  return dialogSize(OVERLAY.width, 0, z, vp).width / z - 2 * OVERLAY.padX - 2;
}

/** The height the overlay needs for `h` and the others waiting, or the empty card's. @param {Handoff | null} h @param {number} others */
export function overlayNatural(h, others) {
  return h ? overlayHeight(h, others) : EMPTY_HEIGHT;
}

/** The history overlay's height: the tallest handoff in it, so paging never reopens it. @param {Handoff[]} list */
export function historyNatural(list) {
  return list.reduce((m, h) => Math.max(m, overlayHeight(h, 1)), EMPTY_HEIGHT);
}

/**
 * What a change in the hook's folder means: reload everything (the folder
 * itself changed), or read these live handoff files. History files and
 * anything outside the folder are skipped: macOS watches recursively.
 * @param {string[]} changed paths @param {string} folder
 * @returns {{ reload: boolean, files: { path: string, terminal: string }[] }}
 */
export function folderChange(changed, folder) {
  if (changed.some((p) => p === folder || p === `${folder}/`)) return { reload: true, files: [] };
  const files = [];
  for (const path of changed) {
    if (!path.startsWith(`${folder}/`) || path.slice(folder.length + 1).includes("/")) continue;
    const m = /\/([A-Za-z0-9_-]+)\.json$/.exec(path);
    if (m) files.push({ path, terminal: m[1] });
  }
  return { reload: false, files };
}

/**
 * What a palette command does in the watcher.
 * @param {string} c the command without its "kessel." prefix
 * @returns {{ kind: "stop" | "update" | "history" } | { kind: "scenes" | "checks", on: boolean } | null}
 */
export function paletteAction(c) {
  if (c === "stop" || c === "update" || c === "history") return { kind: c };
  if (c === "scenes-on" || c === "scenes-off") return { kind: "scenes", on: c === "scenes-on" };
  if (c === "updates-on" || c === "updates-off") return { kind: "checks", on: c === "updates-on" };
  return null;
}

/** What a command reaching an open overlay does (keys bound in keys.json). @param {string} c */
export function overlayCommand(c) {
  return c === "next" ? "copyNext" : c === "all" ? "copyAll" : null;
}

/** What a key down in the overlay does. @param {string} keystroke */
export function overlayKey(keystroke) {
  return keystroke === "enter" ? { kind: "copyNext" }
    : keystroke === "left" ? { kind: "page", by: 1 }
      : keystroke === "right" ? { kind: "page", by: -1 }
        : keystroke === "s" ? { kind: "toggleNote" }
          : null;
}

/**
 * Whether the note is open for `h`. A note opens whole, so a warning in it
 * is never behind a toggle; the overlay keeps the id of the one handoff
 * whose note was closed (Show less), so the toggle resets for any other.
 * @param {string | null} closedId @param {Handoff | null} h
 */
export function noteOpen(closedId, h) {
  return Boolean(h) && closedId !== handoffId(h);
}

/** Whether S (or the toggle) has anything to do: `h` has a note long enough to cut. @param {Handoff | null} h */
export function canToggleNote(h) {
  return Boolean(h) && noteClipped(h);
}

/** The closed id after Show less or Show all on `h`. @param {string | null} closedId @param {Handoff} h */
export function toggleNote(closedId, h) {
  return noteOpen(closedId, h) ? handoffId(h) : null;
}

/**
 * The toast window for now: what it shows and where, and whether it has to
 * reopen (`key` differs from the one it was opened for). While the screen
 * is shared no handoff shows; an update or Undo card, which shows no
 * command, still does. While the overlay is open nothing shows: the toast
 * waits behind it and comes back when it closes. No window at all when
 * there's nothing to show.
 * @param {{ visible: Handoff[], sharing: boolean, update: { title: string, line: string } | null, updateKey: string,
 *   undo: import("./data.js").Undo | null, records: Map<string, Handoff>, vp: Size, z: number, lastKey: string, notes?: number,
 *   overlayOpen?: boolean }} s
 * `notes`: how many of Herdr's notifications the toast makes room for. `content` is the key
 * without them, so a reopen that only moves the toast can be told from one that changes it.
 */
export function toastPlan({ visible, sharing, update, updateKey, undo, records, vp, z, lastKey, notes = 0, overlayOpen = false }) {
  if (overlayOpen) {
    const key = "overlay";
    return { key, content: key, changed: key !== lastKey, open: null };
  }
  const list = sharing ? [] : visible;
  // A dismissal's Undo, while it lasts and its handoff is still here to bring back.
  const u = undo && records.get(undo.terminal)?.at === undo.at ? undo : null;
  const content = `${shownKey(list)}|${update ? updateKey : ""}|${u ? `${u.terminal}@${u.at}` : ""}|${vp.width}x${vp.height}|${z}`;
  const key = `${content}|${notes}`;
  if (key === lastKey) return { key, content, changed: false, open: null };
  if (!list.length && !update && !u) return { key, content, changed: true, open: null };
  const frame = toastFrame(vp, toastHeight(list, Boolean(update), Boolean(u)), z, notes);
  return { key, content, changed: true, open: { frame, list: list.slice(0, 4), update, undo: u ? { app: u.app } : null } };
}

/** What the toast window draws: its handoffs, none while sharing. @param {Handoff[]} list @param {boolean} sharing */
export function toastList(list, sharing) {
  return sharing ? [] : list;
}

/**
 * The handoff the overlay shows. History: the one paged to, else the newest.
 * Waiting: the one asked for, else the newest; `others` are the rest waiting.
 * @param {{ paging: boolean, history: Handoff[], pageId: string | null, visible: Handoff[], records: Map<string, Handoff>,
 *   terminal: string | null }} s
 * @returns {{ h: Handoff | null, others: Handoff[], index?: number }}
 */
export function pickShown({ paging, history, pageId, visible, records, terminal }) {
  if (paging) {
    const i = Math.max(0, history.findIndex((x) => handoffId(x) === pageId));
    return { h: history[i] ?? null, others: [], index: i };
  }
  const h = (terminal && records.get(terminal)) || visible[0] || null;
  return { h, others: visible.filter((o) => o !== h) };
}

/**
 * Where Earlier opens history from the overlay showing `h`: one handoff
 * back from it, so the first press already goes back. At the oldest, `h`
 * itself; with `h` not in history (Run cards, nothing shown), the newest.
 * @param {Handoff[]} history newest first @param {Handoff | null} h
 * @returns {string | null}
 */
export function earlierFrom(history, h) {
  const i = h ? history.findIndex((x) => handoffId(x) === handoffId(h)) : -1;
  if (i < 0) return history[0] ? handoffId(history[0]) : null;
  return pageTo(history, i, 1) ?? handoffId(h);
}

/**
 * What closing the overlay does to the handoff it showed: "retire" it when
 * it's still waiting and every item is copied (or it had none), so its
 * toast doesn't come back; else nothing, and the toast returns with it.
 * Paging history or Run cards retires nothing.
 * @param {{ h: Handoff | null, progress: Progress, live: boolean, paging: boolean }} s
 * @returns {"retire" | null}
 */
export function onOverlayClose({ h, progress, live, paging }) {
  if (!h || !live || paging || h.source === "run") return null;
  const n = h.commands.length;
  return doneCount(progress, n) >= n ? "retire" : null;
}

/** The id to page to, `by` from `index` (+1 earlier, -1 later), or null at either end. @param {Handoff[]} history @param {number} index @param {number} by */
export function pageTo(history, index, by) {
  const next = history[index + by];
  return next ? handoffId(next) : null;
}

/** Whether the overlay's handoff is still waiting (so it can be dismissed). @param {Handoff | null} h @param {Handoff[]} visible */
export function isLive(h, visible) {
  return Boolean(h) && visible.some((w) => handoffId(w) === handoffId(h));
}

/** A handoff's progress; for Run cards, with the ones that ran clean marked done, as if copied. @param {Handoff} h @param {Progress} p */
export function progressWithRuns(h, p) {
  const cards = /** @type {any} */ (h).runCards;
  return Array.isArray(cards) ? withRanClean(p, cards) : p;
}

/** Whether the system asks for reduced motion, from `defaults read com.apple.universalaccess reduceMotion`. @param {{ code: number, stdout: string }} r */
export function motionOn(r) {
  return !(r.code === 0 && r.stdout.trim() === "1");
}

// The update dialog -----------------------------------------------------------

/**
 * The update dialog's state as it opens: following an install another
 * dialog started (or this one, before a reload), showing how the last one
 * ended, or checking.
 * @param {{ check: import("./update.js").Check | null, installed: import("./update.js").Installed | null, checkNow: boolean,
 *   was: { running: unknown, ended: import("./update.js").Installed | null } }} s
 */
export function updateOpening({ check, installed, checkNow, was }) {
  return {
    check, checking: checkNow, follow: Boolean(was.running),
    installed: !was.running && !installed && !checkNow && was.ended ? was.ended : installed,
  };
}

/**
 * The dialog once a followed install has ended: "moved" (the clone moved
 * under it) goes back to offering the update the new check found.
 * @param {import("./update.js").Installed | null} ended @param {import("./update.js").Check | null} check
 */
export function afterInstallEnded(ended, check) {
  if (ended?.kind === "moved") return { installed: null, check: ended.check };
  return { installed: ended, check };
}

/**
 * What an update-dialog button does. Install goes only when the check says
 * an update is ready and none is already running.
 * @param {string} id
 * @param {{ installed: boolean, check: import("./update.js").Check | null, installing: boolean, running: boolean }} s
 * `again` (Try again, after a failed install) checks afresh and installs
 * what that check finds ready, which may be newer than what failed.
 * @returns {{ kind: "close", forget: boolean } | { kind: "restart" } | { kind: "recheck" } | { kind: "install" } | { kind: "again" } | null}
 */
export function updateButtonAction(id, { installed, check, installing, running }) {
  if (id === "close") return { kind: "close", forget: installed };
  if (id === "restart") return { kind: "restart" };
  if (id === "check") return { kind: "recheck" };
  if (id === "again") return !installing && !running ? { kind: "again" } : null;
  if (id === "install") return check?.kind === "ready" && !installing && !running ? { kind: "install" } : null;
  return null;
}

/**
 * Where a dialog following an install stands, at each look at shared state:
 * - "running": the install's record is there;
 * - "ended": it has gone after being seen, or the install returned (one
 *   that never started, such as a held lock, leaves no record at all);
 * - "waiting": neither yet: the install is still taking its lock.
 * @param {{ running: boolean, seen: boolean, returned: boolean }} s
 * @returns {"running" | "ended" | "waiting"}
 */
export function followStep({ running, seen, returned }) {
  if (running) return "running";
  return seen || returned ? "ended" : "waiting";
}

/**
 * Whether the update dialog's window isn't the size it needs, so it reopens
 * itself at that size. An older kessel may have opened it at the size its
 * own words needed. `had` is the window height its opener gave (props), none
 * when unknown: then it stays as it is, so it can never reopen in a loop.
 * @param {unknown} had @param {number} want
 */
export function misSized(had, want) {
  return typeof had === "number" && Number.isFinite(had) && Math.abs(had - want) > 12;
}

/**
 * Which of kessel's roles this copy plays. A copy opened as an overlay names
 * its role, except the launcher (mod.open: the hotkey, the palette). A copy
 * with no overlay sits in a layout block: herdr-scruffy's install gives each
 * add-on it lists one, 0 px wide. That copy does nothing at all; the watcher
 * already runs, and puts kessel's button on the strip.
 * @param {unknown} p props()
 * @returns {string}
 */
export function roleOf(p) {
  const o = /** @type {any} */ (p);
  if (typeof o?.role === "string") return o.role;
  return o?.overlay ? "launch" : "block";
}

/**
 * The handoffs as one string, to tell when a reread found something new: each
 * terminal with its handoff's time, in a fixed order.
 * @param {Map<string, Handoff>} records
 */
export function recordsKey(records) {
  return [...records.values()].map((h) => `${h.terminal}@${h.at}`).sort().join(",");
}

/** How long a dialog counts as open after its last beat (it beats every 2 s). */
export const DIALOG_STALE_MS = 6000;

/**
 * Whether the handoff dialog is open, for hiding the toast: it has an id and
 * beat lately, so one that died without closing never hides the toast for good.
 * @param {{ id: string | null, beat: number }} open @param {number} now
 */
export function dialogAlive(open, now) {
  return Boolean(open.id) && now - open.beat < DIALOG_STALE_MS;
}

/**
 * Whether a toast should close itself: its token isn't the one the watcher last
 * published. One from before tokens has none, and a dialog opening clears it.
 * @param {unknown} token @param {unknown} current
 */
export function toastStale(token, current) {
  return typeof token !== "string" || token !== current;
}
