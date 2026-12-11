// The rules store.js and updater.js apply to files and shared state, kept
// in data.js and update.js: which files are handoffs, how stored values are
// read, the update card, the cache, and an install's state.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HISTORY_SHOWN, asRecord, historyFileNames, liveFileNames, scenesOnFrom, slim } from "../mod/data.js";
import {
  INSTALLED_SHOWN_MS, KEYS, LOCKED, STOPPED, UPDATE, cardDismissedFrom, changedCheck, checksOnFrom, checksValue, dialogWords, installStateOf,
  isMainButton, parseCache, updateCardFor, updateDialogSize, updateKey, validChecked, wantsLocalRefresh,
} from "../mod/update.js";

test("liveFileNames: <terminal>.json only, never a temp file, a dotfile or a folder", () => {
  assert.deepEqual(liveFileNames(["t1.json", "t_2-x.json", ".t3.json", "t4.json.tmp", "history", "t5.JSON", "a b.json"]), ["t1.json", "t_2-x.json"]);
});

test("historyFileNames: kept handoffs, newest first, at most 50", () => {
  const names = Array.from({ length: 60 }, (_, i) => `2026121018${String(i).padStart(2, "0")}000-t1.json`);
  const got = historyFileNames([...names, "notes.txt", "2026-t1.json", "20261210180000-t1.json"]);
  assert.equal(got.length, HISTORY_SHOWN);
  assert.equal(got[0], "202612101859000-t1.json");
  assert.ok(!got.includes("20261210180000-t1.json"), "14 digits isn't a kept handoff");
});

test("asRecord: an object as it is, anything else empty", () => {
  const o = { t1: 1 };
  assert.equal(asRecord(o), o);
  for (const v of [null, undefined, "x", 3, true]) assert.deepEqual(asRecord(v), {});
});

test("scenes: on unless turned off", () => {
  assert.equal(scenesOnFrom(undefined), true);
  assert.equal(scenesOnFrom(null), true);
  assert.equal(scenesOnFrom(false), false);
});

test("slim: drops the raw markdown and keeps the rest", () => {
  assert.deepEqual(slim({ terminal: "t1", at: 1, markdown: "# long" }), { terminal: "t1", at: 1 });
});

test("checks: on unless turned off, and the value that turns them off", () => {
  assert.equal(checksOnFrom(undefined), true);
  assert.equal(checksOnFrom("off"), false);
  assert.equal(checksValue(true), null);
  assert.equal(checksValue(false), "off");
  assert.equal(checksOnFrom(checksValue(false)), false);
});

const ready = { kind: "ready", from: "a", target: "b".repeat(40), behind: 2, ahead: 0, changes: [], restart: false, root: "/x" };

test("validChecked and parseCache: a stored check only when well formed", () => {
  const good = { at: 5, result: ready };
  assert.equal(validChecked(good), good);
  for (const v of [null, "x", { at: "5", result: ready }, { at: 5 }, { at: 5, result: {} }, { at: NaN, result: ready }]) {
    assert.equal(validChecked(v), null, JSON.stringify(v));
  }
  assert.deepEqual(parseCache(JSON.stringify(good)), good);
  assert.equal(parseCache(null), null);
  assert.equal(parseCache("{not json"), null);
  assert.equal(parseCache("[]"), null);
});

test("updateKey: the target for an update, the standing for a refusal, nothing else", () => {
  assert.equal(updateKey(ready), ready.target);
  assert.equal(updateKey({ kind: "refused", reason: "changes", branch: "main", ahead: 0, behind: 2 }), "changes:main:0:2");
  assert.equal(updateKey({ kind: "current" }), "");
  assert.equal(updateKey(null), "");
});

test("the update card: shows while an update waits, not once put away for it, not with checks off", () => {
  assert.ok(updateCardFor(ready, true, null));
  assert.equal(cardDismissedFrom(ready.target, ready), true);
  assert.equal(updateCardFor(ready, true, ready.target), null, "put away for this update");
  assert.ok(updateCardFor(ready, true, "c".repeat(40)), "a newer update brings it back");
  assert.equal(updateCardFor(ready, false, null), null, "checks off");
  assert.equal(updateCardFor({ kind: "current" }, true, null), null);
});

test("refreshing the answer locally: only with checks on, after a check that reached GitHub", () => {
  assert.equal(wantsLocalRefresh(true, { result: ready }), true);
  assert.equal(wantsLocalRefresh(false, { result: ready }), false);
  assert.equal(wantsLocalRefresh(true, null), false);
  assert.equal(wantsLocalRefresh(true, { result: { kind: "offline" } }), false);
  assert.equal(changedCheck(ready, { ...ready }), false);
  assert.equal(changedCheck(ready, { ...ready, behind: 3 }), true);
});

test("installStateOf: the target under way, and how the last ended within the hour", () => {
  const result = { kind: "done", from: "a", target: "b", restart: false };
  assert.deepEqual(installStateOf("b", null, 0), { running: "b", ended: null });
  assert.deepEqual(installStateOf(null, { at: 1000, result }, 1000 + INSTALLED_SHOWN_MS - 1), { running: null, ended: result });
  assert.equal(installStateOf(null, { at: 1000, result }, 1000 + INSTALLED_SHOWN_MS).ended, null);
  assert.equal(installStateOf(7, { at: "x", result }, 0).running, null);
  assert.equal(installStateOf(null, { at: "x", result }, 0).ended, null);
});

test("install failures say what happened, and whether the clone changed", () => {
  assert.deepEqual(LOCKED, { kind: "failed", reason: "another update is already running.", unchanged: true });
  assert.equal(STOPPED.unchanged, false);
  // The shared keys' names are saved state: renaming one would lose "updates off" or a put-away card.
  assert.deepEqual(KEYS, {
    checked: "kessel.update", off: "kessel.updates", dismissed: "kessel.update.dismissed",
    installing: "kessel.update.installing", installed: "kessel.update.installed",
  });
});

test("updateDialogSize: grows with what the dialog says, and with what's new", () => {
  const short = updateDialogSize(dialogWords({ check: { kind: "current" } }));
  assert.equal(short.width, UPDATE.width);
  const withChanges = updateDialogSize(dialogWords({ check: { ...ready, changes: [{ text: "a", pr: null }, { text: "b", pr: "#3" }], behind: 4 } }));
  assert.ok(withChanges.height > short.height);
  const long = updateDialogSize({ title: "t", lines: ["x".repeat(400)], changes: [], more: 0, busy: false, buttons: [] });
  const one = updateDialogSize({ title: "t", lines: ["x"], changes: [], more: 0, busy: false, buttons: [] });
  assert.ok(long.height > one.height, "a long line wraps");
});

test("isMainButton: the last button, unless it only closes", () => {
  assert.equal(isMainButton([{ id: "close", label: "Not now" }, { id: "install", label: "Install" }], 1), true);
  assert.equal(isMainButton([{ id: "close", label: "Not now" }, { id: "install", label: "Install" }], 0), false);
  assert.equal(isMainButton([{ id: "close", label: "Done" }], 0), false);
});
