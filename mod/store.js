// @ts-check
// Reading the hook's files and kessel's shared state. Uses herdr, so the
// views import it; the pure rules it applies are in data.js.
import * as fs from "fs/promises";
import { agents, home, readTextFile, setShared, shared } from "herdr";
import { afterCopy, afterCopyAll, progressOf, readHandoff, shown } from "./data.js";

/** @typedef {import("./data.js").Handoff} Handoff */
/** @typedef {import("./data.js").Progress} Progress */

/** Where the hook writes: ~/.config/herdr-kessel. */
export function folder() {
  return `${home()}/.config/herdr-kessel`;
}

/** Shared keys: every copy of kessel reads them, and Herdr keeps them across restarts. */
export const DISMISSED = "kessel.dismissed";
export const PROGRESS = "kessel.progress";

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

/** Dismisses `h`: its toast goes, and it stays gone until the agent hands off again.
 * @param {Handoff} h */
export function dismiss(h) {
  setShared(DISMISSED, { ...dismissed(), [h.terminal]: h.at });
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
  setShared(PROGRESS, { ...allProgress(), [h.terminal]: afterCopy(progress(h), i, h.commands.length) });
}

/** Records that every command of `h` was copied.
 * @param {Handoff} h */
export function markAllCopied(h) {
  setShared(PROGRESS, { ...allProgress(), [h.terminal]: afterCopyAll(progress(h), h.commands.length) });
}

/**
 * The handoffs to show now, newest first.
 * @param {Map<string, Handoff>} records
 */
export function visible(records) {
  const list = agents().map((a) => ({ address: a.address, status: a.status, since: a.since }));
  return shown([...records.values()], list, dismissed());
}

/** A handoff without its raw markdown: what travels in an overlay's props.
 * @param {Handoff} h */
export function slim(h) {
  const { markdown: _m, ...rest } = /** @type {any} */ (h);
  return /** @type {Handoff} */ (rest);
}
