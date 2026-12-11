// @ts-check
// kessel's button on herdr-scruffy's strip: the pure rules. While an update
// waits, the strip shows "⬆ kessel"; a click opens kessel's update dialog,
// the same one the toast's update card opens.
//
// The contract is herdr-scruffy's docs/addons.md (v0.1.69): "The shared
// keys", "Freshness", "What the core draws: Buttons", "Presses" and "One
// writer per key".
// - kessel writes kit.addon.buttons = { at, items: Button[] }, and no other
//   add-on key: it owns that key, so no other add-on may write buttons.
// - empty items at start, the button again every 15 s with a fresh `at`
//   while it shows, empty items when it goes or kessel stops.
// - a click sets kit.addon.press = { id, at }: act once on each `at`, and
//   ignore a press from before kessel started.
// herdr-signals draws the button only while its config lists an add-on
// (the README says how). Without herdr-scruffy running, nothing here writes.
// No herdr or gpui imports, so `node --test` runs it as it is.

import { changeCount } from "./update.js";

/** @typedef {import("./update.js").Check} Check */

export const BUTTONS_KEY = "kit.addon.buttons";
export const PRESS_KEY = "kit.addon.press";
export const BUTTON_ID = "kessel-update";
/** How often the button is stamped again while it shows: herdr-signals drops one older than its own start, and wants one each minute. */
export const BUTTON_EVERY_MS = 15000;

/**
 * @typedef {{ id: string, glyph: string, label: string, tip: string, short?: string, alert?: string }} Button
 * @typedef {{ at: number, items: Button[] }} Buttons
 */

const plural = (/** @type {number} */ n, /** @type {string} */ one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * The strip button for the update that waits, or null for none. It shows
 * only for an update kessel can install (on main, a clean tree, nothing of
 * its own): a refusal stays on the toast's card, which says why. `card` is
 * the toast's update card for now (update.js updateCardFor), null while
 * checks are off, the card was put away for this update, or none waits.
 * @param {Check | null} check @param {unknown} card
 * @returns {Button | null}
 */
export function stripButton(check, card) {
  if (!card || check?.kind !== "ready") return null;
  return {
    id: BUTTON_ID, glyph: "⬆", label: "kessel", short: "⬆ kessel", alert: `+${changeCount(check)}`,
    tip: `A kessel update is waiting: ${plural(changeCount(check), "change")} on main. Click to see what's new.`,
  };
}

/**
 * What the watcher writes to kit.addon.buttons now:
 * - while herdr-scruffy runs and its config lists kessel (`live`): the items when they differ from what
 *   stands, or when this watcher hasn't written yet (empty items at start),
 *   or the button again once BUTTON_EVERY_MS has passed;
 * - when kessel stops, herdr-scruffy does, or its config drops kessel: empty items, but only over a
 *   value this watcher wrote (`mineAt`) that still shows a button;
 * - otherwise nothing, so kessel never writes a herdr-scruffy key on a
 *   machine without it.
 * @param {{ live: boolean, button: Button | null, mineAt: number | null, standing: unknown, now: number, stopping?: boolean }} s
 * @returns {{ write: false } | { write: true, value: Buttons }}
 */
export function buttonsStep({ live, button, mineAt, standing, now, stopping = false }) {
  const st = /** @type {any} */ (standing);
  const items = button ? [button] : [];
  const mine = mineAt != null && st?.at === mineAt;
  if (stopping || !live) {
    return mine && Array.isArray(st.items) && st.items.length ? { write: true, value: { at: now, items: [] } } : { write: false };
  }
  const same = mine && JSON.stringify(st.items) === JSON.stringify(items);
  if (same && !(button && now - mineAt >= BUTTON_EVERY_MS)) return { write: false };
  return { write: true, value: { at: now, items } };
}

/**
 * Whether herdr-scruffy's config lists kessel as an add-on. Only then does
 * kessel write kit.addon.buttons: an add-on writes its keys only when listed,
 * so an unlisted kessel never overwrites the buttons of an add-on that is.
 * @param {string | null} text ~/.config/herdr-kit/config.json
 */
export function listedAsAddon(text) {
  try {
    const c = JSON.parse(text ?? "null");
    return Array.isArray(c?.addons) && c.addons.includes(ADDON_NAME);
  } catch {
    return false;
  }
}

/** kessel's name in herdr-scruffy's `addons` list: its mod folder's. */
export const ADDON_NAME = "kessel";

/**
 * A press of kessel's button to act on, else null: kessel's id, well formed,
 * from since this watcher started (shared state survives a restart), not one
 * already acted on, and not stamped in the future.
 * @param {unknown} press shared(PRESS_KEY)
 * @param {{ startedAt: number, lastAt: number | null, now: number }} seen
 * @returns {{ id: string, at: number } | null}
 */
export function freshPress(press, seen) {
  const p = /** @type {any} */ (press);
  if (!p || typeof p !== "object" || p.id !== BUTTON_ID) return null;
  if (typeof p.at !== "number" || !Number.isFinite(p.at)) return null;
  if (p.at < seen.startedAt || p.at > seen.now + 60000) return null;
  if (seen.lastAt != null && p.at <= seen.lastAt) return null;
  return { id: p.id, at: p.at };
}
