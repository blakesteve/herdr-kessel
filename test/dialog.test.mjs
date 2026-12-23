// The handoff dialog: the prose before the commands shows whole, under a
// title that's never a sentence cut short; the toast hides while the dialog
// is open and comes back unless every step is done; Earlier goes back one
// handoff on its first press. Every handoff here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHandoff } from "../hook/parse.mjs";
import { OVERLAY, TITLE_LABEL, handoffId, noteClipped, noteMarkdown, noteBody, noteText, overlayHeight, progressOf, shownTitle } from "../mods/kessel/data.js";
import { noteView } from "../mods/kessel/view.js";
import { DIALOG_STALE_MS, dialogAlive, earlierFrom, onOverlayClose, recordsKey, toastPlan, toastStale } from "../mods/kessel/plan.js";

const MD = readFileSync(new URL("./fixtures/corpus/h12-intro-list.md", import.meta.url), "utf8");
const record = (extra = {}) => ({ v: 1, terminal: "t1", at: 1000, cwd: null, branch: null, model: null, ...parseHandoff(MD), ...extra });

test("the prose before the commands: its list and bold kept, the warning included", () => {
  const h = record();
  const md = noteMarkdown(h);
  assert.match(md, /^The new menu screenshots show all four problems fixed:\n- The steep timer stays on one line\.\n/);
  assert.equal(md.split("\n").filter((l) => l.startsWith("- ")).length, 4);
  assert.match(md, /\n\n\*\*Do not merge the release PR yet\.\*\* It holds until the menu PR merges/);
  assert.doesNotMatch(md, /newsletter draft/, "the line after the commands is the closing line, not the note");
  const closed = noteView(h, false);
  assert.equal(closed.markdown, md);
  assert.equal(closed.toggle, "Show all", "it's longer than the closed note, so it can be read whole");
  assert.equal(noteView(h, true).maxLines, OVERLAY.summaryOpenLines);
  assert.equal(noteClipped(h), true);
  // The toast's two lines: the same words in one line, no list markers.
  assert.match(noteText(h), /^The new menu screenshots show all four problems fixed: The steep timer stays on one line\. The price/);
  assert.match(noteText(h), /Do not merge the release PR yet\./);
});

test("the title: the first sentence when it fits the header, else a fixed label, never a cut sentence", () => {
  assert.equal(shownTitle(record()), TITLE_LABEL);
  assert.equal(shownTitle(record({ title: "The menu fixes are ready." })), "The menu fixes are ready.");
  // A wide sentence counts its CJK letters twice: 25 of them don't fit.
  assert.equal(shownTitle(record({ title: "手".repeat(25) })), TITLE_LABEL);
  assert.equal(shownTitle(record({ title: "" })), TITLE_LABEL);
  assert.equal(shownTitle({ ...record(), source: "run", title: "3 Run cards from the demo engineer" }), "3 Run cards from the demo engineer");
});

test("a record from before intro: a summary that was its own long title still shows, under the label", () => {
  const long = "The menu screenshots show all four fixed: the timer, the price, the origin and the tape.";
  const old = { ...record(), title: long, summary: long, intro: undefined };
  assert.equal(shownTitle(old), TITLE_LABEL);
  assert.equal(noteMarkdown(old), long);
  // One that fits says it all in the title, and has no note.
  const short = { ...record(), title: "Done.", summary: "Done.", intro: undefined };
  assert.equal(noteMarkdown(short), "");
  assert.ok(overlayHeight(old) > overlayHeight(short));
});

const plan = (overlayOpen, lastKey = "") => toastPlan({
  visible: [record()], sharing: false, update: null, updateKey: "", undo: null, records: new Map([["t1", record()]]),
  vp: { width: 1600, height: 1000 }, z: 1, lastKey, overlayOpen,
});

test("the toast hides while the dialog is open, and comes back when it closes", () => {
  const shut = plan(true);
  assert.equal(shut.open, null);
  assert.equal(shut.changed, true);
  assert.equal(plan(true, shut.key).changed, false, "it stays shut while the dialog stays open");
  const back = plan(false, shut.key);
  assert.equal(back.changed, true);
  assert.equal(back.open.list.length, 1);
});

test("closing the dialog: every step done retires the handoff; anything left brings its toast back", () => {
  const h = record();
  const fresh = progressOf({}, h);
  const done = { ...fresh, done: [0, 1, 2], next: 3 };
  assert.equal(onOverlayClose({ h, progress: fresh, live: true, paging: false }), null);
  assert.equal(onOverlayClose({ h, progress: { ...fresh, done: [0, 1], next: 2 }, live: true, paging: false }), null);
  assert.equal(onOverlayClose({ h, progress: done, live: true, paging: false }), "retire");
  // Nothing to copy at all: read, and done.
  assert.equal(onOverlayClose({ h: { ...h, commands: [] }, progress: fresh, live: true, paging: false }), "retire");
  // Already dismissed, paging history, or Run cards: nothing to retire.
  assert.equal(onOverlayClose({ h, progress: done, live: false, paging: false }), null);
  assert.equal(onOverlayClose({ h, progress: done, live: true, paging: true }), null);
  assert.equal(onOverlayClose({ h: { ...h, source: "run" }, progress: done, live: true, paging: false }), null);
  assert.equal(onOverlayClose({ h: null, progress: done, live: true, paging: false }), null);
});

test("Earlier, first press: history opens one handoff back from the one shown", () => {
  const a = record({ at: 3000 }), b = record({ at: 2000 }), c = record({ at: 1000 });
  const history = [a, b, c];
  assert.equal(earlierFrom(history, a), handoffId(b));
  assert.equal(earlierFrom(history, b), handoffId(c));
  assert.equal(earlierFrom(history, c), handoffId(c), "the oldest has nothing before it");
  assert.equal(earlierFrom(history, record({ terminal: "t9" })), handoffId(a), "one not in history starts at the newest");
  assert.equal(earlierFrom(history, null), handoffId(a));
  assert.equal(earlierFrom([], a), null);
});

test("recordsKey changes when a handoff arrives or is replaced, not when nothing did", () => {
  const a = new Map([["t1", { terminal: "t1", at: 10 }], ["t2", { terminal: "t2", at: 20 }]]);
  const same = new Map([["t2", { terminal: "t2", at: 20 }], ["t1", { terminal: "t1", at: 10 }]]);
  assert.equal(recordsKey(a), recordsKey(same));
  const arrived = new Map([...a, ["t3", { terminal: "t3", at: 30 }]]);
  assert.notEqual(recordsKey(arrived), recordsKey(a));
  const replaced = new Map([...a, ["t1", { terminal: "t1", at: 40 }]]);
  assert.notEqual(recordsKey(replaced), recordsKey(a));
});

test("a dialog hides the toast only while it beats, so one that died without closing doesn't hide it for good", () => {
  assert.equal(dialogAlive({ id: "o1", beat: 1000 }, 1000 + 2000), true);
  assert.equal(dialogAlive({ id: "o1", beat: 1000 }, 1000 + DIALOG_STALE_MS), false);
  assert.equal(dialogAlive({ id: null, beat: 1000 }, 1000), false);
});

test("a first sentence wrapped over two lines is the title whole, or too long for it, never a fragment", () => {
  const reply = (intro) => `━━━━ HANDOFF · tea-shop ━━━━\n\n${intro}\n\n\`\`\`bash\ngit push\n\`\`\`\n`;
  assert.equal(parseHandoff(reply("The kettle 2.1 is merged and\nthe ticket closed.")).title, "The kettle 2.1 is merged and the ticket closed.");
  const long = parseHandoff(reply("The kettle library's 2.1 is merged, the ticket is closed and\nthe release notes are up on the site."));
  assert.equal(shownTitle(long), "Handoff");
  assert.equal(parseHandoff(reply("- The timer fits.\n- The price moved.")).title, "The timer fits.");
});

test("a toast closes itself unless it carries the token the watcher last published", () => {
  assert.equal(toastStale("1.a", "1.a"), false);
  assert.equal(toastStale("1.a", "2.b"), true, "a newer toast replaced it, or a reload orphaned it");
  assert.equal(toastStale("1.a", null), true, "a dialog opened");
  assert.equal(toastStale(undefined, null), true, "a toast from before tokens");
});

test("when the title is the first sentence, the note starts after it, never repeating it", () => {
  const reply = `━━━━ HANDOFF · kessel ━━━━\n\nAll three dialog fixes are ready.\n\n- **The text before the commands** now shows whole.\n- **The toast** hides while the dialog is open.\n\n\`\`\`bash\ngit push\n\`\`\`\n`;
  const h = { ...parseHandoff(reply), terminal: "t1", at: 1 };
  assert.equal(shownTitle(h), "All three dialog fixes are ready.");
  assert.match(noteMarkdown(h), /^- \*\*The text before the commands\*\* now shows whole\.\n- \*\*The toast\*\*/);
  assert.doesNotMatch(noteText(h), /ready/);
  const wrapped = { ...parseHandoff(reply.replace("All three dialog fixes are ready.", "All three dialog\nfixes are ready. The rest follows.")), terminal: "t1", at: 1 };
  assert.match(noteBody(wrapped), /^The rest follows\./);
  const only = { ...parseHandoff(reply.replace(/\n\n- [^`]*\n\n/, "\n\n")), terminal: "t1", at: 1 };
  assert.equal(noteMarkdown(only), "", "a note that is only the title is no note");
});
