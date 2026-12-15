// The update dialog's timing (mods/kessel/motion.js): what shows when, and which
// motion runs at each moment. Pure functions of a timeline and a clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DRIFT, DWELL, EASES, ENTER_MS, FLASH_MS, RESUME_MS, RUN_KEPT_MS, outputHeight, SHAKE, SPIN_MS, addEvent, bodyBeats, arrivedAt, bodyKey, endOf, entering, travelState,
  DEPARTURE, MAW_AWAY, PORTS, PORT_FAR, STREAKS, STREAK_FADE_MS, STREAK_OUT, STREAK_REST, TRAVEL, VANISH_X, destination, mawLook, portLook, scaleAbout, streakLook,
  keptRun, momentOf, nextChangeIn, present, runTook, shakeOffset,
} from "../mods/kessel/motion.js";
import { ART } from "../scripts/make-art.mjs";
import { SCENES as SCENE_NAMES } from "../mods/kessel/data.js";

// An install that ran in 300 ms: fetch at 0, jump at 100, reload at 200, done at 300.
const quick = [{ at: 0, step: "fetch" }, { at: 100, step: "jump" }, { at: 200, step: "reload" }, { at: 300, end: "done" }];

test("present: each step stays at least its dwell, so a quick install still reads as fetch, jump, land", () => {
  assert.equal(present([], 0), null);
  assert.deepEqual(present(quick, 0), { step: "fetch", end: null, since: 0 });
  // The jump arrived at 100 but shows once the fetch has had its dwell.
  assert.deepEqual(present(quick, DWELL.fetch - 1), { step: "fetch", end: null, since: 0 });
  assert.deepEqual(present(quick, DWELL.fetch), { step: "jump", end: null, since: DWELL.fetch });
  const reloadAt = DWELL.fetch + DWELL.jump;
  assert.deepEqual(present(quick, reloadAt), { step: "reload", end: null, since: reloadAt });
  const landAt = reloadAt + DWELL.reload;
  assert.deepEqual(present(quick, landAt - 1).end, null);
  assert.deepEqual(present(quick, landAt), { step: "reload", end: "done", since: landAt });
});

test("present: a slow install shows each step when it comes", () => {
  const slow = [{ at: 0, step: "fetch" }, { at: 5000, step: "jump" }, { at: 5300, end: "failed" }];
  assert.deepEqual(present(slow, 4999), { step: "fetch", end: null, since: 0 });
  assert.deepEqual(present(slow, 5000), { step: "jump", end: null, since: 5000 });
  // The jump's dwell runs past the failure: the failure waits for it.
  assert.deepEqual(present(slow, 5300).end, null);
  assert.deepEqual(present(slow, 5000 + DWELL.jump), { step: "jump", end: "failed", since: 5000 + DWELL.jump });
  // An install that ended before a step showed (a held lock, a moved clone).
  assert.deepEqual(present([{ at: 10, end: "moved" }], 10), { step: "fetch", end: "moved", since: 10 });
});

test("nextChangeIn: the one timer's delay, until the end shows, then none", () => {
  assert.equal(nextChangeIn([], 0), null);
  assert.equal(nextChangeIn(quick, 0), DWELL.fetch);
  assert.equal(nextChangeIn(quick, 500), DWELL.fetch - 500);
  assert.equal(nextChangeIn(quick, DWELL.fetch), DWELL.jump);
  const landAt = DWELL.fetch + DWELL.jump + DWELL.reload;
  assert.equal(nextChangeIn(quick, landAt - 10), 10);
  assert.equal(nextChangeIn(quick, landAt), null, "nothing more once the end shows");
  assert.equal(nextChangeIn([...quick, { at: 99999, step: "reload" }], landAt), null, "not even for an event after the end");
  // A step under way with nothing after it yet: no timer, the next event wakes it.
  assert.equal(nextChangeIn([{ at: 0, step: "fetch" }], 5000), null);
  // At every moment, waiting the delay is exactly where what shows changes.
  for (let now = 0; now < landAt; now += 37) {
    const wait = nextChangeIn(quick, now);
    assert.ok(wait > 0);
    assert.deepEqual(present(quick, now + wait - 1), present(quick, now));
    assert.notDeepEqual(present(quick, now + wait), present(quick, now));
  }
});

test("addEvent: a repeated step or anything after the end adds nothing, and the same array comes back", () => {
  const one = addEvent([], { at: 0, step: "fetch" });
  assert.equal(addEvent(one, { at: 50, step: "fetch" }), one);
  const two = addEvent(one, { at: 60, step: "jump" });
  assert.equal(two.length, 2);
  const ended = addEvent(two, { at: 70, end: "done" });
  assert.equal(addEvent(ended, { at: 80, step: "reload" }), ended);
  assert.equal(addEvent(ended, { at: 80, end: "failed" }), ended);
});

test("runTook: from the first step to the landing, as shown; null until it lands, or if it didn't", () => {
  const landAt = DWELL.fetch + DWELL.jump + DWELL.reload;
  assert.equal(runTook(quick, landAt - 1), null);
  assert.equal(runTook(quick, landAt), landAt);
  assert.equal(runTook([], 0), null);
  assert.equal(runTook([{ at: 0, step: "fetch" }, { at: 10, end: "failed" }], 5000), null);
});

test("arrivedAt: the reload step's start while it shows, else none", () => {
  assert.equal(arrivedAt(null), 0);
  assert.equal(arrivedAt({ step: "jump", end: null, since: 5 }), 0);
  assert.equal(arrivedAt({ step: "reload", end: null, since: 5 }), 5);
  assert.equal(arrivedAt({ step: "reload", end: "done", since: 5 }), 0);
});

test("travelState: docked, then jumping while the jump shows, arrived from the reload on; a failed run stays docked", () => {
  assert.equal(travelState(null, "ready"), "dock");
  assert.equal(travelState({ step: "fetch", end: null }, "installing"), "dock");
  assert.equal(travelState({ step: "jump", end: null }, "installing"), "jump");
  assert.equal(travelState({ step: "reload", end: null }, "installing"), "arrive");
  assert.equal(travelState({ step: "reload", end: "done" }, "done"), "arrive");
  assert.equal(travelState({ step: "jump", end: "failed" }, "failed"), "dock");
  assert.equal(travelState({ step: "fetch", end: "moved" }, "ready"), "dock");
  // A Landed dialog opened after the run shows where it landed.
  assert.equal(travelState(null, "done"), "arrive");
  // Through a whole quick run, by the clock.
  const at = (t) => travelState(present(quick, t), "installing");
  assert.equal(at(0), "dock");
  assert.equal(at(DWELL.fetch), "jump");
  assert.equal(at(DWELL.fetch + DWELL.jump - 1), "jump");
  assert.equal(at(DWELL.fetch + DWELL.jump), "arrive");
  assert.equal(at(1e6), "arrive");
});

test("bodyKey: an install and its landing are one body, so the steps play out without a fade", () => {
  assert.equal(bodyKey("installing"), bodyKey("done"));
  for (const k of ["ready", "failed", "current", "checking"]) assert.equal(bodyKey(k), k);
  assert.notEqual(bodyKey("failed"), bodyKey("installing"));
});

test("entering and the beats: one first frame, then the shake, and nothing with reduced motion", () => {
  assert.equal(entering(1000, 1000, true), true);
  assert.equal(entering(1000, 1000 + ENTER_MS, true), false);
  assert.equal(entering(1000, 1000, false), false);
  assert.deepEqual(bodyBeats("ready", true), [ENTER_MS]);
  assert.deepEqual(bodyBeats("failed", true), [ENTER_MS, ...SHAKE.slice(1).map((b) => b.at)]);
  assert.deepEqual(bodyBeats("failed", false), []);
  // Each beat lands where the motion changes, and the last brings it to rest.
  for (const at of bodyBeats("failed", true).slice(1)) assert.notEqual(shakeOffset(at, true), shakeOffset(at - 1, true));
  assert.equal(shakeOffset(SHAKE.at(-1).at, true), 0);
  assert.equal(shakeOffset(1e9, true), 0);
  assert.equal(shakeOffset(0, false), 0);
});

test("momentOf: what moves at a moment, and nothing with reduced motion", () => {
  const s = { bodyAt: 1000, landedAt: 2000, travel: "jump", key: "failed" };
  // Its first frame: docked, so a dialog that opens mid-jump (Herdr reloaded kessel) plays the jump rather than showing it.
  assert.deepEqual(momentOf(s, 1000, true), { entering: true, shake: SHAKE[0].x, flash: false, travel: "dock", port: PORTS[0] });
  assert.equal(momentOf(s, 1000 + ENTER_MS, true).travel, "jump");
  assert.deepEqual(momentOf(s, 2000, true), { entering: false, shake: 0, flash: true, travel: "jump", port: PORTS[0] });
  // An arrival long done is drawn as it is, even on a first frame: a reopened Landed dialog doesn't land again.
  assert.equal(momentOf({ ...s, travel: "arrive" }, 1000, true).travel, "arrive");
  assert.equal(momentOf({ ...s, travel: "arrive", arriveAt: 1000 - TRAVEL.arrive }, 1000, true).travel, "arrive");
  // One still under way when a reloaded dialog first draws starts in hyperspace, so the port eases in rather than pops.
  assert.equal(momentOf({ ...s, travel: "arrive", arriveAt: 900 }, 1000, true).travel, "jump");
  assert.equal(momentOf({ ...s, travel: "arrive", arriveAt: 900 }, 1000 + ENTER_MS, true).travel, "arrive");
  assert.equal(momentOf({ ...s, travel: "arrive", arriveAt: 900 }, 1000, false).travel, "arrive", "reduced motion has no first frame");
  // The run's target picks the port.
  assert.equal(momentOf({ ...s, target: "0000001" }, 5000, true).port, destination("0000001"));
  assert.equal(momentOf(s, 2000 + FLASH_MS, true).flash, false);
  assert.equal(momentOf({ ...s, landedAt: 0 }, 10, true).flash, false, "no flash before a landing");
  assert.equal(momentOf(s, 1999, true).flash, false, "nor in the moment before it");
  assert.equal(momentOf({ ...s, key: "run" }, 1000, true).shake, 0, "only a failure shakes");
  // Reduced motion: still, but where the trip is, for its crossfade.
  assert.deepEqual(momentOf(s, 1000, false), { entering: false, shake: 0, flash: false, travel: "jump", port: PORTS[0] });
});


test("the timing sits in the brief's ranges, and reads as one run", () => {
  const between = (v, lo, hi, what) => assert.ok(v >= lo && v <= hi, `${what}: ${v}`);
  between(SPIN_MS, 2000, 2500, "a turn of the ring");
  between(EASES.pop.duration, 150, 200, "the ✓ pop");
  assert.equal(EASES.pop.easing, "ease-out");
  between(EASES.line.duration, 250, 350, "the line fill");
  between(EASES.body.duration, 150, 250, "the body crossfade");
  between(EASES.snap.duration, 150, 250, "a layer put back");
  between(EASES.crossfade.duration, 300, 500, "reduced motion's crossfade");
  for (const k of ["pop", "label", "body", "snap", "land", "output"]) assert.equal(EASES[k].easing, "ease-out", k);
  for (const e of Object.values(EASES)) assert.ok(e.easing !== "linear");
  // Every step shows long enough for its ✓ and its line to finish.
  for (const d of Object.values(DWELL)) assert.ok(d >= EASES.line.duration + EASES.pop.duration - 100);
  // The shake is brief, and the drift slow: a few px over many seconds.
  assert.ok(SHAKE.at(-1).at <= 300);
  assert.ok(DRIFT.px <= 16 && DRIFT.period >= 20000);
  assert.ok(FLASH_MS <= 200);
});

test("the trip's timing: departure about 400 ms, hyperspace 600 to 800, arrival 300 to 400, 1.2 to 1.6 s in all", () => {
  const between = (v, lo, hi, what) => assert.ok(v >= lo && v <= hi, `${what}: ${v}`);
  between(TRAVEL.depart, 350, 450, "departure");
  between(TRAVEL.hyper, 600, 800, "hyperspace");
  between(TRAVEL.arrive, 300, 400, "arrival");
  between(TRAVEL.depart + TRAVEL.hyper + TRAVEL.arrive, 1200, 1600, "the whole trip");
  // The jump step shows the departure and hyperspace; the reload step is long enough for the arrival.
  assert.equal(DWELL.jump, TRAVEL.depart + TRAVEL.hyper);
  assert.ok(DWELL.reload >= TRAVEL.arrive);
  // The maw is gone by the end of the departure.
  assert.equal(mawLook("jump", true).ease.duration, TRAVEL.depart);
  assert.equal(mawLook("jump", true).opacity, 0);
  // Every layer has set off by the end of the departure and is fully out as hyperspace ends: they arrive together.
  for (const [i, L] of STREAKS.entries()) {
    const e = streakLook(i, "jump", true).ease;
    assert.ok(L.delay < TRAVEL.depart, L.art);
    assert.equal(e.delay + e.duration, DWELL.jump, L.art);
    assert.equal(e.easing, "ease-in", `${L.art} quickens`);
  }
  // Everything on the arrival takes the arrival's time and eases out.
  for (const look of [portLook("arrive", true), ...STREAKS.map((_, i) => streakLook(i, "arrive", true))]) {
    assert.deepEqual(look.ease, { duration: TRAVEL.arrive, easing: "ease-out" });
  }
});

test("streakLook: points while docked; each layer grows out on the jump and on past you on the arrival, never back; none with reduced motion", () => {
  assert.ok(STREAKS.length >= 3, "three layers or more");
  for (let i = 0; i < STREAKS.length; i++) {
    const dock = streakLook(i, "dock", true), jump = streakLook(i, "jump", true), arrive = streakLook(i, "arrive", true);
    assert.deepEqual([dock.size, dock.opacity], [STREAK_REST, 0]);
    assert.deepEqual([jump.size, jump.opacity], [STREAKS[i].size, STREAKS[i].alpha]);
    // The arrival goes on growing as it fades: no layer shrinks back while it shows.
    assert.ok(arrive.size > jump.size && arrive.opacity === 0);
    assert.equal(arrive.size, Math.round(STREAKS[i].size * STREAK_OUT));
    for (const t of ["dock", "jump", "arrive"]) assert.deepEqual(streakLook(i, t, false), { size: STREAK_REST, opacity: 0, ease: null, fade: null }, t);
    // It brightens quickly as it sets off, so no dark gap opens between the maw leaving and the stars; it fades out with the arrival.
    assert.deepEqual(jump.fade, { duration: STREAK_FADE_MS, easing: "ease-out", delay: STREAKS[i].delay });
    assert.ok(STREAKS[i].delay + STREAK_FADE_MS <= TRAVEL.depart + 200, STREAKS[i].art);
    assert.deepEqual(arrive.fade, arrive.ease);
  }
  // Far to near: each layer bigger, brighter and later than the one before.
  for (let i = 1; i < STREAKS.length; i++) {
    assert.ok(STREAKS[i].size > STREAKS[i - 1].size && STREAKS[i].alpha > STREAKS[i - 1].alpha && STREAKS[i].delay > STREAKS[i - 1].delay, STREAKS[i].art);
  }
});

test("mawLook and portLook: the maw leaves on the departure and the port eases in on the arrival; reduced motion crossfades", () => {
  assert.deepEqual(mawLook("dock", true), { scale: 1, opacity: 1, ease: EASES.hero });
  assert.deepEqual(mawLook("arrive", true), mawLook("jump", true));
  assert.equal(mawLook("jump", true).scale, MAW_AWAY);
  assert.deepEqual(portLook("dock", true), { scale: PORT_FAR, opacity: 0, ease: EASES.snap });
  assert.deepEqual(portLook("jump", true), portLook("dock", true));
  assert.deepEqual([portLook("arrive", true).scale, portLook("arrive", true).opacity], [1, 1]);
  // Reduced motion: no move, no scale; the maw stays through the jump, then the two crossfade.
  // Each names the crossfade in every state, so Herdr follows the opacity before it changes and eases it (a live run showed a jump without).
  for (const t of ["dock", "jump", "arrive"]) assert.deepEqual([mawLook(t, false).ease, portLook(t, false).ease], [EASES.crossfade, EASES.crossfade], t);
  for (const t of ["dock", "jump", "arrive"]) assert.ok(mawLook(t, true).ease && portLook(t, true).ease, t);
  assert.deepEqual(mawLook("jump", false), { scale: 1, opacity: 1, ease: EASES.crossfade });
  assert.deepEqual(mawLook("arrive", false), { scale: 1, opacity: 0, ease: EASES.crossfade });
  assert.deepEqual(portLook("jump", false), { scale: 1, opacity: 0, ease: EASES.crossfade });
  assert.deepEqual(portLook("arrive", false), { scale: 1, opacity: 1, ease: EASES.crossfade });
});

test("scaleAbout: the vanishing point stays put; the maw grown away leaves the header, and the port starts small at the point", () => {
  const vp = { x: 208, y: 100 };
  assert.deepEqual(scaleAbout({ left: -36, top: -186, size: 680 }, vp, 1), { left: -36, top: -186, size: 680 });
  assert.deepEqual(scaleAbout({ left: 208, top: 100, size: 10 }, vp, 3), { left: 208, top: 100, size: 30 });
  // The maw as the header draws it (at 78% of 520 across, 65% into its scene), grown away: its center is past the right edge.
  const W = 520, P = 680, mawX = Math.round(W * 0.78);
  const gone = scaleAbout({ left: mawX - Math.round(P * 0.65), top: vp.y - Math.round(P * 0.42), size: P }, { x: Math.round(W * VANISH_X), y: vp.y }, MAW_AWAY);
  assert.ok(gone.left + gone.size * 0.65 > W, `the maw's center at ${gone.left + gone.size * 0.65}`);
  // The port, a 680 px square centered in the header, starts as a small square around the vanishing point.
  const small = scaleAbout({ left: -80, top: -190, size: 680 }, vp, PORT_FAR);
  assert.ok(small.size <= 110 && small.left < vp.x && small.left + small.size > vp.x);
});

test("destination: the target commit picks the port, the same one each time, never the maw", () => {
  assert.ok(!PORTS.includes(DEPARTURE) && !PORTS.includes("hyperspace"));
  for (const p of PORTS) assert.ok(SCENE_NAMES.includes(p), p);
  assert.equal(destination("ac67378258bcb374"), destination("ac67378"));
  // A full hash picks by its first seven characters, as Landed shows them (all 40 as one number would lose its low bits).
  const full = "1111111" + "0".repeat(33);
  assert.equal(destination(full), destination("1111111"));
  assert.equal(destination(full), PORTS[0x1111111 % PORTS.length]);
  assert.equal(destination("ac67378"), PORTS[0xac67378 % PORTS.length]);
  assert.equal(destination("0000001"), PORTS[1 % PORTS.length]);
  assert.equal(destination(null), PORTS[0]);
  assert.equal(destination("not-hex"), PORTS[0]);
  // Every port is reached by some commit.
  const seen = new Set(["0000000", "0000001", "0000002", "0000003"].map(destination));
  assert.equal(seen.size, PORTS.length);
});

test("the motion art is exactly what scripts/make-art.mjs draws, and self-contained vector art", () => {
  for (const [name, draw] of Object.entries(ART)) {
    const file = readFileSync(new URL(`../mods/kessel/art/${name}.svg`, import.meta.url), "utf8");
    assert.equal(file, draw(), `${name}.svg: rerun node scripts/make-art.mjs`);
    assert.doesNotMatch(file, /<image|href=|data:|https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
  }
  assert.match(ART.ring(), /currentColor/, "the ring takes the dialog's text color");
});

test("keptRun: a reloaded dialog picks up a sound, recent run, and never an ended one under a new install", () => {
  const now = 100000;
  const run = [{ at: now - 3000, step: "fetch" }, { at: now - 2000, step: "jump" }];
  assert.deepEqual(keptRun(run, now, true), run);
  assert.deepEqual(keptRun(run, now, false), run);
  const ended = [...run, { at: now - 1000, end: "done", reached: "reload" }];
  assert.deepEqual(keptRun(ended, now, false), ended);
  assert.deepEqual(keptRun([...run, { at: now, end: "moved" }], now, false).at(-1), { at: now, end: "moved", reached: null });
  assert.equal(keptRun(ended, now, true), null, "a new install under way starts its own run");
  // Too old, from the future, or not a timeline.
  assert.equal(keptRun([{ at: now - RUN_KEPT_MS - 1, step: "fetch" }], now, true), null);
  assert.equal(keptRun([{ at: now + 120000, step: "fetch" }], now, true), null);
  for (const bad of [null, "x", [], [{ at: "1", step: "fetch" }], [{ at: 1, step: "warp" }], [{ at: now, end: "maybe" }], [null], [{ at: now, step: "fetch", extra: 1 }].map(() => 5)]) {
    assert.equal(keptRun(bad, now, true), null, JSON.stringify(bad));
  }
  assert.equal(keptRun([{ at: now, end: "done" }, { at: now, step: "fetch" }], now, false), null, "nothing after the end");
  // Only what a timeline holds is kept.
  assert.deepEqual(keptRun([{ at: now, step: "fetch", extra: 1 }], now, true), [{ at: now, step: "fetch" }]);
});

test("endOf: how an install's result ends the timeline, and the last step it reached", () => {
  assert.deepEqual(endOf(null, 5), { at: 5, end: "moved", reached: null });
  assert.deepEqual(endOf({ kind: "done" }, 5), { at: 5, end: "done", reached: "reload" });
  assert.deepEqual(endOf({ kind: "failed", step: "jump" }, 5), { at: 5, end: "failed", reached: "jump" });
  assert.deepEqual(endOf({ kind: "failed" }, 5), { at: 5, end: "failed", reached: null });
});

test("addEvent: steps the install ran between two looks are filled in, so the jump always shows", () => {
  const one = addEvent([], { at: 0, step: "fetch" });
  // The dialog looked at fetch, then next saw reload: the jump ran in between.
  assert.deepEqual(addEvent(one, { at: 250, step: "reload" }).map((e) => e.step), ["fetch", "jump", "reload"]);
  // It looked at fetch, then saw the landing: the jump and the reload both ran.
  const landed = addEvent(one, endOf({ kind: "done" }, 250));
  assert.deepEqual(landed.map((e) => e.step ?? e.end), ["fetch", "jump", "reload", "done"]);
  assert.equal(travelState(present(landed, DWELL.fetch), "installing"), "jump", "the jump still plays, for its dwell");
  assert.equal(runTook(landed, 5000), DWELL.fetch + DWELL.jump + DWELL.reload);
  // A failure at the jump: the jump shows, then the failure. One at the fetch adds nothing.
  assert.deepEqual(addEvent(one, endOf({ kind: "failed", step: "jump" }, 250)).map((e) => e.step ?? e.end), ["fetch", "jump", "failed"]);
  assert.deepEqual(addEvent(one, endOf({ kind: "failed", step: "fetch" }, 250)).map((e) => e.step ?? e.end), ["fetch", "failed"]);
  // An earlier step never goes back.
  const at = addEvent(one, { at: 100, step: "jump" });
  assert.equal(addEvent(at, { at: 200, step: "fetch" }), at);
  // A first look mid-install (a dialog opened on it) starts where it is.
  assert.deepEqual(addEvent([], { at: 0, step: "jump" }), [{ at: 0, step: "jump" }]);
});

test("a run across a reload: the kept timeline shows the jump, then lands, as one run", () => {
  // The first dialog saw fetch at 0 and the jump at 300; Herdr reloaded kessel at 350, and the install ended at 400.
  const kept = keptRun([{ at: 0, step: "fetch" }, { at: 300, step: "jump" }], 400, false);
  const t = addEvent(kept, { at: 400, end: "done" });
  assert.equal(present(t, 400).step, "fetch", "the fetch still has its dwell");
  assert.equal(travelState(present(t, DWELL.fetch), "installing"), "jump");
  const landAt = DWELL.fetch + DWELL.jump;
  assert.deepEqual(present(t, landAt), { step: "jump", end: "done", since: landAt });
  assert.equal(runTook(t, landAt), landAt, "timed from the first dialog's fetch");
});

test("keptRun: a run left mid-step a while ago isn't picked up, so a later dialog can't time or flash it", () => {
  const now = 100000;
  const run = [{ at: now - 10000, step: "fetch" }, { at: now - RESUME_MS - 1, step: "jump" }];
  assert.equal(keptRun(run, now, false), null);
  assert.deepEqual(keptRun(run, now, true), run, "an install still under way is picked up");
  const fresh = [{ at: now - 1000, step: "fetch" }, { at: now - 500, step: "jump" }];
  assert.deepEqual(keptRun(fresh, now, false), fresh, "a reload mid-run is");
});

test("outputHeight: room for git's words as they wrap, up to a cap", () => {
  assert.equal(outputHeight("one line"), 37);
  assert.equal(outputHeight("x".repeat(120)), 22 + 3 * 15, "one long line wraps to three");
  assert.equal(outputHeight("a\nb"), 52);
  assert.equal(outputHeight("x\n".repeat(30)), 112);
});
