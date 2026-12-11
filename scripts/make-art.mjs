#!/usr/bin/env node
// Draws the update dialog's motion art as SVG files in mod/art/, from code
// and a seeded random number generator, like the scenes (MIT, with the code):
//
// - ring.svg: the current step's ring, an open arc the dialog spins.
// - jump-near.svg, jump-far.svg: the hyperspace jump. Streaks of light
//   radiating from the center, near ones long and bright, far ones short and
//   faint. The dialog centers both on the maw and grows them as the jump
//   runs, the far layer slower than the near, so the stars seem to stretch
//   past you; they shrink back to points as it lands.
//
//   node scripts/make-art.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** mulberry32: a small seeded generator, so the art redraws the same. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f1 = (n) => Math.round(n * 10) / 10;

/** The ring: three quarters of a circle, round-capped, in the text color the dialog gives it. */
export function ring() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26">
<path d="M13 2.5 A10.5 10.5 0 1 1 2.5 13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
</svg>
`;
}

/**
 * A layer of hyperspace streaks around the center of a square: each a line
 * from `inner` toward the edge, fading in from its inner end, so growing the
 * layer from its center reads as stars stretching into streaks.
 * @param {{ seed: number, count: number, inner: [number, number], length: [number, number], width: [number, number], alpha: [number, number] }} o
 */
function streaks({ seed, count, inner, length, width, alpha }) {
  const S = 600;
  const C = S / 2;
  const r = rng(seed);
  const span = (/** @type {[number, number]} */ [a, b]) => a + r() * (b - a);
  const colors = ["#ffffff", "#e8e3ff", "#c9c0ff", "#ffe3d6"];
  let lines = "";
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + r() * 0.12;
    const r0 = span(inner);
    const r1 = Math.min(C * 0.98, r0 + span(length));
    const [x0, y0, x1, y1] = [C + Math.cos(angle) * r0, C + Math.sin(angle) * r0, C + Math.cos(angle) * r1, C + Math.sin(angle) * r1];
    const color = colors[Math.floor(r() * colors.length)];
    lines += `<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" stroke="${color}" stroke-opacity="${f1(span(alpha) * 10) / 10}" stroke-width="${f1(span(width))}" stroke-linecap="round"/>\n`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
<defs>
<radialGradient id="fade" cx="50%" cy="50%" r="50%"><stop offset="0.12" stop-color="#fff" stop-opacity="0"/><stop offset="0.45" stop-color="#fff" stop-opacity="1"/></radialGradient>
<mask id="m"><rect width="${S}" height="${S}" fill="url(#fade)"/></mask>
</defs>
<g mask="url(#m)">
${lines}</g>
</svg>
`;
}

export const ART = {
  ring,
  "jump-near": () => streaks({ seed: 7101, count: 64, inner: [40, 120], length: [90, 220], width: [1.2, 2.4], alpha: [0.55, 0.95] }),
  "jump-far": () => streaks({ seed: 7202, count: 96, inner: [20, 90], length: [30, 110], width: [0.8, 1.4], alpha: [0.3, 0.6] }),
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = join(dirname(fileURLToPath(import.meta.url)), "..", "mod", "art");
  mkdirSync(out, { recursive: true });
  for (const [name, draw] of Object.entries(ART)) writeFileSync(join(out, `${name}.svg`), draw());
}
