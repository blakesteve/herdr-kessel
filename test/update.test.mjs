import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHECK_EVERY_MS, FETCH_TIMEOUT_MS, LOCKED, OUTPUT_MAX, RETRY_EVERY_MS, cardWords, change, check, checkLocal, dialogWords, due, install,
  changeCount, changesFromLog, installSteps, landedLead, needsRestart, outputOf, stoppedAt, tilde,
  MOVE_FETCH_MS, afterHeadsMove,
} from "../mods/kessel/update.js";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

/**
 * A fake git for a clone: `state` says how it stands, and every call is
 * logged. `fetch` is "ok", "fail" (exits 128), "hang" (rejects as a killed
 * run would) or "gone" (git not there at all).
 */
/** One subject a line as git log --first-parent --format=LOG_FORMAT writes them: single-parent commits, newest first. @param {string} subjects */
function asLog(subjects) {
  return subjects.split("\n").filter(Boolean).map((sub, i) => `${String(i).padStart(40, "c")}\x1f${String(i + 1).padStart(40, "c")}\x1f${sub}\x1f\x1e\n`).join("");
}

function fakeGit(state = {}) {
  const s = {
    root: "/home/u/herdr-kessel", fetch: "ok", ahead: 0, behind: 2, branch: "main", status: "",
    head: A, origin: B, log: "feat(kessel): a faster toast (#3)\nfix(hook): read the banner\n", diff: "hook/save-handoff.mjs\n",
    merge: "ok", prefix: "mods/kessel/", hook: true, statusFails: false, ...state,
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
      if (s.fetch === "fail") return Promise.resolve({ code: 128, stdout: "", stderr: "fatal: unable to access the remote\n" });
      return ok("");
    }
    if (cmd === "rev-list") return ok(`${s.ahead}\t${s.behind}\n`);
    if (cmd === "symbolic-ref") return s.branch ? ok(`${s.branch}\n`) : Promise.resolve({ code: 1, stdout: "" });
    if (cmd === "status") return s.statusFails ? Promise.reject(new Error("timed out")) : ok(s.status);
    if (cmd === "rev-parse" && args[1] === "HEAD") return ok(`${s.head}\n`);
    if (cmd === "rev-parse") return ok(`${s.origin}\n`);
    // git log --first-parent --format=LOG_FORMAT; a test's log is one subject a line, or records as git writes them.
    if (cmd === "log") return ok(s.log.includes("\x1e") ? s.log : asLog(s.log));
    if (cmd === "diff") return ok(s.diff);
    if (cmd === "merge") {
      if (s.merge !== "ok") return Promise.resolve({ code: 128, stdout: "", stderr: "fatal: Not possible to fast-forward, aborting.\n" });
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

test("newer: a change under mods/kessel/ means a Herdr restart, and the dialog says so before install", async () => {
  const c = await check(fakeGit({ diff: "README.md\nmods/kessel/ui.js\n" }).git);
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
  const c = await check(fakeGit({ status: " M mods/kessel/ui.js\n" }).git);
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
  // A refusal counts commits: it never reads the log, so it can't count the changes in them.
  assert.match(cardWords(c).line, /^Update · 2 commits$/);
  assert.match(dialogWords({ check: c }).lines[0], /waiting \(2 commits on main\)/);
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

test("the restart check lists a rename as both paths, so a file moved out of mods/kessel/ counts", async () => {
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

test("needsRestart: only the mod's changes need one", () => {
  assert.equal(needsRestart("hook/save-handoff.mjs\nREADME.md\n"), false);
  assert.equal(needsRestart("README.md\nmods/kessel/fonts/Inter-Bold.ttf\n"), true);
  assert.equal(needsRestart("mods/other/main.js\nmodsx/kessel/a.js\n"), false);
  // The move from mod/ to mods/kessel/: the old files go and the link to the new folder arrives.
  assert.equal(needsRestart("mod/ui.js\n"), true);
  assert.equal(needsRestart("mod\n"), true);
  assert.equal(needsRestart(""), false);
});

test("the clone: the mod's folder is mods/kessel/, and the older mod/ no longer counts", async () => {
  assert.equal((await check(fakeGit().git)).kind, "ready");
  // git names the real folder: a link made to mod/ resolves to mods/kessel/, so mod/ itself never shows.
  assert.equal((await check(fakeGit({ prefix: "mod/" }).git)).kind, "none");
  assert.equal((await check(fakeGit({ prefix: "mods/other/" }).git)).kind, "none");
});

test("words: plain about what is waiting and what installing does", async () => {
  const c = await check(fakeGit().git);
  assert.deepEqual(cardWords(c), { title: "New shipment at the spaceport", line: "Update · 2 changes" });
  const w = dialogWords({ check: c, home: "/home/u" });
  assert.equal(w.title, "A faster run is ready");
  assert.deepEqual([w.from, w.to, w.lead], ["aaaaaaa", "bbbbbbb", "2 changes on main"]);
  assert.ok(w.lines[0].startsWith("Installing fast-forwards ~/herdr-kessel to bbbbbbb and changes nothing else."));
  assert.deepEqual(w.buttons.map((b) => b.label), ["Not now", "Install update"]);
  assert.deepEqual(w.steps, []);
  const going = dialogWords({ check: c, installing: "jump", home: "/home/u" });
  assert.equal(going.kind, "installing");
  assert.deepEqual(going.buttons, [{ id: "close", label: "Hide" }]);
  assert.equal(going.foot, "It keeps going if you close this");
  const done = dialogWords({ check: c, installed: { kind: "done", from: A, target: B, restart: true } });
  assert.deepEqual(done.buttons.map((b) => b.id), ["close", "restart"]);
});

test("change and tilde", () => {
  assert.deepEqual(change("fix: x (#12)"), { text: "fix: x", pr: "#12" });
  assert.deepEqual(change("fix: x"), { text: "fix: x", pr: null });
  assert.equal(tilde("/home/u/a", "/home/u"), "~/a");
  assert.equal(tilde("/other/a", "/home/u"), "/other/a");
});

// The rebuilt dialog: the install's steps, its failure, and what's new ------

test("install: tells each step as it starts, fetching main again first", async () => {
  const f = fakeGit();
  const shown = await check(f.git);
  const heard = [];
  const before = f.calls.length;
  assert.equal((await install(f.git, shown, (s) => heard.push(s))).kind, "done");
  assert.deepEqual(heard, ["fetch", "jump"]);
  const fetch = f.calls.slice(before).find((x) => x.args[0] === "fetch");
  assert.deepEqual(fetch.args, ["fetch", "--quiet", "--no-tags", "origin", "main"]);
  assert.equal(fetch.timeout, FETCH_TIMEOUT_MS);
});

test("install: a fetch that fails stops at the fetch, keeps git's words, and touches nothing", async () => {
  const f = fakeGit();
  const shown = await check(f.git);
  f.s.fetch = "fail";
  const heard = [];
  const r = await install(f.git, shown, (s) => heard.push(s));
  assert.deepEqual(r, {
    kind: "failed", step: "fetch", reason: "kessel couldn't fetch main: GitHub didn't answer, or git didn't.", unchanged: true,
    output: "fatal: unable to access the remote",
  });
  assert.deepEqual(heard, ["fetch"]);
  assert.equal(f.calls.filter((x) => x.args[0] === "merge").length, 0);
  // git killed for time: its error is the output.
  f.s.fetch = "hang";
  assert.equal((await install(f.git, shown)).output, "timed out");
});

test("install: a fast-forward git refuses stops at the jump, with git's words", async () => {
  const f = fakeGit({ merge: "fail" });
  const r = await install(f.git, await check(f.git));
  assert.equal(r.step, "jump");
  assert.equal(r.output, "fatal: Not possible to fast-forward, aborting.");
});

test("outputOf: errors first, trimmed, and only the end of a long one", () => {
  assert.equal(outputOf({ code: 1, stdout: "out\n", stderr: "err\n" }), "err\nout");
  assert.equal(outputOf({ code: 1, stdout: "" }), "");
  const long = outputOf({ code: 1, stdout: "", stderr: `${"x".repeat(OUTPUT_MAX)}END` });
  assert.equal(long.length, OUTPUT_MAX + 1);
  assert.ok(long.startsWith("…") && long.endsWith("END"));
});

const marks = (steps) => steps.map((s) => s.mark).join(" ");

test("installSteps: one step at a time, each done before the next", () => {
  const where = "~/herdr-kessel";
  assert.equal(marks(installSteps({ step: "fetch", ended: null, where })), "now todo todo");
  assert.equal(marks(installSteps({ step: "jump", ended: null, where })), "done now todo");
  assert.equal(marks(installSteps({ step: "reload", ended: null, where })), "done done now");
  assert.equal(marks(installSteps({ step: null, ended: "done", where })), "done done done");
  assert.equal(marks(installSteps({ step: null, ended: "done", restart: true, where })), "done done restart");
  assert.equal(marks(installSteps({ step: "fetch", ended: "failed", where })), "stop todo todo");
  assert.equal(marks(installSteps({ step: "jump", ended: "failed", where })), "done stop todo");
  assert.deepEqual(installSteps({ step: "fetch", ended: null, where }).map((s) => s.id), ["fetch", "jump", "reload"]);
});

test("installSteps: kessel's words for each, with what the step is doing", () => {
  const where = "~/herdr-kessel";
  const going = installSteps({ step: "jump", ended: null, behind: 3, where, target: B });
  assert.deepEqual(going.map((s) => [s.label, s.note]), [
    ["Fetched main", "3 changes to take"],
    ["Making the jump", "Fast-forwarding ~/herdr-kessel"],
    ["Reloading kessel", null],
  ]);
  const landed = installSteps({ step: null, ended: "done", where, target: B });
  assert.deepEqual(landed.map((s) => s.label), ["Fetched main", "Jumped to bbbbbbb", "Landed"]);
  const restart = installSteps({ step: null, ended: "done", restart: true, where, target: B }).at(-1);
  assert.deepEqual(restart, { id: "reload", mark: "restart", label: "Restart Herdr when you like", note: "The new toast and overlay load then. Your agents keep running." });
  assert.equal(installSteps({ step: "fetch", ended: "failed", where })[0].label, "The fetch didn't make it");
  assert.equal(installSteps({ step: "jump", ended: "failed", where })[1].label, "The jump didn't make it");
  assert.equal(installSteps({ step: "fetch", ended: null, where })[0].note, "Asking GitHub for the latest shipment");
  assert.equal(installSteps({ step: "reload", ended: null, where })[2].note, "Reading the clone's new standing");
});

test("dialogWords: the install's steps while it runs, then landed, with Restart when it needs one", async () => {
  const c = await check(fakeGit({ diff: "mods/kessel/ui.js\n" }).git);
  const w = dialogWords({ check: c, installing: "fetch", home: "/home/u" });
  assert.equal(marks(w.steps), "now todo todo");
  assert.deepEqual([w.from, w.to], ["aaaaaaa", "bbbbbbb"]);
  const done = dialogWords({ check: c, installed: { kind: "done", from: A, target: B, restart: true }, home: "/home/u" });
  assert.equal(done.kind, "done");
  assert.equal(marks(done.steps), "done done restart");
  assert.deepEqual(done.buttons.map((b) => b.label), ["Later", "Restart Herdr"]);
  const quiet = dialogWords({ check: c, installed: { kind: "done", from: A, target: B, restart: false } });
  assert.equal(marks(quiet.steps), "done done done");
  assert.equal(quiet.lead, "Run made. You're on bbbbbbb.");
  assert.deepEqual(quiet.buttons.map((b) => b.label), ["Done"]);
});

test("dialogWords: a failure says what failed, shows git's words, and offers Try again", async () => {
  const f = fakeGit({ merge: "fail" });
  const c = await check(f.git);
  const r = await install(f.git, c);
  const w = dialogWords({ check: c, installed: r, home: "/home/u" });
  assert.equal(w.kind, "failed");
  assert.equal(w.title, "The run didn't make it");
  assert.deepEqual(w.lines, ["The update stopped: git couldn't fast-forward the clone.", "Nothing in ~/herdr-kessel changed."]);
  assert.equal(marks(w.steps), "done stop todo");
  assert.equal(w.output, "fatal: Not possible to fast-forward, aborting.");
  assert.deepEqual(w.buttons, [{ id: "close", label: "Close" }, { id: "again", label: "Try again" }]);
  // Another install held the lock: no step failed, so no steps show.
  const locked = dialogWords({ check: c, installed: LOCKED });
  assert.deepEqual([locked.steps, locked.output], [[], ""]);
  assert.equal(locked.buttons.at(-1).label, "Try again");
  // git stopped mid-way: the step it was on.
  assert.equal(marks(dialogWords({ check: c, installed: stoppedAt("jump") }).steps), "done stop todo");
});

test("dialogWords: what's new, one line a commit, the PR split off, and how many more", async () => {
  const log = Array.from({ length: 11 }, (_, i) => `feat: shipment ${i + 1} (#${40 + i})`).join("\n");
  const c = await check(fakeGit({ behind: 11, log }).git);
  const w = dialogWords({ check: c });
  assert.equal(w.changes.length, 8);
  assert.deepEqual(w.changes[0], { text: "feat: shipment 1", pr: "#40" });
  assert.equal(w.more, 3);
  assert.equal(w.lead, "11 changes on main");
  assert.equal(dialogWords({ check: await check(fakeGit().git) }).more, 0);
});

test("dialogWords: every state has a title, a foot line and a main button", async () => {
  const c = await check(fakeGit().git);
  const states = [
    { check: null }, { check: { kind: "none" } }, { check: { kind: "offline" } }, { check: { kind: "current" } },
    { check: { kind: "refused", reason: "branch", branch: "x", ahead: 0, behind: 1 } }, { check: c }, { check: c, installing: "jump" },
    { check: c, installed: { kind: "done", from: A, target: B, restart: false } }, { check: c, installed: LOCKED },
  ];
  for (const s of states) {
    const w = dialogWords(s);
    assert.ok(w.title && w.buttons.length > 0, w.kind);
    assert.equal(typeof w.foot, "string");
  }
  assert.equal(dialogWords({ check: { kind: "none" } }).foot, "");
});

// What's new: the real changes, never the merges ---------------------------

/** One record as git log --first-parent --format=LOG_FORMAT writes it. */
const rec = (subject, body = "", parents = 1) => `${"a".repeat(40)}\x1f${Array.from({ length: parents }, () => "b".repeat(40)).join(" ")}\x1f${subject}\x1f${body}\x1e\n`;

test("changesFromLog: a merged PR shows its title and number, a squash its subject, and no merge line ever shows", () => {
  const log = [
    rec("Merge pull request #10 from octo/bb/update-landed-freeze", "fix: open the update dialog at its own size\n\nLonger words.\n", 2),
    rec("feat(kessel): a faster toast (#9)"),
    rec("Merge branch 'main' into bb/side", "", 2),
    rec("Merge pull request #8 from someone/branch", "", 2),
    rec("Merge remote-tracking branch 'origin/main'", "", 2),
    rec("chore: a direct commit"),
  ].join("");
  const { changes, total } = changesFromLog(log);
  assert.deepEqual(changes, [
    { text: "fix: open the update dialog at its own size", pr: "#10" },
    { text: "feat(kessel): a faster toast", pr: "#9" },
    { text: "chore: a direct commit", pr: null },
  ]);
  // A merge with no title of its own (#8 here) and branch merges are left out of the count too.
  assert.equal(total, 3);
  assert.deepEqual(changesFromLog(""), { changes: [], total: 0 });
  // Many: the newest CHANGES_SHOWN, and how many in all.
  const many = changesFromLog(Array.from({ length: 12 }, (_, i) => rec(`feat: n${i}`)).join(""));
  assert.deepEqual([many.changes.length, many.total], [8, 12]);
});

test("check: What's new walks origin/main's own history, so a merged PR's inner commits don't show again", async () => {
  const log = rec("Merge pull request #10 from octo/bb/x", "fix: the real title\n", 2);
  const f = fakeGit({ behind: 3, log });
  const c = await check(f.git);
  assert.ok(f.calls.find((x) => x.args[0] === "log").args.includes("--first-parent"));
  assert.deepEqual([c.changes, c.total], [[{ text: "fix: the real title", pr: "#10" }], 1]);
  // Three commits, one change: the words count the change.
  const w = dialogWords({ check: c });
  assert.deepEqual([w.lead, w.more], ["1 change on main", 0]);
  assert.equal(cardWords(c).line, "Update · 1 change");
});

test("changeCount: the real changes, or the commit count from a check an older kessel cached", () => {
  assert.equal(changeCount({ behind: 5, total: 2 }), 2);
  assert.equal(changeCount({ behind: 5 }), 5);
  assert.equal(changeCount({ behind: 3, total: 0 }), 3, "a merge-only update counts its commits, never 0");
});

test("landedLead: the run made, its time when the dialog watched it, and the commit", () => {
  assert.equal(landedLead("d08e2041234", null), "Run made. You're on d08e204.");
  assert.equal(landedLead("d08e2041234", 2340), "Run made in 2.3 s, under twelve parsecs. You're on d08e204.");
  assert.equal(landedLead("d08e2041234", Number.NaN), "Run made. You're on d08e204.");
  assert.equal(landedLead("d08e2041234", -1), "Run made. You're on d08e204.");
  assert.equal(dialogWords({ check: null, installed: { kind: "done", from: "a", target: "d08e2041234", restart: true }, took: 1500 }).lead,
    "Run made in 1.5 s, under twelve parsecs. You're on d08e204.");
});

test("afterHeadsMove: the clone moving by hand checks GitHub, at most once a minute; a fetch by anyone else only rereads", () => {
  const t = 10_000_000;
  // heads() is "HEAD origin/main branch".
  const side = "a o refs/heads/bb/side";
  // The first look, or git that can't say: nothing.
  assert.equal(afterHeadsMove(null, side, null, t), null);
  assert.equal(afterHeadsMove(side, null, null, t), null);
  assert.equal(afterHeadsMove(side, side, null, t), null);
  // HEAD moved (a switch to main, a pull, a commit): a real check, so a merge on GitHub shows without waiting six hours.
  assert.equal(afterHeadsMove(side, "b o refs/heads/main", null, t), "fetch");
  assert.equal(afterHeadsMove("a o refs/heads/main", "b p refs/heads/main", null, t), "fetch");
  // Landing on main at the same commit (a branch with nothing of its own) is a move too.
  assert.equal(afterHeadsMove(side, "a o refs/heads/main", null, t), "fetch");
  assert.equal(afterHeadsMove("a o HEAD", "a o refs/heads/main", null, t), "fetch");
  // Only origin/main moved (a fetch, kessel's own included): the clone as it is, no network.
  assert.equal(afterHeadsMove(side, "a p refs/heads/bb/side", null, t), "local");
  // At most one fetch a minute: a move inside it rereads locally now and is kept ("wait")...
  assert.equal(afterHeadsMove(side, "b o refs/heads/main", t - MOVE_FETCH_MS + 1, t), "wait");
  // ...and the kept move fetches once the minute is up, even with nothing moving since.
  const main = "b o refs/heads/main";
  assert.equal(afterHeadsMove(main, main, t - MOVE_FETCH_MS + 1, t, true), null);
  assert.equal(afterHeadsMove(main, main, t - MOVE_FETCH_MS, t, true), "fetch");
  assert.equal(afterHeadsMove(main, "b p refs/heads/main", t - 1000, t, true), "local");
  assert.equal(afterHeadsMove(main, main, t - MOVE_FETCH_MS, t, false), null);
  assert.equal(afterHeadsMove(null, main, t - MOVE_FETCH_MS, t, true), null, "git can't say: wait for it");
  assert.equal(afterHeadsMove(side, "b o refs/heads/main", t - MOVE_FETCH_MS, t), "fetch");
  // A last fetch stamped in the future (the clock went back) doesn't block forever.
  assert.equal(afterHeadsMove(side, "b o refs/heads/main", t + 5000, t), "fetch");
  assert.equal(MOVE_FETCH_MS, 60_000);
});
