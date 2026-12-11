// @ts-check
// What the toast and the overlay show, decided: the words, which row is
// lit, which tag a row wears, which buttons appear. ui.js draws these with
// gpui-kit; keeping them here, with no Herdr import, lets node test them.

import { clock, dayLabel, firstUndone, plain, waitShort, waitingOn } from "./data.js";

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

/** The toast's subline, with what the next command waits on, when it sits after a wait.
 * @param {string} line @param {Handoff} h @param {Progress} pr */
export function waitNote(line, h, pr) {
  const w = waitingOn(h, pr);
  return w ? `${line} · waits on ${waitShort(plain(w.text))}` : line;
}

/** An older handoff's one line, behind the front toast: "Title · A · 3 commands". @param {Handoff} h */
export function compactWords(h) {
  const n = h.commands.length;
  const kind = h.architect?.kind === "sent" ? "A" : h.architect?.kind === "message" ? "B" : null;
  return [plain(h.title), kind, `${n} command${n === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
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
 * stopped there; else "ahead".
 * @param {Wait} w @param {Progress} pr @param {number} n
 * @returns {{ state: "past" | "here" | "held" | "ahead", word: string | null, hint: string | null }}
 */
export function waitState(w, pr, n) {
  const at = firstUndone(pr, n);
  if (at > w.after + 1) return { state: "past", word: null, hint: null };
  const here = at === w.after + 1;
  const held = here && (pr.seen ?? []).includes(w.after);
  if (held) return { state: "held", word: "Waiting:", hint: "↵ goes on" };
  if (here) return { state: "here", word: "Wait:", hint: "↵ stops here" };
  return { state: "ahead", word: "Wait:", hint: null };
}

/** The footer's hint beside Copy all. @param {boolean} hasWaits */
export function copyAllHint(hasWaits) {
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
