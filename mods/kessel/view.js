// @ts-check
// What the toast and the overlay show, decided: the words, which row is
// lit, which tag a row wears, which buttons appear. ui.js draws these with
// gpui-kit; keeping them here, with no Herdr import, lets node test them.

import {
  OVERLAY, TOAST, TOAST_NOTE_MEASURE, clipToLines, clock, dayLabel, firstUndone, noteClipped, noteMarkdown, noteText, plain, shownTitle, toastNoteLines,
  textCount, toastItems, toastSlot, waitShort, waitingOn,
} from "./data.js";

/** @typedef {import("./data.js").Handoff} Handoff */
/** @typedef {import("./data.js").Progress} Progress */
/** @typedef {import("./data.js").Wait} Wait */
/** @typedef {{ kind: "clean" } | { kind: "failed", exit: number } | { kind: "running" } | null} RunResult */

/**
 * A card's subline: "demo-app · demo/branch · done 5:52 PM", or for Run
 * cards "Demo engineer · Run cards on the rail · opened 5:52 PM".
 * @param {Handoff} h @param {boolean} withBranch @param {number} now
 */
export function subline(h, withBranch, now) {
  if (h.source === "run") return `${h.app} · Run cards on the rail · opened ${clock(h.at)}`;
  const day = dayLabel(h.at, now);
  return [h.app, withBranch ? h.branch : null, `done ${day ? `${day}, ` : ""}${clock(h.at)}`].filter(Boolean).join(" · ");
}

/**
 * The toast's subline, with what the next command waits on, when it sits
 * after a wait the toast can't show: one past its first five commands. A
 * wait among its rows says so itself, so the subline doesn't repeat it.
 * @param {string} line @param {Handoff} h @param {Progress} pr */
export function waitNote(line, h, pr) {
  const w = waitingOn(h, pr);
  if (!w || toastItems(h).some((x) => x.kind === "wait" && x.wait.after === w.after)) return line;
  return `${line} · waits on ${waitShort(plain(w.text))}`;
}

/** An older handoff's one line, behind the front toast: "Title · A · 3 commands", "· 2 commands · 1 text". @param {Handoff} h */
export function compactWords(h) {
  const texts = textCount(h);
  const n = h.commands.length - texts;
  const kind = h.architect?.kind === "sent" ? "A" : h.architect?.kind === "message" ? "B" : null;
  const commands = n || !texts ? `${n} command${n === 1 ? "" : "s"}` : null;
  return [shownTitle(h), kind, commands, texts ? `${texts} text${texts === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");
}

/**
 * The overlay's label above the items, and its hint: "Run these" for
 * commands, "Copy these" when text blocks are among them, "Copy this text"
 * when they're all text.
 * @param {Handoff} h
 */
export function itemsLabel(h) {
  const texts = textCount(h);
  if (!texts) return { title: "Run these", hint: "copy one, paste, the next lights up" };
  if (texts === h.commands.length) return { title: texts === 1 ? "Copy this text" : "Copy these", hint: "copy, then paste where it goes, not in a shell" };
  return { title: "Copy these", hint: "copy one, paste, the next lights up · text goes where it says" };
}

/**
 * How command row `i` shows: done (✓), next (lit), and the tag at its end.
 * A Run card's last run wins over "copied": "ran ✓", "exit 3", "running".
 * `tone` names the tag's color: good, warm (failed), soft (running) or accent.
 * @param {Progress} pr @param {number} n @param {number} i
 * @param {{ flashed?: boolean, result?: RunResult }} [o]
 * @returns {{ isDone: boolean, isNext: boolean, tag: string, tone: "good" | "warm" | "soft" | "accent" }}
 */
export function rowState(pr, n, i, { flashed = false, result = null } = {}) {
  const isDone = pr.done.includes(i);
  const isNext = firstUndone(pr, n) === i;
  const ran = result?.kind === "clean" ? "ran ✓" : result?.kind === "failed" ? `exit ${result.exit}` : result?.kind === "running" ? "running" : null;
  const tag = flashed ? "copied" : ran ?? (isDone ? "copied" : isNext ? "copy" : "");
  const tone = result?.kind === "failed" ? "warm" : result?.kind === "running" ? "soft" : isDone || tag === "copied" ? "good" : "accent";
  return { isDone, isNext, tag, tone };
}

/**
 * How a wait row shows: "past" once copying has gone beyond it; "here" when
 * the next command is the one after it (↵ will stop); "held" once ↵ has
 * stopped there; else "ahead". A closing wait, after the last command, is
 * here once every command is copied, and never past.
 * @param {Wait} w @param {Progress} pr @param {number} n
 * @returns {{ state: "past" | "here" | "held" | "ahead", word: string | null, hint: string | null }}
 */
export function waitState(w, pr, n) {
  const at = firstUndone(pr, n);
  if (at > w.after + 1) return { state: "past", word: null, hint: null };
  const here = at === w.after + 1;
  const held = here && (pr.seen ?? []).includes(w.after);
  // A closing wait has nothing after it for ↵ to go on to.
  if (held) return { state: "held", word: "Waiting:", hint: w.after < n - 1 ? "↵ goes on" : null };
  if (here) return { state: "here", word: "Wait:", hint: "↵ stops here" };
  return { state: "ahead", word: "Wait:", hint: null };
}

/**
 * The footer's hint beside Copy all.
 * @param {boolean} hasWaits a wait (or text block) that Copy all stops at
 * @param {number} [texts] how many items are text blocks @param {number} [n] how many items in all
 */
export function copyAllHint(hasWaits, texts = 0, n = 0) {
  if (texts && texts === n) return "the text as written · paste it where it goes, not in a shell";
  if (texts) return "joined with &&, never past a wait or a text block";
  return hasWaits
    ? "joined with &&, never past a wait · nothing runs until you press Enter"
    : "joined with && · no newline, so nothing runs until you press Enter";
}

/**
 * The overlay header's extra buttons: Earlier (history), when not already
 * paging and there's more than this one; Dismiss, for a handoff still waiting.
 * @param {{ paging: boolean, earlierCount: number, live: boolean }} s
 */
export function headerButtons({ paging, earlierCount, live }) {
  return { earlier: !paging && earlierCount > 1, dismiss: live };
}

/**
 * The history pager: whether Earlier and Later can go, and "3 of 27".
 * @param {{ index: number, count: number }} pg
 */
export function pagerState(pg) {
  return { earlier: pg.index < pg.count - 1, later: pg.index > 0, text: `${pg.index + 1} of ${pg.count}` };
}

/**
 * The overlay's note under the header: the prose before the commands as
 * Markdown (its list items, bold and paragraphs). Closed, a long one shows
 * its first `maxLines` lines and offers Show all; open, it's whole
 * (scrolling past `maxLines`) and offers Show less. Null when the handoff
 * has no note.
 * @param {Handoff} h @param {boolean} open
 * @returns {{ markdown: string, clipped: boolean, maxLines: number, toggle: "Show all" | "Show less" | null } | null}
 */
export function noteView(h, open) {
  const markdown = noteMarkdown(h);
  if (!markdown) return null;
  if (!noteClipped(h)) return { markdown, clipped: false, maxLines: OVERLAY.summaryLines, toggle: null };
  if (open) return { markdown, clipped: false, maxLines: OVERLAY.summaryOpenLines, toggle: "Show less" };
  return { markdown, clipped: true, maxLines: OVERLAY.summaryLines, toggle: "Show all" };
}

/**
 * The toast's slot under the header: the architect line, A (sent) or B
 * (paste it to t1); else the start of the handoff's own note, two lines at
 * most, cut with "…"; else nothing, and the slot goes.
 * @param {Handoff} h
 * @returns {{ kind: "sent", line: string } | { kind: "message", text: string } | { kind: "note", text: string, lines: number } | null}
 */
export function toastNote(h) {
  const slot = toastSlot(h);
  if (slot === "architect") return /** @type {any} */ (h.architect);
  if (slot === "note") {
    return { kind: "note", text: clipToLines(noteText(h), TOAST_NOTE_MEASURE, TOAST.noteLines).text, lines: toastNoteLines(h) };
  }
  return null;
}
