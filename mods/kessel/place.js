// @ts-check
// Where kessel's toast sits, so Herdr's notifications never cover it. No
// Herdr or gpui imports, so `node --test` runs it as it is.
//
// Herdr draws its notifications (its own "done" and every mod's notify())
// in a stack at the window's bottom right, over every window, kessel's toast
// included. No API says they're showing, but `herdr-app status` lists each
// as an overlay of the toast mod. So while kessel's toast is open, and only
// then, the watcher asks: about once a second when notifications are likely
// (just after the toast opens, or an agent's status changes), about every
// five seconds otherwise. The toast reopens above the stack while it shows,
// and settles back a moment after it clears.

/** Herdr's notification stack, measured in a running Herdr: window px at zoom 1. */
export const STACK = { right: 16, bottom: 16, card: 70, gap: 10, width: 340 };
/** The room kept between the stack's top and the toast. */
export const ABOVE = 12;
/** How often the watcher asks, in ms: quick while notifications are likely, for this long after a cause. */
export const POLL = { fast: 1000, slow: 5000, fastFor: 10000 };
/** How long the stack must stay lower before the toast settles down to it: no bounce between two notifications. */
export const SETTLE_MS = 2500;
/** The notification mod Herdr ships; a layout can name another. */
export const NOTE_MOD = "toast";
/** After this many failed asks in a row (no herdr-app on the PATH, say), the watcher stops asking. */
export const GIVE_UP_AFTER = 3;

/**
 * The stack's height from the window's bottom edge, in window px: none
 * without notifications.
 * @param {number} count @param {number} z the app's zoom
 */
export function stackHeight(count, z = 1) {
  if (!(count > 0)) return 0;
  return (STACK.bottom + count * STACK.card + (count - 1) * STACK.gap) * z;
}

/**
 * How far the toast's bottom sits from the window's: its own spot, or above
 * the stack while it shows.
 * @param {number} base the toast's own bottom gap, window px @param {number} count @param {number} z
 */
export function toastBottom(base, count, z = 1) {
  const above = stackHeight(count, z);
  return above > 0 ? Math.max(base, above + ABOVE * z) : base;
}

/**
 * How many notifications show, from `herdr-app status`'s JSON: the overlays
 * that are the notification mod. Null when the answer can't be read, so the
 * toast stays where it is.
 * @param {string} text @param {string} [mod]
 * @returns {number | null}
 */
export function noteCount(text, mod = NOTE_MOD) {
  try {
    const overlays = JSON.parse(text)?.overlays;
    return Array.isArray(overlays) ? overlays.filter((o) => o === mod).length : null;
  } catch {
    return null;
  }
}

/** The layout showing, from `herdr-app status`'s JSON, or null. @param {string} text */
export function layoutOf(text) {
  try {
    const l = JSON.parse(text)?.layout;
    return typeof l === "string" && /^[A-Za-z0-9_.-]+$/.test(l) ? l : null;
  } catch {
    return null;
  }
}

/**
 * The mod that draws notifications in a layout: its root `toast` field, or
 * Herdr's own when it names none or can't be read.
 * @param {string | null} layoutText the layout's JSON
 */
export function noteModOf(layoutText) {
  try {
    const t = JSON.parse(layoutText ?? "")?.toast;
    return typeof t === "string" && t ? t : NOTE_MOD;
  } catch {
    return NOTE_MOD;
  }
}

/**
 * When to ask next, in ms: quick for a while after the toast opened or an
 * agent's status changed (Herdr posts "done" then), and while the toast
 * waits to settle back; slow otherwise.
 * @param {{ openedAt: number, changedAt: number, settling?: boolean }} s @param {number} now
 */
export function pollEvery({ openedAt, changedAt, settling = false }, now) {
  const likely = settling || now - openedAt < POLL.fastFor || now - changedAt < POLL.fastFor;
  return likely ? POLL.fast : POLL.slow;
}

/** The toast's fade in at its new spot after a move, in ms. */
export const MOVE_FADE = /** @type {const} */ ({ duration: 160, easing: "ease-out" });

/**
 * The count the toast makes room for, after an answer: up at once, down only
 * once the stack has stayed lower for SETTLE_MS. An unreadable answer
 * changes nothing.
 * @param {{ count: number, lowerSince: number | null }} was
 * @param {number | null} seen @param {number} now
 * @returns {{ count: number, lowerSince: number | null }}
 */
export function placeStep(was, seen, now) {
  if (seen == null) return was;
  if (seen >= was.count) return { count: seen, lowerSince: null };
  const since = was.lowerSince ?? now;
  return now - since >= SETTLE_MS ? { count: seen, lowerSince: null } : { count: was.count, lowerSince: since };
}

/** The agents' statuses, as one string, so a change shows. @param {{ address: string, status: string }[]} agents */
export function agentsKey(agents) {
  return agents.map((a) => `${a.address}:${a.status}`).join(" ");
}
