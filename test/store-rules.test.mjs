// The rules store.js and updater.js apply to files and shared state, kept
// in data.js and update.js: which files are handoffs, how stored values are
// read, the update card, the cache, and an install's state.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HISTORY_SHOWN, asRecord, historyFileNames, liveFileNames, scenesOnFrom, slim } from "../mods/kessel/data.js";
import {
  INSTALLED_SHOWN_MS, INSTALL_STALE_MS, KEYS, LOCKED, STOPPED, UPDATE, buttonsKey, cardDismissedFrom, changedCheck, checksOnFrom, checksValue,
  enterButton, heroHeight, installStateOf, installingRecord, isMainButton, parseCache, updateCardFor, updateDialogSize, updateKey, validChecked, wantsLocalRefresh,
} from "../mods/kessel/update.js";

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

test("installStateOf: the target and step under way, and how the last ended within the hour", () => {
  const result = { kind: "done", from: "a", target: "b", restart: false };
  // An older kessel's record, a bare target: at its first step.
  assert.deepEqual(installStateOf("b", null, 0), { running: { target: "b", step: "fetch" }, ended: null });
  const t = 10 * INSTALL_STALE_MS;
  assert.deepEqual(installStateOf(installingRecord("b", "jump", t), null, t + 1).running, { target: "b", step: "jump" });
  assert.deepEqual(installStateOf(installingRecord("b", "reload", t), null, t).running, { target: "b", step: "reload" });
  // A record from a run that died is no install under way, and neither is a bad step or a future stamp.
  assert.equal(installStateOf(installingRecord("b", "jump", t), null, t + INSTALL_STALE_MS).running, null);
  assert.equal(installStateOf(installingRecord("b", "push", t), null, t).running, null);
  assert.equal(installStateOf(installingRecord("b", "jump", t + 61000), null, t).running, null);
  assert.equal(installStateOf({ target: "b", step: "jump" }, null, t).running, null);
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

test("updateDialogSize: one size in every state, so the dialog never jumps or reopens", () => {
  assert.deepEqual(updateDialogSize(), { width: UPDATE.width, height: UPDATE.height });
  // The header grows while the install runs, with room left for its three steps and the buttons.
  const steps = 18 + 2 * UPDATE.step + UPDATE.dot + 11;
  for (const kind of ["installing", "done"]) assert.ok(UPDATE.height >= heroHeight(kind) + steps + UPDATE.buttons + 2 * UPDATE.pad + 14, kind);
});

test("heroHeight: the scene takes the room the body doesn't need", () => {
  assert.equal(heroHeight("installing"), heroHeight("done"));
  assert.ok(heroHeight("installing") > heroHeight("ready"), "the scene grows while the install runs");
  assert.ok(heroHeight("failed") < heroHeight("ready"), "a failure needs room for what git said");
  assert.equal(heroHeight("current"), heroHeight("ready"));
});

test("enterButton: the main button, but not in the moment the buttons change", () => {
  const b = [{ id: "close", label: "Not now" }, { id: "install", label: "Install update" }];
  assert.equal(enterButton(b, 1000, 1000 + 600), "install");
  // A double press: the second Enter lands as Install turns into Hide.
  assert.equal(enterButton([{ id: "close", label: "Hide" }], 1000, 1000 + 599), null);
  assert.equal(enterButton([{ id: "close", label: "Done" }], 0, 5000), "close");
  assert.equal(enterButton([], 0, 5000), null);
  assert.equal(buttonsKey(b), "close,install");
});

test("isMainButton: the last button, unless it only closes", () => {
  assert.equal(isMainButton([{ id: "close", label: "Not now" }, { id: "install", label: "Install" }], 1), true);
  assert.equal(isMainButton([{ id: "close", label: "Not now" }, { id: "install", label: "Install" }], 0), false);
  assert.equal(isMainButton([{ id: "close", label: "Done" }], 0), false);
});

test("heroHeight: in a window shorter than the dialog, the header gives way so the buttons always show", () => {
  const foot = UPDATE.foot;
  assert.ok(Number.isFinite(foot) && foot >= UPDATE.buttons, "the footer's height is known");
  for (const kind of ["ready", "installing", "done", "failed", "current"]) {
    for (const room of [248, 300, 420, 540, UPDATE.height]) {
      const hero = heroHeight(kind, room);
      assert.ok(hero + foot <= room, `${kind} in ${room}: header ${hero} leaves no room for the buttons`);
      assert.ok(hero >= Math.min(UPDATE.heroText, room - foot), `${kind} in ${room}: the title still shows`);
    }
    // In the full dialog, the header is as designed.
    assert.equal(heroHeight(kind, UPDATE.height), heroHeight(kind));
  }
  // The 248 px window kessel #8 opened for Landed: the title, the buttons, and some of the steps.
  assert.ok(248 - heroHeight("done", 248) - foot >= 60);
});
