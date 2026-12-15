// What kessel's views decide (mods/kessel/plan.js): sizes, the watcher's reading of
// folder changes, palette commands and keys, the toast window, which handoff
// the overlay shows and how it pages, and the update dialog's states.
import { test } from "node:test";
import assert from "node:assert/strict";
import { OVERLAY, TOAST, overlayHeight, progressOf, toastFrame, toastHeight } from "../mods/kessel/data.js";
import {
  EMPTY_HEIGHT, afterInstallEnded, barWidthFor, dialogSize, folderChange, historyNatural, isLive, motionOn, overlayCommand,
  followStep, overlayKey, overlayNatural, pageTo, paletteAction, pickShown, progressWithRuns, roleOf, toastList, toastPlan, updateButtonAction, updateOpening,
  zoomOf,
} from "../mods/kessel/plan.js";

const h = (terminal, at, extra = {}) => ({
  v: 1, terminal, at, app: "demo-app", title: "Done.", summary: "Done.", architect: null,
  commands: ["cd ~/x", "git push"], after: "", cwd: null, branch: null, model: null, ...extra,
});
const vp = { width: 1440, height: 900 };

test("zoom: Herdr's setting when it's a positive number, else 1", () => {
  assert.equal(zoomOf({ zoom: 1.25 }), 1.25);
  assert.equal(zoomOf({ zoom: "1.5" }), 1.5);
  for (const s of [undefined, null, {}, { zoom: 0 }, { zoom: -1 }, { zoom: "big" }, { zoom: Infinity }]) assert.equal(zoomOf(s), 1, JSON.stringify(s));
});

test("dialogSize: scales with zoom, kept 16 px inside the window and within 90% of its height", () => {
  assert.deepEqual(dialogSize(720, 500, 1, vp), { width: 720, height: 500 });
  assert.deepEqual(dialogSize(720, 500, 2, vp), { width: 1408, height: 810 });
  assert.deepEqual(dialogSize(720, 500, 1, { width: 600, height: 400 }), { width: 568, height: 360 });
});

test("barWidthFor: the dialog's inner width in the mod's px", () => {
  assert.equal(barWidthFor(1, vp), OVERLAY.width - 2 * OVERLAY.padX - 2);
  // A narrow window squeezes the dialog, and so the bar.
  assert.equal(barWidthFor(1, { width: 600, height: 900 }), 568 - 2 * OVERLAY.padX - 2);
  // At zoom 2 the window's sides cap the dialog (1408 px), so the bar is half that, less padding.
  assert.equal(barWidthFor(2, vp), 1408 / 2 - 2 * OVERLAY.padX - 2);
});

test("heights: the overlay fits its handoff, history fits its tallest, an empty one is small", () => {
  const tall = h("t1", 1, { commands: ["a", "b", "c", "d", "e", "f"] });
  assert.equal(overlayNatural(null, 0), EMPTY_HEIGHT);
  assert.equal(overlayNatural(tall, 2), overlayHeight(tall, 2));
  assert.equal(historyNatural([]), EMPTY_HEIGHT);
  assert.equal(historyNatural([h("t1", 1), tall]), overlayHeight(tall, 1));
});

test("folderChange: the folder itself reloads all; live files are read; history and strays are skipped", () => {
  const f = "/home/u/.config/herdr-kessel";
  assert.deepEqual(folderChange([`${f}/t1.json`, f], f), { reload: true, files: [] });
  assert.deepEqual(folderChange([`${f}/`], f).reload, true);
  assert.deepEqual(folderChange([`${f}/t1.json`, `${f}/history/202612101805000-t1.json`, `${f}/t2.json.tmp`, "/elsewhere/t3.json", `${f}-old/t4.json`], f),
    { reload: false, files: [{ path: `${f}/t1.json`, terminal: "t1" }] });
});

test("palette: each kessel command, and nothing for another", () => {
  assert.deepEqual(paletteAction("stop"), { kind: "stop" });
  assert.deepEqual(paletteAction("update"), { kind: "update" });
  assert.deepEqual(paletteAction("history"), { kind: "history" });
  assert.deepEqual(paletteAction("scenes-on"), { kind: "scenes", on: true });
  assert.deepEqual(paletteAction("scenes-off"), { kind: "scenes", on: false });
  assert.deepEqual(paletteAction("updates-on"), { kind: "checks", on: true });
  assert.deepEqual(paletteAction("updates-off"), { kind: "checks", on: false });
  assert.equal(paletteAction("next"), null);
});

test("overlay keys and commands: ↵ and kessel.next copy the next, kessel.all copies all, ← earlier, → later", () => {
  assert.equal(overlayCommand("next"), "copyNext");
  assert.equal(overlayCommand("all"), "copyAll");
  assert.equal(overlayCommand("stop"), null);
  assert.deepEqual(overlayKey("enter"), { kind: "copyNext" });
  assert.deepEqual(overlayKey("left"), { kind: "page", by: 1 });
  assert.deepEqual(overlayKey("right"), { kind: "page", by: -1 });
  assert.equal(overlayKey("escape"), null);
});

const plan = (o = {}) => toastPlan({
  visible: [h("t1", 300), h("t2", 200)], sharing: false, update: null, updateKey: "", undo: null, records: new Map(), vp, z: 1, lastKey: "", ...o,
});

test("toast: opens for what's waiting, at most four, sized for them", () => {
  const visible = [1, 2, 3, 4, 5].map((i) => h(`t${i}`, 100 * i));
  const p = plan({ visible });
  assert.equal(p.changed, true);
  assert.deepEqual(p.open.list.map((x) => x.terminal), ["t1", "t2", "t3", "t4"]);
  assert.equal(p.open.frame.height, toastHeight(visible));
});

test("toast: the same key opens nothing new; a change in what shows, the window or the zoom reopens", () => {
  const first = plan();
  assert.deepEqual(plan({ lastKey: first.key }), { key: first.key, content: first.content, changed: false, open: null });
  assert.notEqual(plan({ visible: [h("t1", 300)] }).key, first.key);
  assert.notEqual(plan({ vp: { width: 1000, height: 900 } }).key, first.key);
  assert.notEqual(plan({ z: 1.5 }).key, first.key);
});

test("toast: nothing to show closes it", () => {
  assert.deepEqual(plan({ visible: [] }).open, null);
  assert.equal(plan({ visible: [] }).changed, true);
});

test("toast: sharing the screen shows no handoff, but an update card still shows", () => {
  assert.equal(plan({ sharing: true }).open, null);
  const update = { title: "New shipment at the spaceport", line: "Update · 2 changes" };
  const p = plan({ sharing: true, update, updateKey: "abc" });
  assert.deepEqual(p.open.list, []);
  assert.deepEqual(p.open.update, update);
  assert.deepEqual(toastList([h("t1", 1)], true), []);
  assert.equal(toastList([h("t1", 1)], false).length, 1);
});

test("toast: the update's key is part of its key only while the card shows", () => {
  const update = { title: "x", line: "y" };
  assert.notEqual(plan({ update, updateKey: "a" }).key, plan({ update, updateKey: "b" }).key);
  assert.equal(plan({ updateKey: "a" }).key, plan({ updateKey: "b" }).key);
});

test("toast: Undo shows while its handoff is still here, and only then", () => {
  const undo = { terminal: "t1", at: 300, app: "demo-app", prev: null, until: 9e15 };
  const records = new Map([["t1", h("t1", 300)]]);
  assert.deepEqual(plan({ visible: [], undo, records }).open.undo, { app: "demo-app" });
  // Undo is part of the key, so the toast reopens without it when it runs out.
  assert.notEqual(plan({ undo, records }).key, plan({ records }).key);
  // The agent handed off again since: its old dismissal has nothing to bring back.
  assert.equal(plan({ visible: [], undo, records: new Map([["t1", h("t1", 400)]]) }).open, null);
});

test("pickShown: the one asked for, else the newest; the others are the rest waiting", () => {
  const a = h("t1", 300), b = h("t2", 200);
  const records = new Map([["t1", a], ["t2", b]]);
  const base = { paging: false, history: [], pageId: null, visible: [a, b], records };
  assert.deepEqual(pickShown({ ...base, terminal: "t2" }), { h: b, others: [a] });
  assert.deepEqual(pickShown({ ...base, terminal: null }), { h: a, others: [b] });
  assert.deepEqual(pickShown({ ...base, terminal: "gone" }), { h: a, others: [b] });
  assert.deepEqual(pickShown({ ...base, visible: [], records: new Map(), terminal: null }), { h: null, others: [] });
});

test("pickShown and pageTo: history pages by id, and stops at either end", () => {
  const list = [h("t1", 300), h("t2", 200), h("t3", 100)];
  const base = { paging: true, history: list, visible: [], records: new Map(), terminal: null };
  assert.equal(pickShown({ ...base, pageId: "t2@200" }).index, 1);
  assert.equal(pickShown({ ...base, pageId: "gone@1" }).index, 0, "an id no longer kept shows the newest");
  assert.equal(pickShown({ ...base, history: [], pageId: null }).h, null);
  assert.equal(pageTo(list, 1, 1), "t3@100");
  assert.equal(pageTo(list, 1, -1), "t1@300");
  assert.equal(pageTo(list, 2, 1), null);
  assert.equal(pageTo(list, 0, -1), null);
});

test("isLive: a handoff still waiting can be dismissed; one from history can't", () => {
  assert.equal(isLive(h("t1", 300), [h("t1", 300)]), true);
  assert.equal(isLive(h("t1", 200), [h("t1", 300)]), false);
  assert.equal(isLive(null, [h("t1", 300)]), false);
});

test("progressWithRuns: Run cards that ran clean count as done; a handoff's progress is its own", () => {
  const run = { ...h("run-t3", 1, { commands: ["a", "b"] }), runCards: [{ state: { state: "done", exit: 0 } }, { state: null }] };
  assert.deepEqual(progressWithRuns(run, progressOf({}, run)).done, [0]);
  const plainH = h("t1", 1);
  const p = progressOf({}, plainH);
  assert.equal(progressWithRuns(plainH, p), p);
});

test("motionOn: reduced motion only when macOS says 1", () => {
  assert.equal(motionOn({ code: 0, stdout: "1\n" }), false);
  assert.equal(motionOn({ code: 0, stdout: "0\n" }), true);
  assert.equal(motionOn({ code: 1, stdout: "" }), true);
});

test("update dialog: opening follows a running install, shows a recent result, or checks", () => {
  const ended = { kind: "done", from: "a", target: "b", restart: false };
  const none = { running: null, ended: null };
  assert.equal(updateOpening({ check: null, installed: null, checkNow: false, was: { running: "b", ended: null } }).follow, true);
  assert.equal(updateOpening({ check: null, installed: null, checkNow: false, was: { running: null, ended } }).installed, ended);
  // Still running: it follows the install, and an older ending doesn't show.
  assert.deepEqual(updateOpening({ check: null, installed: null, checkNow: false, was: { running: "b", ended } }),
    { check: null, checking: false, follow: true, installed: null });
  // Asked to check now, or handed a result: the old ending stays out of the way.
  assert.equal(updateOpening({ check: null, installed: null, checkNow: true, was: { running: null, ended } }).installed, null);
  const mine = { kind: "failed", reason: "x", unchanged: true };
  assert.equal(updateOpening({ check: null, installed: mine, checkNow: false, was: { running: null, ended } }).installed, mine);
  assert.deepEqual(updateOpening({ check: null, installed: null, checkNow: true, was: none }), { check: null, checking: true, follow: false, installed: null });
});

test("update dialog: an install that found the clone moved goes back to offering its new check", () => {
  const moved = { kind: "moved", check: { kind: "ready", target: "c" } };
  assert.deepEqual(afterInstallEnded(moved, { kind: "ready", target: "b" }), { installed: null, check: moved.check });
  const done = { kind: "done", from: "a", target: "b", restart: true };
  const c = { kind: "ready", target: "b" };
  assert.deepEqual(afterInstallEnded(done, c), { installed: done, check: c });
});

test("update dialog buttons: install only when ready and none is running; close forgets a result", () => {
  const ready = { kind: "ready", target: "b" };
  const s = { installed: false, check: ready, installing: false, running: false };
  assert.deepEqual(updateButtonAction("install", s), { kind: "install" });
  assert.equal(updateButtonAction("install", { ...s, installing: true }), null);
  assert.equal(updateButtonAction("install", { ...s, running: true }), null);
  assert.equal(updateButtonAction("install", { ...s, check: { kind: "refused" } }), null);
  assert.equal(updateButtonAction("install", { ...s, check: null }), null);
  assert.deepEqual(updateButtonAction("close", { ...s, installed: true }), { kind: "close", forget: true });
  assert.deepEqual(updateButtonAction("close", s), { kind: "close", forget: false });
  assert.deepEqual(updateButtonAction("restart", s), { kind: "restart" });
  assert.deepEqual(updateButtonAction("check", s), { kind: "recheck" });
  assert.equal(updateButtonAction("bogus", s), null);
});

test("update dialog: Try again checks afresh, but never over an install under way", () => {
  const s = { installed: true, check: { kind: "ready" }, installing: false, running: false };
  assert.deepEqual(updateButtonAction("again", s), { kind: "again" });
  assert.deepEqual(updateButtonAction("again", { ...s, check: { kind: "offline" } }), { kind: "again" });
  assert.equal(updateButtonAction("again", { ...s, installing: true }), null);
  assert.equal(updateButtonAction("again", { ...s, running: true }), null);
});

test("roleOf: a named role; the launcher is an overlay without one; a layout block does nothing", () => {
  assert.equal(roleOf({ role: "watch" }), "watch");
  assert.equal(roleOf({ role: "update", overlay: "o1" }), "update");
  assert.equal(roleOf({ overlay: "o1" }), "launch");
  // herdr-scruffy's add-on block: no overlay and no role, so not a launcher that would open the overlay.
  assert.equal(roleOf({}), "block");
  assert.equal(roleOf(null), "block");
  assert.equal(roleOf(undefined), "block");
});

test("toast frame: what toastFrame gives for its height, the window and the zoom", () => {
  const visible = [h("t1", 1)];
  assert.deepEqual(plan({ visible }).open.frame, toastFrame(vp, toastHeight(visible), 1));
  assert.deepEqual(plan({ visible, z: 1.5 }).open.frame, toastFrame(vp, toastHeight(visible), 1.5));
  assert.equal(plan({ visible }).open.frame.width, TOAST.width);
});

test("followStep: a dialog follows an install until it ends, even one slow to take its lock", () => {
  assert.equal(followStep({ running: true, seen: false, returned: false }), "running");
  // Started, but its record isn't written yet: keep looking.
  assert.equal(followStep({ running: false, seen: false, returned: false }), "waiting");
  assert.equal(followStep({ running: false, seen: true, returned: false }), "ended");
  // It never started (a held lock): it returned without a record.
  assert.equal(followStep({ running: false, seen: false, returned: true }), "ended");
});

test("misSized: a dialog opened at another size than it needs reopens itself (an older kessel sized it for its own words)", async () => {
  const { misSized } = await import("../mods/kessel/plan.js");
  // kessel #8 reopened the Landed dialog at 248 px, sized for #8's words; #9 draws 600.
  assert.equal(misSized(248, 600), true);
  assert.equal(misSized(600, 600), false);
  assert.equal(misSized(590, 600), false, "a rounding off by a few px is no reason to reopen");
  assert.equal(misSized(620, 600), true);
  // No height in the props (opened by hand): nothing to compare, so no reopen and no loop.
  assert.equal(misSized(undefined, 600), false);
  assert.equal(misSized(Number.NaN, 600), false);
});

test("toast: making room for Herdr's notifications reopens it higher, as the same content", () => {
  const first = plan();
  const up = plan({ notes: 2, lastKey: first.key });
  assert.equal(up.changed, true, "it moves");
  assert.equal(up.content, first.content, "only moves: the watcher fades it in at its new spot");
  assert.ok(up.open.frame.at.y < first.open.frame.at.y, "above where it sat");
  assert.equal(up.open.frame.at.x, first.open.frame.at.x);
  assert.deepEqual(up.open.frame, toastFrame(vp, toastHeight([h("t1", 300), h("t2", 200)]), 1, 2));
  assert.equal(plan({ notes: 2, lastKey: up.key }).changed, false);
});
