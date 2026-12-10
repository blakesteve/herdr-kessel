// @ts-check
// Reading the hook's files and kessel's shared state. Uses herdr, so the
// views import it; the pure rules it applies are in data.js.
import * as fs from "fs/promises";
import { home, readTextFile, setShared, shared } from "herdr";
import {
  afterCopy, afterCopyMany, afterHold, allHandoffs, dismissWith, liveUndo, progressOf, readHandoff, shown, undoWith, withProgress,
} from "./data.js";

/** @typedef {import("./data.js").Handoff} Handoff */
/** @typedef {import("./data.js").Progress} Progress */

/** Where the hook writes: ~/.config/herdr-kessel. */
export function folder() {
  return `${home()}/.config/herdr-kessel`;
}

/** Shared keys: every copy of kessel reads them, and Herdr keeps them across restarts. */
export const DISMISSED = "kessel.dismissed";
export const PROGRESS = "kessel.progress";
export const UNDO = "kessel.undo";
export const SCENES_ON = "kessel.scenes";

/** Whether the space scenes show behind the cards (on unless turned off). */
export function scenesOn() {
  return shared(SCENES_ON) !== false;
}

/** @param {boolean} on */
export function setScenes(on) {
  setShared(SCENES_ON, on);
}

/**
 * Every handoff file in the folder, by terminal. A missing folder (the hook
 * hasn't run yet) is an empty map.
 * @returns {Promise<Map<string, Handoff>>}
 */
export async function loadAll() {
  /** @type {Map<string, Handoff>} */
  const out = new Map();
  let names = [];
  try {
    names = await fs.readdir(folder());
  } catch {
    return out;
  }
  for (const n of names) {
    if (!/^[A-Za-z0-9_-]+\.json$/.test(n)) continue;
    const h = await loadOne(`${folder()}/${n}`);
    if (h) out.set(h.terminal, h);
  }
  return out;
}

/**
 * Every handoff kept in history/, newest first, and the live ones too (each
 * once). A missing folder is an empty list.
 * @param {Map<string, Handoff>} live
 * @returns {Promise<Handoff[]>}
 */
export async function loadHistory(live) {
  /** @type {Handoff[]} */
  const out = [];
  let names = [];
  try {
    names = await fs.readdir(`${folder()}/history`);
  } catch {
    return allHandoffs(out, live.values());
  }
  for (const n of names.filter((x) => /^\d{15}-[A-Za-z0-9_-]+\.json$/.test(x)).sort().reverse().slice(0, 50)) {
    const h = await loadOne(`${folder()}/history/${n}`);
    if (h) out.push(h);
  }
  return allHandoffs(out, live.values());
}

/** One handoff file, or null when it's gone or not a handoff.
 * @param {string} path */
export async function loadOne(path) {
  try {
    const text = await readTextFile(path);
    return text == null ? null : readHandoff(text);
  } catch {
    return null;
  }
}

/** @returns {Record<string, number>} */
export function dismissed() {
  const d = shared(DISMISSED);
  return d && typeof d === "object" ? /** @type {Record<string, number>} */ (d) : {};
}

/** Dismisses `h`: its toast goes, and it stays gone until the agent hands off
 * again. For a few seconds, "Dismissed · Undo" takes its place.
 * @param {Handoff} h */
export function dismiss(h) {
  const d = dismissWith(dismissed(), h, Date.now());
  setShared(DISMISSED, d.dismissed);
  setShared(UNDO, d.undo);
}

/** The dismissal "Undo" still offers, or null. @returns {import("./data.js").Undo | null} */
export function pendingUndo() {
  const u = /** @type {any} */ (shared(UNDO));
  return liveUndo(u, Date.now()) ? u : null;
}

/** Undoes the last dismissal, if it's still offered: the toast comes back. */
export function undoDismiss() {
  setShared(DISMISSED, undoWith(dismissed(), /** @type {any} */ (shared(UNDO)), Date.now()));
  setShared(UNDO, null);
}

/** @returns {Record<string, Progress>} */
function allProgress() {
  const p = shared(PROGRESS);
  return p && typeof p === "object" ? /** @type {Record<string, Progress>} */ (p) : {};
}

/** @param {Handoff} h */
export function progress(h) {
  return progressOf(allProgress(), h);
}

/** Records that command `i` of `h` was copied: it's done and the next one lights.
 * @param {Handoff} h
 * @param {number} i */
export function markCopied(h, i) {
  setShared(PROGRESS, withProgress(allProgress(), h, afterCopy(progress(h), i, h.commands.length)));
}

/** Records that Copy all copied commands `indices` of `h`.
 * @param {Handoff} h @param {number[]} indices */
export function markManyCopied(h, indices) {
  setShared(PROGRESS, withProgress(allProgress(), h, afterCopyMany(progress(h), indices, h.commands.length)));
}

/** Records that ↵ stopped at wait `w`, so the next ↵ goes past it.
 * @param {Handoff} h @param {import("./data.js").Wait} w */
export function markHeld(h, w) {
  setShared(PROGRESS, withProgress(allProgress(), h, afterHold(progress(h), w)));
}

/**
 * The handoffs to show now, newest first.
 * @param {Map<string, Handoff>} records
 */
export function visible(records) {
  return shown([...records.values()], dismissed());
}

/** A handoff without its raw markdown: what travels in an overlay's props.
 * @param {Handoff} h */
export function slim(h) {
  const { markdown: _m, ...rest } = /** @type {any} */ (h);
  return /** @type {Handoff} */ (rest);
}
