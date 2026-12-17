// release-please's setup (.github/workflows/release.yml, its config and
// manifest) read as text, and what a merged release PR looks like to the
// updater. What this can't show is release-please's own run on GitHub, which
// only the first release PR can.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { changesFromLog, needsRestart } from "../mods/kessel/update.js";

const ROOT = new URL("..", import.meta.url).pathname;
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), "utf8");
const WORKFLOW = read(".github/workflows/release.yml");

test("release-please: one package at the root, node, tagged v1.0.0 and on", () => {
  const config = JSON.parse(read("release-please-config.json"));
  assert.deepEqual(Object.keys(config.packages), ["."]);
  const root = config.packages["."];
  assert.equal(root["release-type"], "node");
  assert.equal(root["include-component-in-tag"], false);
  assert.equal(root["initial-version"], "1.0.0");
  // No release-as or bootstrap-sha left to remove after the first release.
  assert.equal(root["release-as"], undefined);
  assert.equal(config["release-as"], undefined);
});

test("release-please: the manifest and package.json agree once released, and before it nothing is", () => {
  const released = JSON.parse(read(".release-please-manifest.json"))["."];
  const version = JSON.parse(read("package.json")).version;
  if (released === undefined) assert.equal(version, "0.0.0");
  else assert.equal(version, released);
});

test("release.yml: pushes to main only, and nothing but release-please", () => {
  const on = WORKFLOW.slice(WORKFLOW.indexOf("\non:"), WORKFLOW.indexOf("\nconcurrency:"));
  assert.match(on, /^\s+push:\n\s+branches: \[main\]\s*$/m);
  assert.doesNotMatch(on, /pull_request|schedule|workflow_dispatch|release:/);
  assert.equal((WORKFLOW.match(/^\s+- uses: /gm) ?? []).length, 1);
  assert.match(WORKFLOW, /^\s+- uses: googleapis\/release-please-action@v5$/m);
  assert.doesNotMatch(WORKFLOW, /^\s+run: /m);
  assert.match(WORKFLOW, /timeout-minutes: 5/);
});

test("a merged release PR, squashed or not: one change in the update dialog, and no restart", () => {
  const log = `${"a".repeat(40)}\x1f${"b".repeat(40)} ${"c".repeat(40)}\x1fMerge pull request #22 from octo/release-please--branches--main--components--herdr-kessel\x1fchore(main): release 1.0.0\n\x1e`;
  assert.deepEqual(changesFromLog(log), { changes: [{ text: "chore(main): release 1.0.0", pr: "#22" }], total: 1 });
  // Squashed, as the repo merges: its subject, with the number.
  const squash = `${"a".repeat(40)}\x1f${"b".repeat(40)}\x1fchore(main): release 1.0.0 (#22)\x1f\x1e`;
  assert.deepEqual(changesFromLog(squash), { changes: [{ text: "chore(main): release 1.0.0", pr: "#22" }], total: 1 });
  assert.equal(needsRestart("CHANGELOG.md\n.release-please-manifest.json\npackage.json\n"), false);
});
