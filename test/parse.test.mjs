import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lastAssistantText, lastModel, modelLabel, parseHandoff, splitFences } from "../hook/parse.mjs";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

test("banner: the app comes from the first line", () => {
  const h = parseHandoff(fixture("a-sent.md"));
  assert.equal(h.app, "demo-app");
});

test("no banner and no command: not a handoff", () => {
  assert.equal(parseHandoff("Done. The tests pass."), null);
  assert.equal(parseHandoff(""), null);
  assert.equal(parseHandoff(null), null);
});

test("no banner, but a command to run: a handoff without one", () => {
  const h = parseHandoff(fixture("no-banner.md"));
  assert.equal(h.banner, false);
  assert.deepEqual(h.apps, []);
  assert.deepEqual(h.commands, ["gh pr merge 12 --merge"]);
  assert.equal(h.title, "PR #12 is open against dev under the right title.");
});

test("a banner under an opening line is found, and the opening leads the summary", () => {
  const h = parseHandoff(fixture("banner-not-first.md"));
  assert.equal(h.banner, true);
  assert.equal(h.app, "demo-app");
  assert.equal(h.summary, "Here's where things stand. Done.");
  assert.deepEqual(h.commands, ["git push"]);
});

test("blank lines before the banner are allowed", () => {
  const h = parseHandoff(`\n\n${fixture("a-sent.md")}`);
  assert.equal(h.app, "demo-app");
});

test("summary: the sentences between the banner and the architect line", () => {
  const h = parseHandoff(fixture("a-sent.md"));
  assert.equal(h.summary, "The steep timer now stops at zero, and the fix is uncommitted on `demo/steep-timer`. Each timer test now runs on a fake clock and logs the ticks it saw when it fails.");
  assert.equal(h.title, "The steep timer now stops at zero, and the fix is uncommitted on `demo/steep-timer`.");
});

test("A: the line sent, without its backticks", () => {
  const h = parseHandoff(fixture("a-sent.md"));
  assert.deepEqual(h.architect, { kind: "sent", line: "demo-app: done" });
});

test("B: the text block after 'Message for the architect:', exactly", () => {
  const h = parseHandoff(fixture("b-message.md"));
  assert.equal(h.architect.kind, "message");
  assert.ok(h.architect.text.startsWith("For the architect\n- Everything is in SHELF_WORDS"));
  assert.ok(h.architect.text.endsWith("- No device check is needed: this only changes order and words."));
  // Its indentation survives.
  assert.ok(h.architect.text.includes("\n  sortedByName, nothingOnTheShelf"));
});

test("B: the message block is not a command", () => {
  const h = parseHandoff(fixture("b-trace.md"));
  assert.equal(h.commands.length, 9);
  assert.ok(h.commands.every((c) => !c.includes("Order of timer ticks")));
});

test("fences in order, each its own text, no trailing newline", () => {
  const h = parseHandoff(fixture("a-sent.md"));
  assert.deepEqual(h.commands, [
    "cd ~/Documents/workspace/demo-app",
    "git add src/timer/SteepTimer.tsx",
    "git add src/timer/SteepTimer.test.tsx",
    'git commit -m "fix(timer): stop the steep timer at zero"',
    "git status --short",
    "git push",
  ]);
});

test("B fixture: the PR title assignment and gh pr create come through whole", () => {
  const h = parseHandoff(fixture("b-message.md"));
  assert.equal(h.commands[6], 'T="feat(shelf): sort the tea shelf by steep time"');
  assert.equal(h.commands[7], 'gh pr create -B main -t "$T" -F ../pr-bodies/demo-app-tea-shelf.md');
});

test("a heredoc commit message stays one command, every line kept", () => {
  const h = parseHandoff(fixture("heredoc.md"));
  assert.equal(h.commands[2], [
    "git commit -F - <<'EOF'",
    "feat(shelf): read each tea's steep time aloud",
    "",
    'Each card reads "{name}: n minutes" to a screen reader.',
    "Nothing else on the shelf changed.",
    "EOF",
  ].join("\n"));
});

test("a 120-character command is kept on one line, whole", () => {
  const h = parseHandoff(fixture("heredoc.md"));
  assert.equal(h.commands[1].length, 120);
  assert.ok(!h.commands[1].includes("\n"));
  assert.ok(h.commands[1].endsWith("src/xy.ts"));
});

test("the line after the commands is kept as 'after'", () => {
  const h = parseHandoff(fixture("a-sent.md"));
  assert.equal(h.after, "`git status --short` should print nothing after the commit.");
});

test("CRLF line endings parse the same", () => {
  const lf = parseHandoff(fixture("heredoc.md"));
  const crlf = parseHandoff(fixture("heredoc.md").replace(/\n/g, "\r\n"));
  assert.deepEqual(crlf, lf);
});

test("tilde fences, longer fences and an indented fence", () => {
  const md = [
    "━━━━ HANDOFF · demo-app ━━━━",
    "",
    "Done.",
    "",
    "~~~bash",
    "echo one",
    "~~~",
    "",
    "````bash",
    "printf '```\\n'",
    "````",
    "",
    "1. A step:",
    "   ```bash",
    "   git push",
    "   ```",
  ].join("\n");
  assert.deepEqual(parseHandoff(md).commands, ["echo one", "printf '```\\n'", "git push"]);
});

test("a fence left open runs to the end", () => {
  const md = "━━━━ HANDOFF · demo-app ━━━━\n\nDone.\n\n```bash\ngit push\n";
  assert.deepEqual(parseHandoff(md).commands, ["git push"]);
});

test("other-language fences, and untagged ones that don't hold commands, are not commands", () => {
  const md = "━━━━ HANDOFF · demo-app ━━━━\n\nDone.\n\n```\nnot me\n```\n\n```js\nnor me\n```\n\n```sh\nyes\n```";
  assert.deepEqual(parseHandoff(md).commands, ["yes"]);
});

test("a handoff with neither A nor B has no architect", () => {
  const md = "━━━━ HANDOFF · demo-app ━━━━\n\nDone.\n\n```bash\ngit push\n```";
  assert.equal(parseHandoff(md).architect, null);
});

test("splitFences keeps a fence's inner blank lines", () => {
  const parts = splitFences("```bash\na\n\nb\n```");
  assert.deepEqual(parts, [{ kind: "fence", tag: "bash", text: "a\n\nb" }]);
});

test("lastAssistantText: the last assistant text in a transcript tail", () => {
  const tail = [
    '{"partial line cut by the tail read',
    JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "first" }] } }),
    JSON.stringify({ type: "user", message: { role: "user", content: "hi" } }),
    JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", name: "Bash" }] } }),
    JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "last" }] } }),
  ].join("\n");
  assert.equal(lastAssistantText(tail), "last");
});

test("model labels", () => {
  assert.equal(modelLabel("claude-opus-5-5"), "Opus 5.5");
  assert.equal(modelLabel("claude-fable-5-2"), "Fable 5.2");
  assert.equal(modelLabel("claude-sonnet-5-5-20261101"), "Sonnet 5.5");
  assert.equal(modelLabel("gpt-x"), "gpt-x");
  assert.equal(modelLabel("<synthetic>"), null);
  assert.equal(modelLabel(null), null);
  const t = JSON.stringify({ type: "assistant", message: { role: "assistant", model: "claude-haiku-5-5", content: [] } });
  assert.equal(lastModel(t), "Haiku 5.5");
});
