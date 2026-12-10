// @ts-check
// kessel's updater, the part that touches the machine: git in the clone the
// mod runs from, the cached answer, the shared state the toast and the
// dialog read, and the install lock. The decisions are update.js's.
import { appHome, exec, readTextFile, setShared, shared, writeTextFile } from "herdr";
import { check, checkLocal, due, install } from "./update.js";

/** @typedef {import("./update.js").Check} Check */
/** @typedef {import("./update.js").Installed} Installed */
/** @typedef {{ at: number, result: Check }} Checked */

/** Shared state: the latest check, whether checks are off, the update the card was dismissed for. */
export const KEYS = {
  checked: "kessel.update", off: "kessel.updates", dismissed: "kessel.update.dismissed",
  /** An install under way (its target), and how the last one ended, for any dialog open or reopened. */
  installing: "kessel.update.installing", installed: "kessel.update.installed",
};

/** The mod's own link; git follows it to the clone. */
const clone = () => `${appHome()}/mods/kessel`;
const cachePath = () => `${appHome()}/data/kessel/update.json`;
const lockPath = () => `${appHome()}/data/kessel/update.lock`;

/** git in the clone: never prompts for a password, never takes an optional lock. @type {import("./update.js").Git} */
const git = async (args, timeout) => {
  const r = await exec("env", ["GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0", "git", "-C", clone(), ...args], { timeout });
  return { code: r.code, stdout: r.stdout };
};

/** Whether update checks are on (the default). */
export function checksOn() {
  return shared(KEYS.off) !== "off";
}

/** @param {boolean} on */
export function setChecks(on) {
  setShared(KEYS.off, on ? null : "off");
}

/** The latest check, from shared state. @returns {Checked | null} */
export function lastChecked() {
  const v = /** @type {any} */ (shared(KEYS.checked));
  return v && typeof v === "object" && Number.isFinite(v.at) && v.result?.kind ? v : null;
}

/** What identifies the waiting update, so dismissing its card lasts until a newer one. @param {Check | null} c */
export function updateKey(c) {
  if (!c) return "";
  return c.kind === "ready" ? c.target : c.kind === "refused" ? `${c.reason}:${c.branch}:${c.ahead}:${c.behind}` : "";
}

/** Whether the card was dismissed for this update. @param {Check | null} c */
export function cardDismissed(c) {
  return shared(KEYS.dismissed) === updateKey(c);
}

/** @param {Check | null} c */
export function dismissCard(c) {
  setShared(KEYS.dismissed, updateKey(c));
}

/** On a start: the cached answer into shared state, so the card shows without any network. */
export async function loadCache() {
  if (lastChecked()) return;
  try {
    const v = JSON.parse((await readTextFile(cachePath())) ?? "null");
    if (v && Number.isFinite(v.at) && v.result?.kind) setShared(KEYS.checked, v);
  } catch {
    // no cache yet
  }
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
  if (!checksOn() || !last || last.result.kind === "offline") return;
  const result = await checkLocal(git);
  if (JSON.stringify(result) !== JSON.stringify(last.result)) await share(result, last.at);
}

/** The install under way, or how the last one ended (within the hour), from shared state. */
export function installState() {
  const running = shared(KEYS.installing);
  const ended = /** @type {any} */ (shared(KEYS.installed));
  return {
    running: typeof running === "string" ? running : null,
    ended: ended && Number.isFinite(ended.at) && Date.now() - ended.at < 3600 * 1000 ? /** @type {Installed} */ (ended.result) : null,
  };
}

/** Clears how the last install ended, once a dialog has moved past it. */
export function forgetInstall() {
  setShared(KEYS.installed, null);
}

/**
 * Installs the shown update under a lock (a folder: making one is atomic),
 * then shares how it ended and the clone's new standing. Shared state, not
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
  if (locked.code !== 0) return { kind: "failed", reason: "another update is already running.", unchanged: true };
  setShared(KEYS.installing, ready.target);
  /** @type {Installed} */
  let result = { kind: "failed", reason: "git stopped before it finished.", unchanged: false };
  try {
    result = await install(git, ready);
  } catch {
    // keep the failure above
  } finally {
    setShared(KEYS.installed, { at: Date.now(), result });
    setShared(KEYS.installing, null);
    await exec("rmdir", [lockPath()]).catch(() => null);
    await refreshLocal().catch(() => null);
  }
  return result;
}
