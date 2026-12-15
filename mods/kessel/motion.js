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

/**
 * The jump's three beats, in ms: the departure (the maw streaks away as the
 * stars stretch), hyperspace (the streaks pass), and the arrival (the
 * streaks rush out and the new scene eases in). The jump step shows the
 * first two; the reload step, the arrival.
 */
export const TRAVEL = { depart: 400, hyper: 700, arrive: 350 };

/** How long each step stays on screen at least, in ms. The jump's is its departure and hyperspace. */
export const DWELL = { fetch: 700, jump: TRAVEL.depart + TRAVEL.hyper, reload: 450 };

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
  /** A layer put back out of sight, unseen: a streak layer or a port going back to where it waits. */
  snap: { duration: 200, easing: "ease-out" },
  /** Reduced motion's whole jump: the old scene fading to the new one. */
  crossfade: { duration: 400, easing: "ease-in-out" },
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

/** @typedef {"dock" | "jump" | "arrive"} Travel */

/**
 * Where the run is on its trip: docked at the maw (before the jump, or a
 * run that failed or never went), jumping (departure and hyperspace, while
 * the jump step shows), or arrived (from the reload step on, and a Landed
 * dialog opened after).
 * @param {{ step: Step, end: string | null } | null} shown @param {string} kind DialogWords.kind
 * @returns {Travel}
 */
export function travelState(shown, kind) {
  if (shown && !shown.end) return shown.step === "jump" ? "jump" : shown.step === "reload" ? "arrive" : "dock";
  return shown?.end === "done" || (!shown && kind === "done") ? "arrive" : "dock";
}

/** The scene the run leaves from: the header's maw. */
export const DEPARTURE = "maw";
/** The scenes a run can land at: kessel's scenes but the maw it left and hyperspace itself. */
export const PORTS = /** @type {const} */ (["nebula", "asteroids"]);

/**
 * Where a run to `target` lands: the commit's hash picks the port, so the
 * same update always lands at the same one, and the next most likely
 * somewhere else. Never the maw.
 * @param {string | null | undefined} target a commit, short or full
 */
export function destination(target) {
  const n = parseInt(String(target ?? "").slice(0, 7), 16);
  return PORTS[Number.isFinite(n) ? n % PORTS.length : 0];
}

/** Where the streaks come from, as a share of the header's width; at the maw's height. */
export const VANISH_X = 0.4;

/**
 * The streak layers, far to near: each an art file, how big it grows (px)
 * and how bright, and how long after the jump starts it sets off, so the
 * layers overlap in time like stars at different depths. The far ones are
 * short, thin and dim; the near ones long, thick and bright (make-art.mjs).
 */
export const STREAKS = /** @type {const} */ ([
  { art: "jump-far", size: 460, alpha: 0.6, delay: 0 },
  { art: "jump-mid", size: 760, alpha: 0.8, delay: 110 },
  { art: "jump-near", size: 1100, alpha: 0.95, delay: 220 },
  { art: "jump-close", size: 1600, alpha: 1, delay: 330 },
]);
/** A streak layer's size while it waits: points, out of sight. */
export const STREAK_REST = 24;
/** How much further each layer grows as it rushes out on the arrival. */
export const STREAK_OUT = 1.6;
/** How big the maw grows as it streaks away past you. */
export const MAW_AWAY = 2.6;
/** How small the port starts, at the vanishing point, before it eases in. */
export const PORT_FAR = 0.15;

/**
 * @typedef {{ duration: number, easing: "linear" | "ease-in" | "ease-out" | "ease-in-out", delay?: number }} Ease
 * @typedef {{ size: number, opacity: number, ease: Ease | null, fade: Ease | null }} LayerLook
 * @typedef {{ scale: number, opacity: number, ease: Ease | null }} SceneLook
 */

/** How fast a streak layer brightens as it sets off: quicker than it grows, so the stars are there as the maw leaves. */
export const STREAK_FADE_MS = 240;

/**
 * Streak layer `i` on the trip: points while docked; while jumping it grows
 * from the vanishing point to its size, quickening (ease-in), set off by
 * its delay and arriving as hyperspace ends, and brightens quickly as it
 * sets off (`fade`, for its opacity); on the arrival it keeps going, past
 * you, and fades. It never shrinks back while seen. None with reduced
 * motion.
 * @param {number} i @param {Travel} travel @param {boolean} motion
 * @returns {LayerLook}
 */
export function streakLook(i, travel, motion) {
  const L = STREAKS[i];
  if (!motion || travel === "dock") return { size: STREAK_REST, opacity: 0, ease: motion ? EASES.snap : null, fade: motion ? EASES.snap : null };
  if (travel === "jump") {
    return {
      size: L.size, opacity: L.alpha,
      ease: { duration: DWELL.jump - L.delay, easing: "ease-in", delay: L.delay },
      fade: { duration: STREAK_FADE_MS, easing: "ease-out", delay: L.delay },
    };
  }
  const out = /** @type {Ease} */ ({ duration: TRAVEL.arrive, easing: "ease-out" });
  return { size: Math.round(L.size * STREAK_OUT), opacity: 0, ease: out, fade: out };
}

/**
 * The maw on the trip: there while docked; on the departure it grows and
 * slides out past you from the vanishing point as it fades, gone for
 * hyperspace and after. With reduced motion it stays until the arrival,
 * then fades as the port fades in. Every state names its ease, even one
 * that doesn't change: Herdr eases only a property it already follows, so a
 * transition first named as the value changes would jump.
 * @param {Travel} travel @param {boolean} motion
 * @returns {SceneLook}
 */
export function mawLook(travel, motion) {
  if (travel === "dock") return { scale: 1, opacity: 1, ease: motion ? EASES.hero : EASES.crossfade };
  if (!motion) return { scale: 1, opacity: travel === "jump" ? 1 : 0, ease: EASES.crossfade };
  return { scale: MAW_AWAY, opacity: 0, ease: { duration: TRAVEL.depart, easing: "ease-in" } };
}

/**
 * The port on the trip: waiting small and clear at the vanishing point
 * until the arrival, then easing in to full size. With reduced motion it
 * only fades in, as the maw fades out. Its ease is named in every state
 * (see mawLook).
 * @param {Travel} travel @param {boolean} motion
 * @returns {SceneLook}
 */
export function portLook(travel, motion) {
  if (travel !== "arrive") return { scale: motion ? PORT_FAR : 1, opacity: 0, ease: motion ? EASES.snap : EASES.crossfade };
  return { scale: 1, opacity: 1, ease: motion ? { duration: TRAVEL.arrive, easing: "ease-out" } : EASES.crossfade };
}

/**
 * A box scaled by `s` about the point `vp`: what stays put is the vanishing
 * point, so a scene grown past 1 slides out away from it, and one under 1
 * draws in toward it.
 * @param {{ left: number, top: number, size: number }} box @param {{ x: number, y: number }} vp @param {number} s
 */
export function scaleAbout(box, vp, s) {
  return { left: Math.round(vp.x + (box.left - vp.x) * s), top: Math.round(vp.y + (box.top - vp.y) * s), size: Math.round(box.size * s) };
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
 * When the arrival began, from what the run shows: the reload step's start
 * while it shows, else 0 (none under way, or long done).
 * @param {{ step: Step, end: string | null, since: number } | null} shown
 */
export function arrivedAt(shown) {
  return shown && !shown.end && shown.step === "reload" ? shown.since : 0;
}

/**
 * Everything the dialog's motion needs at `now`, from the moments it keeps.
 * `arriveAt` is when the arrival began (arrivedAt); `target`, the commit the
 * run goes to, which picks the port.
 * @param {{ bodyAt: number, landedAt: number, travel: Travel, key: string, arriveAt?: number, target?: string | null }} s
 * @param {number} now @param {boolean} motion
 * @returns {{ entering: boolean, shake: number, flash: boolean, travel: Travel, port: string }}
 */
export function momentOf({ bodyAt, landedAt, travel, key, arriveAt = 0, target = null }, now, motion) {
  const first = entering(bodyAt, now, motion);
  // A dialog drawn for the first time mid-trip (Herdr reloaded kessel) starts a beat back, so the trip plays rather than appears:
  // docked for a jump; for an arrival still under way, in hyperspace, so the streaks rush out and the port eases in.
  /** @type {Travel} */
  let shown = travel;
  if (first && travel === "jump") shown = "dock";
  else if (first && travel === "arrive" && arriveAt > 0 && now - arriveAt < TRAVEL.arrive) shown = "jump";
  return {
    entering: first,
    shake: key === "failed" ? shakeOffset(now - bodyAt, motion) : 0,
    flash: motion && landedAt > 0 && now >= landedAt && now - landedAt < FLASH_MS,
    travel: shown,
    port: destination(target),
  };
}

/**
 * The shared-state key for the run's timeline. A real update rewrites mods/kessel/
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
