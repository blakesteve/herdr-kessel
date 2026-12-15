// The parser reads handoffs loosely, as agents write them (hook/parse.mjs):
// the banner a line or two down and drawn other ways, several apps, waits
// written as prose, several commands in one block, and replies with no
// banner that still hold a command to run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BANNER_LINES, bannerApp, cdTarget, commandsIn, inlineCommand, parseHandoff, proseWait, splitApps } from "../hook/parse.mjs";
import { copyAllPlan } from "../mods/kessel/data.js";

test("banner variants: rules, separators, case and spacing", () => {
  const ok = {
    "━━━━ HANDOFF · demo-app ━━━━": "demo-app",
    "━━ HANDOFF · demo-app ━━": "demo-app",
    "━━━━ HANDOFF · demo-app": "demo-app",
    "━━━━HANDOFF·demo-app━━━━": "demo-app",
    "━━━━  HANDOFF  ·  demo-app  ━━━━": "demo-app",
    "━━━━ Handoff · demo-app ━━━━": "demo-app",
    "━━━━ handoff · demo-app ━━━━": "demo-app",
    "━━━━ HANDOFF: demo-app ━━━━": "demo-app",
    "━━━━ HANDOFF • demo-app ━━━━": "demo-app",
    "━━━━ HANDOFF | demo-app ━━━━": "demo-app",
    "━━━━ HANDOFF — demo-app ━━━━": "demo-app",
    "━━━━ HANDOFF demo-app ━━━━": "demo-app",
    "──── HANDOFF · demo-app ────": "demo-app",
    "════ HANDOFF · demo-app ════": "demo-app",
    "———— HANDOFF · demo-app ————": "demo-app",
    "---- HANDOFF · demo-app ----": "demo-app",
    "==== HANDOFF: demo-app ====": "demo-app",
    "**━━━━ HANDOFF · demo-app ━━━━**": "demo-app",
    "## ━━━━ HANDOFF · demo-app ━━━━": "demo-app",
    "━━━━ HANDOFF · **demo-app** ━━━━": "demo-app",
    "━━━━ HANDOFF · Demo App ━━━━": "Demo App",
    "━━━━ HANDOFF ━━━━": "",
  };
  for (const [line, app] of Object.entries(ok)) assert.equal(bannerApp(line), app, line);
  const no = [
    "HANDOFF · demo-app", // no rule
    "Handoff: demo-app is ready", // prose
    "-- HANDOFF · demo-app --", // an ASCII rule of two
    "---- HANDOFF demo-app ----", // an ASCII rule needs a separator
    "━━━━ HANDOFFS · demo-app ━━━━",
    "`━━━━ HANDOFF · demo-app ━━━━`", // quoted as code
    "> ━━━━ HANDOFF · demo-app ━━━━", // quoted
    "━━━━━━━━━━━━",
    "",
  ];
  for (const line of no) assert.equal(bannerApp(line), null, line);
});

test("apps: +, &, commas and 'and' split; a name with a space stays whole", () => {
  assert.deepEqual(splitApps("demo-app + tea-shop"), ["demo-app", "tea-shop"]);
  assert.deepEqual(splitApps("demo-app and tea-shop"), ["demo-app", "tea-shop"]);
  assert.deepEqual(splitApps("demo-app, tea-shop and Kettle Works"), ["demo-app", "tea-shop", "Kettle Works"]);
  assert.deepEqual(splitApps("demo-app & demo-app"), ["demo-app"]);
  assert.deepEqual(splitApps("Demo App"), ["Demo App"]);
  assert.deepEqual(splitApps(""), []);
  const h = parseHandoff("━━━━ HANDOFF · demo-app + tea-shop ━━━━\n\nBoth bumped.\n\n```bash\ngit push\n```");
  assert.deepEqual(h.apps, ["demo-app", "tea-shop"]);
  assert.equal(h.app, "demo-app + tea-shop");
});

test(`the banner may sit on any of the first ${BANNER_LINES} non-empty lines, above any fence`, () => {
  const body = "\n\nDone.\n\n```bash\ngit push\n```";
  const banner = "━━━━ HANDOFF · demo-app ━━━━";
  assert.equal(parseHandoff(`${banner}${body}`).banner, true);
  assert.equal(parseHandoff(`One line first.\n\n${banner}${body}`).banner, true);
  assert.equal(parseHandoff(`One line.\n\n**A second, in bold.**\n${banner}${body}`).banner, true);
  // Further down, or under a fence, it's a section of a longer reply: no banner, and the reply
  // counts only for its commands.
  const deep = parseHandoff(`One.\nTwo.\nThree.\n${banner}${body}`);
  assert.equal(deep.banner, false);
  assert.equal(parseHandoff(`One.\nTwo.\nThree.\n${banner}\n\nDone, nothing to run.`), null);
  assert.equal(parseHandoff(`\`\`\`text\nexample\n\`\`\`\n${banner}\n\nDone.`), null);
});

test("a second banner further down adds its apps, and isn't text", () => {
  const md = [
    "━━━━ HANDOFF · demo-app ━━━━",
    "Two branches to cut.",
    "```bash",
    "cd ~/Documents/workspace/demo-app && git switch -c demo/one",
    "```",
    "━━━━ HANDOFF · tea-shop ━━━━",
    "```bash",
    "cd ~/Documents/workspace/tea-shop && git switch -c demo/two",
    "```",
  ].join("\n");
  const h = parseHandoff(md);
  assert.deepEqual(h.apps, ["demo-app", "tea-shop"]);
  assert.equal(h.commands.length, 2);
  assert.equal(h.after, "");
});

test("prose waits: the phrases matched, and lead-ins that aren't waits", () => {
  for (const line of [
    "Once CI is green:", "**Once CI is green:**", "After the PR merges:", "After merge:", "When the checks pass:",
    "As soon as it deploys:", "Wait for the preview:", "Then, once it's merged:", "CI green, then:", "- Once CI passes:",
  ]) assert.equal(proseWait(line), true, line);
  for (const line of [
    "Here's the release:", "Then run:", "Release commands:", "In the repo:", "Now that #7 is merged:",
    "Once CI is green", "Merge it:", `Once ${"x".repeat(90)}:`, "",
  ]) assert.equal(proseWait(line), false, line);
});

test("a prose wait right above a command stops Copy all there, like a ⏸ Wait line", () => {
  const md = [
    "━━━━ HANDOFF · demo-app ━━━━",
    "Ready.",
    "```bash",
    "gh pr create --fill",
    "```",
    "Once CI is green:",
    "```bash",
    "gh pr merge --merge",
    "```",
  ].join("\n");
  const h = parseHandoff(md);
  assert.deepEqual(h.waits, [{ after: 0, text: "Once CI is green" }]);
  assert.equal(copyAllPlan(h, { at: 0, next: 0, done: [] }).indices.length, 1);
});

test("a lead-in above the first command, or with text between it and the command, is no wait", () => {
  const first = parseHandoff("━━━━ HANDOFF · demo-app ━━━━\nReady.\n\nOnce CI is green:\n```bash\ngh pr merge\n```");
  assert.deepEqual(first.waits, []);
  const md = "━━━━ HANDOFF · demo-app ━━━━\nReady.\n```bash\ngit push\n```\nHere's the release:\n```bash\nnpm publish\n```";
  assert.deepEqual(parseHandoff(md).waits, []);
});

test("one fence, several commands: prompts and comments off, blank lines dropped", () => {
  assert.deepEqual(commandsIn("$ cd ~/x\n# then push\n\n$ git push\n$ gh pr create --fill"), ["cd ~/x", "git push", "gh pr create --fill"]);
  assert.deepEqual(commandsIn("cd ~/x\n# then push\n\ngit push"), ["cd ~/x", "git push"]);
});

test("in a block with prompts, a line without one is output, not a command", () => {
  assert.deepEqual(commandsIn("$ git status --short\n M a.js\n?? b.js\n$ git push"), ["git status --short", "git push"]);
});

test("an open $( or backtick keeps its lines together", () => {
  const sub = "NOTES=$(\n  git log --oneline v1..HEAD\n)";
  assert.deepEqual(commandsIn(`${sub}\ngh release create v2 --notes "$NOTES"`), [sub, 'gh release create v2 --notes "$NOTES"']);
  const tick = "echo `git rev-parse\nHEAD`";
  assert.deepEqual(commandsIn(`${tick}\ngit push`), [tick, "git push"]);
  const quoted = "git commit -m \"$(cat <<'EOF'\nfeat: one\n\nbody (with a paren\nEOF\n)\"";
  assert.deepEqual(commandsIn(`${quoted}\ngit push`), [quoted, "git push"]);
});

test("a here-string and a shift are not heredocs; a heredoc's body is never shell", () => {
  assert.deepEqual(commandsIn("git commit -F - <<<wip\ngit push"), ["git commit -F - <<<wip", "git push"]);
  assert.deepEqual(commandsIn("echo $((1<<FLAG))\ngit push"), ["echo $((1<<FLAG))", "git push"]);
  const doc = "git commit -F - <<'EOF'\nfix: one\n\nfor the record, if it breaks\nEOF";
  assert.deepEqual(commandsIn(`${doc}\ngit push`), [doc, "git push"]);
});

test("a wait written as a comment between a block's commands is a wait", () => {
  const h = parseHandoff("━━━━ HANDOFF · demo-app ━━━━\nReady.\n```bash\ngit push\n# wait for CI green\ngh pr merge 3\n```");
  assert.deepEqual(h.commands, ["git push", "gh pr merge 3"]);
  assert.deepEqual(h.waits, [{ after: 0, text: "wait for CI green" }]);
  const plain = parseHandoff("━━━━ HANDOFF · demo-app ━━━━\nReady.\n```bash\ngit push\n# and open the PR\ngh pr create\n```");
  assert.deepEqual(plain.waits, []);
});

test("a prose wait above a line of inline code is a wait", () => {
  const h = parseHandoff("━━━━ HANDOFF · demo-app ━━━━\nReady.\n```bash\ngit push\n```\nOnce CI is green:\n\n`gh pr merge 3 --squash`");
  assert.deepEqual(h.commands, ["git push", "gh pr merge 3 --squash"]);
  assert.deepEqual(h.waits, [{ after: 0, text: "Once CI is green" }]);
});

test("a line continued with a backslash, &&, || or a pipe stays one command", () => {
  assert.deepEqual(commandsIn("gh pr create \\\n  --fill\ngit status"), ["gh pr create \\\n  --fill", "git status"]);
  assert.deepEqual(commandsIn("git pull &&\n  npm ci\nnpm test"), ["git pull &&\n  npm ci", "npm test"]);
});

test("a heredoc and a quote over several lines stay one command, every line kept", () => {
  const doc = "git commit -F - <<'EOF'\nfeat: one\n\n# not a comment\nEOF";
  assert.deepEqual(commandsIn(`${doc}\ngit push`), [doc, "git push"]);
  const quoted = 'git commit -m "feat: one\n\nbody"';
  assert.deepEqual(commandsIn(`${quoted}\ngit push`), [quoted, "git push"]);
});

test("a loop, an if or a function keeps the whole block as one command", () => {
  const loop = "for f in a b; do\n  echo $f\ndone\ngit push";
  assert.deepEqual(commandsIn(loop), [loop]);
});

test("sh, shell and zsh fences hold commands; untagged ones only when they look like commands", () => {
  for (const tag of ["sh", "shell", "zsh", "bash"]) {
    assert.deepEqual(parseHandoff(`━━━━ HANDOFF · demo-app ━━━━\nDone.\n\`\`\`${tag}\ngit push\n\`\`\``).commands, ["git push"], tag);
  }
  const untagged = (body) => parseHandoff(`━━━━ HANDOFF · demo-app ━━━━\nDone.\n\`\`\`\n${body}\n\`\`\``).commands;
  assert.deepEqual(untagged("$ make tea\n$ ls"), ["make tea", "ls"]);
  assert.deepEqual(untagged("git push\ngh pr create --fill"), ["git push", "gh pr create --fill"]);
  assert.deepEqual(untagged(" M README.md\n?? notes.md"), []);
  assert.deepEqual(untagged("git push\nOn branch main"), []);
});

test("a line that is only an inline command is one; one named in a sentence isn't", () => {
  assert.equal(inlineCommand("`cd ~/Documents/workspace/demo-app && git switch dev && git pull`"), "cd ~/Documents/workspace/demo-app && git switch dev && git pull");
  assert.equal(inlineCommand("- `git push`"), "git push");
  assert.equal(inlineCommand("1. `gh pr merge 12 --merge`"), "gh pr merge 12 --merge");
  assert.equal(inlineCommand("Clear it with `git pull`."), null);
  assert.equal(inlineCommand("`git pull` clears it"), null);
  assert.equal(inlineCommand("`ls -la`"), null); // not a known runner
  assert.equal(inlineCommand("`cd src`"), null); // cd only into a path from ~/ or /
  assert.equal(inlineCommand("`npm`"), "npm");
});

test("no banner, an inline command: a handoff titled by its first line", () => {
  const md = "Here's what's open, most important first.\n\n1. The demo branch is merged.\n\n`cd ~/Documents/workspace/demo-app && git switch main && git pull`\n\nNothing else today.";
  const h = parseHandoff(md);
  assert.equal(h.banner, false);
  assert.equal(h.title, "Here's what's open, most important first.");
  assert.deepEqual(h.commands, ["cd ~/Documents/workspace/demo-app && git switch main && git pull"]);
});

test("the folder a command moves into", () => {
  assert.equal(cdTarget("cd ~/Documents/workspace/demo-app && git pull"), "~/Documents/workspace/demo-app");
  assert.equal(cdTarget('cd "/tmp/a b"; ls'), "/tmp/a b");
  assert.equal(cdTarget("git pull"), null);
});
