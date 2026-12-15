#!/usr/bin/env node
// Draws kessel's four space scenes as SVG files in mods/kessel/scenes/: a nebula,
// the Maw (a cluster of black holes), a hyperspace jump and an asteroid
// run. Flat and illustrated: a limited palette per scene, soft blurred gas,
// hard-edged rocks and points of light. Every shape comes from this file and
// a seeded random number generator, so the art is kessel's own (MIT, with
// the code) and the same seed always draws the same picture.
//
//   node scripts/make-scenes.mjs
//
// Each scene is a 960 px square. The toast and the overlay center it behind
// their glass and crop what doesn't fit, so the middle carries the picture.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SIZE = 960;
const C = SIZE / 2;

/** mulberry32: a small seeded generator, so a scene redraws the same. */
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

/** The SVG around a scene's shapes: a background fill and the blur filters. */
function svg(bg, defs, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
<defs>
<filter id="haze" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="48"/></filter>
<filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>
<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
${defs}
</defs>
<rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>
${body}
</svg>
`;
}

/** A field of small stars: dots, a few brighter, each a little transparent. */
function stars(r, n, colors, maxR = 1.6) {
  let out = "";
  for (let i = 0; i < n; i++) {
    const x = f1(r() * SIZE), y = f1(r() * SIZE);
    const big = r() < 0.06;
    const rad = f1(big ? maxR + r() * 0.8 : 0.4 + r() * (maxR - 0.4));
    const o = f1(big ? 0.75 : 0.25 + r() * 0.45);
    out += `<circle cx="${x}" cy="${y}" r="${rad}" fill="${colors[Math.floor(r() * colors.length)]}" opacity="${o}"/>`;
  }
  return out;
}

/** A four-point sparkle, the illustrated kind of bright star. */
function sparkle(x, y, s, color, o = 0.85) {
  const t = s * 0.18;
  return `<path d="M${x} ${f1(y - s)} L${f1(x + t)} ${f1(y - t)} L${f1(x + s)} ${y} L${f1(x + t)} ${f1(y + t)} L${x} ${f1(y + s)} L${f1(x - t)} ${f1(y + t)} L${f1(x - s)} ${y} L${f1(x - t)} ${f1(y - t)} Z" fill="${color}" opacity="${o}"/>`;
}

/** Soft clouds of gas: blurred ellipses laid along a path. */
function gas(r, n, path, colors, size, opacity) {
  let out = "";
  for (let i = 0; i < n; i++) {
    const [x, y] = path(i / n, r);
    const rx = f1(size * (0.6 + r() * 0.8)), ry = f1(rx * (0.4 + r() * 0.5));
    const rot = Math.round(r() * 180);
    out += `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${f1(x)} ${f1(y)})" fill="${colors[i % colors.length]}" opacity="${opacity}"/>`;
  }
  return out;
}

// 1. The nebula: violet and teal gas drifting across the middle, a warm core.
function nebula() {
  const r = rng(11);
  const drift = (t, rr) => [80 + t * 800 + (rr() - 0.5) * 120, C + Math.sin(t * Math.PI * 2) * 150 + (rr() - 0.5) * 160];
  const body = [
    `<g filter="url(#haze)">${gas(r, 22, drift, ["#3b1f66", "#1d4f5e", "#5a2470"], 150, 0.75)}</g>`,
    `<g filter="url(#soft)">${gas(r, 14, drift, ["#6a3a9c", "#2a7480", "#8c3f86"], 70, 0.45)}</g>`,
    `<g filter="url(#haze)"><circle cx="${C + 60}" cy="${C - 30}" r="90" fill="#c46a5a" opacity="0.35"/></g>`,
    stars(r, 420, ["#ffffff", "#e9dcff", "#ffe6b8"]),
    sparkle(250, 300, 16, "#fff3d6"), sparkle(700, 620, 12, "#e9dcff"), sparkle(610, 220, 9, "#ffffff"), sparkle(180, 700, 10, "#ffe6b8"),
  ].join("\n");
  return svg("#0a0918", "", body);
}

// 2. The Maw: one black hole off to the side, ringed by its burning disk, in a drift of red and violet gas.
function maw() {
  const r = rng(23);
  const holes = [[C + 150, C - 70, 38]];
  const swirl = (t, rr) => {
    const a = t * Math.PI * 4;
    const d = 120 + t * 330;
    return [C + Math.cos(a) * d + (rr() - 0.5) * 60, C + Math.sin(a) * d * 0.7 + (rr() - 0.5) * 60];
  };
  // Each hole: a glow, the far side of its disk bent up over the top (the
  // lensed arc), the hole, then the near side of the disk across its front.
  let disks = "";
  for (const [x, y, s] of holes) {
    const g = `transform="rotate(-12 ${x} ${y})"`;
    disks += `<g filter="url(#soft)"><circle cx="${x}" cy="${y}" r="${f1(s * 1.9)}" fill="#c0603a" opacity="0.4"/></g>`;
    disks += `<g ${g}><path d="M${f1(x - s * 1.35)} ${y} A${f1(s * 1.35)} ${f1(s * 1.3)} 0 0 1 ${f1(x + s * 1.35)} ${y}" fill="none" stroke="#c98a48" stroke-width="${f1(s * 0.16)}" opacity="0.75"/>`;
    disks += `<path d="M${f1(x - s * 1.2)} ${y} A${f1(s * 1.2)} ${f1(s * 1.15)} 0 0 1 ${f1(x + s * 1.2)} ${y}" fill="none" stroke="#e2b67e" stroke-width="${f1(s * 0.05)}" opacity="0.7"/></g>`;
    disks += `<circle cx="${x}" cy="${y}" r="${s}" fill="#030208"/>`;
    disks += `<g ${g}><ellipse cx="${x}" cy="${y}" rx="${f1(s * 2.8)}" ry="${f1(s * 0.42)}" fill="none" stroke="#b86a3a" stroke-width="${f1(s * 0.16)}" opacity="0.5"/>`;
    disks += `<path d="M${f1(x - s * 2.4)} ${y} A${f1(s * 2.4)} ${f1(s * 0.34)} 0 0 0 ${f1(x + s * 2.4)} ${y}" fill="none" stroke="#d29a5e" stroke-width="${f1(s * 0.1)}" opacity="0.8"/></g>`;
  }
  const body = [
    `<g filter="url(#haze)">${gas(r, 18, swirl, ["#3a1633", "#241447", "#4a1d2a"], 150, 0.7)}</g>`,
    stars(r, 160, ["#ffffff", "#ffd9c2", "#e6d6ff"], 1.2),
    disks,
    sparkle(220, 300, 9, "#ffe0c0"),
  ].join("\n");
  return svg("#08060f", "", body);
}

// 3. Hyperspace: a few stars stretched into faint streaks, out at the edges; the middle stays quiet.
function hyperspace() {
  const r = rng(37);
  const vx = C - 110, vy = C - 20;
  let streaks = "";
  for (let i = 0; i < 90; i++) {
    const a = r() * Math.PI * 2;
    const d0 = 220 + r() * 260;
    const len = 40 + r() * 160;
    const x1 = vx + Math.cos(a) * d0, y1 = vy + Math.sin(a) * d0;
    const x2 = vx + Math.cos(a) * (d0 + len), y2 = vy + Math.sin(a) * (d0 + len);
    const color = ["#b9c8ff", "#d8ccff", "#8fe0f0", "#ffffff"][Math.floor(r() * 4)];
    streaks += `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="url(#streak${i % 4})" stroke-width="${f1(0.6 + r() * 1.2)}" stroke-linecap="round" opacity="${f1(0.2 + r() * 0.3)}" data-c="${color}"/>`;
  }
  // Each streak fades in from the vanishing point: four gradients, by color.
  const defs = ["#b9c8ff", "#d8ccff", "#8fe0f0", "#ffffff"].map((c, i) =>
    `<radialGradient id="streak${i}" gradientUnits="userSpaceOnUse" cx="${vx}" cy="${vy}" r="640"><stop offset="0" stop-color="${c}" stop-opacity="0"/><stop offset="0.25" stop-color="${c}" stop-opacity="0.6"/><stop offset="1" stop-color="${c}" stop-opacity="1"/></radialGradient>`).join("\n");
  const body = [
    `<g filter="url(#haze)"><circle cx="${vx}" cy="${vy}" r="220" fill="#22277a" opacity="0.55"/><circle cx="${vx + 260}" cy="${vy + 240}" r="240" fill="#4a2370" opacity="0.5"/></g>`,
    streaks.replace(/ data-c="[^"]*"/g, ""),
    stars(r, 140, ["#ffffff", "#d8ccff"], 1.1),
    `<g filter="url(#soft)"><circle cx="${vx}" cy="${vy}" r="22" fill="#c9d2ff" opacity="0.3"/></g>`,
  ].join("\n");
  return svg("#070a1f", defs, body);
}

/** An asteroid: an irregular polygon in a flat body color with one lit facet. */
function rock(r, x, y, s, body, lit) {
  const n = 7 + Math.floor(r() * 4);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const d = s * (0.72 + r() * 0.36);
    pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d * 0.85]);
  }
  const poly = pts.map(([px, py]) => `${f1(px)},${f1(py)}`).join(" ");
  const facet = [pts[n - 2], pts[n - 1], pts[0], [x + s * 0.15, y - s * 0.1]].map(([px, py]) => `${f1(px)},${f1(py)}`).join(" ");
  const crater = `<ellipse cx="${f1(x + s * 0.1)}" cy="${f1(y + s * 0.22)}" rx="${f1(s * 0.18)}" ry="${f1(s * 0.11)}" fill="#000000" opacity="0.25"/>`;
  return `<polygon points="${poly}" fill="${body}"/><polygon points="${facet}" fill="${lit}" opacity="0.8"/>${s > 22 ? crater : ""}`;
}

// 4. The asteroid run: a ringed planet low in the corner, a river of rocks crossing it.
function asteroids() {
  const r = rng(41);
  let rocks = "";
  const placed = [];
  for (let i = 0; i < 24; i++) {
    const t = r();
    const x = t * SIZE;
    const y = 180 + t * 560 + (r() - 0.5) * 300;
    const s = 6 + Math.pow(r(), 2.2) * 52;
    if (placed.some(([px, py, ps]) => Math.hypot(px - x, py - y) < (ps + s) * 0.9)) continue;
    placed.push([x, y, s]);
    const shade = r();
    rocks += rock(r, x, y, s, shade < 0.5 ? "#3a2f45" : "#463a3a", shade < 0.5 ? "#6b5a7c" : "#7a6455");
  }
  const px = 790, py = 830;
  const body = [
    `<g filter="url(#haze)">${gas(r, 12, (t, rr) => [t * SIZE, 200 + t * 520 + (rr() - 0.5) * 200], ["#2a1d4a", "#4a2a3a"], 160, 0.7)}</g>`,
    stars(r, 260, ["#ffffff", "#ffe2c4", "#d9ccff"], 1.4),
    `<g filter="url(#soft)"><circle cx="${px}" cy="${py}" r="250" fill="#b0603a" opacity="0.35"/></g>`,
    `<circle cx="${px}" cy="${py}" r="210" fill="#5a2f3f"/>`,
    `<path d="M${px - 210} ${py} A210 210 0 0 1 ${px + 210} ${py} A210 150 0 0 0 ${px - 210} ${py} Z" fill="#7a4250"/>`,
    `<path d="M${px - 160} ${py - 120} A210 210 0 0 1 ${px + 120} ${py - 170} A220 130 0 0 0 ${px - 160} ${py - 120} Z" fill="#9a5a55" opacity="0.7"/>`,
    `<ellipse cx="${px}" cy="${py}" rx="330" ry="70" transform="rotate(-14 ${px} ${py})" fill="none" stroke="#d6a26a" stroke-width="10" opacity="0.6"/>`,
    `<ellipse cx="${px}" cy="${py}" rx="300" ry="60" transform="rotate(-14 ${px} ${py})" fill="none" stroke="#e7c08a" stroke-width="4" opacity="0.5"/>`,
    rocks,
    sparkle(170, 140, 12, "#fff0d8"), sparkle(560, 90, 9, "#ffffff"),
  ].join("\n");
  return svg("#0b0814", "", body);
}

export const SCENES = { nebula, maw, hyperspace, asteroids };

// Run as a script, it writes the files; imported (by the tests), it only draws.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = join(dirname(fileURLToPath(import.meta.url)), "..", "mods", "kessel", "scenes");
  mkdirSync(out, { recursive: true });
  for (const [name, draw] of Object.entries(SCENES)) writeFileSync(join(out, `${name}.svg`), draw());
  console.log(`wrote ${Object.keys(SCENES).length} scenes to mods/kessel/scenes/`);
}
