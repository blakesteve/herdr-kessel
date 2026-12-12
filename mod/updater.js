// @ts-check
// kessel's updater, the part that touches the machine: git in the clone the
// mod runs from, the cached answer, the shared state the toast and the
// dialog read, and the install lock. Glue only: every decision is
// update.js's, and tested there.
import { appHome, exec, readTextFile, setShared, shared, writeTextFile } from "herdr";
import {
  KEYS, LOCKED, STOPPED, cardDismissedFrom, changedCheck, check, checkLocal, checksOnFrom, checksValue, due, install, installStateOf,
  installingRecord, parseCache, stoppedAt, updateKey, validChecked, wantsLocalRefresh,
} from "./update.js";

export { KEYS, updateKey };

/** @typedef {import("./update.js").Check} Check */
/** @typedef {import("./update.js").Installed} Installed */
/** @typedef {{ at: number, result: Check }} Checked */

/** The mod's own link; git follows it to the clone. */
const clone = () => `${appHome()}/mods/kessel`;
const cachePath = () => `${appHome()}/data/kessel/update.json`;
const lockPath = () => `${appHome()}/data/kessel/update.lock`;

/** git in the clone: never prompts for a password, never takes an optional lock. @type {import("./update.js").Git} */
const git = async (args, timeout) => {
  const r = await exec("env", ["GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0", "git", "-C", clone(), ...args], { timeout });
  return { code: r.code, stdout: r.stdout, stderr: r.stderr };
};

/**
 * The clone's HEAD, its fetched origin/main and the branch it's on, as one
 * string, or null when git can't say: a pull, a commit or a branch switch
 * by hand changes it (update.js afterHeadsMove). Local, quick.
 */
export async function heads() {
  const r = await git(["rev-parse", "HEAD", "refs/remotes/origin/main", "--symbolic-full-name", "HEAD"], 3000).catch(() => null);
  return r && r.code === 0 ? r.stdout.trim().split(/\s+/).join(" ") : null;
}

/** Whether update checks are on (the default). */
export function checksOn() {
  return checksOnFrom(shared(KEYS.off));
}

/** @param {boolean} on */
export function setChecks(on) {
  setShared(KEYS.off, checksValue(on));
}

/** The latest check, from shared state. @returns {Checked | null} */
export function lastChecked() {
  return validChecked(shared(KEYS.checked));
}

/** Whether the card was dismissed for this update. @param {Check | null} c */
export function cardDismissed(c) {
  return cardDismissedFrom(shared(KEYS.dismissed), c);
}

/** @param {Check | null} c */
export function dismissCard(c) {
  setShared(KEYS.dismissed, updateKey(c));
}

/** On a start: the cached answer into shared state, so the card shows without any network. */
export async function loadCache() {
  if (lastChecked()) return;
  const v = parseCache(await readTextFile(cachePath()).catch(() => null));
  if (v) setShared(KEYS.checked, v);
}

/** @param {Checked} checked */
async function saveCache(checked) {
  const path = cachePath();
  try {
    await writeTextFile(path, `${JSON.stringify(checked)}\n`, await readTextFile(path).catch(() => null));
  } catch {
    // another window wrote it first: its answer is as good
  }
}

/** @param {Check} result @param {number} at */
async function share(result, at) {
  const checked = { at, result };
  setShared(KEYS.checked, checked);
  await saveCache(checked);
  return checked;
}

/** Checks now, if due (or `force`), and shares the answer. @param {boolean} [force] @returns {Promise<Checked | null>} */
export async function checkIfDue(force = false) {
  if (!force && !due(Date.now(), lastChecked(), checksOn())) return null;
  return share(await check(git), Date.now());
}

/**
 * Brings the shared answer in line with the clone as it is now, without the
 * network, keeping the time of the last real check. A failed fetch stays as
 * it was: only a fetch can say it's back.
 */
export async function refreshLocal() {
  const last = lastChecked();
  if (!wantsLocalRefresh(checksOn(), last)) return;
  const result = await checkLocal(git);
  if (changedCheck(result, last.result)) await share(result, last.at);
}

/** The install under way (its target and step), or how the last one ended (within the hour), from shared state. */
export function installState() {
  return installStateOf(shared(KEYS.installing), shared(KEYS.installed), Date.now());
}

/** Clears how the last install ended, once a dialog has moved past it. */
export function forgetInstall() {
  setShared(KEYS.installed, null);
}

/**
 * Installs the shown update under a lock (a folder: making one is atomic),
 * sharing each step as it starts, then how it ended and the clone's new
 * standing. Shared state, not
 * the dialog, carries the result: the caller runs this in a task no view
 * owns, so closing the dialog doesn't stop it, and a dialog opened later
 * (or reloaded, when the update rewrote the mod's own files) still learns
 * how it went.
 * @param {{ from: string, target: string }} ready
 * @returns {Promise<Installed>}
 */
export async function installUpdate(ready) {
  // A lock older than ten minutes is left from a crash: clear it.
  await exec("find", [lockPath(), "-maxdepth", "0", "-mmin", "+10", "-exec", "rmdir", "{}", ";"]).catch(() => null);
  const locked = await exec("mkdir", [lockPath()]).catch(() => ({ code: 1 }));
  if (locked.code !== 0) return LOCKED;
  /** @type {import("./update.js").Step} */
  let step = "fetch";
  const record = (/** @type {import("./update.js").Step} */ s) => {
    step = s;
    setShared(KEYS.installing, installingRecord(ready.target, s, Date.now()));
  };
  record("fetch");
  /** @type {Installed} */
  let result = STOPPED;
  try {
    result = await install(git, ready, record);
  } catch {
    result = stoppedAt(step);
  } finally {
    // How it ended, the record and the lock go first: the fast-forward
    // rewrote the mod, and Herdr may reload it before the rest is done.
    if (result.kind === "done") record("reload");
    setShared(KEYS.installed, { at: Date.now(), result });
    setShared(KEYS.installing, null);
    await exec("rmdir", [lockPath()]).catch(() => null);
  }
  // The reload: the clone's new standing, which clears the card and the strip button.
  await refreshLocal().catch(() => null);
  return result;
}
