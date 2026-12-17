import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOAST, afterCopy, afterCopyAll, clock, doneCount, firstLine, frontHeight, initial, isHandoff,
  overlayHeight, plain, progressOf, readHandoff, shown, toastFrame, toastHeight,
} from "../mods/kessel/data.js";
import { alpha, fontsFor, palette, PALETTE, tileFor } from "../mods/kessel/look.js";

const h = (terminal, at, extra = {}) => ({
  v: 1, terminal, at, app: "demo-app", title: "Done.", summary: "Done.", architect: null,
  commands: ["cd ~/x", "git push"], after: "", cwd: null, branch: null, model: null, ...extra,
});

test("shown: newest first", () => {
  const list = shown([h("t1", 100), h("t2", 300), h("t3", 200)], {});
  assert.deepEqual(list.map((x) => x.terminal), ["t2", "t3", "t1"]);
});

test("shown: a dismissed handoff goes, a newer one from the same agent comes back", () => {
  assert.deepEqual(shown([h("t1", 100)], { t1: 100 }), []);
  assert.equal(shown([h("t1", 200)], { t1: 100 }).length, 1);
});

test("shown: the agent's status never hides a handoff, only dismissing it", () => {
  // shown takes no agents at all: a turn a background task starts can't hide it.
  assert.equal(shown.length, 2);
  assert.deepEqual(shown([h("t1", 100), h("t2", 100)], { t2: 100 }).map((x) => x.terminal), ["t1"]);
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

test("readHandoff: only the versions this mod knows, 1 and 2 (with a text block)", () => {
  assert.ok(readHandoff(JSON.stringify(h("t1", 1))));
  assert.ok(readHandoff(JSON.stringify({ ...h("t1", 1), v: 2, kinds: ["text", "text"] })));
  assert.equal(readHandoff(JSON.stringify({ ...h("t1", 1), v: 3 })), null);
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

test("shown: a reply without a banner sits behind every handoff with one", () => {
  const h = (terminal, at, banner) => ({ terminal, at, banner });
  const list = shown([h("t1", 1, true), h("t2", 3, false), h("t3", 2, undefined), h("t4", 4, false)], {});
  assert.deepEqual(list.map((x) => x.terminal), ["t3", "t1", "t4", "t2"]);
});
