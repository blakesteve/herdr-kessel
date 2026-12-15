// kessel's ⬆ button on herdr-scruffy's strip (mods/kessel/strip.js): when it shows,
// what it says, publishing and clearing it, and the presses it answers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BUTTONS_KEY, BUTTON_EVERY_MS, BUTTON_ID, PRESS_KEY, buttonsStep, freshPress, listedAsAddon, stripButton } from "../mods/kessel/strip.js";
import { updateCardFor } from "../mods/kessel/update.js";

const A = "a".repeat(40);
const B = "b".repeat(40);
const ready = { kind: "ready", from: A, target: B, behind: 3, changes: [], restart: false, root: "/home/u/herdr-kessel" };
const refused = { kind: "refused", reason: "changes", branch: "main", ahead: 0, behind: 3 };
/** The toast's card for a check, with checks on and nothing put away. */
const card = (c) => updateCardFor(c, true, null);

test("the keys are herdr-scruffy's, and kessel writes only buttons", () => {
  assert.equal(BUTTONS_KEY, "kit.addon.buttons");
  assert.equal(PRESS_KEY, "kit.addon.press");
});

test("stripButton: shows for an update kessel can install, in the card's voice", () => {
  const b = stripButton(ready, card(ready));
  assert.deepEqual(b, {
    id: BUTTON_ID, glyph: "⬆", label: "kessel", short: "⬆ kessel", alert: "+3",
    tip: "A kessel update is waiting: 3 changes on main. Click to see what's new.",
  });
  assert.equal(stripButton({ ...ready, behind: 1 }, card(ready)).tip, "A kessel update is waiting: 1 change on main. Click to see what's new.");
  // herdr-signals drops a button whose short or alert is empty or over 40 characters.
  for (const k of ["short", "alert"]) assert.ok(b[k].length >= 1 && b[k].length <= 40);
});

test("stripButton: none without an update, with checks off, once put away, or for a clone it won't touch", () => {
  assert.equal(stripButton(null, card(null)), null);
  assert.equal(stripButton({ kind: "current" }, card({ kind: "current" })), null);
  assert.equal(stripButton({ kind: "offline" }, card({ kind: "offline" })), null);
  // Checks off: no card, no button.
  assert.equal(stripButton(ready, updateCardFor(ready, false, null)), null);
  // Put away until a newer one: the card's key is the target.
  assert.equal(stripButton(ready, updateCardFor(ready, true, B)), null);
  assert.notEqual(stripButton(ready, updateCardFor(ready, true, A)), null);
  // Not on main, local changes, commits of its own: the toast's card says why; the strip stays quiet.
  assert.notEqual(card(refused), null);
  assert.equal(stripButton(refused, card(refused)), null);
});

test("buttonsStep: empty items at start, while herdr-scruffy runs", () => {
  const step = buttonsStep({ live: true, button: null, mineAt: null, standing: undefined, now: 1000 });
  assert.deepEqual(step, { write: true, value: { at: 1000, items: [] } });
  // And again over a past session's value, which isn't this watcher's.
  assert.equal(buttonsStep({ live: true, button: null, mineAt: null, standing: { at: 5, items: [] }, now: 1000 }).write, true);
});

test("buttonsStep: nothing at all without herdr-scruffy running", () => {
  const button = stripButton(ready, card(ready));
  assert.deepEqual(buttonsStep({ live: false, button, mineAt: null, standing: undefined, now: 1000 }), { write: false });
  assert.deepEqual(buttonsStep({ live: false, button: null, mineAt: null, standing: { at: 5, items: [button] }, now: 1000 }), { write: false });
  assert.deepEqual(buttonsStep({ live: false, button, mineAt: null, standing: undefined, now: 1000, stopping: true }), { write: false });
});

test("buttonsStep: the button when it comes, again every 15 s, and only then", () => {
  const button = stripButton(ready, card(ready));
  const empty = { at: 1000, items: [] };
  const on = buttonsStep({ live: true, button, mineAt: 1000, standing: empty, now: 2000 });
  assert.deepEqual(on, { write: true, value: { at: 2000, items: [button] } });
  const standing = on.value;
  assert.deepEqual(buttonsStep({ live: true, button, mineAt: 2000, standing, now: 2000 + BUTTON_EVERY_MS - 1 }), { write: false });
  assert.deepEqual(buttonsStep({ live: true, button, mineAt: 2000, standing, now: 2000 + BUTTON_EVERY_MS }),
    { write: true, value: { at: 2000 + BUTTON_EVERY_MS, items: [button] } });
  // Its words changed (one more commit): at once.
  const more = stripButton({ ...ready, behind: 4 }, card(ready));
  assert.equal(buttonsStep({ live: true, button: more, mineAt: 2000, standing, now: 2001 }).write, true);
});

test("buttonsStep: empty items once the update is installed or put away, and no stamping after", () => {
  const button = stripButton(ready, card(ready));
  const standing = { at: 2000, items: [button] };
  assert.deepEqual(buttonsStep({ live: true, button: null, mineAt: 2000, standing, now: 3000 }), { write: true, value: { at: 3000, items: [] } });
  assert.deepEqual(buttonsStep({ live: true, button: null, mineAt: 3000, standing: { at: 3000, items: [] }, now: 3000 + 10 * BUTTON_EVERY_MS }), { write: false });
});

test("buttonsStep: on a stop, clears only a button this watcher put up", () => {
  const button = stripButton(ready, card(ready));
  const standing = { at: 2000, items: [button] };
  assert.deepEqual(buttonsStep({ live: true, button, mineAt: 2000, standing, now: 3000, stopping: true }), { write: true, value: { at: 3000, items: [] } });
  // herdr-scruffy quit: the same.
  assert.equal(buttonsStep({ live: false, button, mineAt: 2000, standing, now: 3000 }).write, true);
  // A newer watcher's value stays, and empty items need no clearing.
  assert.deepEqual(buttonsStep({ live: true, button, mineAt: 1000, standing, now: 3000, stopping: true }), { write: false });
  assert.deepEqual(buttonsStep({ live: true, button: null, mineAt: 2000, standing: { at: 2000, items: [] }, now: 3000, stopping: true }), { write: false });
});

test("freshPress: kessel's own, once per press, and none from before kessel started", () => {
  const seen = { startedAt: 1000, lastAt: null, now: 5000 };
  assert.deepEqual(freshPress({ id: BUTTON_ID, at: 2000 }, seen), { id: BUTTON_ID, at: 2000 });
  assert.equal(freshPress({ id: BUTTON_ID, at: 2000 }, { ...seen, lastAt: 2000 }), null);
  assert.deepEqual(freshPress({ id: BUTTON_ID, at: 2001 }, { ...seen, lastAt: 2000 }), { id: BUTTON_ID, at: 2001 });
  // Shared state outlives a restart: a press from a past session opens nothing.
  assert.equal(freshPress({ id: BUTTON_ID, at: 999 }, seen), null);
  // Another add-on's button, a press stamped far ahead, or no press at all.
  assert.equal(freshPress({ id: "day", at: 2000 }, seen), null);
  assert.equal(freshPress({ id: BUTTON_ID, at: 5000 + 60001 }, seen), null);
  assert.equal(freshPress({ id: BUTTON_ID, at: "2000" }, seen), null);
  assert.equal(freshPress({ id: BUTTON_ID, at: Number.NaN }, seen), null);
  assert.equal(freshPress(null, seen), null);
  assert.equal(freshPress("kessel-update", seen), null);
});

test("listedAsAddon: kessel writes its button only when herdr-scruffy's config lists it", () => {
  assert.equal(listedAsAddon('{ "addons": ["kessel"] }'), true);
  assert.equal(listedAsAddon('{ "addons": ["kit-jira", "kessel"] }'), true);
  // Another add-on listed alone may write buttons: kessel stays off the key.
  assert.equal(listedAsAddon('{ "addons": ["kit-buttons"] }'), false);
  assert.equal(listedAsAddon('{ "addons": [] }'), false);
  assert.equal(listedAsAddon('{ "addons": "kessel" }'), false);
  assert.equal(listedAsAddon("{}"), false);
  assert.equal(listedAsAddon("not json"), false);
  assert.equal(listedAsAddon(null), false);
});
