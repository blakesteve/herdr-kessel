// @ts-check
// kessel's pure parts: what a copy puts on the clipboard, how Copy all joins
// the commands, which handoffs show, and how big the toast and overlay are.
// No herdr or gpui imports, so `node --test` runs it as it is.

/** The schema version the hook writes (hook/save-handoff.mjs VERSION). */
export const VERSION = 1;

/**
 * @typedef {{ kind: "sent", line: string } | { kind: "message", text: string }} Architect
 * @typedef {{
 *   v: number, terminal: string, at: number, app: string, title: string, summary: string,
 *   architect: Architect | null, commands: string[], after: string,
 *   cwd: string | null, branch: string | null, model: string | null,
 * }} Handoff
 * @typedef {{ address: string, status: string, since: number | null }} AgentLike
 * @typedef {Record<string, number>} Dismissed terminal to the `at` of the handoff dismissed
 * @typedef {{ at: number, next: number, done: number[] }} Progress
 */

/**
 * What a Copy puts on the clipboard: the command exactly as the agent wrote
 * it, less any newline at its end, so a paste never runs it.
 * @param {string} command
 */
export function copyText(command) {
  return String(command).replace(/[\r\n]+$/, "");
}

/** A heredoc operator (`<<EOF`, `<<-'EOF'`, `<< "EOF"`), not a here-string (`<<<`). */
const HEREDOC = /(^|[^<])<<-?[ \t]*(['"]?)[A-Za-z_][A-Za-z0-9_]*\2/;

/**
 * Copy all: every command joined with " && ", with no newline at the end, so
 * the chain runs only when Enter is pressed and stops at the first failure.
 *
 * A heredoc's body has to start on the line after its `<<`, and its closing
 * word has to stand alone on its line, so " && " can't follow it. After a
 * command with a heredoc the "&&" goes at the end of the line holding the last
 * `<<`, and the next command starts on the line after the closing word. Bash
 * reads the body, then keeps reading for the right side of the "&&".
 * @param {string[]} commands
 */
export function chain(commands) {
  const cmds = commands.map(copyText).filter((c) => c.trim() !== "");
  let out = "";
  for (let i = 0; i < cmds.length; i++) {
    const c = cmds[i];
    const last = i === cmds.length - 1;
    if (last) {
      out += c;
      break;
    }
    const lines = c.split("\n");
    let at = -1;
    lines.forEach((l, k) => { if (HEREDOC.test(l)) at = k; });
    if (at < 0) {
      out += `${c} && `;
      continue;
    }
    const head = lines.slice(0, at + 1).join("\n");
    const rest = lines.slice(at + 1);
    out += `${head} &&${rest.length ? `\n${rest.join("\n")}` : ""}\n`;
  }
  return out;
}

/** Whether `x` is a handoff record this version can show.
 * @param {any} x
 * @returns {x is Handoff} */
export function isHandoff(x) {
  return Boolean(x) && typeof x === "object" && x.v === VERSION && typeof x.terminal === "string"
    && typeof x.at === "number" && typeof x.app === "string" && Array.isArray(x.commands)
    && x.commands.every((/** @type {unknown} */ c) => typeof c === "string");
}

/** A handoff file's text as a record, or null when it isn't one.
 * @param {string} text
 * @returns {Handoff | null} */
export function readHandoff(text) {
  try {
    const x = JSON.parse(text);
    return isHandoff(x) ? x : null;
  } catch {
    return null;
  }
}

/** How long after a handoff a status change still counts as that turn's own end. */
export const SAME_TURN_MS = 60_000;

/**
 * Whether the agent has moved on since `h`: it's working on a turn that
 * started after the handoff, or its status changed well after it. The turn
 * that wrote the handoff started before `at`, so its own "working" never
 * counts, whichever of the hook and the status lands first.
 * @param {Handoff} h
 * @param {AgentLike | undefined} agent
 */
export function movedOn(h, agent) {
  if (!agent || agent.since == null) return false;
  if (agent.status === "working" && agent.since > h.at) return true;
  return agent.since > h.at + SAME_TURN_MS;
}

/**
 * The handoffs to show, newest first: not dismissed, and the agent hasn't
 * started its next turn. A handoff from a terminal Herdr doesn't list as an
 * agent (closed since) still shows until it's dismissed.
 * @param {Handoff[]} records
 * @param {AgentLike[]} agents
 * @param {Dismissed} dismissed
 */
export function shown(records, agents, dismissed) {
  const by = new Map(agents.map((a) => [a.address, a]));
  return records
    .filter((h) => dismissed?.[h.terminal] !== h.at && !movedOn(h, by.get(h.terminal)))
    .sort((a, b) => b.at - a.at);
}

/** The visible set as one string, to tell when the toast must be redrawn at a new size.
 * @param {Handoff[]} list */
export function shownKey(list) {
  return list.map((h) => `${h.terminal}@${h.at}`).join(",");
}

/**
 * This handoff's progress, or a fresh one when the stored one is for an
 * older handoff from the same terminal.
 * @param {Record<string, Progress> | null | undefined} all
 * @param {Handoff} h
 * @returns {Progress}
 */
export function progressOf(all, h) {
  const p = all?.[h.terminal];
  return p && p.at === h.at ? p : { at: h.at, next: 0, done: [] };
}

/**
 * Progress after copying command `i`: it's done, and the next one lights.
 * @param {Progress} p
 * @param {number} i
 * @param {number} count
 * @returns {Progress}
 */
export function afterCopy(p, i, count) {
  const done = p.done.includes(i) ? p.done : [...p.done, i].sort((a, b) => a - b);
  return { at: p.at, next: Math.min(i + 1, count), done };
}

/** Progress after Copy all: every command done.
 * @param {Progress} p
 * @param {number} count
 * @returns {Progress} */
export function afterCopyAll(p, count) {
  return { at: p.at, next: count, done: Array.from({ length: count }, (_, i) => i) };
}

/** How many of the `count` commands are copied; an index past them never counts.
 * @param {Progress} p
 * @param {number} count */
export function doneCount(p, count) {
  return p.done.filter((i) => i < count).length;
}

/** "6:30 PM", local time. Built by hand: Herdr's runtime doesn't honour toLocaleTimeString's options. */
/** @param {number} at */
export function clock(at) {
  const d = new Date(at);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Markdown's inline marks taken out, for a line shown as plain text: `code`, **bold**.
 * @param {string} text */
export function plain(text) {
  return String(text ?? "").replace(/`+([^`]*)`+/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1");
}

/** The tile letter for an app: its first letter or digit, upper case.
 * @param {string} app */
export function initial(app) {
  const m = /[A-Za-z0-9]/.exec(app ?? "");
  return m ? m[0].toUpperCase() : "·";
}

/** A command's first line, and how many lines follow it.
 * @param {string} command */
export function firstLine(command) {
  const lines = copyText(command).split("\n");
  return { text: lines[0], more: lines.length - 1 };
}

// The toast's sizes, px at zoom 1. The view draws with these, and the
// watcher opens the window at exactly the height they add up to.
export const TOAST = {
  width: 460,
  right: 24,
  bottom: 40,
  pad: 16,
  gap: 14,
  header: 32,
  line: 40,
  row: 40,
  rowGap: 6,
  rows: 5,
  more: 18,
  buttons: 42,
  compact: 44,
  compactGap: 10,
  compacts: 3,
};

/** The front toast's height for `h`.
 * @param {Handoff} h */
export function frontHeight(h) {
  const T = TOAST;
  const n = h.commands.length;
  const rows = Math.min(n, T.rows);
  let body = T.header + T.gap + T.line;
  if (rows) body += T.gap + rows * T.row + (rows - 1) * T.rowGap + (n > T.rows ? T.rowGap + T.more : 0);
  body += T.gap + T.buttons;
  return body + 2 * T.pad + 2;
}

/** The whole toast window's height: the front card and up to three compact ones behind it.
 * @param {Handoff[]} list */
export function toastHeight(list) {
  if (!list.length) return 0;
  const behind = Math.min(list.length - 1, TOAST.compacts);
  return frontHeight(list[0]) + behind * (TOAST.compact + TOAST.compactGap);
}

/**
 * Where the toast window goes: its bottom right corner inside the Herdr window.
 * @param {{ width: number, height: number }} viewport window px
 * @param {number} height the toast's height at zoom 1
 * @param {number} zoom
 */
export function toastFrame(viewport, height, zoom = 1) {
  const w = TOAST.width * zoom;
  const h = height * zoom;
  return {
    width: w,
    height: h,
    at: { x: Math.max(0, viewport.width - w - TOAST.right * zoom), y: Math.max(0, viewport.height - h - TOAST.bottom * zoom) },
  };
}

// The overlay's sizes, px at zoom 1.
export const OVERLAY = {
  width: 720,
  padTop: 26,
  padBottom: 20,
  padX: 28,
  gap: 22,
  header: 38,
  summaryLine: 20,
  summaryLines: 3,
  label: 16,
  labelGap: 10,
  sent: 40,
  messageLine: 21,
  messageMax: 220,
  bar: 3,
  row: 44,
  rowGap: 8,
  after: 18,
  footer: 44,
  others: 30,
};

/** Rough wrapped line count for `text` in a box `width` px wide at ~`charPx` per character.
 * @param {string} text
 * @param {number} width
 * @param {number} charPx */
export function wrappedLines(text, width, charPx) {
  const per = Math.max(1, Math.floor(width / charPx));
  return String(text).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / per)), 0);
}

/** The B message box's height.
 * @param {string} text */
export function messageHeight(text) {
  const O = OVERLAY;
  return Math.min(O.messageMax, wrappedLines(text, 560, 7.1) * O.messageLine + 28);
}

/** How many summary lines show under the header (0 when the title says it all).
 * @param {Handoff} h */
export function summaryLines(h) {
  if (!h.summary || h.summary === h.title) return 0;
  return Math.min(OVERLAY.summaryLines, wrappedLines(h.summary, OVERLAY.width - 2 * OVERLAY.padX, 7.2));
}

/** The overlay's natural height for `h`; the dialog is opened at this, capped by the window.
 * @param {Handoff} h
 * @param {number} others how many other handoffs are waiting */
export function overlayHeight(h, others = 0) {
  const O = OVERLAY;
  let y = O.padTop + O.header;
  if (others) y += O.gap + O.others;
  const s = summaryLines(h);
  if (s) y += 10 + s * O.summaryLine;
  if (h.architect?.kind === "sent") y += O.gap + O.sent;
  if (h.architect?.kind === "message") y += O.gap + O.label + O.labelGap + messageHeight(h.architect.text);
  const n = h.commands.length;
  if (n) y += O.gap + O.label + O.labelGap + O.bar + O.labelGap + n * O.row + (n - 1) * O.rowGap;
  if (h.after) y += 10 + O.after;
  y += O.gap + O.footer + O.padBottom;
  return y + 2;
}
