#!/usr/bin/env node
// Claude Code hook for the kessel mod, on two events:
// - Stop: when an agent's last message is a handoff, save it to
//   ~/.config/herdr-kessel/<terminal>.json atomically. A message without the
//   HANDOFF banner writes nothing.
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
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lastAssistantText, lastModel, parseHandoff } from "./parse.mjs";

const TAIL_BYTES = 512 * 1024;
const WEEK_MS = 7 * 24 * 3600 * 1000;
/** How many past handoffs history keeps, and for how long. */
export const HISTORY_MAX = 50;
export const HISTORY_DAYS = 30;
/** The schema of the file this writes; the mod skips any other. */
export const VERSION = 1;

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
 */
export function record(input, terminal, now) {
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
  const cwd = typeof input?.cwd === "string" ? input.cwd : null;
  return {
    v: VERSION,
    terminal,
    at: now,
    ...handoff,
    cwd,
    branch: gitBranch(cwd),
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
  const data = record(input, terminal, Date.now());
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
