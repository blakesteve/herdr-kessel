// The handoff's own note: the overlay shows a long one's first lines and
// offers Show all, per handoff; the toast shows its start when no architect line
// applies, and never says "No note". Every handoff here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NOTE_MEASURE, OVERLAY, TOAST, clipToLines, frontHeight, noteClipped, noteText, overlayHeight, toastSlot, toastSlotHeight, wrappedLines,
} from "../mods/kessel/data.js";
import { noteView, toastNote } from "../mods/kessel/view.js";
import { canToggleNote, noteOpen, overlayKey, toggleNote } from "../mods/kessel/plan.js";

const LONG = "Moved every decision out of the demo app's glue into pure modules: main.js, ui.js, store.js and updater.js now only "
  + "call the runtime, and plan.js and view.js hold what they decided, with a test for each rule. The coverage run counts every file, "
  + "the floor is set just under what it reaches, and CI runs the tests on every pull request. Nothing a person sees changes. "
  + "The toast and the overlay are built by their own code in a layout test, and their heights are added up and checked against "
  + "what the window is opened at, so a card never crops. Each wait row, each note and each message for the architect is measured.";
const h = (extra = {}) => ({
  v: 1, terminal: "t3", at: 1000, app: "demo-app", title: "Coverage, measured honestly.", summary: LONG, architect: null,
  commands: ["npm test"], after: "", cwd: null, branch: null, model: null, ...extra,
});

test("clipToLines: short text is left whole; long text is cut at a word, with an ellipsis", () => {
  assert.deepEqual(clipToLines("A short note.", NOTE_MEASURE, 3), { text: "A short note.", clipped: false });
  const c = clipToLines(LONG, NOTE_MEASURE, 3);
  assert.equal(c.clipped, true);
  assert.ok(c.text.endsWith("…"));
  assert.ok(LONG.startsWith(c.text.slice(0, -1)), "it's the start of the note, unchanged");
  assert.ok(/\s/.test(LONG[c.text.length - 1]), "cut between words, not inside one");
  assert.ok(wrappedLines(c.text, NOTE_MEASURE.width, NOTE_MEASURE.charPx) <= 3, "and it fits its lines");
});

test("clipToLines: a word longer than the lines is still cut, never left whole", () => {
  const c = clipToLines("x".repeat(500), { width: 100, charPx: 10 }, 2);
  assert.equal(c.clipped, true);
  assert.ok(c.text.length <= 20);
});

test("clipToLines: line breaks count as lines", () => {
  const c = clipToLines("one\ntwo\nthree\nfour", { width: 400, charPx: 10 }, 2);
  assert.deepEqual(c, { text: "one\ntwo…", clipped: true });
});

test("clipToLines: the ellipsis always lands on a line that shows", () => {
  const m = { width: 100, charPx: 10 }; // ten characters a line
  // A paragraph that fills its lines exactly: the "…" takes its last place.
  const full = clipToLines("aaaaaaaaaa\nbbbbbbbbbb\ncc", m, 2);
  assert.equal(full.text, "aaaaaaaaaa\nbbbbbbbbb…");
  assert.ok(wrappedLines(full.text, m.width, m.charPx) <= 2);
  // A paragraph that fit whole, with room left on its line, keeps every word.
  assert.equal(clipToLines("a b c d e f\nzz", { width: 120, charPx: 10 }, 1).text, "a b c d e f…");
  // Filling its line exactly, it gives up its last word to make room.
  assert.equal(clipToLines("a b c d e f\nzz", { width: 110, charPx: 10 }, 1).text, "a b c d e…");
  // A slice that ends between words drops nothing it didn't have to.
  assert.equal(clipToLines("alpha beta gamma delta", m, 1).text, "alpha…");
});

test("noteText: the summary in plain form; none when it only repeats the title", () => {
  assert.equal(noteText(h({ summary: "Moved **every** rule into `plan.js`." })), "Moved every rule into plan.js.");
  assert.equal(noteText(h({ summary: "" })), "");
  assert.equal(noteText(h({ summary: "Same.", title: "Same." })), "");
});

test("overlay: a long note shows its first lines and offers Show all; open, it's whole and offers Show less", () => {
  const x = h();
  assert.equal(noteClipped(x), true);
  const closed = noteView(x, false);
  assert.equal(closed.toggle, "Show all");
  assert.equal(closed.clipped, true);
  assert.equal(closed.markdown, LONG, "the box holds it all; its height shows the first lines");
  assert.equal(closed.maxLines, OVERLAY.summaryLines);
  const open = noteView(x, true);
  assert.deepEqual(open, { markdown: LONG, clipped: false, maxLines: OVERLAY.summaryOpenLines, toggle: "Show less" });
});

test("overlay: a note that fits has no toggle, open or not; no note, nothing", () => {
  const short = h({ summary: "Fixed the toast." });
  assert.deepEqual(noteView(short, false), { markdown: "Fixed the toast.", clipped: false, maxLines: OVERLAY.summaryLines, toggle: null });
  assert.equal(noteView(short, true).toggle, null);
  assert.equal(noteView(h({ summary: "" }), false), null);
  assert.equal(canToggleNote(short), false);
  assert.equal(canToggleNote(null), false);
  assert.equal(canToggleNote(h()), true);
});

test("overlay: the Show all row adds to the overlay's height only when the note is cut", () => {
  const short = h({ summary: "Fixed the toast." });
  const withRow = overlayHeight(h());
  const three = h({ summary: "x ".repeat(200) }); // 400 characters: five lines, not cut
  assert.equal(noteClipped(three), false);
  const threeLines = overlayHeight(three);
  assert.ok(withRow > threeLines, "a cut note needs its toggle row");
  assert.ok(overlayHeight(short) < threeLines);
});

test("overlay: a note opens whole, and Show less is per handoff, so it resets on another", () => {
  const a = h(), b = h({ terminal: "t4" });
  let id = null;
  assert.equal(noteOpen(id, a), true, "open as it starts, so a warning in it shows");
  id = toggleNote(id, a);
  assert.equal(noteOpen(id, a), false, "Show less closes it");
  assert.equal(noteOpen(id, b), true, "another handoff's note starts open");
  assert.equal(noteOpen(id, h({ at: 2000 })), true, "so does the same agent's next handoff");
  assert.equal(toggleNote(id, a), null, "Show all opens it again");
  assert.equal(noteOpen(id, null), false);
});

test("overlay: S toggles the note from the keyboard", () => {
  assert.deepEqual(overlayKey("s"), { kind: "toggleNote" });
});

test("toast: A and B stay as they are", () => {
  const sent = h({ architect: { kind: "sent", line: "kessel: done on demo/branch" } });
  assert.deepEqual(toastNote(sent), { kind: "sent", line: "kessel: done on demo/branch" });
  const msg = h({ architect: { kind: "message", text: "Paste this to the architect." } });
  assert.deepEqual(toastNote(msg), { kind: "message", text: "Paste this to the architect." });
  assert.equal(toastSlotHeight(sent), TOAST.line);
});

test("toast: no architect line shows the handoff's own words, two lines at most, cut with an ellipsis", () => {
  const n = toastNote(h());
  assert.equal(n.kind, "note");
  assert.equal(n.lines, 2);
  assert.ok(n.text.endsWith("…"));
  assert.ok(LONG.startsWith(n.text.slice(0, -1)));
  assert.doesNotMatch(n.text, /No note/);
  assert.deepEqual(toastNote(h({ summary: "Fixed the toast." })), { kind: "note", text: "Fixed the toast.", lines: 1 });
});

test("toast: no architect line and no note drops the slot, and its height", () => {
  const bare = h({ summary: "" });
  assert.equal(toastSlot(bare), null);
  assert.equal(toastNote(bare), null);
  assert.equal(frontHeight(h({ summary: "Fixed the toast." })) - frontHeight(bare), TOAST.gap + 2 * TOAST.notePad + TOAST.noteLine);
  assert.equal(frontHeight(h()) - frontHeight(bare), TOAST.gap + 2 * TOAST.notePad + 2 * TOAST.noteLine);
});
