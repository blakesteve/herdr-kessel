// Waits between commands: "⏸ Wait:" lines parse into breaks; Copy all and ↵
// stop at them. The fixture is an invented release in three stretches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHandoff } from "../hook/parse.mjs";
import {
  TOAST, afterCopy, afterCopyMany, afterHold, chain, copyAllPlan, firstUndone, frontHeight, nextStep, overlayHeight, progressOf,
  stretchOf, toastItems, waitShort, waitingOn, waitsOf,
} from "../mod/data.js";

const md = readFileSync(new URL("./fixtures/waits.md", import.meta.url), "utf8");
const parsed = parseHandoff(md);
const h = { v: 1, terminal: "t1", at: 100, cwd: null, branch: null, model: null, ...parsed };
const fresh = () => progressOf({}, h);
const r = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const banner = "━━━━ HANDOFF · demo-app ━━━━\n\nDone.\n\n";
const block = (c) => "```bash\n" + c + "\n```\n\n";

test("parse: two waits, each after the command before it, and the commands keep counting", () => {
  assert.equal(parsed.commands.length, 7);
  assert.deepEqual(parsed.waits, [
    { after: 3, text: "CI green on the PR, then squash-merge it in GitHub." },
    { after: 5, text: "the release workflow publishes 1.4.0 to the registry (its page shows the new version)." },
  ]);
  assert.equal(parsed.after, "`npm view` should print 1.4.0.");
  assert.ok(!parsed.commands.some((c) => c.includes("Wait")));
});

test("parse: a wait before the first command or after the last isn't a break", () => {
  const before = parseHandoff(banner + "⏸ Wait: nothing yet\n\n" + block("a") + block("b"));
  assert.deepEqual(before.waits, []);
  const trailing = parseHandoff(banner + block("a") + block("b") + "⏸ Wait: the deploy\n");
  assert.deepEqual(trailing.waits, []);
  assert.equal(trailing.after, "Wait: the deploy");
});

test("parse: bold, and two lines in one gap, make one wait", () => {
  const p = parseHandoff(banner + block("a") + "**⏸ Wait:** CI green.\n⏸ Wait: then merge.\n\n" + block("b"));
  assert.deepEqual(p.waits, [{ after: 0, text: "CI green. then merge." }]);
});

test("a record from before waits has none, and its Copy all is as before", () => {
  const old = { ...h, waits: undefined };
  assert.deepEqual(waitsOf(old), []);
  assert.deepEqual(copyAllPlan(old, fresh()), { indices: r(0, 6), start: 0, end: 6, label: "Copy all 7" });
  assert.equal(copyAllPlan(old, afterCopy(fresh(), 0, 7)).label, "Copy the 6 left");
});

test("stretches: the commands between waits", () => {
  assert.deepEqual(stretchOf(h, 0), { start: 0, end: 3 });
  assert.deepEqual(stretchOf(h, 3), { start: 0, end: 3 });
  assert.deepEqual(stretchOf(h, 4), { start: 4, end: 5 });
  assert.deepEqual(stretchOf(h, 6), { start: 6, end: 6 });
  assert.deepEqual(stretchOf(h, 7), { start: 6, end: 6 });
});

test("Copy all copies a stretch at a time, never past a wait, and says so", () => {
  let p = fresh();
  let plan = copyAllPlan(h, p);
  assert.deepEqual(plan, { indices: r(0, 3), start: 0, end: 3, label: "Copy 4, to the wait" });
  assert.equal(chain(h.commands.slice(plan.start, plan.end + 1)), chain(h.commands.slice(0, 4)));
  assert.ok(!chain(h.commands.slice(0, 4)).includes("git switch main"));
  p = afterCopyMany(p, plan.indices, 7);
  assert.equal(p.next, 4);
  plan = copyAllPlan(h, p);
  assert.deepEqual(plan, { indices: [4, 5], start: 4, end: 5, label: "Copy 2, to the wait" });
  p = afterCopyMany(p, plan.indices, 7);
  plan = copyAllPlan(h, p);
  assert.deepEqual(plan, { indices: [6], start: 6, end: 6, label: "Copy 1, after the wait" });
  p = afterCopyMany(p, plan.indices, 7);
  assert.equal(copyAllPlan(h, p).label, "Copied all 7 ✓");
  assert.deepEqual(copyAllPlan(h, p).indices, [], "once all are copied it copies nothing");
});

test("Copy all from partway through a stretch copies only what's left of it, so nothing runs twice", () => {
  const p = afterCopy(afterCopy(afterCopy(fresh(), 0, 7), 1, 7), 2, 7);
  assert.deepEqual(copyAllPlan(h, p), { indices: [3], start: 0, end: 3, label: "Copy 1, to the wait" });
});

test("after a click out of order, Copy all and ↵ go back to the first command not copied", () => {
  let p = afterCopy(fresh(), 6, 7); // the last command, clicked first
  assert.equal(firstUndone(p, 7), 0);
  assert.deepEqual(copyAllPlan(h, p).indices, r(0, 3));
  assert.deepEqual(nextStep(h, p), { kind: "copy", i: 0 });
  p = afterCopy(fresh(), 2, 7); // a gap: 0 and 1 not copied, 2 copied
  assert.deepEqual(copyAllPlan(h, p).indices, [3], "the one after the last copy, while it's still to do");
  p = afterCopy(p, 3, 7);
  assert.deepEqual(copyAllPlan(h, p).indices, [4, 5], "then on past the wait: what was skipped waits its turn");
  p = afterCopyMany(afterCopy(p, 4, 7), [5, 6], 7);
  assert.deepEqual(copyAllPlan(h, p).indices, [0, 1], "with nothing ahead, the skipped ones");
});

test("parse: an empty block between commands doesn't lose the wait, and bold or code marks come off", () => {
  const p = parseHandoff(banner + block("a") + "⏸ Wait: CI\n\n" + block("") + block("b"));
  assert.deepEqual(p.waits, [{ after: 0, text: "CI" }]);
  const b = parseHandoff(banner + block("a") + "**⏸ Wait: `CI` green**\n\n" + block("b"));
  assert.equal(b.waits[0].text, "`CI` green");
});

test("↵ copies up to a wait, stops there once, then goes past", () => {
  let p = fresh();
  for (let i = 0; i < 4; i++) {
    const step = nextStep(h, p);
    assert.deepEqual(step, { kind: "copy", i });
    p = afterCopy(p, i, 7);
  }
  const hold = nextStep(h, p);
  assert.equal(hold.kind, "hold");
  assert.equal(hold.wait.after, 3);
  p = afterHold(p, hold.wait);
  assert.equal(p.next, 4, "stopping copies nothing");
  assert.deepEqual(nextStep(h, p), { kind: "copy", i: 4 });
  p = afterCopy(afterCopy(p, 4, 7), 5, 7);
  assert.equal(nextStep(h, p).kind, "hold");
  p = afterHold(p, nextStep(h, p).wait);
  p = afterCopy(p, 6, 7);
  assert.deepEqual(nextStep(h, p), { kind: "done" });
});

test("↵ after Copy all's stretch stops at the wait it ended on, never at one already past", () => {
  let p = afterCopyMany(fresh(), r(0, 3), 7);
  assert.equal(nextStep(h, p).kind, "hold");
  p = afterCopyMany(p, r(4, 5), 7);
  assert.equal(nextStep(h, p).kind, "hold");
  assert.equal(nextStep(h, p).wait.after, 5);
});

test("the toast says what the next command waits on", () => {
  assert.equal(waitingOn(h, fresh()), null);
  const p = afterCopyMany(fresh(), r(0, 3), 7);
  assert.equal(waitShort(waitingOn(h, p).text), "CI green on the PR");
  assert.equal(waitShort(h.waits[1].text), "the release workflow publishes 1.4.0 to the registry");
  assert.equal(waitingOn(h, afterCopyMany(p, r(4, 6), 7)), null);
});

test("the overlay makes room for each wait", () => {
  assert.ok(overlayHeight(h) > overlayHeight({ ...h, waits: [] }));
});

test("toast: a wait shows as its own row between the commands it sits between, in order", () => {
  // Five commands with a wait after the fourth, as on the release card: 1 to 4, the wait, then 5.
  const five = { ...h, commands: r(1, 5).map(String), waits: [{ after: 3, text: "CI passes on the PR" }] };
  assert.deepEqual(toastItems(five).map((x) => (x.kind === "wait" ? `wait:${x.wait.text}` : x.i)),
    [0, 1, 2, 3, "wait:CI passes on the PR", 4]);
  // The fixture's seven: rows 1 to 5 and the first wait; the second wait, after row 6, is past what the toast shows.
  assert.deepEqual(toastItems(h).map((x) => (x.kind === "wait" ? `wait:${x.wait.after}` : x.i)), [0, 1, 2, 3, "wait:3", 4]);
  // A wait right after the fifth still shows, before "+ N more".
  const late = { ...h, waits: [{ after: 4, text: "the deploy" }] };
  assert.deepEqual(toastItems(late).map((x) => x.kind), ["command", "command", "command", "command", "command", "wait"]);
});

test("toast: the window grows by one wait row and its gap for each wait it shows", () => {
  const plainFive = { ...h, commands: r(1, 5).map(String), waits: [] };
  const five = { ...plainFive, waits: [{ after: 3, text: "CI passes on the PR" }] };
  assert.equal(frontHeight(five) - frontHeight(plainFive), TOAST.wait + TOAST.rowGap);
  assert.equal(frontHeight(h) - frontHeight({ ...h, waits: [] }), TOAST.wait + TOAST.rowGap);
});
