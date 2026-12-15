// The hook as Claude Code runs it: a process with the Stop input on stdin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readHandoff } from "../mods/kessel/data.js";

const HOOK = fileURLToPath(new URL("../hook/save-handoff.mjs", import.meta.url));
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

/** Runs the hook with a fresh HOME (`seed` may put files in it first); returns its exit code and what it wrote. */
function run(input, env = {}, seed = (/** @type {string} */ _home) => {}) {
  const home = mkdtempSync(join(tmpdir(), "kessel-"));
  try {
    seed(home);
    // No herdr-app on the PATH: the hook must not ask a running Herdr for its spaces.
    const clean = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, ...env };
    const r = spawnSync(process.execPath, [HOOK], {
      input: typeof input === "string" ? input : JSON.stringify(input), env: clean, encoding: "utf8",
    });
    const dir = join(home, ".config", "herdr-kessel");
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")) : [];
    const texts = Object.fromEntries(files.map((f) => [f, readFileSync(join(dir, f), "utf8")]));
    return { code: r.status, stderr: r.stderr, files, read: (f) => texts[f] };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

const stop = (text, extra = {}) => ({ hook_event_name: "Stop", session_id: "s1", cwd: "/nowhere", last_assistant_message: text, ...extra });

test("writes <terminal>.json for a handoff", () => {
  const r = run(stop(fixture("b-message.md")), { HC_TERMINAL_ID: "t4" });
  assert.equal(r.code, 0);
  assert.deepEqual(r.files, ["t4.json"]);
});

test("the file is a record the mod reads, with every command intact", () => {
  const home = mkdtempSync(join(tmpdir(), "kessel-"));
  try {
    spawnSync(process.execPath, [HOOK], {
      input: JSON.stringify(stop(fixture("heredoc.md"))), env: { PATH: process.env.PATH, HOME: home, HC_TERMINAL_ID: "t9" },
    });
    const h = readHandoff(readFileSync(join(home, ".config", "herdr-kessel", "t9.json"), "utf8"));
    assert.equal(h.terminal, "t9");
    assert.equal(h.app, "demo-app");
    assert.equal(h.architect.kind, "sent");
    assert.equal(h.commands.length, 4);
    assert.ok(h.commands[2].startsWith("git commit -F - <<'EOF'\n") && h.commands[2].endsWith("\nEOF"));
    assert.ok(Math.abs(h.at - Date.now()) < 10_000);
    // Nothing left behind but the record.
    assert.deepEqual(readdirSync(join(home, ".config", "herdr-kessel")).filter((f) => f !== "history"), ["t9.json"]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("no banner and no command to run: writes nothing", () => {
  const r = run(stop("Done. The tests pass, and `git pull` brings the fix in when you want it."), { HC_TERMINAL_ID: "t4" });
  assert.equal(r.code, 0);
  assert.deepEqual(r.files, []);
});

test("outside Herdr: leaves at once, even with nothing on stdin", () => {
  const r = run("", {});
  assert.equal(r.code, 0);
  assert.deepEqual(r.files, []);
});

test("a background session is skipped", () => {
  assert.deepEqual(run(stop(fixture("a-sent.md")), { HC_TERMINAL_ID: "t4", CLAUDE_JOB_DIR: "/x" }).files, []);
  assert.deepEqual(run(stop(fixture("a-sent.md")), { HC_TERMINAL_ID: "t4", CLAUDE_CODE_SESSION_KIND: "bg" }).files, []);
});

test("an odd terminal id is refused, never used as a path", () => {
  assert.deepEqual(run(stop(fixture("a-sent.md")), { HC_TERMINAL_ID: "../t4" }).files, []);
});

test("bad input still exits 0", () => {
  assert.equal(run("not json", { HC_TERMINAL_ID: "t4" }).code, 0);
  assert.equal(run({ hook_event_name: "Stop" }, { HC_TERMINAL_ID: "t4" }).code, 0);
});

test("other events are ignored", () => {
  assert.deepEqual(run({ ...stop(fixture("a-sent.md")), hook_event_name: "PreToolUse" }, { HC_TERMINAL_ID: "t4" }).files, []);
  assert.deepEqual(run({ ...stop(fixture("a-sent.md")), hook_event_name: "SubagentStop" }, { HC_TERMINAL_ID: "t4" }).files, []);
});

/** Runs the hook for each [input, env] in turn in one home, and lists the files left. */
function runAll(steps) {
  const home = mkdtempSync(join(tmpdir(), "kessel-"));
  try {
    for (const [input, env] of steps) {
      spawnSync(process.execPath, [HOOK], { input: JSON.stringify(input), env: { PATH: process.env.PATH, HOME: home, ...env } });
    }
    const dir = join(home, ".config", "herdr-kessel");
    return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

const prompt = { hook_event_name: "UserPromptSubmit", session_id: "s1", cwd: "/nowhere", prompt: "thanks" };

test("the agent's next message from someone removes its handoff, and only its own", () => {
  const files = runAll([
    [stop(fixture("a-sent.md")), { HC_TERMINAL_ID: "t4" }],
    [stop(fixture("b-message.md")), { HC_TERMINAL_ID: "t5" }],
    [prompt, { HC_TERMINAL_ID: "t4" }],
  ]);
  assert.deepEqual(files, ["t5.json"]);
});

test("a prompt with no handoff saved, or outside Herdr, does nothing", () => {
  assert.equal(run(prompt, { HC_TERMINAL_ID: "t4" }).code, 0);
  assert.deepEqual(runAll([[stop(fixture("a-sent.md")), { HC_TERMINAL_ID: "t4" }], [prompt, {}]]), ["t4.json"]);
});

test("a background session's prompt leaves the terminal's handoff alone", () => {
  const files = runAll([
    [stop(fixture("a-sent.md")), { HC_TERMINAL_ID: "t4" }],
    [prompt, { HC_TERMINAL_ID: "t4", CLAUDE_CODE_SESSION_KIND: "bg" }],
  ]);
  assert.deepEqual(files, ["t4.json"]);
});

test("without last_assistant_message it reads the transcript, and takes the model from it", () => {
  const dir = mkdtempSync(join(tmpdir(), "kessel-tr-"));
  try {
    const path = join(dir, "t.jsonl");
    const rec = (text, model) => JSON.stringify({ type: "assistant", message: { role: "assistant", model, content: [{ type: "text", text }] } });
    writeFileSync(path, [rec("earlier", "claude-opus-5-5"), rec(fixture("a-sent.md"), "claude-fable-5-2")].join("\n") + "\n");
    const r = run({ hook_event_name: "Stop", session_id: "s1", transcript_path: path }, { HC_TERMINAL_ID: "t3" });
    const h = JSON.parse(r.read("t3.json"));
    assert.equal(h.commands.length, 6);
    assert.equal(h.model, "Fable 5.2");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the branch comes from the cwd's git HEAD, in a repo named for the banner's app", () => {
  const tmp = mkdtempSync(join(tmpdir(), "kessel-git-"));
  const dir = join(tmp, "demo-app");
  try {
    mkdirSync(join(dir, ".git"), { recursive: true });
    writeFileSync(join(dir, ".git", "HEAD"), "ref: refs/heads/demo/demo\n");
    mkdirSync(join(dir, "src"));
    const r = run(stop(fixture("a-sent.md"), { cwd: join(dir, "src") }), { HC_TERMINAL_ID: "t2" });
    const h = JSON.parse(r.read("t2.json"));
    assert.equal(h.branch, "demo/demo");
    assert.deepEqual(h.apps, [{ name: "demo-app", folder: join(dir, "src") }]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

/** A banner handoff in history from session `session`, as the hook keeps one. */
const bannerHistory = (session, banner = true) => (home) => {
  const hist = join(home, ".config", "herdr-kessel", "history");
  mkdirSync(hist, { recursive: true });
  writeFileSync(join(hist, "000000000000001-t1.json"), JSON.stringify({ v: 1, terminal: "t1", at: 1, app: "demo-app", commands: [], session_id: session, banner }));
};

test("an engineer's handback (commands, no banner) from a session with no banner history writes nothing", () => {
  const r = run(stop(fixture("engineer-handback.md")), { HC_TERMINAL_ID: "t2" });
  assert.equal(r.code, 0);
  assert.deepEqual(r.files, []);
  // Another session's banner handoffs don't count for this one, nor this session's own banner-less ones.
  assert.deepEqual(run(stop(fixture("engineer-handback.md")), { HC_TERMINAL_ID: "t2" }, bannerHistory("other")).files, []);
  assert.deepEqual(run(stop(fixture("engineer-handback.md")), { HC_TERMINAL_ID: "t2" }, bannerHistory("s1", false)).files, []);
});

test("a reply without the banner writes from a session that handed off with one before", () => {
  const r = run(stop(fixture("engineer-handback.md")), { HC_TERMINAL_ID: "t1" }, bannerHistory("s1"));
  const h = JSON.parse(r.read("t1.json"));
  assert.equal(h.banner, false);
  assert.equal(h.commands.length, 4);
  assert.equal(h.app, "demo-app");
});
