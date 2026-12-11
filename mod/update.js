// @ts-check
// kessel's updater, the part with no Herdr in it: when to check, what git's
// answers mean, the install with its recheck, and every word the card and
// the dialog say. main.js and updater.js run git and draw.
//
// "Newer" means commits on the clone's origin/main that its HEAD doesn't
// have. kessel is installed as a clone plus a link (the README), so the
// clone is the version: no tags or releases needed. The updater never moves
// a clone with local changes, on another branch, or with commits of its own,
// and it only ever fast-forwards.

export const CHECK_EVERY_MS = 6 * 3600 * 1000;
/** After a failed fetch (offline, GitHub down), look again sooner. */
export const RETRY_EVERY_MS = 3600 * 1000;
export const FETCH_TIMEOUT_MS = 20_000;
export const GIT_TIMEOUT_MS = 10_000;
export const INSTALL_TIMEOUT_MS = 60_000;
/** How many commit subjects the dialog lists; the rest show as "and N more". */
export const CHANGES_SHOWN = 8;
export const BRANCH = "main";

/**
 * @typedef {{ code: number, stdout: string }} GitResult
 * @typedef {(args: string[], timeout: number) => Promise<GitResult>} Git
 *   Runs git in the clone. Rejects when it can't run or is killed for time.
 * @typedef {{ text: string, pr: string | null }} Change
 * @typedef {(
 *   { kind: "none" } |
 *   { kind: "offline" } |
 *   { kind: "current" } |
 *   { kind: "refused", reason: "changes" | "branch" | "ahead", branch: string, ahead: number, behind: number } |
 *   { kind: "ready", from: string, target: string, behind: number, changes: Change[], restart: boolean }
 * ) & { root?: string }} Check
 */

/**
 * Whether to check now. `last` is the cached check (null for none), `on`
 * whether checks are on. A time still to come means the clock went back: due.
 * @param {number} now
 * @param {{ at: number, result: Check } | null} last
 * @param {boolean} on
 */
export function due(now, last, on) {
  if (!on) return false;
  if (!last || !Number.isFinite(last.at) || last.at > now) return true;
  const every = last.result?.kind === "offline" ? RETRY_EVERY_MS : CHECK_EVERY_MS;
  return now - last.at >= every;
}

/** A commit subject as a change, its trailing " (#12)" split off as the PR. @param {string} subject @returns {Change} */
export function change(subject) {
  const m = /^(.*\S)\s+\((#\d+)\)$/.exec(subject);
  return m ? { text: m[1], pr: m[2] } : { text: subject, pr: null };
}

/** Runs `git`, and gives null instead of a failure or a nonzero exit. @param {Git} git @param {string[]} args @param {number} [timeout] */
async function ask(git, args, timeout = GIT_TIMEOUT_MS) {
  try {
    const r = await git(args, timeout);
    return r && r.code === 0 ? r.stdout : null;
  } catch {
    return null;
  }
}

/**
 * The kessel clone git runs in, or null when there isn't one. git runs from
 * the mod's own link, so the folder it's in must be the repo's `mod/`, and
 * the repo must hold the hook: a mod copied by hand into a folder some other
 * repo tracks (dotfiles keeping ~/.config) is not a kessel clone.
 * @param {Git} git
 */
export async function kesselRoot(git) {
  const top = await ask(git, ["rev-parse", "--show-toplevel"]);
  const prefix = await ask(git, ["rev-parse", "--show-prefix"]);
  if (top == null || prefix?.trim() !== "mod/") return null;
  if ((await ask(git, ["cat-file", "-e", "HEAD:hook/save-handoff.mjs"])) == null) return null;
  return top.trim();
}

/**
 * Where the clone stands against origin/main: one fetch (given up after
 * FETCH_TIMEOUT_MS), then local reads. Changes nothing but origin/main's ref.
 * @param {Git} git
 * @returns {Promise<Check>}
 */
export async function check(git) {
  const root = await kesselRoot(git);
  if (root == null) return { kind: "none" }; // not a kessel clone: say nothing
  const fetched = await ask(git, ["fetch", "--quiet", "--no-tags", "origin", BRANCH], FETCH_TIMEOUT_MS);
  if (fetched == null) return { kind: "offline", root };
  return { ...(await standing(git)), root };
}

/**
 * The same answer without the network, against origin/main as last fetched:
 * after a hand `git pull`, a branch switch or an install, the card and the
 * dialog follow the clone at once.
 * @param {Git} git
 * @returns {Promise<Check>}
 */
export async function checkLocal(git) {
  const root = await kesselRoot(git);
  if (root == null) return { kind: "none" };
  return { ...(await standing(git)), root };
}

/**
 * The clone against origin/main as it was last fetched.
 * @param {Git} git
 * @returns {Promise<Check>}
 */
export async function standing(git) {
  const counts = await ask(git, ["rev-list", "--left-right", "--count", `HEAD...origin/${BRANCH}`]);
  const m = /^(\d+)\s+(\d+)/.exec(counts?.trim() ?? "");
  if (!m) return { kind: "offline" };
  const ahead = Number(m[1]);
  const behind = Number(m[2]);
  if (behind === 0) return { kind: "current" };
  const branch = (await ask(git, ["symbolic-ref", "--short", "-q", "HEAD"]))?.trim() ?? "";
  const status = await ask(git, ["status", "--porcelain", "--untracked-files=normal"]);
  if (status == null) return { kind: "offline" }; // git didn't answer: no verdict
  const refuse = status.trim() !== "" ? "changes" : branch !== BRANCH ? "branch" : ahead > 0 ? "ahead" : null;
  if (refuse) return { kind: "refused", reason: refuse, branch, ahead, behind };
  const from = (await ask(git, ["rev-parse", "HEAD"]))?.trim() ?? "";
  const target = (await ask(git, ["rev-parse", `origin/${BRANCH}`]))?.trim() ?? "";
  if (!/^[0-9a-f]{40}$/.test(from) || !/^[0-9a-f]{40}$/.test(target)) return { kind: "offline" };
  const log = (await ask(git, ["log", "--format=%s", `-n${CHANGES_SHOWN}`, `${from}..${target}`])) ?? "";
  const changes = log.split("\n").map((s) => s.trim()).filter(Boolean).map(change);
  const files = (await ask(git, ["diff", "--name-only", "--no-renames", from, target])) ?? "mod/";
  return { kind: "ready", from, target, behind, changes, restart: needsRestart(files) };
}

/**
 * @typedef {{ kind: "done", from: string, target: string, restart: boolean } |
 *   { kind: "moved", check: Check } |
 *   { kind: "failed", reason: string, unchanged: boolean }} Installed
 */

/**
 * Installs the update the dialog showed, `ready`: rechecks first, and goes
 * ahead only if the clone is still exactly where it was (same HEAD, main,
 * nothing changed) and `ready.target` is still origin/main's. Then one
 * fast-forward. The caller holds the lock.
 * @param {Git} git
 * @param {{ from: string, target: string }} ready
 * @returns {Promise<Installed>}
 */
export async function install(git, ready) {
  const now = await standing(git);
  if (now.kind !== "ready" || now.from !== ready.from || now.target !== ready.target) return { kind: "moved", check: now };
  const ff = await ask(git, ["merge", "--ff-only", "--quiet", ready.target], INSTALL_TIMEOUT_MS);
  const head = (await ask(git, ["rev-parse", "HEAD"]))?.trim();
  if (ff == null || head !== ready.target) {
    // Say the clone is untouched only when git says HEAD is where it was.
    return { kind: "failed", reason: "git couldn't fast-forward the clone.", unchanged: head === ready.from };
  }
  return { kind: "done", from: ready.from, target: ready.target, restart: now.restart };
}

/**
 * Whether Herdr must restart to run what changed. The hook is a fresh
 * process every turn, so it never needs one; the mod's open windows keep
 * the code they started with, and fonts load only at start.
 * @param {string} files `git diff --name-only`
 */
export function needsRestart(files) {
  return files.split("\n").some((f) => f.trim().startsWith("mod/"));
}

/** `path` with the home folder written `~`. @param {string} path @param {string} home */
export function tilde(path, home) {
  return home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

const plural = (/** @type {number} */ n, /** @type {string} */ one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * The toast card's words while an update waits, or null when none does
 * (a refusal still waits: the dialog says why it can't go).
 * @param {Check | null} c
 */
export function cardWords(c) {
  if (!c || (c.kind !== "ready" && c.kind !== "refused")) return null;
  return {
    title: "New shipment at the spaceport",
    line: `Update · ${plural(c.behind, "change")}`,
  };
}

/**
 * @typedef {{ id: "close" | "install" | "restart" | "check", label: string }} Button
 * @typedef {{ title: string, lines: string[], changes: Change[], more: number,
 *   busy: boolean, buttons: Button[] }} DialogWords
 */

/**
 * Everything the update dialog says. The last button is the main one.
 * @param {{ check: Check | null, installing?: boolean, installed?: Installed | null, home?: string }} s
 * @returns {DialogWords}
 */
export function dialogWords({ check: c, installing = false, installed = null, home = "" }) {
  const base = { changes: /** @type {Change[]} */ ([]), more: 0, busy: false };
  const where = c?.root ? tilde(c.root, home) : "your kessel clone";
  if (installing) {
    return { ...base, busy: true, title: "Making the run", lines: [`Fast-forwarding ${where} to the new shipment.`], buttons: [] };
  }
  if (installed?.kind === "done") {
    return {
      ...base, title: "Landed",
      lines: installed.restart
        ? ["kessel is up to date. The hook runs the new code from its next turn.", "Restart Herdr to load the new toast and overlay. Your agents keep running."]
        : ["kessel is up to date, and nothing needs a restart: the hook and the mod both run the new code now."],
      buttons: installed.restart ? [{ id: "close", label: "Later" }, { id: "restart", label: "Restart Herdr" }] : [{ id: "close", label: "Done" }],
    };
  }
  if (installed?.kind === "failed") {
    return {
      ...base, title: "The run didn't make it",
      lines: [
        `The update stopped: ${installed.reason}`,
        installed.unchanged ? `Nothing in ${where} changed.` : `Run git status in ${where} to see where it stands.`,
      ],
      buttons: [{ id: "close", label: "Close" }, { id: "check", label: "Check again" }],
    };
  }
  if (!c) return { ...base, busy: true, title: "Checking the spaceport", lines: ["Looking for a kessel update."], buttons: [{ id: "close", label: "Close" }] };
  switch (c.kind) {
    case "none":
      return {
        ...base, title: "No clone to update",
        lines: ["kessel isn't running from a git clone, so it can't update itself. Install it as the README says to get updates."],
        buttons: [{ id: "close", label: "Close" }],
      };
    case "offline":
      return {
        ...base, title: "No signal from the spaceport",
        lines: ["kessel couldn't check for an update: GitHub didn't answer, or git didn't. It will try again later."],
        buttons: [{ id: "close", label: "Close" }, { id: "check", label: "Try again" }],
      };
    case "current":
      return { ...base, title: "No new shipments", lines: ["kessel is up to date."], buttons: [{ id: "close", label: "Done" }] };
    case "refused": {
      const why = c.reason === "changes" ? `${where} has local changes. Commit or stash them, then check again.`
        : c.reason === "branch" ? `${where} is on ${c.branch || "a detached HEAD"}, not ${BRANCH}. Switch back to ${BRANCH} to take it.`
          : `${where} has ${plural(c.ahead, "commit")} that ${BRANCH} doesn't. Push or drop them, then check again.`;
      return {
        ...base, title: "Grounded",
        lines: [`A kessel update is waiting (${plural(c.behind, "change")}), but it won't touch your clone: ${why}`],
        buttons: [{ id: "close", label: "Close" }, { id: "check", label: "Check again" }],
      };
    }
    case "ready":
      return {
        ...base, title: "A faster run is ready",
        changes: c.changes, more: Math.max(0, c.behind - c.changes.length),
        lines: [
          `A kessel update is waiting: ${plural(c.behind, "change")} on ${BRANCH}.`,
          `Installing fast-forwards ${where} to ${c.target.slice(0, 7)}. It changes that clone and nothing else: if an update needs a setting changed, its notes say so.`,
          c.restart
            ? "The hook takes it at once. Restart Herdr afterward to load the new toast and overlay; your agents keep running."
            : "The hook and the mod both take it at once: no restart needed.",
        ],
        buttons: [{ id: "close", label: "Not now" }, { id: "install", label: "Install update" }],
      };
  }
  return { ...base, title: "No new shipments", lines: [], buttons: [{ id: "close", label: "Close" }] };
}

// What updater.js reads and writes, decided here -----------------------------

/** Shared state: the latest check, whether checks are off, the update the card was dismissed for. */
export const KEYS = {
  checked: "kessel.update", off: "kessel.updates", dismissed: "kessel.update.dismissed",
  /** An install under way (its target), and how the last one ended, for any dialog open or reopened. */
  installing: "kessel.update.installing", installed: "kessel.update.installed",
};

/** How long a finished install's result still shows in a dialog opened later. */
export const INSTALLED_SHOWN_MS = 3600 * 1000;

/** The result when another install holds the lock. @type {Installed} */
export const LOCKED = { kind: "failed", reason: "another update is already running.", unchanged: true };

/** The result when git stops before install() returns. @type {Installed} */
export const STOPPED = { kind: "failed", reason: "git stopped before it finished.", unchanged: false };

/** Whether update checks are on: on unless turned off. @param {unknown} v shared(KEYS.off) */
export function checksOnFrom(v) {
  return v !== "off";
}

/** The value that turns checks on or off. @param {boolean} on */
export function checksValue(on) {
  return on ? null : "off";
}

/**
 * A stored check (shared state or the cache file), when it's well formed, else null.
 * @param {unknown} v
 * @returns {{ at: number, result: Check } | null}
 */
export function validChecked(v) {
  const c = /** @type {any} */ (v);
  return c && typeof c === "object" && Number.isFinite(c.at) && c.result?.kind ? c : null;
}

/** The cache file's check, or null when it's missing, not JSON or not a check. @param {string | null} text */
export function parseCache(text) {
  try {
    return validChecked(JSON.parse(text ?? "null"));
  } catch {
    return null;
  }
}

/** What identifies the waiting update, so dismissing its card lasts until a newer one. @param {Check | null} c */
export function updateKey(c) {
  if (!c) return "";
  return c.kind === "ready" ? c.target : c.kind === "refused" ? `${c.reason}:${c.branch}:${c.ahead}:${c.behind}` : "";
}

/** Whether the card was dismissed for this update. @param {unknown} stored shared(KEYS.dismissed) @param {Check | null} c */
export function cardDismissedFrom(stored, c) {
  return stored === updateKey(c);
}

/**
 * The toast's update card for now: its words, or null while checks are off,
 * the card was put away for this update, or no update waits.
 * @param {Check | null} c @param {boolean} on @param {unknown} dismissedKey
 */
export function updateCardFor(c, on, dismissedKey) {
  return on && !cardDismissedFrom(dismissedKey, c) ? cardWords(c) : null;
}

/**
 * Whether the shared answer should be brought in line with the clone, without
 * the network: only with checks on, after a real check that reached GitHub.
 * @param {boolean} on @param {{ result: Check } | null} last
 */
export function wantsLocalRefresh(on, last) {
  return on && Boolean(last) && last.result.kind !== "offline";
}

/** Whether a fresh local answer differs from the shared one. @param {Check} now @param {Check} was */
export function changedCheck(now, was) {
  return JSON.stringify(now) !== JSON.stringify(was);
}

/**
 * The install under way (its target), and how the last one ended while it's
 * recent, from shared state.
 * @param {unknown} running shared(KEYS.installing) @param {unknown} ended shared(KEYS.installed) @param {number} now
 * @returns {{ running: string | null, ended: Installed | null }}
 */
export function installStateOf(running, ended, now) {
  const e = /** @type {any} */ (ended);
  return {
    running: typeof running === "string" ? running : null,
    ended: e && Number.isFinite(e.at) && now - e.at < INSTALLED_SHOWN_MS ? /** @type {Installed} */ (e.result) : null,
  };
}

// The update dialog's size, from what it says --------------------------------

/** The update dialog's measures, in px. */
export const UPDATE = { width: 520, pad: 24, title: 30, gap: 16, line: 20, lineGap: 6, label: 16, labelGap: 8, change: 24, buttons: 40 };

/** The update dialog's size in px for `w`: its width, and a height that fits what it says.
 * @param {DialogWords} w */
export function updateDialogSize(w) {
  const U = UPDATE;
  const textW = U.width - 2 * U.pad;
  const lines = w.lines.reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 7.7) / textW)), 0);
  const lineGaps = Math.max(0, w.lines.length - 1) * U.lineGap;
  const changes = w.changes.length ? U.label + U.labelGap + w.changes.length * U.change + (w.more ? U.change : 0) + U.gap : 0;
  return { width: U.width, height: U.pad + U.title + U.gap + lines * U.line + lineGaps + U.gap + changes + U.buttons + U.pad + 12 };
}

/** Whether a dialog button is the main one: the last, unless it only closes. @param {Button[]} buttons @param {number} i */
export function isMainButton(buttons, i) {
  return i === buttons.length - 1 && buttons[i].id !== "close";
}
