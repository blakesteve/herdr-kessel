// .github/workflows/discord.yml, run rather than read: the job's real `if:` is
// evaluated against each event, and its real script runs in bash with
// stand-ins for curl and gh, so no network. What this can't show is Discord
// accepting the message or the post appearing, which only a real run and a
// person reading the channel can.
//
// The shared notices workflow's test (v2), reworked as the workflow is: no
// deploy, and "updated" when CI goes green on a push to main. Needs jq 1.7
// (macOS has it, as does CI's ubuntu-24.04).
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const WORKFLOW = readFileSync(join(ROOT, ".github/workflows/discord.yml"), "utf8");
const CI = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
const SECRET = "https://discord.test/api/webhooks/123/not-a-real-token";
const SHA = "60eea50c818ba9fd1473ad0705ec04925ec22c9c";
const REPO = "https://github.com/example/herdr-kessel";
const GREEN = 5763719;
const RED = 15548997;

/** The lines of a block scalar (`key: |` or `key: >-`), with their indentation removed. @param {string} key */
function block(key) {
  const lines = WORKFLOW.split("\n");
  const start = lines.findIndex((l) => new RegExp(`^\\s*${key}: [|>]`).test(l));
  const indent = lines[start].search(/\S/);
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && line.search(/\S/) <= indent) break;
    body.push(line);
  }
  const margin = Math.min(...body.filter((l) => l.trim()).map((l) => l.search(/\S/)));
  return body.map((l) => l.slice(margin)).join("\n");
}

/** A value in the workflow's top-level `env`, as the run gets it. @param {string} key */
function env(key) {
  const value = WORKFLOW.match(new RegExp(`^env:\\n(?: {2}.*\\n)*? {2}${key}: (.*)$`, "m"))?.[1] ?? "";
  return value.replace(/^"(.*)"$/, "$1");
}

const SCRIPT = block("run");
const CONDITION = block("if");
const APP_NAME = env("APP_NAME");

// GitHub's expressions here are only ==, &&, || and strings, which read the same in JavaScript.
/** @param {Record<string, unknown>} github @returns {boolean} */
const posts = (github) => new Function("github", `return (${CONDITION.replaceAll("==", "===")});`)(github);
/** @param {string} conclusion @param {string} event */
const ciRun = (conclusion, event) => ({ event_name: "workflow_run", event: { workflow_run: { conclusion, event } } });

describe("the settings, read from the file", () => {
  it("names the app kessel and ships with details on", () => {
    assert.deepEqual([APP_NAME, env("DETAILS")], ["kessel", "on"]);
    assert.match(WORKFLOW, /^ {2}# on: PR titles, release notes and the failed job and step\. off: commit and link only\.\n {2}DETAILS: "on"$/m);
    // Each is set once, at the top, so no step's own env can change what a run gets.
    assert.deepEqual(["APP_NAME", "DETAILS"].map((key) => WORKFLOW.match(new RegExp(`^\\s*${key}:`, "gm"))?.length), [1, 1]);
  });

  it("runs on CI's image, so this test runs the script where the job does", () => {
    /** @param {string} file */
    const images = (file) => [...file.matchAll(/^ {4}runs-on: (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(images(WORKFLOW), ["ubuntu-24.04"]);
    assert.deepEqual(images(CI), ["ubuntu-24.04"]);
  });

  it("matches CI: its name, its file, its push to main", () => {
    assert.match(CI, /^name: CI$/m);
    assert.match(CI, /^ {2}push:\n {4}branches: \[main\]$/m);
    assert.ok(WORKFLOW.includes("actions/workflows/ci.yml/runs"));
  });
});

describe("which events post", () => {
  it("CI going green from a push: an update", () => {
    assert.equal(posts(ciRun("success", "push")), true);
  });

  it("CI going red from a push", () => {
    assert.equal(posts(ciRun("failure", "push")), true);
  });

  // Canceled is how kessel's CI ends a run a newer push replaced, and how a
  // job stopped at its own timeout ends the run: the newer run posts.
  it("twin: not CI canceled, skipped or neutral", () => {
    for (const c of ["cancelled", "skipped", "neutral", "timed_out"]) assert.equal(posts(ciRun(c, "push")), false, c);
  });

  it("twin: not CI on a pull request, which a branch named main would read as main", () => {
    assert.equal(posts(ciRun("failure", "pull_request")), false);
    assert.equal(posts(ciRun("success", "pull_request")), false);
  });

  it("only CI, and only on main", () => {
    assert.match(WORKFLOW, /workflow_run:\n\s+workflows: \[CI\]\n\s+types: \[completed\]\n\s+branches: \[main\]\n/);
  });

  it("a release, kept for the day one is made", () => {
    assert.equal(posts({ event_name: "release", event: {} }), true);
    assert.match(WORKFLOW, /release:\n\s+types: \[published\]/);
  });

  it("a message sent on demand", () => {
    assert.equal(posts({ event_name: "workflow_dispatch", event: {} }), true);
  });

  it("twin: nothing else, a deploy included", () => {
    assert.equal(posts({ event_name: "push", event: {} }), false);
    assert.equal(posts({ event_name: "deployment_status", event: { deployment: { environment: "Production" }, deployment_status: { state: "success" } } }), false);
  });
});

describe("the workflow's rules", () => {
  it("asks only to read", () => {
    assert.match(WORKFLOW, /^permissions:\n {2}contents: read\n {2}actions: read\n {2}pull-requests: read\n\n/m);
    assert.equal(WORKFLOW.match(/permissions:/g)?.length, 1);
    assert.doesNotMatch(WORKFLOW, /: write$/m);
  });

  it("uses no third-party action and no checkout", () => {
    assert.doesNotMatch(WORKFLOW, /^\s*(- )?uses:/m);
  });

  it("puts no expression in the script, so nothing from a commit runs as code", () => {
    assert.ok(!SCRIPT.includes("${{"));
  });

  it("never turns on shell tracing", () => {
    assert.doesNotMatch(SCRIPT, /^\s*set [^\n]*-[a-z]*x/m);
    assert.doesNotMatch(SCRIPT, /bash -x/);
  });

  it("is its own workflow, so CI doesn't wait on it", () => {
    assert.ok(!CI.includes("DISCORD"));
    assert.match(WORKFLOW, /timeout-minutes: 2/);
  });
});

/** @type {string} */
let dir;

/**
 * Stand-ins for curl and gh. `api` maps a path GitHub's API is asked for to
 * its answer; null, or a path not listed, fails the call.
 * @param {string} httpCode @param {string} responseBody @param {Record<string, unknown>} api
 */
function stubs(httpCode, responseBody, api) {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "curl"), `#!/bin/bash
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    -d) printf '%s' "$2" > "${dir}/payload.json"; shift 2 ;;
    -w|-H|--max-time) shift 2 ;;
    -sS) shift ;;
    *) printf '%s' "$1" > "${dir}/url.txt"; shift ;;
  esac
done
printf '%s' '${responseBody}' > "$out"
printf '%s' '${httpCode}'
`);
  const routes = Object.entries(api).map(([path, answer], i) => {
    if (answer === null) return `  *"${path}"*) exit 1 ;;`;
    writeFileSync(join(dir, `api-${i}.json`), JSON.stringify(answer));
    return `  *"${path}"*) cat "${dir}/api-${i}.json"; exit 0 ;;`;
  });
  writeFileSync(join(bin, "gh"), `#!/bin/bash
printf '%s\\n' "$*" >> "${dir}/gh.txt"
case "$*" in
${routes.join("\n")}
esac
exit 1
`);
  chmodSync(join(bin, "curl"), 0o755);
  chmodSync(join(bin, "gh"), 0o755);
  return bin;
}

/**
 * @typedef {{ event: string, details?: string, api?: Record<string, unknown>, payload?: unknown, httpCode?: string,
 *   response?: string, webhook?: string, refName?: string }} Run
 */

/** @param {Run} r */
function run({ event, details = "off", api = {}, payload = {}, httpCode = "200", response = '{"id":"999"}', webhook = SECRET, refName = "main" }) {
  const bin = stubs(httpCode, response, api);
  const eventPath = join(dir, "event.json");
  writeFileSync(eventPath, JSON.stringify(payload));
  const scriptPath = join(dir, "script.sh");
  writeFileSync(scriptPath, SCRIPT);
  // Run in `dir`, so anything hostile text manages to run lands where the tests look.
  const result = spawnSync("bash", [scriptPath], {
    cwd: dir,
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      DISCORD_WEBHOOK_URL: webhook,
      GITHUB_EVENT_NAME: event,
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_SERVER_URL: "https://github.com",
      GITHUB_REPOSITORY: "example/herdr-kessel",
      GITHUB_RUN_ID: "42",
      GITHUB_SHA: SHA,
      GITHUB_REF_NAME: refName,
      RUNNER_TEMP: dir,
      APP_NAME,
      DETAILS: details,
    },
  });
  const sent = () => JSON.parse(readFileSync(join(dir, "payload.json"), "utf8"));
  return { ...result, sent, embed: () => sent().embeds[0], output: result.stdout + result.stderr };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "discord-workflow-"));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const asked = () => (existsSync(join(dir, "gh.txt")) ? readFileSync(join(dir, "gh.txt"), "utf8").trim().split("\n") : []);

const SUBJECT = "Merge pull request #15 from octo/bb/toast-wait-row\n\nfix(toast): show each wait as its own row";
const GREEN_CI = {
  workflow_run: {
    id: 50, run_attempt: 1, conclusion: "success", event: "push", head_branch: "main", head_sha: SHA,
    html_url: `${REPO}/actions/runs/50`, head_commit: { message: SUBJECT },
  },
};
const RED_CI = {
  workflow_run: {
    id: 7, run_attempt: 1, conclusion: "failure", event: "push", head_branch: "main", head_sha: "abcdef1234567890",
    html_url: `${REPO}/actions/runs/7`, head_commit: { message: "fix: something" },
  },
};
const RELEASE = { release: { tag_name: "v1.2.0", html_url: `${REPO}/releases/tag/v1.2.0` } };

describe("the messages", () => {
  it("CI green on main: kessel updated, green, linking the commit, which is all the version kessel has", () => {
    const { status, embed } = run({ event: "workflow_run", payload: GREEN_CI });
    assert.equal(status, 0);
    assert.deepEqual(embed(), { title: "kessel updated", description: "Commit 60eea50", url: `${REPO}/commit/${SHA}`, color: GREEN });
  });

  it("red CI: names the branch, the failing commit rather than the default branch's, and the run", () => {
    const { embed } = run({ event: "workflow_run", payload: RED_CI });
    assert.deepEqual(embed(), { title: "kessel CI failed on main", description: "Commit abcdef1", url: `${REPO}/actions/runs/7`, color: RED });
  });

  it("a release: green, with its tag as the version and its own link", () => {
    const { embed } = run({ event: "release", payload: RELEASE });
    assert.deepEqual(embed(), { title: "kessel released", description: "Version 1.2.0, commit 60eea50", url: RELEASE.release.html_url, color: GREEN });
  });

  it("with details off, asks GitHub only whether a newer push is already green", () => {
    run({ event: "workflow_run", payload: GREEN_CI });
    assert.deepEqual(asked(), [`api repos/example/herdr-kessel/${CI_GREENS}&per_page=1`]);
  });

  it("can't ping anyone", () => {
    assert.deepEqual(run({ event: "release", payload: RELEASE }).sent().allowed_mentions, { parse: [] });
  });

  it("asks Discord to confirm the message was saved", () => {
    run({ event: "release", payload: RELEASE });
    assert.equal(readFileSync(join(dir, "url.txt"), "utf8"), `${SECRET}?wait=true`);
  });

  it("carries hostile text from an event as text", () => {
    const hostile = 'x"; touch pwned; echo "$(touch pwned2) `touch pwned3`';
    const { status, embed } = run({ event: "workflow_run", payload: { workflow_run: { ...RED_CI.workflow_run, head_branch: hostile } } });
    assert.equal(status, 0);
    assert.equal(embed().title, `kessel CI failed on ${hostile}`);
    assert.ok(!execFileSync("ls", [dir], { encoding: "utf8" }).includes("pwned"));
  });
});

/** CI's green runs from pushes to main, as the details ask for them. */
const CI_GREENS = "actions/workflows/ci.yml/runs?branch=main&event=push&status=success";
/** CI's red runs from pushes to main, as a test post asks for them. */
const CI_FAILURES = "actions/workflows/ci.yml/runs?branch=main&event=push&status=failure";

/** @param {string} title @param {string} merge @param {string} [ref] @param {string} [merged] */
const pr = (title, merge, ref = "bb/thing", merged = "2026-12-13T10:00:00Z") => ({ title, merge_commit_sha: merge, merged_at: merged, head: { ref } });

/** This run is 50, the newest green push. The one before it, run 40, was at "old"; "new1" and this commit have landed since. */
const SINCE_OLD = {
  [CI_GREENS]: { workflow_runs: [{ id: 50, head_sha: SHA }, { id: 30, head_sha: "older" }, { id: 40, head_sha: "old" }] },
  [`compare/old...${SHA}`]: { commits: [{ sha: "new1" }, { sha: SHA }] },
};
/** @param {Run} extra */
const on = (extra) => run({ ...extra, details: "on" });
/** @param {unknown[]} pulls @param {Record<string, unknown>} [extra] @param {object} [ci] */
const updateWith = (pulls, extra = {}, ci = {}) =>
  on({ event: "workflow_run", payload: { workflow_run: { ...GREEN_CI.workflow_run, ...ci } }, api: { ...SINCE_OLD, "pulls?state=closed": pulls, ...extra } });

describe("an update's details", () => {
  it("lists what merged since the green push before this one, newest first", () => {
    const { embed } = updateWith([
      pr("fix(a): first", "new1", "bb/a", "2026-12-12T10:00:00Z"),
      pr("feat(b): second", SHA, "bb/b", "2026-12-13T10:00:00Z"),
      pr("shipped before", "older"),
    ]);
    assert.equal(embed().description, "Commit 60eea50\n\nMerged since the last update:\n• feat\\(b\\)\\: second\n• fix\\(a\\)\\: first");
  });

  it("twin: leaves out PRs that weren't merged, or only moved main or a release", () => {
    const { embed } = updateWith([
      pr("real change", "new1"),
      { ...pr("closed unmerged", SHA), merged_at: null },
      pr("plumbing", SHA, "main"),
      pr("release 1.2.0", SHA, "release/1.2.0"),
    ]);
    assert.equal(embed().description, "Commit 60eea50\n\nMerged since the last update:\n• real change");
  });

  it("copes with a PR whose branch is gone", () => {
    const { embed, output } = updateWith([{ ...pr("from a deleted fork", "new1"), head: { ref: null } }]);
    assert.ok(embed().description.includes("• from a deleted fork"));
    assert.ok(!output.includes("::warning::"));
  });

  it("a commit straight to main, with no PR: its subject", () => {
    const { embed } = updateWith([pr("elsewhere", "older")], {}, { head_commit: { message: "docs: fix a typo\n\nMore words." } });
    assert.equal(embed().description, "Commit 60eea50\n\nCommit:\n• docs\\: fix a typo");
  });

  it("with no green push before this one, this commit's own PR", () => {
    const { embed } = updateWith([pr("the first", SHA), pr("not this one", "new1")], { [CI_GREENS]: { workflow_runs: [{ id: 50, head_sha: SHA }] } });
    assert.equal(embed().description, "Commit 60eea50\n\nMerged since the last update:\n• the first");
    assert.ok(!asked().some((line) => line.includes("compare/")));
  });

  it("posts nothing for a late re-run of an older commit, once a newer push is green", () => {
    const { status, output } = updateWith([pr("already posted", "new1")], {
      [CI_GREENS]: { workflow_runs: [{ id: 60, head_sha: "later" }, ...SINCE_OLD[CI_GREENS].workflow_runs] },
    });
    assert.equal(status, 0);
    assert.ok(output.includes("::notice::A newer push to main is already green"));
    assert.ok(!existsSync(join(dir, "payload.json")));
  });

  it("twin: posts, with details off too, when the newest green can't be read", () => {
    const { status, embed } = run({ event: "workflow_run", payload: GREEN_CI, api: { [CI_GREENS]: null } });
    assert.equal(status, 0);
    assert.equal(embed().title, "kessel updated");
  });

  it("twin: a late red run still posts, since red CI on an older commit is still red", () => {
    const { embed } = on({ event: "workflow_run", payload: RED_CI, api: { [CI_GREENS]: { workflow_runs: [{ id: 60, head_sha: "later" }] } } });
    assert.equal(embed().title, "kessel CI failed on main");
  });

  it("says nothing extra on a re-run of a run that already went green, which posted its list", () => {
    const { embed } = updateWith([pr("already posted", "new1")], { "actions/runs/50/attempts/1": { conclusion: "success" } }, { run_attempt: 2 });
    assert.equal(embed().description, "Commit 60eea50");
  });

  it("says nothing extra on a third attempt when the first went green, even with a red one between", () => {
    const { embed } = updateWith([pr("already posted", "new1")], {
      "actions/runs/50/attempts/1": { conclusion: "success" },
      "actions/runs/50/attempts/2": { conclusion: "failure" },
    }, { run_attempt: 3 });
    assert.equal(embed().description, "Commit 60eea50");
  });

  it("twin: a re-run that went green after red attempts lists what merged", () => {
    const { embed } = updateWith([pr("now green", "new1")], {
      "actions/runs/50/attempts/1": { conclusion: "failure" },
      "actions/runs/50/attempts/2": { conclusion: "cancelled" },
    }, { run_attempt: 3 });
    assert.ok(embed().description.includes("• now green"));
  });

  it("caps the list at ten and says how many more", () => {
    const lines = updateWith(Array.from({ length: 13 }, (_, i) => pr(`pr ${i}`, "new1", "bb/a", `2026-12-13T10:00:${10 + i}Z`))).embed().description.split("\n");
    assert.equal(lines.filter((l) => l.startsWith("• ")).length, 10);
    assert.equal(lines.at(-1), "…and 3 more");
  });

  for (const path of [CI_GREENS, `compare/old...${SHA}`, "pulls?state=closed", "actions/runs/50/attempts/1"]) {
    it(`still posts, with a warning, when ${path} doesn't answer`, () => {
      const { status, embed, output } = updateWith([pr("x", "new1")], { [path]: null }, path.includes("attempts") ? { run_attempt: 2 } : {});
      assert.equal(status, 0);
      assert.equal(embed().description, "Commit 60eea50");
      assert.ok(output.includes("::warning::Posting without details"));
    });
  }
});

/** @param {string} name @param {string} conclusion */
const step = (name, conclusion) => ({ name, conclusion });
/** kessel CI's one job, failed at the step `at`. */
const testsFailed = (at = "Coverage floor") => ({
  name: "Tests, coverage, types",
  conclusion: "failure",
  steps: [step("Set up job", "success"), step("Run actions/checkout@v7", "success"), step("Tests", "success"), step(at, "failure"), step("Type check", "skipped")],
});
/** @param {unknown[]} jobs */
const redWith = (jobs) => on({ event: "workflow_run", payload: RED_CI, api: { "actions/runs/7/jobs": { jobs } } });

describe("a failure's details", () => {
  it("red CI names the failed job and its failed step", () => {
    assert.equal(redWith([testsFailed()]).embed().description, "Commit abcdef1\n\nFailed:\n• Tests, coverage, types\\: Coverage floor");
  });

  it("twin: names the job alone when it failed outside any step, as in setup", () => {
    const inSetup = { name: "Tests, coverage, types", conclusion: "failure", steps: [step("Set up job", "success")] };
    assert.equal(redWith([inSetup]).embed().description, "Commit abcdef1\n\nFailed:\n• Tests, coverage, types");
  });

  it("still posts red CI when the job list doesn't answer, with a warning", () => {
    const { status, embed, output } = on({ event: "workflow_run", payload: RED_CI, api: { "actions/runs/7/jobs": null } });
    assert.equal(status, 0);
    assert.equal(embed().description, "Commit abcdef1");
    assert.ok(output.includes("::warning::Posting without details"));
  });
});

describe("a release's details", () => {
  const BODY = [
    "## What's Changed",
    "* feat(kessel): a thing by @octo in https://github.com/o/r/pull/20",
    "* release 1.2.0 by @octo in https://github.com/o/r/pull/21",
    "<!-- Release notes generated using configuration in .github/release.yml -->",
    "",
    "**Full Changelog**: https://github.com/o/r/compare/v1.1.0...v1.2.0",
  ].join("\r\n");

  it("carries the notes, tidied, with a link to all of them", () => {
    const { embed } = on({ event: "release", payload: { release: { ...RELEASE.release, body: BODY } } });
    assert.equal(embed().description, `Version 1.2.0, commit 60eea50\n\n• feat\\(kessel\\)\\: a thing\n\n[Full notes](${RELEASE.release.html_url})`);
  });

  it("twin: an empty release gets no empty link", () => {
    assert.equal(on({ event: "release", payload: { release: { ...RELEASE.release, body: "" } } }).embed().description, "Version 1.2.0, commit 60eea50");
  });
});

describe("a message sent on demand", () => {
  /** @param {string} message @param {Record<string, unknown>} [api] */
  const send = (message, api = {}) => on({ event: "workflow_dispatch", payload: { inputs: { message } }, api });

  it("offers every shape the script knows", () => {
    assert.ok(WORKFLOW.includes("options: [updated, release, ci-failed]"));
  });

  it("updated reposts the latest real update, marked as a test", () => {
    const { embed } = send("updated", {
      // The longer first: a stand-in's pattern for per_page=1 would match per_page=15 too.
      [`${CI_GREENS}&per_page=15`]: SINCE_OLD[CI_GREENS],
      [`${CI_GREENS}&per_page=1`]: { workflow_runs: [{ id: 50, head_sha: SHA.replace("60e", "70e"), head_commit: { message: "direct" } }] },
      [`compare/old...${SHA.replace("60e", "70e")}`]: { commits: [{ sha: "new1" }] },
      "pulls?state=closed": [pr("the last update", "new1")],
    });
    assert.deepEqual(embed(), {
      title: "Test: kessel updated",
      description: "Commit 70eea50\n\nMerged since the last update:\n• the last update",
      url: `${REPO}/commit/${SHA.replace("60e", "70e")}`,
      color: GREEN,
    });
  });

  it("twin: updated with no green run to read still posts, for the commit it ran on", () => {
    const { status, embed } = send("updated", { [CI_GREENS]: null });
    assert.equal(status, 0);
    assert.deepEqual(embed(), { title: "Test: kessel updated", description: "Commit 60eea50", url: `${REPO}/commit/${SHA}`, color: GREEN });
  });

  it("ci-failed reads CI's latest failure on a push to main, not the repo's, which could be this workflow's own", () => {
    const { embed } = send("ci-failed", {
      [CI_FAILURES]: { workflow_runs: [{ id: 9 }] },
      "actions/runs?status=failure": { workflow_runs: [{ id: 8 }] },
      "actions/runs/9/jobs": { jobs: [testsFailed("Tests")] },
    });
    assert.deepEqual(embed(), {
      title: "Test: kessel CI failed on main",
      description: "Commit 60eea50\n\nFailed:\n• Tests, coverage, types\\: Tests",
      url: `${REPO}/actions/runs/42`,
      color: RED,
    });
  });

  it("twin: ci-failed with no failed CI run posts the commit alone, with no warning", () => {
    const { status, embed, output } = send("ci-failed", { [CI_FAILURES]: { workflow_runs: [] } });
    assert.equal(status, 0);
    assert.equal(embed().description, "Commit 60eea50");
    assert.ok(!output.includes("::warning::"));
  });

  it("release reads the latest real release", () => {
    const { embed } = send("release", { "releases/latest": { body: "* a fix by @x in https://github.com/o/r/pull/1", html_url: `${REPO}/releases/tag/v1` } });
    assert.deepEqual(embed(), {
      title: "Test: kessel released",
      description: `Commit 60eea50\n\n• a fix\n\n[Full notes](${REPO}/releases/tag/v1)`,
      url: `${REPO}/actions/runs/42`,
      color: GREEN,
    });
  });

  it("refuses a message it doesn't know", () => {
    const { status, output } = send("deploy");
    assert.notEqual(status, 0);
    assert.ok(output.includes("No message called deploy"));
  });
});

describe("hostile text in a detail", () => {
  /** @param {string} title */
  const shown = (title) => updateWith([pr(title, "new1")]).embed().description.split("\n").at(-1);

  for (const [name, title, expected] of [
    ["a link that says anything", "[Free Nitro](https://evil.test)", "• \\[Free Nitro\\]\\(https\\://evil.test\\)"],
    ["a mention", "@everyone <@123> <@&456> <#789>", "• \\@everyone \\<\\@123\\> \\<\\@&456\\> \\<\\#789\\>"],
    ["formatting", "**bold** __u__ ~~s~~ ||spoiler|| `code`", "• \\*\\*bold\\*\\* \\_\\_u\\_\\_ \\~\\~s\\~\\~ \\|\\|spoiler\\|\\| \\`code\\`"],
    ["text that reverses itself", "safe‮gnp.exe", "• safegnp.exe"],
    ["a line separator faking a second bullet", "ok • Bogus", "• ok• Bogus"],
  ]) {
    it(name, () => assert.equal(shown(title), expected));
  }

  it("a commit's subject is text too", () => {
    const { embed } = updateWith([], {}, { head_commit: { message: "[Free Nitro](https://evil.test) @everyone" } });
    assert.equal(embed().description.split("\n").at(-1), "• \\[Free Nitro\\]\\(https\\://evil.test\\) \\@everyone");
  });

  it("never runs as code, wherever it comes in", () => {
    const hostile = 'x"; touch pwned; echo "$(touch pwned2) `touch pwned3` \' $(touch pwned4)';
    assert.equal(updateWith([pr(hostile, "new1")]).status, 0);
    assert.equal(updateWith([], {}, { head_commit: { message: hostile } }).status, 0);
    assert.equal(on({ event: "release", payload: { release: { ...RELEASE.release, body: `* ${hostile}` } } }).status, 0);
    assert.equal(redWith([{ name: hostile, conclusion: "failure", steps: [step(hostile, "failure")] }]).status, 0);
    assert.ok(!execFileSync("ls", [dir], { encoding: "utf8" }).includes("pwned"));
  });

  it("stays inside Discord's limit at the worst case, where every character needs escaping", () => {
    const { embed } = updateWith(Array.from({ length: 30 }, () => pr("*".repeat(500), "new1")));
    assert.ok(embed().description.length < 4096);
  });

  for (const [name, tag] of [["a mention", "v<@123>"], ["formatting", "v||x||"]]) {
    it(`a tag holding ${name} is no version`, () => {
      assert.equal(run({ event: "release", payload: { release: { ...RELEASE.release, tag_name: tag } } }).embed().description, "Commit 60eea50");
    });
  }

  it("twin: a real version with a prerelease and build survives", () => {
    const { embed } = run({ event: "release", payload: { release: { ...RELEASE.release, tag_name: "v1.2.3-rc.1+b5" } } });
    assert.equal(embed().description, "Version 1.2.3-rc.1+b5, commit 60eea50");
  });

  for (const url of ["javascript:alert(1)", "not a url", "http://x.test"]) {
    it(`a link of ${url} falls back to the run, so Discord can't refuse the post`, () => {
      assert.equal(run({ event: "workflow_run", payload: { workflow_run: { ...RED_CI.workflow_run, html_url: url } } }).embed().url, `${REPO}/actions/runs/42`);
    });
  }
});

describe("with details off", () => {
  for (const [name, event, payload] of [
    ["an update", "workflow_run", GREEN_CI],
    ["a release", "release", { release: { ...RELEASE.release, body: "* a private title" } }],
    ["red CI", "workflow_run", RED_CI],
  ]) {
    it(`${name} carries the commit, and asks GitHub for nothing it would post`, () => {
      const { embed } = run({ event, payload });
      assert.match(embed().description, /^(Version [\d.]+, commit|Commit) [0-9a-f]{7}$/);
      // An update asks only whether a newer push is already green, which posts nothing.
      assert.deepEqual(asked().filter((line) => !line.endsWith(`${CI_GREENS}&per_page=1`)), []);
    });
  }

  it("is what a copy gets if the setting is missing", () => {
    assert.equal(run({ event: "release", payload: { release: { ...RELEASE.release, body: "* private" } }, details: "" }).embed().description, "Version 1.2.0, commit 60eea50");
  });
});

describe("a failed post", () => {
  for (const [name, httpCode, response] of [
    ["refused", "403", '{"message":"Missing Access"}'],
    ["rate limited", "429", '{"message":"You are being rate limited."}'],
    ["a server error", "500", "oops"],
  ]) {
    it(`fails the job when Discord's answer is ${name}`, () => {
      const { status, output } = run({ event: "release", payload: RELEASE, httpCode, response });
      assert.notEqual(status, 0);
      assert.ok(output.includes(`::error::Discord didn't save the message (status ${httpCode})`));
    });
  }

  it("fails on a success code with no saved message, which is all a 204 is", () => {
    assert.notEqual(run({ event: "release", payload: RELEASE, httpCode: "204", response: "" }).status, 0);
    assert.notEqual(run({ event: "release", payload: RELEASE, httpCode: "200", response: "{}" }).status, 0);
  });

  it("twin: a saved message passes, and the log has the status and the id", () => {
    const { status, output } = run({ event: "release", payload: RELEASE });
    assert.equal(status, 0);
    assert.ok(output.includes("Discord answered 200"));
    assert.ok(output.includes("Saved as message 999"));
  });
});

describe("the webhook", () => {
  it("is skipped cleanly when it isn't set, for a fork or before the secret is made", () => {
    const { status, output } = run({ event: "workflow_run", payload: GREEN_CI, webhook: "" });
    assert.equal(status, 0);
    assert.ok(output.includes("::notice::DISCORD_WEBHOOK_URL isn't set"));
    assert.ok(!existsSync(join(dir, "url.txt")));
  });

  it("never appears in the log of a post, or of a refused one", () => {
    assert.ok(!run({ event: "release", payload: RELEASE }).output.includes("not-a-real-token"));
    assert.ok(!run({ event: "release", payload: RELEASE, httpCode: "403", response: "{}" }).output.includes("not-a-real-token"));
  });
});
