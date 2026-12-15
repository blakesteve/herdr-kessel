// History: every handoff kept, capped, and kept through the prompt clear;
// the undo after a dismissal; copy progress per handoff.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { HISTORY_DAYS, HISTORY_MAX, historyName, historyToPrune } from "../hook/save-handoff.mjs";
import {
  PROGRESS_KEEP, SCENES, TOAST, UNDO_MS, afterCopy, allHandoffs, dayLabel, dismissWith, handoffId, liveUndo,
  progressOf, sceneFor, shown, toastHeight, undoWith, withProgress,
} from "../mods/kessel/data.js";

const HOOK = fileURLToPath(new URL("../hook/save-handoff.mjs", import.meta.url));
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const DAY = 24 * 3600 * 1000;

const h = (terminal, at, extra = {}) => ({
  v: 1, terminal, at, app: "demo-app", title: "Done.", summary: "Done.", architect: null,
  commands: ["cd ~/x", "git push"], after: "", cwd: null, branch: null, model: null, ...extra,
});

/** One HOME for a run of hook events, in order. */
function session() {
  const home = mkdtempSync(join(tmpdir(), "kessel-"));
  const dir = join(home, ".config", "herdr-kessel");
  return {
    send(input, terminal = "t4") {
      const r = spawnSync(process.execPath, [HOOK], {
        input: JSON.stringify(input), env: { PATH: process.env.PATH, HOME: home, HC_TERMINAL_ID: terminal }, encoding: "utf8",
      });
      assert.equal(r.status, 0);
    },
    live: () => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : []),
    history: () => (existsSync(join(dir, "history")) ? readdirSync(join(dir, "history")).sort() : []),
    done: () => rmSync(home, { recursive: true, force: true }),
  };
}
const stop = (text) => ({ hook_event_name: "Stop", session_id: "s1", cwd: "/nowhere", last_assistant_message: text });

test("every handoff is kept in history, not overwritten, across agents", () => {
  const s = session();
  try {
    s.send(stop(fixture("b-message.md")), "t4");
    s.send(stop(fixture("b-message.md")), "t4");
    s.send(stop(fixture("b-message.md")), "t7");
    assert.deepEqual(s.live(), ["t4.json", "t7.json"]);
    const hist = s.history();
    assert.equal(hist.length, 3);
    assert.equal(hist.filter((n) => n.endsWith("-t4.json")).length, 2);
  } finally {
    s.done();
  }
});

test("the next prompt clears the toast's file, and history keeps the handoff", () => {
  const s = session();
  try {
    s.send(stop(fixture("b-message.md")));
    s.send({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "thanks" });
    assert.deepEqual(s.live(), []);
    assert.equal(s.history().length, 1);
  } finally {
    s.done();
  }
});

test("a scruffyherdr Run report typed into the session isn't a reply: the handoff stays", () => {
  const s = session();
  try {
    s.send(stop(fixture("b-message.md")));
    s.send({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "[herdr-kit] ▶ Run 2/3 finished: exit 0 (git push)" });
    assert.deepEqual(s.live(), ["t4.json"]);
    s.send({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "[herdr-kit] ▶\uFE0F Run finished: exit 0" });
    assert.deepEqual(s.live(), ["t4.json"]);
    // A person's reply still clears it, even one that mentions the kit.
    s.send({ hook_event_name: "UserPromptSubmit", session_id: "s1", prompt: "thanks, the [herdr-kit] ▶ Run went fine" });
    assert.deepEqual(s.live(), []);
  } finally {
    s.done();
  }
});

test("a message that isn't a handoff adds nothing to history", () => {
  const s = session();
  try {
    s.send(stop("Just chatting, no banner."));
    assert.deepEqual(s.history(), []);
  } finally {
    s.done();
  }
});

test("history names sort by time", () => {
  const names = [historyName({ at: 9_000, terminal: "t1" }), historyName({ at: 10_000, terminal: "t1" })];
  assert.deepEqual([...names].sort(), names);
});

test("history cap: the newest 50, none older than 30 days, and stray files left alone", () => {
  const now = 100 * DAY;
  const names = Array.from({ length: 60 }, (_, i) => historyName({ at: now - i * 1000, terminal: "t1" }));
  const gone = historyToPrune([...names, "x.json.123.tmp", "notes.txt"], now);
  assert.equal(gone.length, 60 - HISTORY_MAX);
  assert.ok(gone.every((n) => names.indexOf(n) >= HISTORY_MAX));
  const old = historyName({ at: now - (HISTORY_DAYS + 1) * DAY, terminal: "t2" });
  assert.deepEqual(historyToPrune([old, names[0]], now), [old]);
});

test("allHandoffs: history and live files together, each once, newest first", () => {
  const list = allHandoffs([h("t1", 300), h("t2", 100)], [h("t1", 300), h("t3", 200)]);
  assert.deepEqual(list.map(handoffId), ["t1@300", "t3@200", "t2@100"]);
});

test("undo: dismissing and undoing puts the toast back", () => {
  const d0 = { t9: 50 };
  const { dismissed, undo } = dismissWith(d0, h("t1", 300), 1000);
  assert.deepEqual(shown([h("t1", 300)], dismissed), []);
  assert.equal(undo.until, 1000 + UNDO_MS);
  const back = undoWith(dismissed, undo, 2000);
  assert.deepEqual(back, d0);
  assert.equal(shown([h("t1", 300)], back).length, 1);
});

test("undo: puts back the agent's earlier dismissal, not nothing", () => {
  const { dismissed, undo } = dismissWith({ t1: 100 }, h("t1", 300), 0);
  assert.deepEqual(undoWith(dismissed, undo, 1), { t1: 100 });
});

test("undo: does nothing once it has run out, or after a later dismissal of the same agent", () => {
  const { dismissed, undo } = dismissWith({}, h("t1", 300), 0);
  assert.equal(liveUndo(undo, UNDO_MS + 1), false);
  assert.deepEqual(undoWith(dismissed, undo, UNDO_MS + 1), dismissed);
  assert.deepEqual(undoWith({ t1: 400 }, undo, 1), { t1: 400 });
  assert.equal(liveUndo(null, 0), false);
});

test("the toast makes room for Dismissed · Undo", () => {
  assert.equal(toastHeight([], false, true), TOAST.undo);
  assert.equal(toastHeight([h("t1", 1)], false, true), toastHeight([h("t1", 1)]) + TOAST.compactGap + TOAST.undo);
  assert.equal(toastHeight([h("t1", 1)], true, false), toastHeight([h("t1", 1)]) + TOAST.compactGap + TOAST.compact);
});

test("progress is kept per handoff: an earlier one keeps its own", () => {
  const a = h("t1", 100), b = h("t1", 200);
  let all = withProgress({}, a, afterCopy(progressOf({}, a), 0, 2));
  all = withProgress(all, b, afterCopy(progressOf(all, b), 1, 2));
  assert.deepEqual(progressOf(all, a).done, [0]);
  assert.deepEqual(progressOf(all, b).done, [1]);
});

test("progress saved before history (under the terminal) still counts, and moves to the id", () => {
  const a = h("t1", 100);
  const old = { t1: { at: 100, next: 1, done: [0] } };
  assert.deepEqual(progressOf(old, a).done, [0]);
  const all = withProgress(old, a, afterCopy(progressOf(old, a), 1, 2));
  assert.deepEqual(Object.keys(all), ["t1@100"]);
  assert.deepEqual(all["t1@100"].done, [0, 1]);
});

test("the first copy after the upgrade keeps other agents' old progress too", () => {
  const old = { t1: { at: 100, next: 1, done: [0] }, t2: { at: 200, next: 2, done: [0, 1] } };
  const all = withProgress(old, h("t1", 100), afterCopy(progressOf(old, h("t1", 100)), 1, 2));
  assert.deepEqual(progressOf(all, h("t2", 200)).done, [0, 1]);
  assert.deepEqual(Object.keys(all).sort(), ["t1@100", "t2@200"]);
});

test("progress keeps only the newest handoffs", () => {
  let all = {};
  for (let i = 0; i < PROGRESS_KEEP + 5; i++) all = withProgress(all, h("t1", i), { at: i, next: 1, done: [0] });
  assert.equal(Object.keys(all).length, PROGRESS_KEEP);
  assert.ok(!("t1@0" in all));
});

test("a handoff's scene is stable, and handoffs use every scene", () => {
  assert.equal(sceneFor(h("t1", 123)), sceneFor(h("t1", 123)));
  const seen = new Set(Array.from({ length: 40 }, (_, i) => sceneFor(h(`t${i}`, 1000 + i))));
  assert.deepEqual([...seen].sort(), [...SCENES].sort());
});

test("dayLabel: nothing for today, the day for earlier", () => {
  const now = new Date(2026, 11, 10, 15).getTime();
  assert.equal(dayLabel(new Date(2026, 11, 10, 9).getTime(), now), null);
  assert.equal(dayLabel(new Date(2026, 11, 9, 9).getTime(), now), "Wed Dec 9");
});
