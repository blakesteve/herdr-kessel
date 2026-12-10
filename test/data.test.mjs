import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SAME_TURN_MS, TOAST, afterCopy, afterCopyAll, clock, doneCount, firstLine, frontHeight, initial, isHandoff,
  movedOn, overlayHeight, plain, progressOf, readHandoff, shown, toastFrame, toastHeight,
} from "../mod/data.js";
import { alpha, fontsFor, palette, PALETTE, tileFor } from "../mod/look.js";

const h = (terminal, at, extra = {}) => ({
  v: 1, terminal, at, app: "demo-app", title: "Done.", summary: "Done.", architect: null,
  commands: ["cd ~/x", "git push"], after: "", cwd: null, branch: null, model: null, ...extra,
});

test("shown: newest first", () => {
  const list = shown([h("t1", 100), h("t2", 300), h("t3", 200)], [], {});
  assert.deepEqual(list.map((x) => x.terminal), ["t2", "t3", "t1"]);
});

test("shown: a dismissed handoff goes, a newer one from the same agent comes back", () => {
  assert.deepEqual(shown([h("t1", 100)], [], { t1: 100 }), []);
  assert.equal(shown([h("t1", 200)], [], { t1: 100 }).length, 1);
});

test("movedOn: the turn that wrote the handoff never counts, whichever lands first", () => {
  const x = h("t1", 10_000);
  // Still working when the hook wrote: that working began before the handoff.
  assert.equal(movedOn(x, { address: "t1", status: "working", since: 5_000 }), false);
  // Done a moment after the hook wrote.
  assert.equal(movedOn(x, { address: "t1", status: "done", since: 10_500 }), false);
  // Looked at: idle, `since` unchanged.
  assert.equal(movedOn(x, { address: "t1", status: "idle", since: 10_500 }), false);
});

test("movedOn: the agent's next turn hides it", () => {
  const x = h("t1", 10_000);
  assert.equal(movedOn(x, { address: "t1", status: "working", since: 12_000 }), true);
  // Herdr was closed through the next turn: done long after.
  assert.equal(movedOn(x, { address: "t1", status: "done", since: 10_000 + SAME_TURN_MS + 1 }), true);
  assert.equal(movedOn(x, undefined), false);
  assert.equal(movedOn(x, { address: "t1", status: "working", since: null }), false);
});

test("shown: uses each agent's own status", () => {
  const agents = [{ address: "t1", status: "working", since: 500 }, { address: "t2", status: "done", since: 150 }];
  assert.deepEqual(shown([h("t1", 100), h("t2", 100)], agents, {}).map((x) => x.terminal), ["t2"]);
});

test("progress: copying lights the next, Copy all marks every one", () => {
  const x = h("t1", 1, { commands: ["a", "b", "c"] });
  let p = progressOf({}, x);
  assert.deepEqual(p, { at: 1, next: 0, done: [] });
  p = afterCopy(p, 0, 3);
  assert.deepEqual(p, { at: 1, next: 1, done: [0] });
  p = afterCopy(p, 2, 3);
  assert.deepEqual(p, { at: 1, next: 3, done: [0, 2] });
  assert.equal(doneCount(p, 3), 2);
  assert.deepEqual(afterCopyAll(p, 3).done, [0, 1, 2]);
});

test("progress: an older handoff's progress doesn't carry over", () => {
  const x = h("t1", 2);
  assert.deepEqual(progressOf({ t1: { at: 1, next: 2, done: [0, 1] } }, x), { at: 2, next: 0, done: [] });
});

test("readHandoff: only this version's records", () => {
  assert.ok(readHandoff(JSON.stringify(h("t1", 1))));
  assert.equal(readHandoff(JSON.stringify({ ...h("t1", 1), v: 2 })), null);
  assert.equal(readHandoff("{"), null);
  assert.equal(isHandoff({ ...h("t1", 1), commands: [1] }), false);
});

test("labels", () => {
  assert.equal(initial("demo-app"), "D");
  assert.equal(initial("--"), "·");
  assert.deepEqual(firstLine("git commit -F - <<'EOF'\na\nEOF\n"), { text: "git commit -F - <<'EOF'", more: 2 });
  assert.equal(plain("on `demo/x`, **now**"), "on demo/x, now");
  assert.match(clock(new Date(2026, 11, 9, 18, 5).getTime()), /^6:05 PM$/);
  assert.match(clock(new Date(2026, 11, 9, 0, 30).getTime()), /^12:30 AM$/);
});

test("toast sizes add up: five rows at most, three cards behind", () => {
  const four = h("t1", 1, { commands: ["a", "b", "c", "d"] });
  const nine = h("t1", 1, { commands: Array(9).fill("x") });
  assert.ok(frontHeight(nine) > frontHeight(four));
  assert.equal(frontHeight(nine) - frontHeight(h("t1", 1, { commands: Array(5).fill("x") })), TOAST.rowGap + TOAST.more);
  const list = [four, h("t2", 1), h("t3", 1), h("t4", 1), h("t5", 1)];
  assert.equal(toastHeight(list), frontHeight(four) + 3 * (TOAST.compact + TOAST.compactGap));
  assert.equal(toastHeight([]), 0);
});

test("toastFrame: bottom right, scaled by zoom", () => {
  const f = toastFrame({ width: 1920, height: 1050 }, 400, 1);
  assert.deepEqual(f, { width: 460, height: 400, at: { x: 1920 - 460 - TOAST.right, y: 1050 - 400 - TOAST.bottom } });
  const z = toastFrame({ width: 1920, height: 1050 }, 400, 1.5);
  assert.equal(z.width, 690);
  assert.equal(z.at.y, 1050 - 600 - TOAST.bottom * 1.5);
});

test("overlayHeight grows with commands and a B message", () => {
  const a = overlayHeight(h("t1", 1));
  const more = overlayHeight(h("t1", 1, { commands: Array(6).fill("x") }));
  const b = overlayHeight(h("t1", 1, { architect: { kind: "message", text: "a\nb\nc" } }));
  assert.ok(more > a && b > a);
});

test("palette: kessel's own without scruffyherdr, the scene's warm tone with it", () => {
  assert.equal(palette({ background: "#0d1117" }, null).warm, PALETTE.warm);
  const kit = { scene: "tatooine", dark: { orange: "#fd9f01" }, light: { orange: "#b35900" } };
  const p = palette({ background: "#0d1117" }, kit);
  assert.equal(p.warm, "#fd9f01");
  assert.equal(p.warmEdge, "#fd9f0180");
  assert.equal(palette({ background: "#0d1117" }, { dark: { orange: "red" } }).warm, PALETTE.warm);
  assert.equal(alpha("#000000", 0.5), "#00000080");
  assert.equal(tileFor("demo-app"), tileFor("demo-app"));
});

test("fonts: Inter when loaded, else the UI font, else Geist", () => {
  assert.deepEqual(fontsFor(["Inter", "JetBrains Mono"], {}), { ui: "Inter", mono: "JetBrains Mono" });
  assert.equal(fontsFor([], { ui_font: "Geist" }).ui, "Geist");
  assert.equal(fontsFor([], {}).ui, "Geist");
});
