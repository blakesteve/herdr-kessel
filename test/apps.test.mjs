// The banner's apps decide the logo and the branch, not the session's folder
// (hook/save-handoff.mjs appFolder, appsOf; mods/kessel/icons.js tileImages).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appFolder, appKey, appsOf, gitCommon, herdrSpaces, record, repoTop } from "../hook/save-handoff.mjs";
import { parseHandoff } from "../hook/parse.mjs";
import { logoFolders, tileImages } from "../mods/kessel/icons.js";

/** A folder of fake repos: tea-shop on demo/menu, kettle-ui on demo/kettle, plain (no repo), and a tea-shop worktree. */
function world() {
  const root = mkdtempSync(join(tmpdir(), "kessel-apps-"));
  const repo = (name, branch) => {
    mkdirSync(join(root, name, ".git"), { recursive: true });
    writeFileSync(join(root, name, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
    mkdirSync(join(root, name, "src"), { recursive: true });
    return join(root, name);
  };
  const tea = repo("tea-shop", "demo/menu");
  const kettle = repo("kettle-ui", "demo/kettle");
  repo("herdr-tea", "main");
  mkdirSync(join(root, "plain"));
  // A worktree of tea-shop, elsewhere, on its own branch.
  const wtGit = join(tea, ".git", "worktrees", "wt");
  mkdirSync(wtGit, { recursive: true });
  writeFileSync(join(wtGit, "HEAD"), "ref: refs/heads/demo/worktree\n");
  writeFileSync(join(wtGit, "commondir"), "../..\n");
  mkdirSync(join(root, "wt"));
  writeFileSync(join(root, "wt", ".git"), `gitdir: ${wtGit}\n`);
  const spaces = [
    { name: "tea-shop", folder: tea },
    { name: "kettle-ui", folder: kettle },
    { name: "tea", folder: join(root, "herdr-tea") },
    { name: "Notes", folder: join(root, "plain") },
  ];
  return { root, tea, kettle, spaces, done: () => rmSync(root, { recursive: true, force: true }) };
}

const handoff = (banner) => parseHandoff(`━━━━ HANDOFF · ${banner} ━━━━\n\nDone.\n\n\`\`\`bash\ngit push\n\`\`\``);

test("names match apart from case, spaces and dashes", () => {
  assert.equal(appKey("Tea Shop"), appKey("tea-shop"));
  assert.equal(appKey("TeaShop"), "teashop");
  assert.equal(appKey(""), "");
});

test("repoTop and gitCommon: a worktree shares its repo's .git", () => {
  const w = world();
  try {
    assert.equal(repoTop(join(w.tea, "src")), w.tea);
    assert.equal(repoTop(join(w.root, "plain")), null);
    assert.equal(gitCommon(join(w.root, "wt")), join(w.tea, ".git"));
    assert.equal(gitCommon(w.tea), join(w.tea, ".git"));
  } finally { w.done(); }
});

test("the session's own repo, when its folder has the app's name", () => {
  const w = world();
  try {
    const cwd = join(w.tea, "src");
    assert.equal(appFolder("tea-shop", cwd, () => { throw new Error("no need to ask Herdr"); }), cwd);
    assert.equal(appFolder("Tea Shop", cwd, () => []), cwd);
  } finally { w.done(); }
});

test("the space named for the app, wherever the session sits", () => {
  const w = world();
  try {
    // In another app's repo (a cd that stuck), and in a folder that's no repo at all.
    assert.equal(appFolder("tea-shop", w.kettle, () => w.spaces), w.tea);
    assert.equal(appFolder("tea-shop", join(w.root, "plain"), () => w.spaces), w.tea);
    assert.equal(appFolder("tea-shop", null, () => w.spaces), w.tea);
    // By the space's name, and else by its folder's.
    assert.equal(appFolder("tea", w.kettle, () => w.spaces), join(w.root, "herdr-tea"));
    assert.equal(appFolder("herdr-tea", w.kettle, () => w.spaces), join(w.root, "herdr-tea"));
  } finally { w.done(); }
});

test("a space's folder gives way to the session's in the same repo, so the branch is the one it's on", () => {
  const w = world();
  try {
    assert.equal(appFolder("tea-shop", join(w.root, "wt"), () => w.spaces), join(w.root, "wt"));
  } finally { w.done(); }
});

test("no folder found: none, not the session's", () => {
  const w = world();
  try {
    assert.equal(appFolder("teapot", w.kettle, () => w.spaces), null);
    assert.equal(appFolder("teapot", w.kettle, () => []), null);
    assert.equal(appFolder("", w.kettle, () => w.spaces), null);
  } finally { w.done(); }
});

test("one app: its folder and its branch, from a session in another repo", () => {
  const w = world();
  try {
    const r = appsOf(handoff("tea-shop"), w.kettle, () => w.spaces, w.root);
    assert.deepEqual(r, { app: "tea-shop", apps: [{ name: "tea-shop", folder: w.tea }], branch: "demo/menu" });
  } finally { w.done(); }
});

test("one app not found: no folder and no branch", () => {
  const w = world();
  try {
    const r = appsOf(handoff("teapot"), w.kettle, () => w.spaces, w.root);
    assert.deepEqual(r, { app: "teapot", apps: [{ name: "teapot", folder: null }], branch: null });
  } finally { w.done(); }
});

test("several apps: each one's folder, and no branch", () => {
  const w = world();
  try {
    const r = appsOf(handoff("kettle-ui + tea-shop"), join(w.root, "plain"), () => w.spaces, w.root);
    assert.deepEqual(r.apps, [{ name: "kettle-ui", folder: w.kettle }, { name: "tea-shop", folder: w.tea }]);
    assert.equal(r.branch, null);
  } finally { w.done(); }
});

test("a banner naming no app: the session's folder and branch, as always", () => {
  const w = world();
  try {
    const h = parseHandoff("━━━━ HANDOFF ━━━━\n\nDone.\n\n```bash\ngit push\n```");
    const r = appsOf(h, join(w.kettle, "src"), () => w.spaces, w.root);
    assert.deepEqual(r, { app: "kettle-ui", apps: [], branch: "demo/kettle" });
  } finally { w.done(); }
});

test("no banner: the app is where the first cd goes, named by its space", () => {
  const w = world();
  try {
    const h = parseHandoff(`Here's what's open.\n\n\`cd ${w.tea} && git switch dev\``);
    const r = appsOf(h, join(w.root, "plain"), () => w.spaces, w.root);
    assert.deepEqual(r, { app: "tea-shop", apps: [{ name: "tea-shop", folder: w.tea }], branch: "demo/menu" });
    // ~/ is the home folder; without a space, the repo's folder names it.
    const home = parseHandoff("Ready.\n\n```bash\ncd ~/kettle-ui\ngit push\n```");
    assert.deepEqual(appsOf(home, null, () => [], w.root),
      { app: "kettle-ui", apps: [{ name: "kettle-ui", folder: w.kettle }], branch: "demo/kettle" });
  } finally { w.done(); }
});

test("no banner and no cd: the session's folder", () => {
  const w = world();
  try {
    const h = parseHandoff("Ready.\n\n```bash\ngit push\n```");
    assert.deepEqual(appsOf(h, w.tea, () => w.spaces, w.root),
      { app: "tea-shop", apps: [{ name: "tea-shop", folder: w.tea }], branch: "demo/menu" });
  } finally { w.done(); }
});

test("record: the banner's app wins over the session's folder", () => {
  const w = world();
  try {
    const md = "━━━━ HANDOFF · tea-shop ━━━━\n\nDone.\n\n```bash\ngit push\n```";
    const r = record({ last_assistant_message: md, cwd: w.kettle }, "t1", 1, { spaces: () => w.spaces, home: w.root });
    assert.equal(r.cwd, w.kettle);
    assert.equal(r.branch, "demo/menu");
    assert.deepEqual(r.apps, [{ name: "tea-shop", folder: w.tea }]);
    assert.equal(r.banner, true);
  } finally { w.done(); }
});

test("herdrSpaces: this machine's spaces, and none when Herdr doesn't answer", () => {
  const out = JSON.stringify({ spaces: [
    { name: "tea-shop", folder: "/w/tea-shop", machine: null },
    { name: "far", folder: "/w/far", machine: "build-box" },
    { name: "home", folder: "", machine: null },
  ] });
  assert.deepEqual(herdrSpaces(/** @type {any} */ (() => out)), [{ name: "tea-shop", folder: "/w/tea-shop" }]);
  assert.deepEqual(herdrSpaces(/** @type {any} */ (() => { throw new Error("no Herdr"); })), []);
  assert.deepEqual(herdrSpaces(/** @type {any} */ (() => "not json")), []);
});

test("the mod: a logo per app in the banner's order, kessel's mark for kessel", () => {
  const logos = { "/w/tea-shop": "favicons/0a1b2c3d-1.png" };
  const h = { app: "kessel + tea-shop + teapot", cwd: "/w/kettle-ui",
    apps: [{ name: "kessel", folder: "/w/herdr-kessel" }, { name: "tea-shop", folder: "/w/tea-shop" }, { name: "teapot", folder: null }] };
  assert.deepEqual(tileImages(h, logos, "#100e1c"), [
    { name: "kessel", image: "mods/kessel/art/kessel-mark-dark.png" },
    { name: "tea-shop", image: "favicons/0a1b2c3d-1.png" },
    { name: "teapot", image: null },
  ]);
  assert.deepEqual(logoFolders(h), ["/w/herdr-kessel", "/w/tea-shop"]);
});

test("the mod: a record without apps keeps the session's folder", () => {
  const logos = { "/w/tea-shop": "favicons/0a1b2c3d-1.png" };
  const h = { app: "tea-shop", cwd: "/w/tea-shop" };
  assert.deepEqual(tileImages(h, logos, "#100e1c"), [{ name: "tea-shop", image: "favicons/0a1b2c3d-1.png" }]);
  assert.deepEqual(logoFolders(h), ["/w/tea-shop"]);
  assert.deepEqual(logoFolders({ app: "x", cwd: null, apps: [] }), []);
  // A banner naming one app that wasn't found: the letter tile, never the session's logo.
  assert.deepEqual(tileImages({ app: "teapot", cwd: "/w/tea-shop", apps: [{ name: "teapot", folder: null }] }, logos, "#100e1c"),
    [{ name: "teapot", image: null }]);
});
