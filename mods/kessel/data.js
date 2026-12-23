// @ts-check
// kessel's pure parts: what a copy puts on the clipboard, how Copy all joins
// the commands, which handoffs show, and how big the toast and overlay are.
// No herdr or gpui imports, so `node --test` runs it as it is.

import { toastBottom } from "./place.js";

/** The schema version the hook writes (hook/save-handoff.mjs VERSION). */
export const VERSION = 1;
/** The version of a record with a text block, which a mod from before them skips (hook/save-handoff.mjs VERSION_TEXT). */
export const VERSION_TEXT = 2;

/**
 * @typedef {{ kind: "sent", line: string } | { kind: "message", text: string }} Architect
 * @typedef {{
 *   v: number, terminal: string, at: number, app: string, title: string, summary: string, intro?: string,
 *   architect: Architect | null, commands: string[], kinds?: string[], waits?: Wait[], after: string, source?: "run", runCards?: any[],
 *   cwd: string | null, branch: string | null, model: string | null,
 *   apps?: AppRef[], banner?: boolean,
 * }} Handoff
 *   `commands` holds every item to copy; `kinds`, aligned with it, marks a text block ("text"), to paste
 *   somewhere else, never into a shell. Without it, or for any other value, an item is a command.
 * @typedef {{ name: string, folder: string | null }} AppRef an app the banner names, and its folder when one was found
 * @typedef {Record<string, number>} Dismissed terminal to the `at` of the handoff dismissed
 * @typedef {{ after: number, text: string }} Wait a stop after command `after`: before the next, or after the last
 * @typedef {{ at: number, next: number, done: number[], seen?: number[] }} Progress
 *   `seen`: the waits (by `after`) ↵ has stopped at, so the next ↵ goes past
 * @typedef {{ terminal: string, at: number, app: string, prev: number | null, until: number }} Undo
 *   the last dismissal, undoable until `until`: `prev` is what Dismissed held for the terminal before
 */

/** How long "Dismissed · Undo" stays in the toast's place. */
export const UNDO_MS = 6000;
/** How many handoffs' copy progress kessel keeps (history keeps 50). */
export const PROGRESS_KEEP = 60;
/** Run-card views keep progress apart, so many of them never push out a handoff's. */
export const RUN_PROGRESS_KEEP = 10;

/** A handoff's id: its agent and when it handed off. Unique, and the same in history.
 * @param {{ terminal: string, at: number }} h */
export function handoffId(h) {
  return `${h.terminal}@${h.at}`;
}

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
  return Boolean(x) && typeof x === "object" && (x.v === VERSION || x.v === VERSION_TEXT) && typeof x.terminal === "string"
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

/**
 * The handoffs to show, those with a banner first, each kind newest first:
 * every one not dismissed. When someone
 * sends the agent its next message, the hook removes its file, so the
 * agent's status never decides: a turn a background task or subagent starts
 * leaves the toast up.
 * @param {Handoff[]} records
 * @param {Dismissed} dismissed
 */
export function shown(records, dismissed) {
  // A reply without a banner (only a command to run) is the quieter kind:
  // it sits behind every handoff with one, so it never takes the front toast from one.
  return records
    .filter((h) => dismissed?.[h.terminal] !== h.at)
    .sort((a, b) => Number(a.banner === false) - Number(b.banner === false) || b.at - a.at);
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
  // By id since history; a handoff copied before that is under its terminal.
  const p = all?.[handoffId(h)] ?? all?.[h.terminal];
  return p && p.at === h.at ? p : { at: h.at, next: 0, done: [] };
}

/**
 * Every handoff's progress with `h`'s set to `p`, keyed by id, so an earlier
 * handoff keeps its own. Only the newest PROGRESS_KEEP are kept.
 * @param {Record<string, Progress> | null | undefined} all
 * @param {Handoff} h
 * @param {Progress} p
 * @returns {Record<string, Progress>}
 */
export function withProgress(all, h, p) {
  /** @type {Record<string, Progress>} */
  const byId = {};
  // Progress saved before history sits under its terminal: move it to its id.
  for (const [k, v] of Object.entries(all ?? {})) {
    if (v && typeof v.at === "number") byId[k.includes("@") ? k : handoffId({ terminal: k, at: v.at })] = v;
  }
  byId[handoffId(h)] = p;
  const newest = (/** @type {[string, Progress][]} */ list, /** @type {number} */ n) => list.sort((a, b) => b[1].at - a[1].at).slice(0, n);
  const all2 = Object.entries(byId);
  const isRun = (/** @type {string} */ k) => k.startsWith("run-");
  return Object.fromEntries([
    ...newest(all2.filter(([k]) => !isRun(k)), PROGRESS_KEEP),
    ...newest(all2.filter(([k]) => isRun(k)), RUN_PROGRESS_KEEP),
  ]);
}

/**
 * Dismissing `h`: the new Dismissed, and the Undo that puts it back.
 * @param {Dismissed | null | undefined} dismissed
 * @param {Handoff} h
 * @param {number} now
 * @returns {{ dismissed: Dismissed, undo: Undo }}
 */
export function dismissWith(dismissed, h, now) {
  const prev = dismissed?.[h.terminal];
  return {
    dismissed: { ...(dismissed ?? {}), [h.terminal]: h.at },
    undo: { terminal: h.terminal, at: h.at, app: h.app, prev: typeof prev === "number" ? prev : null, until: now + UNDO_MS },
  };
}

/**
 * Undoing a dismissal: Dismissed as it was before, or unchanged when the
 * undo has run out or a later dismissal of the same agent replaced it.
 * @param {Dismissed | null | undefined} dismissed
 * @param {Undo | null | undefined} undo
 * @param {number} now
 * @returns {Dismissed}
 */
export function undoWith(dismissed, undo, now) {
  const d = { ...(dismissed ?? {}) };
  if (!liveUndo(undo, now) || d[undo.terminal] !== undo.at) return d;
  if (undo.prev == null) delete d[undo.terminal];
  else d[undo.terminal] = undo.prev;
  return d;
}

/** Whether `undo` is still offered.
 * @param {Undo | null | undefined} undo @param {number} now
 * @returns {undo is Undo} */
export function liveUndo(undo, now) {
  return Boolean(undo) && typeof undo.until === "number" && undo.until > now && typeof undo.terminal === "string";
}

/**
 * Every handoff kessel knows, newest first, each once: history, and the live
 * files (a handoff saved before history existed is only there).
 * @param {Handoff[]} history
 * @param {Iterable<Handoff>} live
 */
export function allHandoffs(history, live) {
  const byId = new Map();
  for (const h of [...live, ...history]) if (!byId.has(handoffId(h))) byId.set(handoffId(h), h);
  return [...byId.values()].sort((a, b) => b.at - a.at);
}

/** "Tue Dec 9", for a handoff from before today; null for today's.
 * @param {number} at @param {number} now */
export function dayLabel(at, now) {
  const d = new Date(at), n = new Date(now);
  if (d.toDateString() === n.toDateString()) return null;
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${days[d.getDay()]} ${months[d.getMonth()]} ${d.getDate()}`;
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
  // A click copies whatever it's on; ↵ still stops at a wait it reaches.
  return { ...p, next: Math.min(i + 1, count), done };
}

/** Whether item `i` is a text block, copied whole and never into a shell. @param {Handoff} h @param {number} i */
export function isText(h, i) {
  return Array.isArray(h.kinds) && h.kinds[i] === "text";
}

/** How many of a handoff's items are text blocks. @param {Handoff} h */
export function textCount(h) {
  return h.commands.filter((_, i) => isText(h, i)).length;
}

/**
 * A handoff's waits, checked: each after a command, in order, once per gap.
 * The last may close the list, after the last command. A record from before
 * waits has none.
 * @param {Handoff} h
 * @returns {Wait[]}
 */
export function waitsOf(h) {
  const n = h.commands.length;
  const seen = new Set();
  return (Array.isArray(h.waits) ? h.waits : [])
    .filter((w) => w && Number.isInteger(w.after) && w.after >= 0 && w.after < n && typeof w.text === "string"
      && !seen.has(w.after) && seen.add(w.after))
    .sort((a, b) => a.after - b.after);
}

/** The wait just before command `i`, or null. @param {Handoff} h @param {number} i */
export function waitBefore(h, i) {
  return waitsOf(h).find((w) => w.after === i - 1) ?? null;
}

/**
 * The stretch of commands, between waits, that holds command `i`: the
 * first and last index. Past the end, the last stretch. A text block is a
 * stretch of its own, and the commands either side of it end there.
 * @param {Handoff} h @param {number} i
 */
export function stretchOf(h, i) {
  const n = h.commands.length;
  const at = Math.max(0, Math.min(i, n - 1));
  if (isText(h, at)) return { start: at, end: at };
  let start = 0;
  let end = n - 1;
  for (const w of waitsOf(h)) {
    if (w.after < at) start = w.after + 1;
    else { end = w.after; break; }
  }
  for (let j = at - 1; j >= start; j--) if (isText(h, j)) { start = j + 1; break; }
  for (let j = at + 1; j <= end; j++) if (isText(h, j)) { end = j - 1; break; }
  return { start, end };
}

/** The first command not copied yet: where Copy all and ↵ go next. `count` when all are.
 * @param {Progress} p @param {number} count */
export function firstUndone(p, count) {
  // The one after the last copy, when it's still to do; else the first gap.
  if (p.next < count && !p.done.includes(p.next)) return p.next;
  for (let i = 0; i < count; i++) if (!p.done.includes(i)) return i;
  return count;
}

/**
 * What Copy all does now: the commands not yet copied in the stretch the
 * next one is in, never past a wait or a text block, so nothing already run
 * runs again and no text reaches a shell. A text block next is copied on its
 * own. Its label says how far it goes. Once every item is copied it copies
 * nothing.
 * @param {Handoff} h @param {Progress} p
 * @returns {{ indices: number[], start: number, end: number, label: string }}
 */
export function copyAllPlan(h, p) {
  const n = h.commands.length;
  const at = firstUndone(p, n);
  if (at >= n) return { indices: [], start: n, end: n - 1, label: n === 1 && isText(h, 0) ? "Copied the text ✓" : `Copied all ${n} ✓` };
  const { start, end } = stretchOf(h, at);
  const indices = [];
  for (let i = at; i <= end; i++) if (!p.done.includes(i)) indices.push(i);
  const k = indices.length;
  let label;
  if (isText(h, at)) label = "Copy the text";
  else if (end < n - 1) label = isText(h, end + 1) ? `Copy ${k}, to the text` : `Copy ${k}, to the wait`;
  else if (start > 0) label = isText(h, start - 1) ? `Copy ${k}, after the text` : `Copy ${k}, after the wait`;
  else label = k === n ? `Copy all ${n}` : `Copy the ${k} left`;
  return { indices, start, end, label };
}

/**
 * Progress after Copy all copied `indices` (in order): they're done, the
 * next is the one after the last, and the wait before them is past.
 * @param {Progress} p @param {number[]} indices @param {number} count
 * @returns {Progress}
 */
export function afterCopyMany(p, indices, count) {
  if (!indices.length) return p;
  const done = [...new Set([...p.done, ...indices])].sort((a, b) => a - b);
  const seen = new Set(p.seen ?? []);
  if (indices[0] > 0) seen.add(indices[0] - 1);
  return { at: p.at, next: Math.min(indices[indices.length - 1] + 1, count), done, seen: [...seen].sort((a, b) => a - b) };
}

/**
 * What ↵ does now: copy the next command not yet copied, or, the first time
 * that one sits after a wait, stop there and show the wait. With every
 * command copied, the first ↵ shows a closing wait; it holds nothing back.
 * @param {Handoff} h @param {Progress} p
 * @returns {{ kind: "copy", i: number } | { kind: "hold", wait: Wait } | { kind: "done" }}
 */
export function nextStep(h, p) {
  const i = firstUndone(p, h.commands.length);
  const w = waitBefore(h, i);
  if (i >= h.commands.length) return w && !(p.seen ?? []).includes(w.after) ? { kind: "hold", wait: w } : { kind: "done" };
  if (w && !(p.seen ?? []).includes(w.after)) return { kind: "hold", wait: w };
  return { kind: "copy", i };
}

/** Progress once ↵ has stopped at `w`. @param {Progress} p @param {Wait} w @returns {Progress} */
export function afterHold(p, w) {
  return { ...p, seen: [...new Set([...(p.seen ?? []), w.after])].sort((a, b) => a - b) };
}

/** The wait the handoff's next command sits after, or once every command is
 * copied its closing wait, or null: what the toast says it waits on.
 * @param {Handoff} h @param {Progress} p */
export function waitingOn(h, p) {
  return waitBefore(h, firstUndone(p, h.commands.length));
}

/** Whether a wait breaks the commands in two, so Copy all stops at it; a closing wait doesn't.
 * A text block among other items breaks them too.
 * @param {Handoff} h */
export function hasBreaks(h) {
  return waitsOf(h).some((w) => w.after < h.commands.length - 1) || (h.commands.length > 1 && textCount(h) > 0);
}

/** A wait's text cut to its first clause, for a short line: "CI green on the PR".
 * @param {string} text */
export function waitShort(text) {
  const t = String(text ?? "").trim().replace(/[.]$/, "");
  const m = /^(.+?)(?:[,;:(]| then | and then | - )/.exec(t);
  return (m ? m[1] : t).trim();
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

/** "6:30 PM", local time. Built by hand: Herdr's runtime doesn't honor toLocaleTimeString's options. */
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
  /** The handoff's own words, when no architect line applies: up to two lines. */
  noteLine: 18,
  noteLines: 2,
  notePad: 10,
  row: 40,
  rowGap: 6,
  rows: 5,
  /** A wait between two of the shown commands: a slimmer row than a command's. */
  wait: 30,
  more: 18,
  buttons: 42,
  compact: 44,
  compactGap: 10,
  compacts: 3,
  undo: 44,
};

/**
 * The front toast's rows, in order: its first five commands, each wait in
 * its place after the command before it. A wait right after the fifth shows
 * too, before "+ N more", since the next command it holds is still to come.
 * @param {Handoff} h
 * @returns {({ kind: "command", i: number } | { kind: "wait", wait: Wait })[]}
 */
export function toastItems(h) {
  const shown = Math.min(h.commands.length, TOAST.rows);
  const waits = waitsOf(h);
  /** @type {({ kind: "command", i: number } | { kind: "wait", wait: Wait })[]} */
  const items = [];
  for (let i = 0; i < shown; i++) {
    items.push({ kind: "command", i });
    const w = waits.find((x) => x.after === i);
    if (w) items.push({ kind: "wait", wait: w });
  }
  return items;
}

/** The front toast's height for `h`.
 * @param {Handoff} h */
export function frontHeight(h) {
  const T = TOAST;
  const n = h.commands.length;
  const items = toastItems(h);
  const rows = items.filter((x) => x.kind === "command").length;
  const waits = items.length - rows;
  let body = T.header;
  const slot = toastSlotHeight(h);
  if (slot) body += T.gap + slot;
  if (rows) body += T.gap + rows * T.row + waits * T.wait + (items.length - 1) * T.rowGap + (n > T.rows ? T.rowGap + T.more : 0);
  body += T.gap + T.buttons;
  return body + 2 * T.pad + 2;
}

/** The whole toast window's height: the front card, up to three compact ones
 * behind it, the update card on top while an update waits, and "Dismissed ·
 * Undo" at the bottom for a few seconds after a dismissal.
 * @param {Handoff[]} list @param {boolean} [update] @param {boolean} [undo] */
export function toastHeight(list, update = false, undo = false) {
  const parts = [];
  if (update) parts.push(TOAST.compact);
  if (list.length) {
    for (let i = 0; i < Math.min(list.length - 1, TOAST.compacts); i++) parts.push(TOAST.compact);
    parts.push(frontHeight(list[0]));
  }
  if (undo) parts.push(TOAST.undo);
  return parts.reduce((a, b) => a + b, 0) + Math.max(0, parts.length - 1) * TOAST.compactGap;
}

/**
 * Where the toast window goes: its bottom right corner inside the Herdr window.
 * @param {{ width: number, height: number }} viewport window px
 * @param {number} height the toast's height at zoom 1
 * @param {number} zoom
 * @param {number} [notes] how many of Herdr's notifications show: the toast sits above their stack (place.js), never above the window's top
 */
export function toastFrame(viewport, height, zoom = 1, notes = 0) {
  const w = TOAST.width * zoom;
  const h = height * zoom;
  const bottom = toastBottom(TOAST.bottom * zoom, notes, zoom);
  return {
    width: w,
    height: h,
    at: { x: Math.max(0, viewport.width - w - TOAST.right * zoom), y: Math.max(0, viewport.height - h - bottom) },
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
  summaryLines: 5,
  /** Open, as it starts: the whole note, scrolling past this many lines. `summaryLines` is its height closed (Show less). */
  summaryOpenLines: 14,
  /** The Show all / Show less row under a note that's cut off. */
  noteToggle: 22,
  label: 16,
  labelGap: 10,
  sent: 40,
  messageLine: 21,
  messageMax: 220,
  bar: 3,
  row: 44,
  rowGap: 8,
  wait: 36,
  after: 18,
  footer: 44,
  others: 30,
};

/** The scenes behind the cards, drawn by scripts/make-scenes.mjs into mods/kessel/scenes/. */
export const SCENES = /** @type {const} */ (["nebula", "maw", "hyperspace", "asteroids"]);
/** Each scene is a square this many px; the cards center it and crop the rest. */
export const SCENE_PX = 960;

/** How solid the panel color is over the update dialog header's scene, above its text. */
export const VEIL_TOP = 0.2;

/**
 * The update dialog header's veil over its scene, as bands of the panel
 * color laid from the bottom edge up, so they follow the header as it grows:
 * the text's height (`text`) from solid at the edge to the glass at the
 * text's top, then a ramp (`ramp`) from the glass down to clear. Under the
 * whole header lies a thin veil, VEIL_TOP, which lifts when the run lands.
 * @param {number} text @param {number} ramp
 * @returns {{ bottom: number, h: number, alpha: number }[]}
 */
export function heroVeil(text, ramp) {
  const bands = 8;
  /** @type {{ bottom: number, h: number, alpha: number }[]} */
  const out = [];
  // Edge to edge, no overlap: two veils over one row would draw it darker.
  const span = (/** @type {number} */ from, /** @type {number} */ size, /** @type {number} */ i) => {
    const bottom = from + Math.round((i * size) / bands);
    return { bottom, h: from + Math.round(((i + 1) * size) / bands) - bottom };
  };
  for (let i = 0; i < bands; i++) out.push({ ...span(0, text, i), alpha: 1 - ((1 - GLASS) * i) / (bands - 1) });
  for (let i = 0; i < bands; i++) out.push({ ...span(text, ramp, i), alpha: (GLASS * (bands - 1 - i)) / bands });
  return out;
}
/**
 * How opaque the glass over a scene is. 0.76 keeps every text color at 4.5:1
 * or better over the brightest glyph-sized (12 px) patch of every scene:
 * see test/scenes.test.mjs and scripts/scene-peaks.swift.
 */
export const GLASS = 0.76;

/** The glass over the nebula behind the update dialog's body: a card's glass or more, so every line reads (scenes.test.mjs). */
export const BODY_GLASS = 0.86;

/** The scene for a handoff: one per handoff, the same in the toast, the overlay and history.
 * @param {{ terminal: string, at: number }} h */
export function sceneFor(h) {
  let x = 2166136261;
  for (const ch of handoffId(h)) x = Math.imul(x ^ ch.codePointAt(0), 16777619) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0; // FNV's low bits alone repeat: mix the high ones in
  return SCENES[((x ^ (x >>> 16)) >>> 0) % SCENES.length];
}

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

/** The title a header shows when the handoff's own doesn't fit on its line. */
export const TITLE_LABEL = "Handoff";
/** How wide a title may be, in the width of a Latin letter (a wide CJK one counts two): about what the toast's header holds. */
export const TITLE_FITS = 44;

/** `text`'s width in Latin letters: a wide character (CJK, full-width) counts two. @param {string} text */
export function textWidth(text) {
  let w = 0;
  for (const ch of String(text)) w += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u.test(ch) ? 2 : 1;
  return w;
}

/**
 * The title a header shows: the handoff's first sentence when it fits on
 * the header's one line, else TITLE_LABEL, never a sentence cut short. The
 * app and the session line beside it say what the handoff is; its words
 * show whole in the note. Run cards keep their own title.
 * @param {Handoff} h
 */
export function shownTitle(h) {
  if (h.source === "run") return h.title;
  const t = plain(h.title).trim();
  return t && textWidth(t) <= TITLE_FITS ? t : TITLE_LABEL;
}

/** The prose before the commands, as Markdown with its lines kept; a record from before `intro` gives its summary. @param {Handoff} h */
export function introOf(h) {
  return typeof h.intro === "string" && h.intro.trim() ? h.intro : String(h.summary ?? "");
}

/**
 * The note's Markdown less the sentence the header already shows: when the
 * title shown is the intro's first sentence, the note starts after it, so the
 * two never repeat. A list marker or heading mark before it goes with it.
 * @param {Handoff} h
 */
export function noteBody(h) {
  const md = introOf(h).trim();
  const title = shownTitle(h);
  if (!title || title === TITLE_LABEL) return md;
  const want = flat(title);
  const lead = /^(?:[-*+]\s+|\d+[.)]\s+|#{1,6}\s+)?/.exec(md)?.[0] ?? "";
  const last = Math.min(md.length, lead.length + 2 * title.length + 16);
  for (let i = lead.length + 1; i <= last; i++) {
    if (flat(md.slice(lead.length, i)) === want) return md.slice(i).trim();
  }
  return md;
}

/** Plain text with its runs of space and line breaks as one space. @param {string} text */
function flat(text) {
  return plain(text).replace(/\s+/g, " ").trim();
}

/** The handoff's own note in plain form, one line, list markers taken off; "" when it has none or it only repeats the title shown. @param {Handoff} h */
export function noteText(h) {
  if (!h.summary) return "";
  return plain(noteBody(h)).split("\n").map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").trim()).filter(Boolean).join(" ");
}

/** The note as Markdown, for the overlay: its list items, bold and paragraphs kept. "" when there's no note. @param {Handoff} h */
export function noteMarkdown(h) {
  return noteText(h) ? noteBody(h) : "";
}

/** How many lines the note takes in the overlay, each of its lines wrapped. @param {Handoff} h */
export function noteLines(h) {
  const md = noteMarkdown(h);
  if (!md) return 0;
  return wrappedLines(plain(md).replace(/^\s*[-*+]\s+/gm, "•  "), NOTE_MEASURE.width, NOTE_MEASURE.charPx);
}

/** The overlay note's width and a character's width in px, for measuring it. */
export const NOTE_MEASURE = { width: OVERLAY.width - 2 * OVERLAY.padX, charPx: 7.2 };
/** The toast note's: the card less its padding, border and the strip's own padding. */
export const TOAST_NOTE_MEASURE = { width: TOAST.width - 2 * TOAST.pad - 2 - 24 - 2, charPx: 6.7 };

/**
 * `text` cut to fit `lines` lines of `width` px, at a word where it can,
 * with "…" when anything was cut.
 * @param {string} text @param {{ width: number, charPx: number }} m @param {number} lines
 * @returns {{ text: string, clipped: boolean }}
 */
export function clipToLines(text, m, lines) {
  const s = String(text ?? "");
  if (wrappedLines(s, m.width, m.charPx) <= lines) return { text: s, clipped: false };
  const per = Math.max(1, Math.floor(m.width / m.charPx));
  /** `part` (the start of `whole`) ended between words: drop a cut-off word, unless that loses over half. @param {string} part @param {string} whole */
  const atWord = (part, whole) => {
    if (part.length >= whole.length || /\s/.test(whole[part.length])) return part.trimEnd();
    const cut = part.replace(/\s+\S*$/, "");
    return (cut.length > part.length / 2 ? cut : part).trimEnd();
  };
  // Lay the text out line by line, as wrappedLines counts it, and stop when the lines are used up.
  /** @type {string[]} */
  const kept = [];
  let left = lines;
  for (const para of s.split("\n")) {
    const need = Math.max(1, Math.ceil(para.length / per));
    if (need <= left) {
      kept.push(para);
      left -= need;
      continue;
    }
    // The paragraph that doesn't fit: as much as the lines left hold, with room for the "…".
    if (left > 0) kept.push(atWord(para.slice(0, left * per - 1), para));
    else {
      // The cut falls between paragraphs: the "…" goes on the last one kept, so it needs a free place on its last line.
      const last = kept.pop();
      kept.push(last.length % per === 0 ? atWord(last.slice(0, -1), last) : last);
    }
    break;
  }
  return { text: `${kept.join("\n")}…`, clipped: true };
}

/** Whether the overlay's note is longer than its closed lines, so it needs Show all. @param {Handoff} h */
export function noteClipped(h) {
  return noteLines(h) > OVERLAY.summaryLines;
}

/**
 * What fills the toast's slot under the header: the architect line (A or B),
 * else the handoff's own note, else nothing.
 * @param {Handoff} h @returns {"architect" | "note" | null}
 */
export function toastSlot(h) {
  if (h.architect?.kind === "sent" || h.architect?.kind === "message") return "architect";
  return noteText(h) ? "note" : null;
}

/** The toast note's lines: one or two. @param {Handoff} h */
export function toastNoteLines(h) {
  return Math.min(TOAST.noteLines, wrappedLines(noteText(h), TOAST_NOTE_MEASURE.width, TOAST_NOTE_MEASURE.charPx));
}

/** The slot's height in px, 0 when there's none. @param {Handoff} h */
export function toastSlotHeight(h) {
  const slot = toastSlot(h);
  if (slot === "architect") return TOAST.line;
  if (slot === "note") return 2 * TOAST.notePad + toastNoteLines(h) * TOAST.noteLine;
  return 0;
}

/** How many note lines show under the header as the overlay opens, the note whole up to its
 * scrolling cap (0 when the title says it all).
 * @param {Handoff} h */
export function summaryLines(h) {
  return Math.min(OVERLAY.summaryOpenLines, noteLines(h));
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
  if (noteClipped(h)) y += 10 + O.noteToggle; // the head's gap, then the toggle row
  // The body: its parts with a gap between, and the gap above it even when it's empty.
  const body = [];
  if (h.architect?.kind === "sent") body.push(O.sent);
  if (h.architect?.kind === "message") body.push(O.label + O.labelGap + messageHeight(h.architect.text));
  const n = h.commands.length;
  if (n) {
    body.push(O.label + O.labelGap + O.bar + O.labelGap + n * O.row + (n - 1) * O.rowGap
      + waitsOf(h).length * (O.wait + O.rowGap) + (h.after ? 10 + O.after : 0));
  }
  y += O.gap + body.reduce((a, b) => a + b, 0) + Math.max(0, body.length - 1) * O.gap;
  y += O.gap + O.footer + O.padBottom;
  return y + 2;
}

// What store.js reads from disk and shared state, decided here --------------

/** The names in the hook's folder that are live handoffs: `<terminal>.json`. @param {string[]} names */
export function liveFileNames(names) {
  return names.filter((n) => /^[A-Za-z0-9_-]+\.json$/.test(n));
}

/** How many kept handoffs history/ shows. */
export const HISTORY_SHOWN = 50;

/** The names in history/ to read: `<15-digit at>-<terminal>.json`, newest first, at most HISTORY_SHOWN. @param {string[]} names */
export function historyFileNames(names) {
  return names.filter((x) => /^\d{15}-[A-Za-z0-9_-]+\.json$/.test(x)).sort().reverse().slice(0, HISTORY_SHOWN);
}

/** A shared value that should be a record (dismissals, progress), or an empty one. @param {unknown} v */
export function asRecord(v) {
  return v && typeof v === "object" ? /** @type {Record<string, any>} */ (v) : {};
}

/** Whether the scenes show: on unless turned off. @param {unknown} v shared("kessel.scenes") */
export function scenesOnFrom(v) {
  return v !== false;
}

/** A handoff without its raw markdown: what travels in an overlay's props.
 * @param {Handoff} h @returns {Handoff} */
export function slim(h) {
  const { markdown: _m, ...rest } = /** @type {any} */ (h);
  return /** @type {Handoff} */ (rest);
}
