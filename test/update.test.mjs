import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHECK_EVERY_MS, FETCH_TIMEOUT_MS, RETRY_EVERY_MS, cardWords, change, check, checkLocal, dialogWords, due, install, needsRestart, tilde,
} from "../mod/update.js";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

/**
 * A fake git for a clone: `state` says how it stands, and every call is
 * logged. `fetch` is "ok", "fail" (exits 128), "hang" (rejects as a killed
 * run would) or "gone" (git not there at all).
 */
function fakeGit(state = {}) {
  const s = {
    root: "/home/u/herdr-kessel", fetch: "ok", ahead: 0, behind: 2, branch: "main", status: "",
    head: A, origin: B, log: "feat(kessel): a faster toast (#3)\nfix(hook): read the banner\n", diff: "hook/save-handoff.mjs\n",
    merge: "ok", prefix: "mod/", hook: true, statusFails: false, ...state,
  };
  const calls = [];
  const ok = (stdout) => Promise.resolve({ code: 0, stdout });
  /** @param {string[]} args @param {number} timeout */
  const git = (args, timeout) => {
    calls.push({ args, timeout });
    const [cmd] = args;
    if (s.fetch === "gone") return Promise.reject(new Error("git: not found"));
    if (cmd === "rev-parse" && args[1] === "--show-toplevel") return s.root ? ok(`${s.root}\n`) : Promise.resolve({ code: 128, stdout: "" });
    if (cmd === "rev-parse" && args[1] === "--show-prefix") return s.root ? ok(`${s.prefix}\n`) : Promise.resolve({ code: 128, stdout: "" });
    if (cmd === "cat-file") return s.hook ? ok("") : Promise.resolve({ code: 128, stdout: "" });
    if (cmd === "fetch") {
      if (s.fetch === "hang") return Promise.reject(new Error("timed out"));
      if (s.fetch === "fail") return Promise.resolve({ code: 128, stdout: "" });
      return ok("");
    }
    if (cmd === "rev-list") return ok(`${s.ahead}\t${s.behind}\n`);
    if (cmd === "symbolic-ref") return s.branch ? ok(`${s.branch}\n`) : Promise.resolve({ code: 1, stdout: "" });
    if (cmd === "status") return s.statusFails ? Promise.reject(new Error("timed out")) : ok(s.status);
    if (cmd === "rev-parse" && args[1] === "HEAD") return ok(`${s.head}\n`);
    if (cmd === "rev-parse") return ok(`${s.origin}\n`);
    if (cmd === "log") return ok(s.log);
    if (cmd === "diff") return ok(s.diff);
    if (cmd === "merge") {
      if (s.merge !== "ok") return Promise.resolve({ code: 128, stdout: "" });
      s.head = args.at(-1);
      return ok("");
    }
    return Promise.resolve({ code: 1, stdout: "" });
  };
  return { git, calls, s };
}

test("newer: commits on origin/main the clone lacks are an update, with their subjects", async () => {
  const c = await check(fakeGit().git);
  assert.equal(c.kind, "ready");
  assert.equal(c.behind, 2);
  assert.equal(c.from, A);
  assert.equal(c.target, B);
  assert.deepEqual(c.changes, [{ text: "feat(kessel): a faster toast", pr: "#3" }, { text: "fix(hook): read the banner", pr: null }]);
  assert.equal(c.restart, false);
  assert.equal(c.root, "/home/u/herdr-kessel");
});

test("newer: a change under mod/ means a Herdr restart, and the dialog says so before install", async () => {
  const c = await check(fakeGit({ diff: "README.md\nmod/ui.js\n" }).git);
  assert.equal(c.restart, true);
  assert.ok(dialogWords({ check: c }).lines.some((l) => l.includes("Restart Herdr afterward")));
  const quiet = await check(fakeGit().git);
  assert.ok(dialogWords({ check: quiet }).lines.some((l) => l.includes("no restart needed")));
});

test("same: nothing on origin/main the clone lacks is up to date, and shows no card", async () => {
  const c = await check(fakeGit({ behind: 0 }).git);
  assert.equal(c.kind, "current");
  assert.equal(cardWords(c), null);
  assert.equal(dialogWords({ check: c }).title, "No new shipments");
});

test("local changes: it says so and won't touch the clone", async () => {
  const c = await check(fakeGit({ status: " M mod/ui.js\n" }).git);
  assert.equal(c.kind, "refused");
  assert.equal(c.reason, "changes");
  const w = dialogWords({ check: c, home: "/home/u" });
  assert.ok(w.lines[0].includes("~/herdr-kessel has local changes"));
  assert.ok(!w.buttons.some((b) => b.id === "install"));
});

test("untracked files count as local changes", async () => {
  const c = await check(fakeGit({ status: "?? notes.txt\n" }).git);
  assert.equal(c.reason, "changes");
});

test("another branch: it says which and won't touch the clone", async () => {
  const c = await check(fakeGit({ branch: "my-feature" }).git);
  assert.equal(c.kind, "refused");
  assert.equal(c.reason, "branch");
  assert.ok(dialogWords({ check: c }).lines[0].includes("is on my-feature, not main"));
  const detached = await check(fakeGit({ branch: "" }).git);
  assert.equal(detached.reason, "branch");
});

test("commits of its own: no fast-forward possible, so it refuses", async () => {
  const c = await check(fakeGit({ ahead: 1 }).git);
  assert.equal(c.reason, "ahead");
  assert.ok(dialogWords({ check: c }).lines[0].includes("1 commit that main doesn't"));
});

test("a refusal still shows the card: an update is waiting, and the dialog says why it can't go", async () => {
  const c = await check(fakeGit({ branch: "x" }).git);
  assert.match(cardWords(c).line, /^Update · 2 changes$/);
});

test("offline: a fetch that fails is offline, and shows no card", async () => {
  const c = await check(fakeGit({ fetch: "fail" }).git);
  assert.equal(c.kind, "offline");
  assert.equal(cardWords(c), null);
});

test("a hung fetch: given up after the fetch timeout, and offline", async () => {
  const f = fakeGit({ fetch: "hang" });
  const c = await check(f.git);
  assert.equal(c.kind, "offline");
  const fetch = f.calls.find((x) => x.args[0] === "fetch");
  assert.equal(fetch.timeout, FETCH_TIMEOUT_MS);
  // Nothing after the fetch ran: no reads of a stale origin/main.
  assert.equal(f.calls.at(-1), fetch);
});

test("not a clone, or no git at all: nothing to say", async () => {
  assert.equal((await check(fakeGit({ root: "" }).git)).kind, "none");
  assert.equal((await check(fakeGit({ fetch: "gone" }).git)).kind, "none");
});

test("another repo isn't kessel: a mod copied into a tracked ~/.config, or a repo without the hook", async () => {
  assert.equal((await check(fakeGit({ prefix: "herdr-app/mods/kessel/" }).git)).kind, "none");
  assert.equal((await check(fakeGit({ hook: false }).git)).kind, "none");
  const f = fakeGit({ prefix: "" });
  assert.equal((await check(f.git)).kind, "none");
  assert.equal(f.calls.filter((x) => x.args[0] === "fetch").length, 0);
});

test("checkLocal: the same answer with no fetch, so a hand pull clears the card at once", async () => {
  const f = fakeGit({ behind: 0 });
  assert.equal((await checkLocal(f.git)).kind, "current");
  assert.equal(f.calls.filter((x) => x.args[0] === "fetch").length, 0);
});

test("git status that doesn't answer is no verdict, not local changes", async () => {
  assert.equal((await check(fakeGit({ statusFails: true }).git)).kind, "offline");
});

test("the restart check lists a rename as both paths, so a file moved out of mod/ counts", async () => {
  const f = fakeGit();
  await check(f.git);
  const diff = f.calls.find((x) => x.args[0] === "diff");
  assert.ok(diff.args.includes("--no-renames"));
  assert.deepEqual(diff.args.slice(-2), [A, B]);
  const log = f.calls.find((x) => x.args[0] === "log");
  assert.equal(log.args.at(-1), `${A}..${B}`);
});

test("install: stops when HEAD moved since the dialog showed it, origin unchanged", async () => {
  const f = fakeGit();
  const shown = await check(f.git);
  f.s.head = C;
  assert.equal((await install(f.git, shown)).kind, "moved");
  assert.equal(f.calls.filter((x) => x.args[0] === "merge").length, 0);
});

test("checking never writes: only reads and one fetch", async () => {
  const f = fakeGit();
  await check(f.git);
  const writes = f.calls.filter((x) => ["merge", "pull", "reset", "checkout", "stash", "commit"].includes(x.args[0]));
  assert.deepEqual(writes, []);
});

test("install: rechecks, fast-forwards to exactly the shown target, and reports done", async () => {
  const f = fakeGit();
  const shown = await check(f.git);
  const r = await install(f.git, shown);
  assert.deepEqual(r, { kind: "done", from: A, target: B, restart: false });
  const merge = f.calls.find((x) => x.args[0] === "merge");
  assert.deepEqual(merge.args, ["merge", "--ff-only", "--quiet", B]);
});

test("install: stops when the clone changed since the dialog showed it", async () => {
  const f = fakeGit();
  const shown = await check(f.git);
  f.s.status = " M README.md\n";
  const r = await install(f.git, shown);
  assert.equal(r.kind, "moved");
  assert.equal(r.check.reason, "changes");
  assert.equal(f.calls.filter((x) => x.args[0] === "merge").length, 0);
});

test("install: stops when origin/main moved on since the dialog showed it", async () => {
  const f = fakeGit();
  const shown = await check(f.git);
  f.s.origin = C;
  const r = await install(f.git, shown);
  assert.equal(r.kind, "moved");
  assert.equal(f.calls.filter((x) => x.args[0] === "merge").length, 0);
});

test("install: a fast-forward git refuses is a failure that changed nothing", async () => {
  const f = fakeGit({ merge: "fail" });
  const r = await install(f.git, await check(f.git));
  assert.equal(r.kind, "failed");
  assert.equal(r.unchanged, true);
  assert.ok(dialogWords({ check: null, installed: r, home: "" }).lines[1].startsWith("Nothing in"));
  // When HEAD isn't where it was, it doesn't claim nothing changed.
  const moved = dialogWords({ check: null, installed: { kind: "failed", reason: "x", unchanged: false }, home: "" });
  assert.ok(moved.lines[1].startsWith("Run git status"));
});

test("due: rarely, sooner after a failed fetch, never when off, and on a clock set back", () => {
  const now = 10 * CHECK_EVERY_MS;
  assert.equal(due(now, null, true), true);
  assert.equal(due(now, null, false), false);
  assert.equal(due(now, { at: now - CHECK_EVERY_MS + 1, result: { kind: "current" } }, true), false);
  assert.equal(due(now, { at: now - CHECK_EVERY_MS, result: { kind: "current" } }, true), true);
  assert.equal(due(now, { at: now - RETRY_EVERY_MS, result: { kind: "offline" } }, true), true);
  assert.equal(due(now, { at: now + 1000, result: { kind: "current" } }, true), true);
});

test("needsRestart: only mod/ changes need one", () => {
  assert.equal(needsRestart("hook/save-handoff.mjs\nREADME.md\n"), false);
  assert.equal(needsRestart("README.md\nmod/fonts/Inter-Bold.ttf\n"), true);
  assert.equal(needsRestart(""), false);
});

test("words: plain about what is waiting and what installing does", async () => {
  const c = await check(fakeGit().git);
  assert.deepEqual(cardWords(c), { title: "New shipment at the spaceport", line: "Update · 2 changes" });
  const w = dialogWords({ check: c, home: "/home/u" });
  assert.equal(w.title, "A faster run is ready");
  assert.equal(w.lines[0], "A kessel update is waiting: 2 changes on main.");
  assert.ok(w.lines[1].startsWith("Installing fast-forwards ~/herdr-kessel to bbbbbbb."));
  assert.deepEqual(w.buttons.map((b) => b.label), ["Not now", "Install update"]);
  assert.equal(dialogWords({ check: c, installing: true }).busy, true);
  const done = dialogWords({ check: c, installed: { kind: "done", from: A, target: B, restart: true } });
  assert.deepEqual(done.buttons.map((b) => b.id), ["close", "restart"]);
});

test("change and tilde", () => {
  assert.deepEqual(change("fix: x (#12)"), { text: "fix: x", pr: "#12" });
  assert.deepEqual(change("fix: x"), { text: "fix: x", pr: null });
  assert.equal(tilde("/home/u/a", "/home/u"), "~/a");
  assert.equal(tilde("/other/a", "/home/u"), "/other/a");
});
