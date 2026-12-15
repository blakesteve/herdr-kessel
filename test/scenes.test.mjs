// The space scenes: kessel's own drawings, and every text color readable
// over them through the glass.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { BODY_GLASS, GLASS, SCENES as NAMES, heroVeil } from "../mods/kessel/data.js";
import { UPDATE, heroHeight } from "../mods/kessel/update.js";
import { PALETTE } from "../mods/kessel/look.js";
import { SCENES } from "../scripts/make-scenes.mjs";

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const alphaOf = (hex) => (hex.length === 9 ? parseInt(hex.slice(7, 9), 16) / 255 : 1);
/** `top` at opacity `a` over `under`, blended per channel as gpui does (sRGB). */
const over = (top, a, under) => top.map((c, i) => a * c + (1 - a) * under[i]);
const lin = (c) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// The worst a scene can put behind a line of text: its brightest 12 px
// patch, measured from a render by scripts/scene-peaks.swift. Each is tied to
// its file's hash, so a changed scene fails here until it's measured again.
const PEAKS = {
  nebula: { patch: "#9f9995", sha: "91cc3c7436d29a34" },
  maw: { patch: "#b37754", sha: "446484eb82625fe1" },
  hyperspace: { patch: "#4d5587", sha: "5a69a34afd8db8c6" },
  asteroids: { patch: "#b5836f", sha: "c1eb805d1136b65c" },
};

// Each layer a card draws on the glass, and the text colors drawn on it
// (mods/kessel/ui.js). A hovered button's text turns soft; a hovered command row
// changes only its border, so its text stays on row or accentWash.
const PAIRS = {
  glass: ["ink", "soft", "muted", "dim", "good", "accentInk", "warm", "goodInk", "warmInk"],
  well: ["soft", "muted"],
  row: ["ink", "dim", "good", "accentInk", "warm", "soft"],
  accentWash: ["ink", "soft", "good", "accentInk", "warm"],
  hover: ["soft"],
  goodWash: ["goodInk"],
  warmWash: ["warm", "warmInk"],
  warmWashOn: ["warmInk"],
  // The update dialog's done step: its ✓ on the filled circle.
  goodFill: ["goodMark"],
};

test("every text color is 4.5:1 or better on each layer it's drawn on, over each scene's brightest patch", () => {
  for (const [scene, { patch }] of Object.entries(PEAKS)) {
    const glass = over(rgb(PALETTE.cardSolid), GLASS, rgb(patch));
    for (const [layer, texts] of Object.entries(PAIRS)) {
      const bg = layer === "glass" ? glass : over(rgb(PALETTE[layer]), alphaOf(PALETTE[layer]), glass);
      for (const t of texts) {
        const r = ratio(rgb(PALETTE[t]), bg);
        assert.ok(r >= 4.5, `${scene}: ${t} on ${layer} is ${r.toFixed(2)}:1`);
      }
    }
  }
});

test("each scene's measured patch is for the file as it is now", () => {
  for (const [scene, { sha }] of Object.entries(PEAKS)) {
    const now = createHash("sha256").update(readFileSync(new URL(`../mods/kessel/scenes/${scene}.svg`, import.meta.url))).digest("hex").slice(0, 16);
    assert.equal(now, sha, `${scene}.svg changed: measure it again with scripts/scene-peaks.swift`);
  }
});

test("the scene files are exactly what scripts/make-scenes.mjs draws", () => {
  assert.deepEqual(Object.keys(SCENES).sort(), [...NAMES].sort());
  for (const [name, draw] of Object.entries(SCENES)) {
    const file = readFileSync(new URL(`../mods/kessel/scenes/${name}.svg`, import.meta.url), "utf8");
    assert.equal(file, draw(), `${name}.svg: rerun node scripts/make-scenes.mjs`);
  }
});

test("each scene is self-contained vector art: no raster, no outside reference", () => {
  for (const name of NAMES) {
    const file = readFileSync(new URL(`../mods/kessel/scenes/${name}.svg`, import.meta.url), "utf8");
    assert.doesNotMatch(file, /<image|href=|data:|https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
  }
});

test("the update header's veil: the text sits on a card's glass or more, and the scene shows above it", () => {
  const ramp = 36;
  const bands = heroVeil(UPDATE.heroText, ramp);
  // Laid from the bottom edge up, edge to edge, no gap or overlap.
  assert.equal(bands[0].bottom, 0);
  for (let i = 1; i < bands.length; i++) assert.equal(bands[i].bottom, bands[i - 1].bottom + bands[i - 1].h);
  assert.equal(bands.at(-1).bottom + bands.at(-1).h, UPDATE.heroText + ramp);
  // Wherever text can sit: at least the glass the contrast test above measures, even with the thin veil lifted.
  for (const b of bands) if (b.bottom < UPDATE.heroText) assert.ok(b.alpha >= GLASS, `band at ${b.bottom} is ${b.alpha}`);
  assert.equal(bands[0].alpha, 1, "solid where the header meets the panel");
  assert.ok(bands.at(-1).alpha < 0.2, "the ramp ends nearly clear");
  // Every header is tall enough to show the scene above the text's veil.
  for (const kind of ["ready", "installing", "done", "failed", "current"]) assert.ok(heroHeight(kind) > UPDATE.heroText + ramp, kind);
});

test("the update dialog's body: the nebula behind it under a card's glass or more, so the contrast test above covers it", () => {
  assert.ok(BODY_GLASS >= GLASS);
});

test("every port a run can land at is a measured scene, so Landed's words read over it as over the maw", async () => {
  const { PORTS, DEPARTURE } = await import("../mods/kessel/motion.js");
  for (const scene of [DEPARTURE, ...PORTS]) assert.ok(scene in PEAKS, `${scene} has no measured patch`);
  // Landed's words sit on the header's veil, a card's glass or more, which the contrast test measures over each patch.
  assert.ok(heroHeight("done") > UPDATE.heroText);
});
