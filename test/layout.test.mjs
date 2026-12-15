// The window kessel opens against the card ui.js draws in it: the toast's
// height (frontHeight, toastHeight) and the overlay's (overlayHeight) are
// sums kept by hand beside the view, and a card taller than its window is
// cut off at the top. ui.js builds each card here, through a recorder that
// stands in for gpui (test/layout/gpui.mjs), and the recorder adds up what
// it drew: every box of a set height, the gaps, padding and borders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./layout/hooks.mjs", import.meta.url));
const { heightOf } = await import("./layout/gpui.mjs");
const { overlayCard, toastStack } = await import("../mods/kessel/ui.js");
const { afterCopy, overlayHeight, progressOf, toastHeight } = await import("../mods/kessel/data.js");
const { PALETTE } = await import("../mods/kessel/look.js");

const F = { ui: "Inter", mono: "Mono" };
const noop = () => {};
const TOAST_ON = {
  flash: null, open: noop, dismiss: noop, copy: noop, copyAll: noop, copyMessage: noop, openUpdate: noop, dismissUpdate: noop,
  scenes: true, undo: null, undoDismiss: noop, logos: {},
};
const OVERLAY_ON = {
  flash: null, height: null, barWidth: 400, copy: noop, copyAll: noop, copyMessage: noop, pick: noop, dismiss: noop,
  scenes: true, live: true, earlierCount: 0, openHistory: noop, pager: null, results: null, noteOpen: false, toggleNote: noop, logos: {},
};

const cmds = (n) => Array.from({ length: n }, (_, i) => `step ${i + 1}`);
/** A handoff with `n` commands and these waits; the title says it all unless `summary` is given. */
const handoff = (n, waits = [], extra = {}) => ({
  v: 1, terminal: "t7", at: 1000, app: "demo-app", title: "Done.", summary: "Done.", architect: null,
  commands: cmds(n), waits, after: "", cwd: null, branch: "demo/branch", model: null, ...extra,
});
const mid = { after: 3, text: "CI passes on the PR" };
const closing = (n) => ({ after: n - 1, text: "the deploy finishes" });

const CASES = [
  ["no waits", handoff(5)],
  ["a wait between commands", handoff(5, [mid])],
  ["a closing wait", handoff(5, [closing(5)])],
  ["a wait between and a closing wait", handoff(5, [mid, closing(5)])],
  ["over five commands, waits shown and not", handoff(8, [{ after: 1, text: "a" }, { after: 4, text: "b" }, closing(8)])],
  ["three commands and a closing wait", handoff(3, [{ after: 0, text: "a" }, closing(3)])],
  ["no commands", handoff(0)],
  ["a note, both waits", handoff(5, [mid, closing(5)], {
    summary: "Done. The README has a new section on brewing, and docs has two pages to paste in, with the steep times and the cups.",
  })],
  ["messaged the architect, both waits", handoff(5, [mid, closing(5)], { architect: { kind: "sent", line: "demo-app: done" } })],
  ["a message for the architect, both waits", handoff(5, [mid, closing(5)], { architect: { kind: "message", text: "A note.\nTwo lines." } })],
  ["an after line and a closing wait", handoff(4, [closing(4)], { after: "`git status --short` should print nothing." })],
];

for (const [name, h] of CASES) {
  test(`the toast's window fits its card exactly: ${name}`, () => {
    for (const pr of [progressOf({}, h), h.commands.reduce((p, _c, i) => afterCopy(p, i, h.commands.length), progressOf({}, h))]) {
      assert.equal(heightOf(toastStack([h], null, () => pr, PALETTE, F, TOAST_ON)), toastHeight([h]));
    }
  });

  test(`the overlay's height fits its card exactly: ${name}`, () => {
    // The overlay's note is text, wrapped by Herdr; it's measured in notes.test.mjs. Here the title says it all.
    const plain = { ...h, summary: h.title };
    assert.equal(heightOf(overlayCard(plain, [], progressOf({}, plain), PALETTE, F, OVERLAY_ON)), overlayHeight(plain));
  });
}

test("the toast stack: older cards and the front one together", () => {
  const list = [handoff(5, [mid, closing(5)]), handoff(2), handoff(3, [closing(3)])];
  assert.equal(heightOf(toastStack(list, null, (h) => progressOf({}, h), PALETTE, F, TOAST_ON)), toastHeight(list));
});
