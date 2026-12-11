// @ts-check
// The update dialog's timing: when it shows each step of an install, and
// what its motion does at each moment. No Herdr or gpui imports, so
// `node --test` runs it as it is.
//
// A real install can finish in well under a second, which would flash its
// steps by too fast to read. So the dialog doesn't show the install's state
// as it is, but a timeline of it: each step stays on screen at least its
// DWELL, so fetch, the jump (hyperspace) and the landing read as one run.
// The timeline is the steps the dialog saw, each with when it saw it; what
// shows at a moment is a pure function of the timeline and the clock.
//
// The rule from the Landed freeze: nothing re-arms itself on render. Every
// motion is either native (a transition, a loop or a spin, which Herdr runs
// only while drawn) or runs off a start time: the dialog asks nextChangeIn
// when to look again, sets one one-shot timer for it, and stops when it says
// null. A closed dialog sets none.

/** @typedef {import("./update.js").Step} Step */
/** @typedef {{ at: number, step: Step } | { at: number, end: "done" | "failed" | "moved", reached?: Step | null }} Event */

/** The install's steps, in order. */
const ORDER = /** @type {const} */ (["fetch", "jump", "reload"]);

/** How long each step stays on screen at least, in ms. The jump's is the hyperspace stretch's. */
export const DWELL = { fetch: 700, jump: 950, reload: 450 };

/** How long a new state's first frame lasts, drawn where its motion starts, before it eases to where it ends. */
export const ENTER_MS = 40;

/**
 * Each motion's timing, in ms. Native transitions take these; the tests
 * keep them in the brief's ranges.
 */
export const EASES = /** @type {const} */ ({
  /** A ✓ popping in as a step finishes, its circle growing to full size. */
  pop: { duration: 180, easing: "ease-out" },
  /** The line to the next step filling, top to bottom. */
  line: { duration: 300, easing: "ease-in-out" },
  /** The next step's label brightening from muted. */
  label: { duration: 220, easing: "ease-out" },
  /** A new state's body crossfading in and sliding up. */
  body: { duration: 200, easing: "ease-out" },
  /** The header easing between heights, and the scene with it. */
  hero: { duration: 280, easing: "ease-in-out" },
  /** Hyperspace: the streaks stretching out from the maw, quickening. */
  stretch: { duration: 850, easing: "ease-in" },
  /** The streaks snapping back to points as the jump lands. */
  snap: { duration: 200, easing: "ease-out" },
  /** The veil lifting as the run lands, with the last ✓: one beat. */
  land: { duration: 600, easing: "ease-out" },
  /** Git's words sliding open under a failure. */
  output: { duration: 260, easing: "ease-out" },
});

/** The nebula's slow drift, in px over ms, there and back. */
export const DRIFT = { px: 10, period: 32000 };
/** The current step's ring: one turn in this many ms. */
export const SPIN_MS = 2200;

/**
 * What the dialog shows of an install at `now`: the step on screen, whether
 * the end shows yet (and which), and since when it has shown. Null before
 * the first event.
 * @param {Event[]} timeline in the order seen
 * @param {number} now
 * @returns {{ step: Step, end: "done" | "failed" | "moved" | null, since: number } | null}
 */
export function present(timeline, now) {
  /** @type {{ step: Step, end: "done" | "failed" | "moved" | null, since: number } | null} */
  let shown = null;
  let next = -Infinity;
  for (const e of timeline) {
    const start = Math.max(e.at, next);
    if (start > now) break;
    if ("step" in e) {
      shown = { step: e.step, end: null, since: start };
      next = start + DWELL[e.step];
    } else {
      shown = { step: shown?.step ?? "fetch", end: e.end, since: start };
      break;
    }
  }
  return shown;
}

/**
 * When what `present` shows will next change, in ms from `now`, or null when
 * nothing more is coming until a new event: the one-shot timer's delay.
 * @param {Event[]} timeline @param {number} now
 */
export function nextChangeIn(timeline, now) {
  let next = -Infinity;
  for (const e of timeline) {
    const start = Math.max(e.at, next);
    if (start > now) return start - now;
    if (!("step" in e)) return null;
    next = start + DWELL[e.step];
  }
  return null;
}

/**
 * The timeline with an event added, unless it says nothing new: the same
 * step again, an earlier one, or anything after the end. A fast-forward can
 * run a step between two looks (a quarter second apart), so a step or an
 * end that reached past the last step seen brings the steps between, at the
 * same moment: each still gets its dwell, so the jump always shows.
 * @param {Event[]} timeline @param {Event} e
 */
export function addEvent(timeline, e) {
  const last = timeline[timeline.length - 1];
  // The first look starts where the install is: steps before it are long done.
  if (!last) return [e];
  if (!("step" in last)) return timeline;
  const from = ORDER.indexOf(last.step) + 1;
  const to = "step" in e ? ORDER.indexOf(e.step) : e.reached ? ORDER.indexOf(e.reached) : from - 1;
  if ("step" in e && to < from) return timeline;
  const between = ORDER.slice(from, "step" in e ? to : to + 1).map((step) => ({ at: e.at, step }));
  return [...timeline, ...between, e];
}

/**
 * How long the run took, as it showed: from its first step to its landing,
 * in ms, or null before it lands.
 * @param {Event[]} timeline @param {number} now
 */
export function runTook(timeline, now) {
  const shown = present(timeline, now);
  if (!timeline.length || shown?.end !== "done") return null;
  return shown.since - timeline[0].at;
}

/**
 * The hyperspace layer's state: stretched while the jump shows, at rest
 * otherwise (it snaps back as the jump lands).
 * @param {{ step: Step, end: string | null } | null} shown
 * @returns {"stretch" | "rest"}
 */
export function jumpState(shown) {
  return shown && !shown.end && shown.step === "jump" ? "stretch" : "rest";
}

/**
 * Which body a dialog state draws, so a change between bodies crossfades in
 * and a change within one doesn't: an install under way and its landing are
 * one body, so the steps play out without the body fading under them.
 * @param {string} kind DialogWords.kind
 */
export function bodyKey(kind) {
  return kind === "installing" || kind === "done" ? "run" : kind;
}

/**
 * Whether a body that changed at `changedAt` still shows its first frame,
 * drawn where its motion starts. Off with reduced motion: it shows as it ends.
 * @param {number} changedAt @param {number} now @param {boolean} motion
 */
export function entering(changedAt, now, motion) {
  return motion && now - changedAt < ENTER_MS;
}

/**
 * Whether the clone's HEAD or its fetched origin/main moved since the last
 * look (a pull or branch switch by hand), so the local check runs at once.
 * The first look only sets the mark.
 * @param {string | null} before @param {string | null} now
 */
export function headsMoved(before, now) {
  return before != null && now != null && before !== now;
}

/** The ! circle's one shake as an install fails: where it sits, from when. */
export const SHAKE = [{ at: 0, x: 7 }, { at: 70, x: -6 }, { at: 140, x: 4 }, { at: 210, x: -2 }, { at: 280, x: 0 }];
/** Each shake beat's ease, from one place to the next. */
export const SHAKE_EASE = /** @type {const} */ ({ duration: 70, easing: "ease-in-out" });
/** The flash as the jump lands: how long the brightening holds before it fades. */
export const FLASH_MS = 140;

/**
 * Where the ! circle sits, `elapsed` ms after the failure shows. Still with
 * reduced motion.
 * @param {number} elapsed @param {boolean} motion
 */
export function shakeOffset(elapsed, motion) {
  if (!motion) return 0;
  let x = 0;
  for (const b of SHAKE) if (elapsed >= b.at) x = b.x;
  return x;
}

/**
 * When the dialog must draw again after a new body shows, in ms: the end of
 * its first frame, and a failure's shake beats. One one-shot timer each, set
 * once as the body changes, never on render. None with reduced motion.
 * @param {string} key bodyKey @param {boolean} motion
 */
export function bodyBeats(key, motion) {
  if (!motion) return [];
  return [ENTER_MS, ...(key === "failed" ? SHAKE.slice(1).map((b) => b.at) : [])];
}

/**
 * Everything the dialog's motion needs at `now`, from the moments it keeps.
 * @param {{ bodyAt: number, landedAt: number, jump: "stretch" | "rest", key: string }} s
 * @param {number} now @param {boolean} motion
 * @returns {{ entering: boolean, shake: number, flash: boolean, jump: "stretch" | "rest" }}
 */
export function momentOf({ bodyAt, landedAt, jump, key }, now, motion) {
  return {
    entering: entering(bodyAt, now, motion),
    shake: key === "failed" ? shakeOffset(now - bodyAt, motion) : 0,
    flash: motion && landedAt > 0 && now >= landedAt && now - landedAt < FLASH_MS,
    // A layer drawn for the first time (a reloaded dialog) starts at rest, so it stretches rather than appears.
    jump: motion && !entering(bodyAt, now, motion) ? jump : "rest",
  };
}

/**
 * The shared-state key for the run's timeline. A real update rewrites mod/
 * files at the jump, so Herdr reloads kessel and the dialog starts over: it
 * picks the run up from here, so the jump and the landing still play.
 */
export const RUN_KEY = "kessel.update.run";
/** How long a kept run counts, from its first step. */
export const RUN_KEPT_MS = 2 * 60 * 1000;
/** How soon after its last step a run that ended unseen is picked up: a reload takes well under this. */
export const RESUME_MS = 5000;

/** Git's words' box: tall enough for its lines as they wrap (about 58 mono characters a line), at most 112 px. @param {string} text */
export function outputHeight(text) {
  const lines = text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 58)), 0);
  return Math.min(112, 22 + lines * 15);
}

/**
 * The kept timeline from shared state, if it is sound and recent, and still
 * this run: an ended one doesn't take a new install under way.
 * @param {unknown} raw @param {number} now @param {boolean} running whether an install is under way
 * @returns {Event[] | null}
 */
export function keptRun(raw, now, running) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  /** @type {Event[]} */
  const events = [];
  for (const e of raw) {
    if (!e || typeof e !== "object" || !Number.isFinite(e.at)) return null;
    // Nothing comes after the end.
    if (events.length && !("step" in events[events.length - 1])) return null;
    if ("step" in e && e.step in DWELL) events.push({ at: e.at, step: e.step });
    else if ("end" in e && ["done", "failed", "moved"].includes(e.end)) {
      events.push({ at: e.at, end: e.end, reached: e.reached in DWELL ? e.reached : null });
    }
    else return null;
  }
  if (now - events[0].at > RUN_KEPT_MS || events[0].at > now + 60000) return null;
  const last = events[events.length - 1];
  const ended = !("step" in last);
  if (running && ended) return null;
  // A run left mid-step a while ago (its dialog closed before it ended): its end time is unknown, so it isn't picked up.
  if (!running && !ended && now - last.at > RESUME_MS) return null;
  return events;
}

/**
 * The event that ends the timeline for an install's result, and the last
 * step it reached: a landing ran them all; a failure, the step it stopped on.
 * @param {{ kind: string, step?: Step } | null} installed null when the clone moved
 * @param {number} at
 * @returns {Event}
 */
export function endOf(installed, at) {
  if (installed == null) return { at, end: "moved", reached: null };
  if (installed.kind === "done") return { at, end: "done", reached: "reload" };
  return { at, end: "failed", reached: installed.step ?? null };
}
