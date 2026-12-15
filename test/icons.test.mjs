// A space's logo (mods/kessel/icons.js): where it's looked for and in what order, the
// deep ranking, the cache name, the kit's settings, which folders are due a
// look, and the letter tile whenever anything is missing or wrong.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  COPY_ICON, FAVICON_DIRS, FAVICON_NAMES, FIND_ICON, ICON_PATHSPECS, LOGOS_KEY, LOGO_EVERY_MS, deepIcons, faviconCandidates, faviconFile,
  OWN_APP, findLogo, sameLogos, fnv, ownMark, tileImage, foundIcon, iconMapPath, logoFor, logoSettings, logosDue, mappedIcon, parseIconMap, repoOf,
} from "../mods/kessel/icons.js";

const HOME = "/home/u";

test("candidates: each name in each folder, names first, the root last for each name", () => {
  const c = faviconCandidates("/r/demo-app/");
  assert.equal(c.length, FAVICON_NAMES.length * FAVICON_DIRS.length);
  assert.deepEqual(c.slice(0, 6), [
    "/r/demo-app/public/favicon.svg", "/r/demo-app/static/favicon.svg", "/r/demo-app/app/favicon.svg",
    "/r/demo-app/src/app/favicon.svg", "/r/demo-app/web/favicon.svg", "/r/demo-app/favicon.svg",
  ]);
  assert.equal(c[6], "/r/demo-app/public/favicon.png");
  assert.equal(c.at(-1), "/r/demo-app/apple-touch-icon.png");
  // docs/ is never a candidate: the reason a logo kept there needs the map.
  assert.ok(!c.some((p) => p.includes("/docs/")));
});

test("deep ranking: favicon names first, then icon.png, sized icons, app icons; shallower wins a tie", () => {
  const files = [
    "ios/AppIcon.appiconset/dark.png",
    "ios/AppIcon.appiconset/icon-1024.png",
    "assets/icon-192.png",
    "assets/icon.png",
    "deep/er/favicon.ico",
    "site/favicon.ico",
    "site/apple-touch-icon.png",
    "",
  ];
  assert.deepEqual(deepIcons(files), [
    "site/favicon.ico", "deep/er/favicon.ico", "site/apple-touch-icon.png", "assets/icon.png", "assets/icon-192.png",
    "ios/AppIcon.appiconset/icon-1024.png", "ios/AppIcon.appiconset/dark.png",
  ]);
  // A tie at the same depth goes by name.
  assert.deepEqual(deepIcons(["b/favicon.svg", "a/favicon.svg"]), ["a/favicon.svg", "b/favicon.svg"]);
});

test("deep ranking skips icons that belong to something else, and names that aren't icons", () => {
  for (const dir of ["node_modules", "vendor", "vendored", "third_party", "test", "tests", "__tests__", "fixtures", "templates", "example", "examples", "doc", "docs", "dist", "build"]) {
    assert.deepEqual(deepIcons([`${dir}/favicon.svg`, `x/${dir}/favicon.png`]), [], dir);
  }
  assert.deepEqual(deepIcons(["logo.png", "favicon.svg.bak", "myicon.svg"]), []);
  assert.deepEqual(deepIcons(["Docs/Favicon.ICO", "Web/Favicon.ICO"]), ["Web/Favicon.ICO"]);
  assert.ok(ICON_PATHSPECS.every((p) => p.startsWith(":(glob,icase)**/")));
});

test("cache name: the FNV-1a hash of the icon's path, its mtime, SVG kept, the rest PNG", () => {
  assert.equal(fnv(""), "811c9dc5");
  assert.equal(fnv("a"), "e40c292c");
  assert.equal(fnv("foobar"), "bf9cf968");
  assert.equal(faviconFile("/r/demo-app/public/favicon.svg", "1700000000"), `favicons/${fnv("/r/demo-app/public/favicon.svg")}-1700000000.svg`);
  assert.equal(faviconFile("/r/demo-app/Icon.SVG", 5), `favicons/${fnv("/r/demo-app/Icon.SVG")}-5.svg`);
  assert.equal(faviconFile("/r/demo-app/favicon.ico", 7), `favicons/${fnv("/r/demo-app/favicon.ico")}-7.png`);
});

test("the map: folders and icons under ~, relative icons beside the map, junk ignored", () => {
  const map = parseIconMap(JSON.stringify({
    "~/code/demo-app/": "~/art/demo.png",
    "/srv/site": "site.svg",
    "/srv/abs": "/art/abs.svg",
    "": "x.svg",
    "/srv/bad": 3,
    "/srv/empty": "",
  }), "~/maps/icons.json", HOME);
  assert.deepEqual(map, {
    "/home/u/code/demo-app": "/home/u/art/demo.png",
    "/srv/site": "/home/u/maps/site.svg",
    "/srv/abs": "/art/abs.svg",
  });
  for (const text of ["", "nope", "[]", "null", "3"]) assert.deepEqual(parseIconMap(text, "/m.json", HOME), {}, text);
});

test("the map's path: absolute or under ~ only", () => {
  assert.equal(iconMapPath(" ~/icons.json ", HOME), "/home/u/icons.json");
  assert.equal(iconMapPath("/etc/icons.json", HOME), "/etc/icons.json");
  for (const v of ["", "icons.json", "./icons.json", null, 3, undefined]) assert.equal(iconMapPath(v, HOME), null);
});

test("a mapped icon: by the checkout's folder, else a worktree's main checkout", () => {
  const icons = { "/r/demo-app": "/art/demo.png", "/r/main-co": "/art/main.png" };
  assert.equal(mappedIcon(icons, "/r/demo-app/", null), "/art/demo.png");
  assert.equal(mappedIcon(icons, "/r/wt/feature", "/r/main-co/.git"), "/art/main.png");
  assert.equal(mappedIcon(icons, "/r/wt/feature", "/r/main-co/.bare"), "/art/main.png");
  assert.equal(mappedIcon(icons, "/r/wt/feature", "/r/main-co/.git/worktrees/feature"), null);
  assert.equal(mappedIcon(icons, "/r/other", null), null);
  // Only the map's own keys, never what an object inherits.
  assert.equal(mappedIcon({}, "constructor", null), null);
});

test("settings: logos on unless favicons is false, with or without the kit's config", () => {
  assert.deepEqual(logoSettings(null, HOME), { on: true, map: null });
  // There but unreadable (saved mid-edit): null, so the last settings that read stand.
  for (const text of ["not json", "[]", "null", "3", ""]) assert.equal(logoSettings(text, HOME), null, text);
  assert.deepEqual(logoSettings("{}", HOME), { on: true, map: null });
  assert.deepEqual(logoSettings(JSON.stringify({ favicons: false, space_icons: "~/i.json" }), HOME), { on: false, map: "/home/u/i.json" });
  assert.deepEqual(logoSettings(JSON.stringify({ favicons: true, space_icons: "~/i.json" }), HOME), { on: true, map: "/home/u/i.json" });
  assert.deepEqual(logoSettings(JSON.stringify({ space_icons: "" }), HOME), { on: true, map: null });
});

test("due: each absolute folder once, at most every LOGO_EVERY_MS", () => {
  const now = 10 * LOGO_EVERY_MS;
  const lookedAt = { "/r/fresh": now - LOGO_EVERY_MS + 1, "/r/stale": now - LOGO_EVERY_MS, "/r/future": now + 1000 };
  assert.deepEqual(logosDue(["/r/new", "/r/new", "/r/fresh", "/r/stale", "/r/future", null, undefined, "", "relative/x"], lookedAt, now),
    ["/r/new", "/r/stale", "/r/future"]);
});

test("fallback: the letter tile unless the shared value names a cached logo for the folder", () => {
  const logos = { "/r/demo-app": "favicons/0a1b2c3d-1700000000.png", "/r/svg": "favicons/0a1b2c3d-1.svg", "/r/odd": "/etc/passwd", "/r/num": 3 };
  assert.equal(LOGOS_KEY, "kessel.logos");
  assert.equal(logoFor(logos, "/r/demo-app"), "favicons/0a1b2c3d-1700000000.png");
  assert.equal(logoFor(logos, "/r/svg"), "favicons/0a1b2c3d-1.svg");
  for (const cwd of ["/r/odd", "/r/num", "/r/none", null, undefined, ""]) assert.equal(logoFor(logos, cwd), null, String(cwd));
  for (const v of [null, undefined, "x", 3]) assert.equal(logoFor(v, "/r/demo-app"), null);
  assert.equal(logoFor({ "/r/x": "favicons/../../secret-1.png" }, "/r/x"), null);
});

test("the shared map is the same in any key order, and only with the same entries", () => {
  assert.ok(sameLogos({ "/a": "x", "/b": "y" }, { "/b": "y", "/a": "x" }));
  assert.ok(sameLogos(null, {}));
  assert.ok(sameLogos(undefined, {}));
  assert.ok(!sameLogos(null, { "/a": "x" }));
  assert.ok(!sameLogos({ "/a": "x" }, { "/a": "z" }));
  assert.ok(!sameLogos({ "/a": "x", "/b": "y" }, { "/a": "x" }));
  assert.ok(!sameLogos({ "/a": "x" }, { "/a": "x", "/b": "y" }));
});

test("answers from the shell: found icons and repos", () => {
  assert.deepEqual(foundIcon({ code: 0, stdout: "/r/a/favicon.svg\n1700000000\n" }), { path: "/r/a/favicon.svg", mtime: "1700000000" });
  assert.equal(foundIcon({ code: 0, stdout: "" }), null);
  assert.equal(foundIcon({ code: 0, stdout: "/r/a/favicon.svg\nlater\n" }), null);
  assert.equal(foundIcon({ code: 1, stdout: "/r/a/favicon.svg\n1\n" }), null);
  assert.equal(foundIcon(/** @type {any} */ (null)), null);
  assert.deepEqual(repoOf({ code: 0, stdout: "/r/a\n/r/a/.git\n" }), { top: "/r/a", common: "/r/a/.git" });
  assert.deepEqual(repoOf({ code: 0, stdout: "/r/a\n" }), { top: "/r/a", common: null });
  assert.equal(repoOf({ code: 128, stdout: "" }), null);
  assert.equal(repoOf({ code: 0, stdout: "relative\n" }), null);
  assert.equal(repoOf({ code: 0, stdout: "" }), null);
});

/**
 * A pretend shell over a pretend disk: `files` is {path: mtime}, `tracked` git's
 * index for the repo, `copyOk` whether the copy says ok. Records every call.
 */
function fakeExec({ top = "/r/demo-app", common = "/r/demo-app/.git", files = {}, tracked = [], copyOk = true, repo = true } = {}) {
  const calls = [];
  /** @type {import("../mods/kessel/icons.js").Exec} */
  const exec = async (command, args, options) => {
    calls.push({ command, args, options });
    if (command === "git" && args[0] === "rev-parse") return repo ? { code: 0, stdout: `${top}\n${common}\n` } : { code: 128, stdout: "" };
    if (command === "git" && args[0] === "ls-files") return { code: 0, stdout: tracked.join("\0") };
    if (args[1] === FIND_ICON) {
      const hit = args.slice(3).find((p) => Object.hasOwn(files, p));
      return hit ? { code: 0, stdout: `${hit}\n${files[hit]}\n` } : { code: 0, stdout: "" };
    }
    if (args[1] === COPY_ICON) return { code: copyOk ? 0 : 1, stdout: copyOk ? "ok\n" : "" };
    throw new Error(`unexpected ${command}`);
  };
  return { exec, calls };
}

test("findLogo: the map's icon first, ahead of the repo's own", async () => {
  const { exec, calls } = fakeExec({ files: { "/art/demo.png": 11, "/r/demo-app/public/favicon.svg": 22 } });
  const file = await findLogo("/r/demo-app/src", { exec, appHome: "/h", icons: { "/r/demo-app": "/art/demo.png" } });
  assert.equal(file, faviconFile("/art/demo.png", "11"));
  assert.deepEqual(calls[0].options, { cwd: "/r/demo-app/src", timeout: 10000 });
  assert.deepEqual(calls[1].args.slice(3), ["/art/demo.png", ...faviconCandidates("/r/demo-app")]);
  const copy = calls[2].args;
  assert.deepEqual(copy.slice(3), ["/art/demo.png", `/h/${file}`, `/h/favicons/${fnv("/art/demo.png")}-`]);
});

test("findLogo: the usual folders when nothing is mapped, then git's index", async () => {
  const own = fakeExec({ files: { "/r/demo-app/app/favicon.ico": 5 } });
  assert.equal(await findLogo("/r/demo-app", { exec: own.exec, appHome: "/h", icons: {} }), faviconFile("/r/demo-app/app/favicon.ico", "5"));
  assert.ok(!own.calls.some((c) => c.args[0] === "ls-files"));

  const deep = fakeExec({ files: { "/r/demo-app/site/favicon.ico": 9 }, tracked: ["docs/assets/favicon.ico", "site/favicon.ico"] });
  assert.equal(await findLogo("/r/demo-app", { exec: deep.exec, appHome: "/h", icons: {} }), faviconFile("/r/demo-app/site/favicon.ico", "9"));
  const ls = deep.calls.find((c) => c.args[0] === "ls-files");
  assert.deepEqual(ls?.args, ["ls-files", "-z", "--", ...ICON_PATHSPECS]);
  assert.deepEqual(ls?.options, { cwd: "/r/demo-app", timeout: 10000 });
  // docs/ is skipped, so only site/ is asked about.
  assert.deepEqual(deep.calls.at(-2)?.args.slice(3), ["/r/demo-app/site/favicon.ico"]);
});

test("findLogo: the letter tile when there's no repo, no icon, a failed copy, or a throw", async () => {
  const env = (/** @type {any} */ o) => ({ exec: fakeExec(o).exec, appHome: "/h", icons: {} });
  assert.equal(await findLogo("/r/x", env({ repo: false })), null);
  assert.equal(await findLogo("/r/x", env({})), null);
  assert.equal(await findLogo("/r/x", env({ tracked: ["site/favicon.ico"] })), null);
  assert.equal(await findLogo("/r/x", env({ files: { "/r/demo-app/favicon.svg": 1 }, copyOk: false })), null);
  assert.equal(await findLogo("/r/x", { exec: async () => { throw new Error("no git"); }, appHome: "/h", icons: {} }), null);
});

// The point of copying the kit's rules: kessel and the sidebar agree. Checked
// against scruffyherdr's own when it's installed here; skipped elsewhere.
const KIT = `${homedir()}/.config/herdr-app/mods/kit-spaces/fit.js`;
test("matches scruffyherdr's kit-spaces, when installed", { skip: !existsSync(KIT) && "kit-spaces not installed" }, async () => {
  const kit = await import(KIT);
  assert.deepEqual(kit.FAVICON_NAMES, FAVICON_NAMES);
  assert.deepEqual(kit.FAVICON_DIRS, FAVICON_DIRS);
  assert.deepEqual(kit.ICON_PATHSPECS, ICON_PATHSPECS);
  assert.deepEqual(kit.faviconCandidates("/r/demo-app"), faviconCandidates("/r/demo-app"));
  const files = ["a/favicon.svg", "docs/favicon.ico", "icon-32.png", "x/AppIcon.appiconset/tinted.png", "x/AppIcon.appiconset/a.png", "icon.png", "b/c/favicon.png"];
  assert.deepEqual(kit.deepIcons(files), deepIcons(files));
  for (const s of ["", "/r/demo-app/favicon.svg", "ünïcode/📦"]) assert.equal(kit.fnv(s), fnv(s));
  assert.equal(kit.faviconFile("/r/a.ICO", 3), faviconFile("/r/a.ICO", 3));
  const text = JSON.stringify({ "~/a": "b.svg", "/c/": "~/d.png" });
  assert.deepEqual(kit.parseIconMap(text, "~/m/i.json", HOME), parseIconMap(text, "~/m/i.json", HOME));
  assert.equal(kit.iconMapPath("~/x.json", HOME), iconMapPath("~/x.json", HOME));
  // The shell scripts that name, copy and clean the shared cache, word for word.
  const main = readFileSync(KIT.replace(/fit\.js$/, "main.js"), "utf8");
  assert.ok(main.includes(JSON.stringify(FIND_ICON).slice(1, -1).replaceAll('\\"', '"')) || main.includes(FIND_ICON), "FIND_ICON");
  for (const line of COPY_ICON.split("\n")) assert.ok(main.includes(`'${line}'`), line);
  assert.equal(kit.mappedIcon({ "/r/m": "i" }, "/r/w", "/r/m/.git"), mappedIcon({ "/r/m": "i" }, "/r/w", "/r/m/.git"));
});

test("kessel's own mark: the variant that reads on the card behind it", () => {
  assert.equal(ownMark("#100e1c"), "mods/kessel/art/kessel-mark-dark.png");
  assert.equal(ownMark("#f6f5fa"), "mods/kessel/art/kessel-mark-light.png");
  assert.equal(ownMark(undefined), "mods/kessel/art/kessel-mark-dark.png");
  // Both ship with the mod, as PNGs, square.
  for (const v of ["dark", "light"]) {
    const png = readFileSync(new URL(`../mods/kessel/art/kessel-mark-${v}.png`, import.meta.url));
    assert.equal(png.subarray(1, 4).toString(), "PNG", v);
    assert.equal(png.readUInt32BE(16), png.readUInt32BE(20), v);
  }
});

test("a tile's image: kessel's mark for its own handoffs, else the space's logo, else the letter", () => {
  const logos = { "/r/demo-app": "favicons/0a1b2c3d-1.png", "/r/herdr-kessel": "favicons/0a1b2c3d-2.png" };
  assert.equal(OWN_APP, "kessel");
  assert.equal(tileImage({ app: "kessel", cwd: "/r/herdr-kessel" }, logos, "#100e1c"), "mods/kessel/art/kessel-mark-dark.png");
  assert.equal(tileImage({ app: "kessel", cwd: null }, null, "#ffffff"), "mods/kessel/art/kessel-mark-light.png");
  assert.equal(tileImage({ app: "demo-app", cwd: "/r/demo-app" }, logos, "#100e1c"), "favicons/0a1b2c3d-1.png");
  assert.equal(tileImage({ app: "demo-app", cwd: "/r/elsewhere" }, logos, "#100e1c"), null);
  assert.equal(tileImage({ app: "Kessel", cwd: null }, logos, "#100e1c"), null);
});
