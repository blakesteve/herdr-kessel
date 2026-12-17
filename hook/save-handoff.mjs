#!/usr/bin/env node
// Claude Code hook for the kessel mod, on two events:
// - Stop: when an agent's last message is a handoff, save it to
//   ~/.config/herdr-kessel/<terminal>.json atomically. A message with neither
//   the HANDOFF banner nor a command to run writes nothing (parse.mjs), and
//   one without the banner writes only from a session that has handed off
//   with it before (hadBanner): an architect, never an engineer's handback. The
//   banner's apps decide the folder the logo and branch come from, not the
//   session's folder (appFolder).
//   Every handoff is also kept in ~/.config/herdr-kessel/history/, named
//   <at>-<terminal>.json: the newest HISTORY_MAX, none older than HISTORY_DAYS.
// - UserPromptSubmit: someone sent the agent its next message, so its
//   handoff is done with: remove the live file, and the toast goes. Its
//   copy in history stays. A prompt a tool typed for the agent, not a
//   person (scruffyherdr's "[herdr-kit] ▶ Run" report when a Run card's
//   command ends, or another agent's `hc send`, which arrives as
//   `<hc from="t2">…`), isn't a reply: the handoff stays, also when Claude
//   Code wraps a long one in a `<pasted_content …>` tag.
// A turn that starts any other way (a background task finishing, a subagent)
// leaves the handoff alone. Outside Herdr (no HC_TERMINAL_ID) it leaves at
// once. It never blocks Claude: every path exits 0.
import { execFileSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cdTarget, lastAssistantText, lastModel, parseHandoff } from "./parse.mjs";

const TAIL_BYTES = 512 * 1024;
const WEEK_MS = 7 * 24 * 3600 * 1000;
/** How many past handoffs history keeps, and for how long. */
export const HISTORY_MAX = 50;
export const HISTORY_DAYS = 30;
/** The schema of the file this writes; the mod skips any other. */
export const VERSION = 1;
/**
 * The schema of a record with a text block (`kinds`). A mod from before
 * text blocks knows only VERSION, so it skips these rather than join a
 * text block into a shell paste: a pull updates the hook at once, and the
 * mod's code only at the next Herdr restart.
 */
export const VERSION_TEXT = 2;

/** Prompts a tool types into the session, not replies from a person. */
const NOT_REPLIES = [
  "[herdr-kit] ▶", // "▶ Run" and "▶️ Run" alike
  "<hc from=", // another agent's hc send: an engineer's report to its architect
];

/** The opening tag Claude Code puts around a long pasted prompt, as `hc send` delivers one. */
const PASTED = /^\s*<pasted_content\b[^>]*>\s*/;

/** Whether a UserPromptSubmit's prompt is someone's reply to the agent.
 * @param {unknown} prompt */
export function isReply(prompt) {
  const text = typeof prompt === "string" ? prompt.replace(PASTED, "").trimStart() : "";
  return !NOT_REPLIES.some((p) => text.startsWith(p));
}

/**
 * The file name (without .json) for this session: its Herdr terminal, or null
 * when the hook should do nothing. A Claude Code background session runs in a
 * worker that kept the terminal id it started from, so it's skipped: its
 * message isn't that terminal's handoff.
 * @param {Record<string, string | undefined>} env
 */
export function terminalOf(env) {
  const t = env?.HC_TERMINAL_ID;
  if (!t || !/^[A-Za-z0-9_-]{1,64}$/.test(t)) return null;
  if (env.CLAUDE_CODE_SESSION_KIND === "bg" || env.CLAUDE_JOB_DIR) return null;
  return t;
}

function readTail(path) {
  const size = statSync(path).size;
  const start = Math.max(0, size - TAIL_BYTES);
  const buf = Buffer.alloc(size - start);
  const fd = openSync(path, "r");
  try {
    readSync(fd, buf, 0, buf.length, start);
  } finally {
    closeSync(fd);
  }
  return buf.toString("utf8");
}

/** The checked-out branch at `cwd`, from .git/HEAD (worktrees too); null when detached or not a repo. */
export function gitBranch(cwd) {
  if (typeof cwd !== "string" || !cwd) return null;
  for (let d = resolve(cwd); ; d = dirname(d)) {
    let git = join(d, ".git");
    try {
      if (statSync(git).isFile()) git = resolve(d, readFileSync(git, "utf8").replace(/^gitdir:\s*/, "").trim());
      const m = readFileSync(join(git, "HEAD"), "utf8").match(/^ref: refs\/heads\/(.+)$/m);
      return m ? m[1] : null;
    } catch {
      if (dirname(d) === d) return null;
    }
  }
}

/** The folder holding `.git` at or above `cwd`: the repo's top. Null when it's not in one. */
export function repoTop(cwd) {
  if (typeof cwd !== "string" || !cwd) return null;
  for (let d = resolve(cwd); ; d = dirname(d)) {
    try {
      statSync(join(d, ".git"));
      return d;
    } catch {
      if (dirname(d) === d) return null;
    }
  }
}

/** The repo's own .git folder, shared by all its worktrees, so two checkouts of one repo compare equal. */
export function gitCommon(cwd) {
  const top = repoTop(cwd);
  if (!top) return null;
  let git = join(top, ".git");
  try {
    if (statSync(git).isFile()) git = resolve(top, readFileSync(git, "utf8").replace(/^gitdir:\s*/, "").trim());
    try {
      return resolve(git, readFileSync(join(git, "commondir"), "utf8").trim());
    } catch {
      return git;
    }
  } catch {
    return null;
  }
}

/** A name as a key: lowercase letters and digits. "Game Verdict", "game-verdict" and "GameVerdict" agree. */
export function appKey(name) {
  return String(name ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * @typedef {{ name: string, folder: string }} Space a Herdr space on this machine
 */

/**
 * Herdr's spaces on this machine, from `herdr-app ls`, or [] when Herdr doesn't
 * answer. A space on another machine is left out: its folder isn't here.
 * @param {typeof execFileSync} [run]
 * @returns {Space[]}
 */
export function herdrSpaces(run = execFileSync) {
  try {
    const out = run("herdr-app", ["ls"], { timeout: 2000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const spaces = JSON.parse(String(out))?.spaces;
    return Array.isArray(spaces)
      ? spaces.filter((s) => !s?.machine && typeof s?.name === "string" && typeof s?.folder === "string" && s.folder.startsWith("/"))
        .map((s) => ({ name: s.name, folder: s.folder }))
      : [];
  } catch {
    return [];
  }
}

/**
 * The folder of an app a banner names, or null when none is found. In order:
 *   1. the session's folder, when its repo's folder has the app's name;
 *   2. the Herdr space named for the app (spaces here are named per app);
 *   3. a space whose folder has the app's name.
 * A space's folder gives way to the session's when the session sits in the
 * same repo (a subfolder, another worktree), so the branch is the one it's on.
 * Names match as appKey does: case, spaces and dashes aside.
 * @param {string} name @param {string | null} cwd @param {() => Space[]} spaces
 * @returns {string | null}
 */
export function appFolder(name, cwd, spaces) {
  const key = appKey(name);
  if (!key) return null;
  const top = repoTop(cwd);
  if (top && appKey(basename(top)) === key) return cwd;
  const all = spaces();
  const space = all.find((s) => appKey(s.name) === key) ?? all.find((s) => appKey(basename(s.folder)) === key);
  if (!space) return null;
  const common = cwd ? gitCommon(cwd) : null;
  return common && common === gitCommon(space.folder) ? cwd : space.folder;
}

/** `~/x` as a path from `home`; other paths as they are. @param {string} path @param {string} home */
function fromHome(path, home) {
  return path === "~" || path.startsWith("~/") ? join(home, path.slice(1)) : path;
}

/**
 * The apps a handoff is for, each with its folder, and the branch to show.
 * - A banner naming apps: each app's folder (appFolder); the branch is the
 *   one app's, and none for several or when its folder isn't found.
 * - A banner naming none: the session's folder and branch, as always.
 * - No banner (a reply with a command to run): the folder the first `cd`
 *   moves into, else the session's; the app is that folder's space name,
 *   else its repo's folder name.
 * @param {import("./parse.mjs").Handoff} handoff @param {string | null} cwd
 * @param {() => Space[]} spaces @param {string} home
 * @returns {{ app: string, apps: { name: string, folder: string | null }[], branch: string | null }}
 */
export function appsOf(handoff, cwd, spaces, home) {
  if (handoff.banner && handoff.apps.length) {
    const apps = handoff.apps.map((name) => ({ name, folder: appFolder(name, cwd, spaces) }));
    const branch = apps.length === 1 && apps[0].folder ? gitBranch(apps[0].folder) : null;
    return { app: handoff.app, apps, branch };
  }
  const target = handoff.banner ? null : handoff.commands.map(cdTarget).find(Boolean);
  const folder = target ? resolve(cwd ?? home, fromHome(target, home)) : cwd;
  const top = repoTop(folder);
  const space = handoff.banner || !folder ? null : spaces().find((s) => s.folder === folder || (top && s.folder === top));
  const name = space?.name ?? (top ? basename(top) : folder ? basename(folder) : "");
  const app = handoff.app || name || "agent";
  return { app, apps: handoff.banner ? [] : [{ name: app, folder }], branch: gitBranch(folder) };
}

/**
 * Whether this session has made a handoff with the banner before, by its
 * copies in history: the session that hands out reviewed commands (an
 * architect). A reply without the banner shows only from such a session, so
 * an engineer's handback, whose commands its architect reviews first, never
 * invites anyone to run them. Matched by session id; a record from before
 * the banner was recorded had one.
 * @param {string} dir kessel's folder @param {string | null} session
 */
export function hadBanner(dir, session) {
  if (!session) return false;
  const hist = join(dir, "history");
  let names = [];
  try { names = readdirSync(hist).filter((n) => /^\d{15}-[A-Za-z0-9_-]+\.json$/.test(n)); } catch { return false; }
  return names.some((n) => {
    try {
      const d = JSON.parse(readFileSync(join(hist, n), "utf8"));
      return d?.session_id === session && d?.banner !== false;
    } catch {
      return false;
    }
  });
}

/** Removes handoff files untouched for a week, other than `keep`. */
function cleanStale(dir, keep) {
  for (const f of readdirSync(dir)) {
    if (f === keep || !f.endsWith(".json")) continue;
    try {
      const p = join(dir, f);
      if (Date.now() - statSync(p).mtimeMs > WEEK_MS) unlinkSync(p);
    } catch {
      // gone already
    }
  }
}

/**
 * The record to write for this Stop, or null when it isn't a handoff.
 * @param {any} input the hook's stdin, parsed
 * @param {string} terminal
 * @param {number} now
 * @param {{ spaces?: () => Space[], home?: string, bannerBefore?: (session: string | null) => boolean }} [env]
 *   Herdr's spaces, the home folder, and whether this session made a banner handoff before (hadBanner)
 */
export function record(input, terminal, now, env = {}) {
  let tail = null;
  const transcript = () => {
    if (tail === null) {
      try {
        tail = typeof input?.transcript_path === "string" ? readTail(input.transcript_path) : "";
      } catch {
        tail = "";
      }
    }
    return tail;
  };
  const text = typeof input?.last_assistant_message === "string" && input.last_assistant_message
    ? input.last_assistant_message
    : lastAssistantText(transcript());
  const handoff = parseHandoff(text);
  if (!handoff) return null;
  const session = typeof input?.session_id === "string" ? input.session_id : null;
  // Without the banner, only a session that has handed off with it before.
  if (!handoff.banner && !(env.bannerBefore ?? (() => false))(session)) return null;
  const cwd = typeof input?.cwd === "string" ? input.cwd : null;
  /** @type {Space[] | null} */
  let listed = null;
  const spaces = () => (listed ??= (env.spaces ?? herdrSpaces)());
  const { app, apps, branch } = appsOf(handoff, cwd, spaces, env.home ?? homedir());
  return {
    v: handoff.kinds ? VERSION_TEXT : VERSION,
    terminal,
    at: now,
    ...handoff,
    app,
    apps,
    cwd,
    branch,
    model: lastModel(transcript()),
    session_id: typeof input?.session_id === "string" ? input.session_id : null,
    markdown: text,
  };
}

/** A handoff's file name in history: sorts by time, and says whose it is.
 * @param {{ at: number, terminal: string }} data */
export function historyName(data) {
  return `${String(data.at).padStart(15, "0")}-${data.terminal}.json`;
}

/**
 * The history files to delete: past the newest HISTORY_MAX, or older than
 * HISTORY_DAYS. Judged by name alone, so it needs no stat. Files that aren't
 * history (a temporary file mid-write) are left alone.
 * @param {string[]} names @param {number} now
 */
export function historyToPrune(names, now) {
  const oldest = now - HISTORY_DAYS * 24 * 3600 * 1000;
  const kept = names.filter((n) => /^\d{15}-[A-Za-z0-9_-]+\.json$/.test(n)).sort().reverse();
  return kept.filter((n, i) => i >= HISTORY_MAX || Number(n.slice(0, 15)) < oldest);
}

/** Saves `data` in history and prunes it. @param {string} dir kessel's folder @param {any} data */
export function keepInHistory(dir, data) {
  const hist = join(dir, "history");
  mkdirSync(hist, { recursive: true });
  writeAtomic(join(hist, historyName(data)), data);
  for (const n of historyToPrune(readdirSync(hist), data.at)) rmSync(join(hist, n), { force: true });
}

/** Writes `data` to `file` by a temporary file and a rename, so a reader never sees half of it. */
export function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 1) + "\n");
  renameSync(tmp, file);
}

function main() {
  // Outside Herdr, leave before reading stdin.
  const terminal = terminalOf(process.env);
  if (!terminal) return;
  const input = JSON.parse(readFileSync(0, "utf8"));
  const dir = join(homedir(), ".config", "herdr-kessel");
  const event = input?.hook_event_name;
  if (event === "UserPromptSubmit") {
    if (isReply(input?.prompt)) rmSync(join(dir, `${terminal}.json`), { force: true });
    return;
  }
  if (event && event !== "Stop") return;
  const data = record(input, terminal, Date.now(), { bannerBefore: (session) => hadBanner(dir, session) });
  if (!data) return;
  mkdirSync(dir, { recursive: true });
  writeAtomic(join(dir, `${terminal}.json`), data);
  try {
    keepInHistory(dir, data);
  } catch {
    // the toast still shows; history misses this one
  }
  try {
    cleanStale(dir, `${terminal}.json`);
  } catch {
    // nothing to clean
  }
}

// Run only as the hook, not when a test imports this file.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch {
    // a hook must never block Claude
  }
  process.exit(0);
}
