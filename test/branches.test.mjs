// The paths the other tests left out: look.js's fallbacks, the hook's git
// branch (worktrees, detached), its Run-report check, its history pruning,
// and the update dialog's rarer states. All invented; nothing reads the
// machine's own git or config.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PALETTE, alpha, fontsFor, isLight, palette, tileFor } from "../mods/kessel/look.js";
import { HISTORY_MAX, gitBranch, historyName, isReply, keepInHistory, record } from "../hook/save-handoff.mjs";
import { dialogWords } from "../mods/kessel/update.js";

test("look: a missing app still gets a tile; bad colors are left as they are", () => {
  assert.equal(tileFor(undefined), tileFor(""));
  assert.equal(isLight(undefined), false);
  assert.equal(isLight("not a color"), false);
  assert.equal(isLight("#ffffff"), true);
  assert.equal(isLight("#101018"), false);
  assert.equal(alpha("red", 0.5), "red");
  assert.equal(alpha("#000000", 2), "#000000ff", "alpha is clamped to 1");
  assert.equal(alpha("#000000", -1), "#00000000", "and to 0");
});

test("palette: scruffyherdr's dark tone wins; a light theme's own tone is the fallback; a bad tone is ignored", () => {
  const dark = { dark: { orange: "#ff8800" }, light: { orange: "#aa5500" } };
  assert.equal(palette({ background: "#ffffff" }, dark).warm, "#ff8800");
  assert.equal(palette({ background: "#ffffff" }, { light: { orange: "#aa5500" } }).warm, "#aa5500");
  assert.equal(palette({ background: "#101018" }, { light: { orange: "#aa5500" } }).warm, PALETTE.warm);
  assert.equal(palette(null, { dark: { orange: "orange" } }).warm, PALETTE.warm);
  assert.equal(palette(undefined, null).warmEdge, PALETTE.warmEdge);
  const p = palette(null, dark);
  assert.equal(p.warmWash, "#ff88001a");
  assert.equal(p.warmEdge, "#ff880080");
});

test("fonts: Inter and JetBrains Mono when loaded, else the person's fonts, else Herdr's", () => {
  assert.deepEqual(fontsFor(["Inter", "JetBrains Mono"], {}), { ui: "Inter", mono: "JetBrains Mono" });
  assert.deepEqual(fontsFor([], { ui_font: "Avenir", font: "Menlo" }), { ui: "Avenir", mono: "Menlo" });
  assert.deepEqual(fontsFor([], {}), { ui: "Geist", mono: "JetBrains Mono" });
  assert.deepEqual(fontsFor([], { ui_font: 3, font: null }), { ui: "Geist", mono: "JetBrains Mono" });
});

test("isReply: a prompt that isn't text is still a reply (it clears the handoff)", () => {
  assert.equal(isReply(undefined), true);
  assert.equal(isReply("  [herdr-kit] ▶ Run finished"), false);
  assert.equal(isReply("go on"), true);
  // Another agent's hc send, an engineer reporting to its architect, isn't the person's reply.
  assert.equal(isReply('<hc from="t2">demo-app: done</hc>'), false);
  assert.equal(isReply("a reply that mentions <hc from=\"t2\"> later"), true);
});

test("isReply: a long prompt wrapped in a pasted_content tag is judged by what it wraps", () => {
  const wrap = (s) => `\n\n<pasted_content id="0a1b">\n${s}\n</pasted_content id="0a1b">`;
  // A long hc send arrives wrapped; it still isn't the person's reply.
  assert.equal(isReply(wrap('<hc from="t3">demo-app: done, ready for review</hc>')), false);
  assert.equal(isReply('<pasted_content id="0a1b"><hc from="t3">demo-app: done</hc></pasted_content id="0a1b">'), false);
  assert.equal(isReply(wrap("[herdr-kit] ▶ Run finished: exit 0")), false);
  // Text a person pastes is a reply.
  assert.equal(isReply(wrap("branch cut, go ahead")), true);
  assert.equal(isReply(wrap("thanks, and <hc from=\"t3\"> said it was done")), true);
});

/** A scratch folder, removed after `fn`. @param {(dir: string) => void} fn */
function inTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), "kessel-branches-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("gitBranch: a repo's branch, a worktree's through its .git file, detached is none, no repo is none", () => {
  inTemp((dir) => {
    const repo = join(dir, "demo-app");
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(join(repo, "src", "deep"), { recursive: true });
    writeFileSync(join(repo, ".git", "HEAD"), "ref: refs/heads/demo/feature\n");
    assert.equal(gitBranch(join(repo, "src", "deep")), "demo/feature");

    const wt = join(dir, "demo-app-wt");
    const wtGit = join(repo, ".git", "worktrees", "wt");
    mkdirSync(wt);
    mkdirSync(wtGit, { recursive: true });
    writeFileSync(join(wtGit, "HEAD"), "ref: refs/heads/demo/other\n");
    writeFileSync(join(wt, ".git"), `gitdir: ${wtGit}\n`);
    assert.equal(gitBranch(wt), "demo/other");

    writeFileSync(join(repo, ".git", "HEAD"), "0123456789abcdef0123456789abcdef01234567\n");
    assert.equal(gitBranch(repo), null, "detached");
  });
  assert.equal(gitBranch(""), null);
  assert.equal(gitBranch(undefined), null);
  assert.equal(gitBranch("/"), null);
});

test("record: a session id when the hook gives one, and no transcript is no model", () => {
  const msg = "━━━━ HANDOFF · demo-app ━━━━\n\nDone.\n\n```bash\nnpm test\n```\n";
  const r = record({ last_assistant_message: msg, session_id: "s-1", transcript_path: 7, cwd: "/nowhere" }, "t9", 1000);
  assert.equal(r.session_id, "s-1");
  assert.equal(r.model, null);
  assert.equal(record({ last_assistant_message: msg, cwd: "/nowhere" }, "t9", 1000).session_id, null);
});

test("keepInHistory: keeps the newest, prunes past the cap", () => {
  inTemp((dir) => {
    const now = new Date(2026, 11, 10).getTime();
    for (let i = 0; i < HISTORY_MAX + 3; i++) keepInHistory(dir, { terminal: "t1", at: now + i * 1000, v: 1 });
    const names = readdirSync(join(dir, "history"));
    assert.equal(names.length, HISTORY_MAX);
    assert.ok(names.includes(historyName({ terminal: "t1", at: now + (HISTORY_MAX + 2) * 1000 })));
    assert.ok(!names.includes(historyName({ terminal: "t1", at: now })));
  });
});

test("update dialog: no clone, no signal, and a check it doesn't know", () => {
  assert.equal(dialogWords({ check: { kind: "none" } }).title, "No clone to update");
  const off = dialogWords({ check: { kind: "offline" } });
  assert.equal(off.title, "No signal from the spaceport");
  assert.deepEqual(off.buttons.map((b) => b.id), ["close", "check"]);
  assert.deepEqual(dialogWords({ check: { kind: "someday" } }).buttons, [{ id: "close", label: "Close" }]);
});
