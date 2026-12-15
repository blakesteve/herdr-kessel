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
/** The mod's folder in the repo. `mod`, its folder before, is a link to it, so installs linked there still load and update. */
export const MOD_DIR = "mods/kessel/";
export const INSTALL_TIMEOUT_MS = 60_000;
/** How many commit subjects the dialog lists; the rest show as "and N more". */
export const CHANGES_SHOWN = 8;
export const BRANCH = "main";

/**
 * @typedef {{ code: number, stdout: string, stderr?: string }} GitResult
 * @typedef {(args: string[], timeout: number) => Promise<GitResult>} Git
 *   Runs git in the clone. Rejects when it can't run or is killed for time.
 * @typedef {{ text: string, pr: string | null }} Change
 * @typedef {(
 *   { kind: "none" } |
 *   { kind: "offline" } |
 *   { kind: "current" } |
 *   { kind: "refused", reason: "changes" | "branch" | "ahead", branch: string, ahead: number, behind: number } |
 *   { kind: "ready", from: string, target: string, behind: number, changes: Change[], restart: boolean, total?: number }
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

/** The least time between two checks of GitHub that the clone moving starts, in ms. */
export const MOVE_FETCH_MS = 60_000;

/**
 * What the watcher does when the clone's heads (updater.js heads(): HEAD,
 * origin/main, then the branch checked out) change from `before` to `now`:
 * - HEAD or the branch moved (a switch to main, even onto the same commit;
 *   a pull; a commit): a real check, a fetch,
 *   so a merge on GitHub shows at once rather than at the next six-hourly
 *   check; at most one each MOVE_FETCH_MS (`lastFetchAt`). Inside it,
 *   "wait": a local reread now, and the move kept (`pending`) so the fetch
 *   comes once the minute is up, even if nothing moves again;
 * - only origin/main moved (a fetch, kessel's own included): a local reread;
 * - nothing moved, or the first look, or git couldn't say: nothing.
 * @param {string | null} before @param {string | null} now @param {number | null} lastFetchAt @param {number} t
 * @param {boolean} [pending] a move kept from inside the last minute
 * @returns {"fetch" | "wait" | "local" | null}
 */
export function afterHeadsMove(before, now, lastFetchAt, t, pending = false) {
  if (before == null || now == null) return null;
  const [headWas, , branchWas] = before.split(" ");
  const [head, , branch] = now.split(" ");
  const moved = head !== headWas || branch !== branchWas;
  const originOnly = !moved && before !== now;
  const recent = lastFetchAt != null && lastFetchAt <= t && t - lastFetchAt < MOVE_FETCH_MS;
  if ((moved || pending) && !recent) return "fetch";
  if (moved) return "wait";
  return originOnly ? "local" : null;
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
 * the mod's own link, so the folder it's in must be the repo's `mods/kessel/`
 * (git names the real folder, so a link made to the repo's older `mod/`, now
 * a link to `mods/kessel/`, lands there too), and the repo must hold the
 * hook: a mod copied by hand into a folder some other repo tracks (dotfiles
 * keeping ~/.config) is not a kessel clone.
 * @param {Git} git
 */
export async function kesselRoot(git) {
  const top = await ask(git, ["rev-parse", "--show-toplevel"]);
  const prefix = await ask(git, ["rev-parse", "--show-prefix"]);
  if (top == null || prefix?.trim() !== MOD_DIR) return null;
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
  // origin/main's own history only (--first-parent): a merged PR is its merge, not its inner commits too.
  const log = (await ask(git, ["log", "--first-parent", `--format=${LOG_FORMAT}`, `${from}..${target}`])) ?? "";
  const { changes, total } = changesFromLog(log);
  const files = (await ask(git, ["diff", "--name-only", "--no-renames", from, target])) ?? MOD_DIR;
  return { kind: "ready", from, target, behind, changes, total, restart: needsRestart(files) };
}

/** git log's format for changesFromLog: hash, parents, subject, body, each record ended by RS (0x1e), fields by US (0x1f). */
export const LOG_FORMAT = "%H%x1f%P%x1f%s%x1f%b%x1e";

/**
 * What's new, from `git log --first-parent --format=LOG_FORMAT`: one line a
 * change, newest first, at most CHANGES_SHOWN, and how many there are.
 * - A squash commit: its subject, its trailing " (#12)" as the PR.
 * - A PR's merge commit: the PR's title, which GitHub writes as the first
 *   line of its body, with the number from "Merge pull request #12 from ...".
 * - Any other merge ("Merge branch ...", a merge with no title): left out.
 * @param {string} log
 * @returns {{ changes: Change[], total: number }}
 */
export function changesFromLog(log) {
  /** @type {Change[]} */
  const all = [];
  for (const record of log.split("\x1e")) {
    const [hash, parents, subject, body] = record.replace(/^\n+/, "").split("\x1f");
    if (!hash || subject == null) continue;
    const merge = (parents ?? "").trim().split(/\s+/).filter(Boolean).length > 1;
    const pr = /^Merge pull request (#\d+) from \S+/.exec(subject.trim());
    if (pr) {
      const title = (body ?? "").split("\n").map((l) => l.trim()).find(Boolean);
      if (title) all.push({ ...change(title), pr: pr[1] });
      continue;
    }
    if (merge || /^Merge (branch|remote-tracking branch|pull request) /.test(subject.trim())) continue;
    if (subject.trim()) all.push(change(subject.trim()));
  }
  return { changes: all.slice(0, CHANGES_SHOWN), total: all.length };
}

/** How many changes an update brings: its own count, or the commit count from a check an older kessel cached. @param {{ behind: number, total?: number }} c */
export function changeCount(c) {
  // A merge-only update has no change of its own to list: count its commits rather than say 0.
  return typeof c.total === "number" && c.total > 0 ? c.total : c.behind;
}

/**
 * The install's steps, in order: fetch main again, fast-forward the clone to
 * it, then reload (read the clone's new standing, which clears the card).
 * @typedef {"fetch" | "jump" | "reload"} Step
 */
export const STEPS = /** @type {const} */ (["fetch", "jump", "reload"]);

/**
 * @typedef {{ kind: "done", from: string, target: string, restart: boolean } |
 *   { kind: "moved", check: Check } |
 *   { kind: "failed", reason: string, unchanged: boolean, step?: Step, output?: string }} Installed
 */

/** How much of git's output a failure keeps. */
export const OUTPUT_MAX = 2000;

/** Runs `git` for its whole answer: a failure to run comes back as exit -1 with the error as its output. @param {Git} git @param {string[]} args @param {number} timeout */
async function attempt(git, args, timeout) {
  try {
    return await git(args, timeout);
  } catch (e) {
    return { code: -1, stdout: "", stderr: String(/** @type {any} */ (e)?.message ?? e) };
  }
}

/** What git said, for a failure: its errors first, trimmed, at most OUTPUT_MAX characters from the end. @param {GitResult} r */
export function outputOf(r) {
  const text = [r.stderr ?? "", r.stdout ?? ""].map((t) => t.trim()).filter(Boolean).join("\n");
  return text.length > OUTPUT_MAX ? `…${text.slice(-OUTPUT_MAX)}` : text;
}

/**
 * Installs the update the dialog showed, `ready`: fetches main again, and
 * goes ahead only if the clone is still exactly where it was (same HEAD,
 * main, nothing changed) and `ready.target` is still origin/main's. Then one
 * fast-forward. `onStep` hears each step as it starts. The caller holds the
 * lock.
 * @param {Git} git
 * @param {{ from: string, target: string }} ready
 * @param {(step: Step) => void} [onStep]
 * @returns {Promise<Installed>}
 */
export async function install(git, ready, onStep = () => {}) {
  onStep("fetch");
  const fetched = await attempt(git, ["fetch", "--quiet", "--no-tags", "origin", BRANCH], FETCH_TIMEOUT_MS);
  if (fetched.code !== 0) {
    return { kind: "failed", step: "fetch", reason: "kessel couldn't fetch main: GitHub didn't answer, or git didn't.", unchanged: true, output: outputOf(fetched) };
  }
  const now = await standing(git);
  if (now.kind !== "ready" || now.from !== ready.from || now.target !== ready.target) return { kind: "moved", check: now };
  onStep("jump");
  const ff = await attempt(git, ["merge", "--ff-only", "--quiet", ready.target], INSTALL_TIMEOUT_MS);
  const head = (await ask(git, ["rev-parse", "HEAD"]))?.trim();
  if (ff.code !== 0 || head !== ready.target) {
    // Say the clone is untouched only when git says HEAD is where it was.
    return { kind: "failed", step: "jump", reason: "git couldn't fast-forward the clone.", unchanged: head === ready.from, output: outputOf(ff) };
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
  return files.split("\n").some((f) => f.trim().startsWith(MOD_DIR) || f.trim() === "mod" || f.trim().startsWith("mod/"));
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
    line: `Update · ${c.kind === "ready" ? plural(changeCount(c), "change") : plural(c.behind, "commit")}`,
  };
}

/**
 * @typedef {{ id: "close" | "install" | "restart" | "check" | "again", label: string }} Button
 * @typedef {"done" | "now" | "todo" | "restart" | "stop"} Mark
 *   How a step stands, drawn as a glyph so color never stands alone: done ✓,
 *   now a spinner, todo an empty circle, restart ↻, stop !.
 * @typedef {{ id: Step, mark: Mark, label: string, note: string | null }} StepView
 * @typedef {{ kind: string, title: string, from: string | null, to: string | null, lead: string | null,
 *   lines: string[], changes: Change[], more: number, steps: StepView[], output: string,
 *   foot: string, buttons: Button[] }} DialogWords
 */

const short = (/** @type {string | null | undefined} */ sha) => (sha ? sha.slice(0, 7) : null);

/**
 * The install's three steps, as they stand: `step` is the one under way (or
 * the one that failed), `ended` how the install ended, if it has.
 * @param {{ step: Step | null, ended: "done" | "failed" | null, restart?: boolean, behind?: number | null, where: string, target?: string | null }} s
 * @returns {StepView[]}
 */
export function installSteps({ step, ended, restart = false, behind = null, where, target = null }) {
  const at = ended === "done" ? STEPS.length : STEPS.indexOf(step ?? "fetch");
  /** @param {number} i @returns {Mark} */
  const mark = (i) => (i < at ? "done" : i > at ? "todo" : ended === "failed" ? "stop" : "now");
  const to = short(target) ?? "the new shipment";
  const [fetch, jump, reload] = [0, 1, 2].map(mark);
  /** @type {StepView[]} */
  const steps = [
    {
      id: "fetch", mark: fetch,
      label: fetch === "done" ? "Fetched main" : fetch === "stop" ? "The fetch didn't make it" : "Fetching main",
      note: fetch === "now" ? "Asking GitHub for the latest shipment" : fetch === "done" && behind ? `${plural(behind, "change")} to take` : null,
    },
    {
      id: "jump", mark: jump,
      label: jump === "done" ? `Jumped to ${to}` : jump === "stop" ? "The jump didn't make it" : "Making the jump",
      note: jump === "now" ? `Fast-forwarding ${where}` : jump === "done" ? "A fast-forward: nothing of yours was touched" : null,
    },
    reload === "done" && restart
      ? { id: "reload", mark: "restart", label: "Restart Herdr when you like", note: "The new toast and overlay load then. Your agents keep running." }
      : {
        id: "reload", mark: reload,
        label: reload === "done" ? "Landed" : "Reloading kessel",
        note: reload === "now" ? "Reading the clone's new standing" : reload === "done" ? "The hook and the mod run the new code now" : null,
      },
  ];
  return steps;
}

/**
 * The landing's line: the run, the commit it's on, and with its time a nod
 * to the record (the Kessel Run, in under twelve parsecs).
 * @param {string} target @param {number | null} took ms
 */
export function landedLead(target, took) {
  const on = `You're on ${short(target)}.`;
  if (took == null || !Number.isFinite(took) || took < 0) return `Run made. ${on}`;
  return `Run made in ${(took / 1000).toFixed(1)} s, under twelve parsecs. ${on}`;
}

/**
 * Everything the update dialog says. The last button is the main one, the
 * one Enter takes. `installing` is the step under way, or null for none.
 * `took` is how long the run took, in ms, when this dialog watched it.
 * @param {{ check: Check | null, installing?: Step | null, installed?: Installed | null, home?: string, took?: number | null }} s
 * @returns {DialogWords}
 */
export function dialogWords({ check: c, installing = null, installed = null, home = "", took = null }) {
  const where = c?.root ? tilde(c.root, home) : "your kessel clone";
  const ready = c?.kind === "ready" ? c : null;
  const base = {
    from: /** @type {string | null} */ (null), to: /** @type {string | null} */ (null), lead: /** @type {string | null} */ (null), lines: /** @type {string[]} */ ([]), changes: /** @type {Change[]} */ ([]), more: 0,
    steps: /** @type {StepView[]} */ ([]), output: "", foot: where,
  };
  if (installing) {
    return {
      ...base, kind: "installing", title: "Making the run", from: short(ready?.from), to: short(ready?.target),
      steps: installSteps({ step: installing, ended: null, behind: ready ? changeCount(ready) : null, where, target: ready?.target }),
      foot: "It keeps going if you close this", buttons: [{ id: "close", label: "Hide" }],
    };
  }
  if (installed?.kind === "done") {
    return {
      ...base, kind: "done", title: "Landed", from: short(installed.from), to: short(installed.target),
      lead: landedLead(installed.target, took),
      steps: installSteps({ step: null, ended: "done", restart: installed.restart, behind: ready ? changeCount(ready) : null, where, target: installed.target }),
      buttons: installed.restart ? [{ id: "close", label: "Later" }, { id: "restart", label: "Restart Herdr" }] : [{ id: "close", label: "Done" }],
    };
  }
  if (installed?.kind === "failed") {
    return {
      ...base, kind: "failed", title: "The run didn't make it", from: short(ready?.from), to: short(ready?.target),
      lines: [
        `The update stopped: ${installed.reason}`,
        installed.unchanged ? `Nothing in ${where} changed.` : `Run git status in ${where} to see where it stands.`,
      ],
      steps: installed.step ? installSteps({ step: installed.step, ended: "failed", behind: ready ? changeCount(ready) : null, where, target: ready?.target }) : [],
      output: installed.output ?? "",
      buttons: [{ id: "close", label: "Close" }, { id: "again", label: "Try again" }],
    };
  }
  if (!c) return { ...base, kind: "checking", title: "Checking the spaceport", lines: ["Looking for a kessel update."], buttons: [{ id: "close", label: "Close" }] };
  switch (c.kind) {
    case "none":
      return {
        ...base, kind: "none", title: "No clone to update", foot: "",
        lines: ["kessel isn't running from a git clone, so it can't update itself. Install it as the README says to get updates."],
        buttons: [{ id: "close", label: "Close" }],
      };
    case "offline":
      return {
        ...base, kind: "offline", title: "No signal from the spaceport",
        lines: ["kessel couldn't check for an update: GitHub didn't answer, or git didn't. It will try again later."],
        buttons: [{ id: "close", label: "Close" }, { id: "check", label: "Try again" }],
      };
    case "current":
      return { ...base, kind: "current", title: "No new shipments", lines: ["kessel is up to date."], buttons: [{ id: "close", label: "Done" }] };
    case "refused": {
      const why = c.reason === "changes" ? `${where} has local changes. Commit or stash them, then check again.`
        : c.reason === "branch" ? `${where} is on ${c.branch || "a detached HEAD"}, not ${BRANCH}. Switch back to ${BRANCH} to take it.`
          : `${where} has ${plural(c.ahead, "commit")} that ${BRANCH} doesn't. Push or drop them, then check again.`;
      return {
        ...base, kind: "refused", title: "Grounded",
        lines: [`A kessel update is waiting (${plural(c.behind, "commit")} on ${BRANCH}), but it won't touch your clone: ${why}`],
        buttons: [{ id: "close", label: "Close" }, { id: "check", label: "Check again" }],
      };
    }
    case "ready":
      return {
        ...base, kind: "ready", title: "A faster run is ready", from: short(c.from), to: short(c.target),
        lead: `${plural(changeCount(c), "change")} on ${BRANCH}`,
        changes: c.changes, more: Math.max(0, changeCount(c) - c.changes.length),
        lines: [
          `Installing fast-forwards ${where} to ${short(c.target)} and changes nothing else. If an update needs a setting changed, its notes say so.`,
          c.restart
            ? "The hook takes it at once. Restart Herdr afterward to load the new toast and overlay; your agents keep running."
            : "The hook and the mod both take it at once: no restart needed.",
        ],
        buttons: [{ id: "close", label: "Not now" }, { id: "install", label: "Install update" }],
      };
  }
  return { ...base, kind: "current", title: "No new shipments", buttons: [{ id: "close", label: "Close" }] };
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

/** The result when git stops before install() returns, at `step` if known. @param {Step} [step] @returns {Installed} */
export function stoppedAt(step) {
  return { kind: "failed", reason: "git stopped before it finished.", unchanged: false, ...(step ? { step } : {}) };
}

/** The same, before any step is known. */
export const STOPPED = stoppedAt();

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

/** An install record older than this is from a run that died (the longest one takes about 1.5 minutes). */
export const INSTALL_STALE_MS = 5 * 60 * 1000;

/**
 * The install under way (its target and step), and how the last one ended
 * while it's recent, from shared state. A bare target is an older kessel's
 * record, at its first step.
 * @param {unknown} running shared(KEYS.installing) @param {unknown} ended shared(KEYS.installed) @param {number} now
 * @returns {{ running: { target: string, step: Step } | null, ended: Installed | null }}
 */
export function installStateOf(running, ended, now) {
  const e = /** @type {any} */ (ended);
  const r = /** @type {any} */ (running);
  const live = typeof r === "string" ? { target: r, step: /** @type {Step} */ ("fetch") }
    : r && typeof r.target === "string" && STEPS.includes(r.step) && Number.isFinite(r.at) && now - r.at < INSTALL_STALE_MS && r.at <= now + 60000
      ? { target: r.target, step: /** @type {Step} */ (r.step) } : null;
  return {
    running: live,
    ended: e && Number.isFinite(e.at) && now - e.at < INSTALLED_SHOWN_MS ? /** @type {Installed} */ (e.result) : null,
  };
}

/** The shared record of a step under way. @param {string} target @param {Step} step @param {number} now */
export function installingRecord(target, step, now) {
  return { target, step, at: now };
}

// The update dialog's size, from what it says --------------------------------

/** The update dialog's measures, in px. It keeps one size in every state, so it never jumps or reopens: its body scrolls. */
export const UPDATE = { width: 520, height: 600, heroText: 96, pad: 24, dot: 26, step: 58, buttons: 40, foot: 14 + 40 + 24 };

/** The least of the body a short window keeps above the buttons, before the header gives way to its title alone. */
const BODY_MIN = 64;

/**
 * The header's height for each state, in px: the dialog keeps its size, and
 * the header takes the room the body doesn't need. What's new needs the most
 * body; the install's three steps need little, so the scene grows while it
 * runs and stays grown once landed; a failure needs room for git's words.
 *
 * `room` is the height the dialog actually has. It is UPDATE.height, unless
 * the window is shorter: an older kessel can open this dialog at the size
 * its own words needed (kessel #8 reopened Landed at 248 px as the install
 * replaced its files). Then the header gives way first, down to its title,
 * so the buttons always show and the dialog can always be closed.
 * @param {string} kind DialogWords.kind @param {number} [room]
 */
export function heroHeight(kind, room = UPDATE.height) {
  const want = kind === "installing" || kind === "done" ? 300 : kind === "failed" ? 140 : 196;
  const free = Math.max(0, room - UPDATE.foot);
  return Math.max(0, Math.min(want, Math.max(free - BODY_MIN, Math.min(UPDATE.heroText, free))));
}

/** The update dialog's size in px. */
export function updateDialogSize() {
  return { width: UPDATE.width, height: UPDATE.height };
}

/** Enter is ignored this long after the buttons change: it was meant for the ones before. */
export const SETTLE_MS = 600;

/**
 * What Enter presses in the update dialog: the main (last) button, unless
 * the buttons changed under the key, or none is there.
 * @param {Button[]} buttons @param {number} changedAt when they last changed @param {number} now
 */
export function enterButton(buttons, changedAt, now) {
  if (!buttons.length || now - changedAt < SETTLE_MS) return null;
  return buttons[buttons.length - 1].id;
}

/** What identifies a set of buttons, to tell when they change. @param {Button[]} buttons */
export function buttonsKey(buttons) {
  return buttons.map((b) => b.id).join(",");
}

/** Whether a dialog button is the main one: the last, unless it only closes. @param {Button[]} buttons @param {number} i */
export function isMainButton(buttons, i) {
  return i === buttons.length - 1 && buttons[i].id !== "close";
}
