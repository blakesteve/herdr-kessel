// What the toast and the overlay show (mods/kessel/view.js): sublines, a row's tag
// and state, a wait's state, the footer's hint, and which buttons appear.
import { test } from "node:test";
import assert from "node:assert/strict";
import { afterCopy, afterHold, progressOf } from "../mods/kessel/data.js";
import { compactWords, copyAllHint, headerButtons, pagerState, rowState, subline, waitNote, waitState } from "../mods/kessel/view.js";

const at = new Date(2026, 11, 10, 17, 52).getTime();
const h = (extra = {}) => ({
  v: 1, terminal: "t1", at, app: "demo-app", title: "Done.", summary: "Done.", architect: null,
  commands: ["cd ~/x", "git push", "gh pr create"], after: "", cwd: null, branch: "demo/branch", model: null, ...extra,
});

test("subline: app, branch when asked, and when it was done", () => {
  assert.equal(subline(h(), true, at + 60000), "demo-app · demo/branch · done 5:52 PM");
  assert.equal(subline(h(), false, at + 60000), "demo-app · done 5:52 PM");
  assert.equal(subline(h({ branch: null }), true, at), "demo-app · done 5:52 PM");
  assert.equal(subline(h(), false, at + 86400000), "demo-app · done Thu Dec 10, 5:52 PM");
});

test("subline: Run cards say where they came from", () => {
  assert.equal(subline(h({ source: "run", app: "Demo engineer" }), true, at), "Demo engineer · Run cards on the rail · opened 5:52 PM");
});

test("waitNote: says what the next command waits on, only while it sits after a wait the toast can't show", () => {
  const cmds = ["a", "b", "c", "d", "e", "f", "g"];
  const w = h({ commands: cmds, waits: [{ after: 5, text: "**CI green** on the PR, then merge it" }] });
  let p = progressOf({}, w);
  assert.equal(waitNote("line", w, p), "line");
  for (let i = 0; i <= 5; i++) p = afterCopy(p, i, cmds.length);
  assert.equal(waitNote("line", w, p), "line · waits on CI green on the PR");
  // The same wait among the toast's rows: the row says it, so the subline doesn't.
  const near = h({ waits: [{ after: 0, text: "CI green on the PR" }] });
  assert.equal(waitNote("line", near, afterCopy(progressOf({}, near), 0, 3)), "line");
});

test("compactWords: title, A or B, and the command count", () => {
  assert.equal(compactWords(h()), "Done. · 3 commands");
  assert.equal(compactWords(h({ architect: { kind: "sent", line: "x" }, commands: ["a"] })), "Done. · A · 1 command");
  assert.equal(compactWords(h({ architect: { kind: "message", text: "x" }, title: "**Bold** title" })), "Bold title · B · 3 commands");
});

test("rowState: the first not copied is lit, copied ones are ticked", () => {
  const p = afterCopy(progressOf({}, h()), 0, 3);
  assert.deepEqual(rowState(p, 3, 0), { isDone: true, isNext: false, tag: "copied", tone: "good" });
  assert.deepEqual(rowState(p, 3, 1), { isDone: false, isNext: true, tag: "copy", tone: "accent" });
  assert.deepEqual(rowState(p, 3, 2), { isDone: false, isNext: false, tag: "", tone: "accent" });
  assert.deepEqual(rowState(p, 3, 2, { flashed: true }), { isDone: false, isNext: false, tag: "copied", tone: "good" });
});

test("rowState: a Run card's last run shows over copied, with its exit code when it failed", () => {
  const p = progressOf({}, h());
  assert.deepEqual(rowState(p, 3, 0, { result: { kind: "clean" } }).tag, "ran ✓");
  assert.deepEqual(rowState(p, 3, 1, { result: { kind: "failed", exit: 3 } }), { isDone: false, isNext: false, tag: "exit 3", tone: "warm" });
  assert.deepEqual(rowState(p, 3, 2, { result: { kind: "running" } }), { isDone: false, isNext: false, tag: "running", tone: "soft" });
  assert.equal(rowState(p, 3, 1, { flashed: true, result: { kind: "failed", exit: 3 } }).tag, "copied", "a fresh copy flashes over it");
});

test("waitState: ahead, here (↵ stops), held (↵ goes on), then past", () => {
  const w = { after: 0, text: "CI" };
  const x = h({ waits: [w] });
  const p = progressOf({}, x);
  assert.deepEqual(waitState(w, p, 3), { state: "ahead", word: "Wait:", hint: null });
  const here = afterCopy(p, 0, 3);
  assert.deepEqual(waitState(w, here, 3), { state: "here", word: "Wait:", hint: "↵ stops here" });
  assert.deepEqual(waitState(w, afterHold(here, w), 3), { state: "held", word: "Waiting:", hint: "↵ goes on" });
  assert.equal(waitState(w, afterCopy(here, 1, 3), 3).state, "past");
});

test("copyAllHint: says Copy all never goes past a wait, when there is one", () => {
  assert.match(copyAllHint(true), /never past a wait/);
  assert.match(copyAllHint(false), /no newline/);
});

test("headerButtons: Earlier when there's more and not already paging; Dismiss for one still waiting", () => {
  assert.deepEqual(headerButtons({ paging: false, earlierCount: 2, live: true }), { earlier: true, dismiss: true });
  assert.deepEqual(headerButtons({ paging: false, earlierCount: 1, live: false }), { earlier: false, dismiss: false });
  assert.deepEqual(headerButtons({ paging: true, earlierCount: 9, live: false }), { earlier: false, dismiss: false });
});

test("pagerState: Earlier and Later stop at the ends", () => {
  assert.deepEqual(pagerState({ index: 0, count: 3 }), { earlier: true, later: false, text: "1 of 3" });
  assert.deepEqual(pagerState({ index: 2, count: 3 }), { earlier: false, later: true, text: "3 of 3" });
  assert.deepEqual(pagerState({ index: 0, count: 1 }), { earlier: false, later: false, text: "1 of 1" });
});
