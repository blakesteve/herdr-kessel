// Where kessel's toast sits so Herdr's notifications never cover it
// (mods/kessel/place.js), and when the watcher asks how many show.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TOAST, toastFrame } from "../mods/kessel/data.js";
import {
  ABOVE, GIVE_UP_AFTER, MOVE_FADE, NOTE_MOD, POLL, SETTLE_MS, STACK, agentsKey, layoutOf, noteCount, noteModOf, placeStep, pollEvery, stackHeight, toastBottom,
} from "../mods/kessel/place.js";

const vp = { width: 1280, height: 820 };
/** The window px a rectangle covers. */
const box = (x, y, w, h) => ({ x0: x, y0: y, x1: x + w, y1: y + h });
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
/** Herdr's stack of `n` notifications, as measured: bottom right, newest on top. */
const stack = (n, z = 1) => box(vp.width - (STACK.right + STACK.width) * z, vp.height - stackHeight(n, z), STACK.width * z, stackHeight(n, z) - STACK.bottom * z);

test("stackHeight: as measured in Herdr, 16 px up, 70 a card, 10 apart; none without notifications", () => {
  assert.equal(stackHeight(0), 0);
  assert.equal(stackHeight(1), 86);
  assert.equal(stackHeight(2), 166);
  assert.equal(stackHeight(2, 1.5), 249);
  assert.equal(stackHeight(-1), 0);
});

test("toastBottom: its own spot, or just above the stack while it shows", () => {
  assert.equal(toastBottom(TOAST.bottom, 0), TOAST.bottom);
  assert.equal(toastBottom(TOAST.bottom, 2), 166 + ABOVE);
  assert.equal(toastBottom(TOAST.bottom, 2, 2), (166 + ABOVE) * 2);
  // Never lower than its own spot.
  assert.equal(toastBottom(500, 1), 500);
});

test("with two done notifications up and a kessel toast open, nothing overlaps", () => {
  for (const z of [1, 1.5]) {
    for (const n of [1, 2, 3]) {
      for (const height of [120, 260]) {
        const f = toastFrame(vp, height, z, n);
        assert.ok(!overlaps(box(f.at.x, f.at.y, f.width, f.height), stack(n, z)), `zoom ${z}, ${n} notes, height ${height}`);
      }
    }
  }
  // Without the room made, they did: the bug.
  const was = toastFrame(vp, 200, 1, 0);
  assert.ok(overlaps(box(was.at.x, was.at.y, was.width, was.height), stack(2)));
});

test("toastFrame: never leaves the window, however tall the stack", () => {
  const f = toastFrame(vp, 400, 1, 8);
  assert.equal(f.at.y, 0);
  assert.equal(toastFrame(vp, 200, 1, 0).at.y, vp.height - 200 - TOAST.bottom);
});

test("noteCount: the notification mod's overlays in herdr-app status; null when it can't be read", () => {
  assert.equal(noteCount(JSON.stringify({ overlays: ["kessel", "toast", "toast"] })), 2);
  assert.equal(noteCount(JSON.stringify({ overlays: [] })), 0);
  assert.equal(noteCount(JSON.stringify({ overlays: ["my-toast"] }), "my-toast"), 1);
  assert.equal(NOTE_MOD, "toast");
  for (const bad of ["", "not json", "null", JSON.stringify({ overlays: "toast" }), JSON.stringify({})]) assert.equal(noteCount(bad), null, bad);
});

test("pollEvery: about a second while notifications are likely, about five otherwise", () => {
  const now = 100000;
  assert.equal(pollEvery({ openedAt: now - 1000, changedAt: 0 }, now), POLL.fast, "the toast just opened");
  assert.equal(pollEvery({ openedAt: 0, changedAt: now - 9999 }, now), POLL.fast, "an agent's status just changed");
  assert.equal(pollEvery({ openedAt: now - POLL.fastFor, changedAt: now - POLL.fastFor }, now), POLL.slow);
  assert.equal(pollEvery({ openedAt: 0, changedAt: 0, settling: true }, now), POLL.fast, "waiting to settle back");
  assert.deepEqual([POLL.fast, POLL.slow, POLL.fastFor], [1000, 5000, 10000]);
});

test("placeStep: up at once, down only after the stack stays lower a while, so it doesn't bounce", () => {
  const rest = { count: 0, lowerSince: null };
  assert.deepEqual(placeStep(rest, 2, 0), { count: 2, lowerSince: null });
  // One clears: it waits.
  const one = placeStep({ count: 2, lowerSince: null }, 1, 1000);
  assert.deepEqual(one, { count: 2, lowerSince: 1000 });
  assert.deepEqual(placeStep(one, 1, 1000 + SETTLE_MS - 1), { count: 2, lowerSince: 1000 });
  assert.deepEqual(placeStep(one, 0, 1000 + SETTLE_MS), { count: 0, lowerSince: null });
  // Another arrives while it waits: it stays up, and the wait starts over.
  assert.deepEqual(placeStep(one, 2, 1500), { count: 2, lowerSince: null });
  assert.deepEqual(placeStep(one, 3, 1500), { count: 3, lowerSince: null });
  // An answer that couldn't be read changes nothing.
  assert.equal(placeStep(one, null, 99999), one);
  assert.ok(SETTLE_MS >= 1000 && SETTLE_MS <= 4000);
});

test("agentsKey: changes when any agent's status does", () => {
  const a = [{ address: "t1", status: "working" }, { address: "t2", status: "idle" }];
  assert.equal(agentsKey(a), agentsKey(a.map((x) => ({ ...x }))));
  assert.notEqual(agentsKey(a), agentsKey([{ address: "t1", status: "done" }, a[1]]));
  assert.equal(agentsKey([]), "");
});

test("the move fades in quickly, and asking gives up after a few failures", () => {
  assert.ok(MOVE_FADE.duration <= 200 && MOVE_FADE.easing === "ease-out");
  assert.ok(GIVE_UP_AFTER >= 2 && GIVE_UP_AFTER <= 5);
});

test("layoutOf and noteModOf: a layout that names its own notification mod gets that one counted", () => {
  assert.equal(layoutOf(JSON.stringify({ layout: "main", overlays: [] })), "main");
  for (const bad of ["", "x", JSON.stringify({}), JSON.stringify({ layout: "../etc" }), JSON.stringify({ layout: 3 })]) assert.equal(layoutOf(bad), null, bad);
  assert.equal(noteModOf(JSON.stringify({ toast: "my-toast", blocks: [] })), "my-toast");
  assert.equal(noteModOf(JSON.stringify({ blocks: [] })), "toast");
  assert.equal(noteModOf(null), "toast");
  assert.equal(noteModOf("not json"), "toast");
  assert.equal(noteModOf(JSON.stringify({ toast: "" })), "toast");
});
