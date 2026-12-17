// Text blocks: a fence tagged text, txt, plaintext, markdown or md in a
// handoff with a banner is an item to copy whole, in order with the
// commands, and never part of what Copy all pastes into a shell.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHandoff } from "../hook/parse.mjs";
import { record } from "../hook/save-handoff.mjs";
import {
  afterCopy, afterCopyMany, copyAllPlan, hasBreaks, isHandoff, isText, nextStep, progressOf, stretchOf, textCount,
} from "../mods/kessel/data.js";
import { compactWords, copyAllHint, itemsLabel } from "../mods/kessel/view.js";

const BANNER = "━━━━ HANDOFF · demo-app ━━━━\n\nDone.\n\n";
const fence = (tag, body) => `\`\`\`${tag}\n${body}\n\`\`\`\n\n`;

test("parse: each text tag is a text item with a banner, kept whole and in order", () => {
  for (const tag of ["text", "txt", "plaintext", "markdown", "md", "TEXT"]) {
    const h = parseHandoff(BANNER + fence("bash", "git push") + fence(tag, "Hi,\n\nit's out.\n") + fence("bash", "gh pr view"));
    assert.deepEqual(h.commands, ["git push", "Hi,\n\nit's out.", "gh pr view"], tag);
    assert.deepEqual(h.kinds, ["command", "text", "command"], tag);
  }
});

test("parse: a handoff with commands alone has no kinds, as before", () => {
  const h = parseHandoff(BANNER + fence("bash", "git push"));
  assert.equal("kinds" in h, false);
});

test("parse: text alone never makes a reply without a banner a handoff, and with commands it's left out", () => {
  assert.equal(parseHandoff("A draft:\n\n" + fence("text", "Hello")), null);
  const h = parseHandoff("Push it:\n\n" + fence("text", "a note") + fence("bash", "git push -u origin demo/x"));
  assert.deepEqual(h.commands, ["git push -u origin demo/x"]);
  assert.equal("kinds" in h, false);
});

test("parse: an empty text block is nothing; the block for the architect stays the architect's", () => {
  assert.deepEqual(parseHandoff(BANNER + fence("text", "  ")).commands, []);
  const h = parseHandoff(BANNER + "Message for the architect:\n\n" + fence("text", "all done") + fence("text", "for the team"));
  assert.deepEqual(h.architect, { kind: "message", text: "all done" });
  assert.deepEqual(h.commands, ["for the team"]);
  assert.deepEqual(h.kinds, ["text"]);
});

test("parse: a wait line before a text block waits for it", () => {
  const h = parseHandoff(BANNER + fence("bash", "git push") + "⏸ Wait: CI green.\n\n" + fence("text", "Shipped."));
  assert.deepEqual(h.waits, [{ after: 0, text: "CI green." }]);
});

test("hook: the record keeps the kinds", () => {
  const input = { last_assistant_message: BANNER + fence("text", "Paste me"), cwd: "/nowhere", session_id: "s1" };
  const r = record(input, "t2", 1, { spaces: () => [], home: "/nowhere", bannerBefore: () => false });
  assert.deepEqual([r.commands, r.kinds], [["Paste me"], ["text"]]);
  assert.equal(isHandoff(r), true);
  // A mod from before text blocks reads only v 1, so it skips this record rather than paste its text into a shell.
  assert.equal(r.v, 2);
  const plain = record({ ...input, last_assistant_message: BANNER + fence("bash", "git push") }, "t2", 1,
    { spaces: () => [], home: "/nowhere", bannerBefore: () => false });
  assert.equal(plain.v, 1);
  assert.equal(isHandoff({ ...r, v: 3 }), false);
});

/** @param {string[]} kinds */
function h(kinds, waits = []) {
  return /** @type {any} */ ({
    v: 1, terminal: "t2", at: 1, app: "demo-app", title: "Done.", summary: "", architect: null, after: "",
    cwd: null, branch: null, model: null, commands: kinds.map((k, i) => `${k}${i}`), kinds, waits,
  });
}

test("isText and textCount: only a text kind is text; a missing or odd kinds is all commands", () => {
  const x = h(["command", "text"]);
  assert.deepEqual([isText(x, 0), isText(x, 1), textCount(x)], [false, true, 1]);
  assert.equal(isText({ ...x, kinds: undefined }, 1), false);
  assert.equal(isText({ ...x, kinds: "text" }, 0), false);
  assert.equal(isText({ ...x, kinds: ["shell", "TEXT"] }, 1), false);
});

test("stretchOf: a text block is a stretch of its own, and ends the commands either side", () => {
  const x = h(["command", "command", "text", "command", "command"], [{ after: 3, text: "w" }]);
  assert.deepEqual(stretchOf(x, 0), { start: 0, end: 1 });
  assert.deepEqual(stretchOf(x, 2), { start: 2, end: 2 });
  assert.deepEqual(stretchOf(x, 3), { start: 3, end: 3 });
  assert.deepEqual(stretchOf(x, 4), { start: 4, end: 4 });
});

test("copyAllPlan: stops before a text block, copies it alone, then goes on after it", () => {
  const x = h(["command", "command", "text", "command"]);
  let p = progressOf({}, x);
  let plan = copyAllPlan(x, p);
  assert.deepEqual([plan.indices, plan.label], [[0, 1], "Copy 2, to the text"]);
  p = afterCopyMany(p, plan.indices, 4);
  plan = copyAllPlan(x, p);
  assert.deepEqual([plan.indices, plan.label], [[2], "Copy the text"]);
  p = afterCopyMany(p, plan.indices, 4);
  plan = copyAllPlan(x, p);
  assert.deepEqual([plan.indices, plan.label], [[3], "Copy 1, after the text"]);
  p = afterCopyMany(p, plan.indices, 4);
  assert.equal(copyAllPlan(x, p).label, "Copied all 4 ✓");
});

test("copyAllPlan: a handoff that is one text block offers it, then says it's copied", () => {
  const x = h(["text"]);
  assert.deepEqual(copyAllPlan(x, progressOf({}, x)), { indices: [0], start: 0, end: 0, label: "Copy the text" });
  assert.equal(copyAllPlan(x, afterCopy(progressOf({}, x), 0, 1)).label, "Copied the text ✓");
});

test("nextStep: ↵ copies a text block like a command", () => {
  const x = h(["text", "command"]);
  assert.deepEqual(nextStep(x, progressOf({}, x)), { kind: "copy", i: 0 });
});

test("hasBreaks: a text block among other items breaks them; one alone doesn't", () => {
  assert.equal(hasBreaks(h(["command", "text"])), true);
  assert.equal(hasBreaks(h(["text"])), false);
  assert.equal(hasBreaks(h(["command", "command"])), false);
});

test("words: the compact line counts texts, the label and the hint say what goes where", () => {
  assert.equal(compactWords(h(["command", "command", "text"])), "Done. · 2 commands · 1 text");
  assert.equal(compactWords(h(["text"])), "Done. · 1 text");
  assert.equal(compactWords(h([])), "Done. · 0 commands");
  assert.equal(itemsLabel(h(["command"])).title, "Run these");
  assert.equal(itemsLabel(h(["command", "text"])).title, "Copy these");
  assert.equal(itemsLabel(h(["text"])).title, "Copy this text");
  assert.equal(itemsLabel(h(["text", "text"])).title, "Copy these");
  assert.match(copyAllHint(false, 1, 1), /not in a shell/);
  assert.match(copyAllHint(true, 1, 3), /never past a wait or a text block/);
  assert.match(copyAllHint(false), /no newline/);
});
