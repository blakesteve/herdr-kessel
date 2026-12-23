// @ts-check
// kessel: a toast when an agent hands off, opening into an overlay with its
// commands, each a click from the clipboard.
//
// One mod, several roles, by props().role (plan.js roleOf):
// - none: the launcher. `mod.open kessel` (the hotkey, the palette) opens it
//   as a 2 px popup; it starts the watcher, opens the overlay for the newest
//   handoff at the height it needs, and closes itself.
// - "watch": the watcher, a 4 px kept window (`keep: true`), so Herdr
//   reopens it on every start. It watches ~/.config/herdr-kessel and keeps
//   the toast window in step.
// - "toast": the toast window, bottom right, opened and sized by the watcher.
// - "overlay": the overlay dialog for one handoff, or for paging back
//   through earlier ones (props.history).
// - "update": the update dialog (update.js decides, updater.js runs git).
// - a layout block, with no overlay: herdr-scruffy's install gives kessel
//   one when its config lists kessel as an add-on. It does nothing; the
//   watcher puts kessel's update button on herdr-scruffy's strip (strip.js).
//
// Glue only: every decision a view makes is plan.js's (or data.js's,
// view.js's, update.js's, runcards.js's), and tested there. What's left here
// calls Herdr: opening windows, reading shared state, the clipboard, timers.
import { View, div } from "gpui-kit";
import {
  agents, appHome, checking, closeOverlay, exec, fonts, home, nextCommand, openOverlay, props, readTextFile, run, setShared, settings, shared, theme,
  watchFolder,
} from "herdr";
import {
  MODEL_KEY, OFFER_EVERY_MS, OFFER_KEY, REQUEST_KEY, SHARE_KEY, cardsFor, freshRequest, kitLive, offerStep, refreshCards, runHandoff, runResult,
  sharing,
} from "./runcards.js";
import { OVERLAY, chain, copyAllPlan, copyText, handoffId, isText, nextStep, overlayHeight } from "./data.js";
import { fontsFor, palette } from "./look.js";
import {
  dismiss, folder, loadAll, loadHistory, loadOne, markCopied, markHeld, markManyCopied, pendingUndo, progress, scenesOn, setScenes, slim,
  retire, undoDismiss, visible,
} from "./store.js";
import {
  afterInstallEnded, barWidthFor, canToggleNote, dialogSize, dialogAlive, earlierFrom, recordsKey, toastStale, folderChange, historyNatural, isLive, motionOn, noteOpen, overlayCommand, overlayKey,
  followStep, misSized, onOverlayClose, overlayNatural, pageTo, paletteAction, pickShown, progressWithRuns, roleOf, toastList, toastPlan, toggleNote, updateButtonAction,
  updateOpening, zoomOf,
} from "./plan.js";
import { GIVE_UP_AFTER, MOVE_FADE, NOTE_MOD, POLL, agentsKey, layoutOf, noteCount, noteModOf, placeStep, pollEvery } from "./place.js";
import {
  ENTER_MS, FLASH_MS as LAND_FLASH_MS, RUN_KEY, addEvent, bodyBeats, bodyKey, arrivedAt, endOf, entering, keptRun, momentOf, nextChangeIn, present, runTook, travelState,
} from "./motion.js";
import { MOTION, overlayCard, sharingCard, toastStack, updateDialog } from "./ui.js";
import { BUTTONS_KEY, BUTTON_EVERY_MS, PRESS_KEY, buttonsStep, freshPress, listedAsAddon, stripButton } from "./strip.js";
import { LOGOS_KEY, findLogo, logoFolders, logoSettings, logosDue, parseIconMap, sameLogos } from "./icons.js";
import { KEYS, UPDATE, afterHeadsMove, buttonsKey, dialogWords, enterButton, updateCardFor, updateDialogSize } from "./update.js";
import {
  checkIfDue, checksOn, dismissCard, forgetInstall, heads, installState, installUpdate, lastChecked, loadCache, refreshLocal, setChecks, updateKey,
} from "./updater.js";

/** @typedef {import("./data.js").Handoff} Handoff */

const WATCH_KEY = "kessel-watch";
/**
 * The token of the toast the watcher means to show (shared, so it outlasts a reload of
 * the mod). A toast whose token isn't this one closes itself: one a reload orphaned,
 * and the one showing when a dialog opens, which clears it.
 */
const TOAST_KEY = "kessel.toast";
/**
 * The open overlay's id, so the hotkey closes it rather than stacking a
 * second. Module scope is shared by every copy of this build and starts
 * empty on each Herdr start, as no overlay survives one.
 * @type {{ id: string | null }}
 */
/** The open handoff dialog: its id, when it last showed it was alive, and one being replaced. */
const open = { id: /** @type {string | null} */ (null), beat: 0, replacing: /** @type {string | null} */ (null) };

/** Closes the open dialog to open another in its place, so its close() retires nothing. */
function replaceOpen() {
  // Whichever build's watcher opened the toast, it goes as the dialog opens.
  if (shared(TOAST_KEY) != null) setShared(TOAST_KEY, null);
  if (!open.id) return;
  open.replacing = open.id;
  closeOverlay(open.id);
}
/**
 * The watcher's sync, while one runs in this build: opening or closing the
 * overlay calls it, so the toast hides and comes back at once rather than
 * at the next tick. @type {{ sync: (() => void) | null }}
 */
const watcher = { sync: null };
/** The open update dialog's id, the same way. @type {{ id: string | null }} */
const updateOpen = { id: null };
const FLASH_MS = 1500;
/** Every how many of its 1.5 s ticks the watcher rereads the handoffs, in case its folder watch was stranded. */
const WATCH_REREAD_TICKS = 4;
/** How often an open overlay rereads the handoffs, for one that arrives while it's open. */
const OVERLAY_REREAD_MS = 2000;
/** How often the watcher asks whether an update check is due (update.js decides). */
const UPDATE_TICK_MS = 30 * 60 * 1000;
/** How often the watcher looks at the clone's HEAD and origin/main for a change made by hand. */
const HEADS_EVERY_MS = 10 * 1000;
/** How often the watcher looks for handoffs whose space logo is due (icons.js says which). */
const LOGO_TICK_MS = 5 * 1000;

/**
 * Reads the system's reduced-motion setting. Neither Herdr nor gpui-kit
 * exposes one; macOS keeps it in com.apple.universalaccess (absent means
 * off). Elsewhere the read fails and motion stays on. Each view reads it in
 * its own task, so a closed view can't strand the read; once known, it's kept.
 */
let motionKnown = false;
async function readMotion() {
  if (motionKnown) return;
  try {
    const r = await exec("defaults", ["read", "com.apple.universalaccess", "reduceMotion"], { timeout: 3000 });
    MOTION.on = motionOn(r);
  } catch {
    // not macOS, or no defaults: keep motion on
  }
  motionKnown = true;
}

/** The update card's words for now, or null when there is none to show. */
function updateCard() {
  return updateCardFor(lastChecked()?.result ?? null, checksOn(), shared(KEYS.dismissed));
}

/**
 * Opens the update dialog; reopening replaces it. It keeps one size, so
 * nothing it shows ever reopens it.
 * @param {{ check?: import("./update.js").Check | null, installed?: import("./update.js").Installed | null, checkNow?: boolean }} [state]
 */
export function openUpdate(state = {}) {
  const z = zoom();
  const vp = viewport();
  const natural = updateDialogSize();
  if (updateOpen.id) closeOverlay(updateOpen.id);
  const { width, height } = dialogSize(natural.width, natural.height, z, vp);
  updateOpen.id = openOverlay({
    mod: "kessel", kind: "dialog", frame: "none", modal: true,
    width, height,
    props: { role: "update", height, check: state.check ?? null, installed: state.installed ?? null, checkNow: Boolean(state.checkNow) },
  });
  return updateOpen.id;
}

/** The palette and fonts for this render. */
function look() {
  return { p: palette(theme(), shared("kit.tones")), f: fontsFor(fonts(), settings()) };
}

/** The app's zoom: overlay sizes are window px, the mod's own px scale with it. */
function zoom() {
  return zoomOf(settings());
}

/** The overlay's progress bar width in the mod's px: the dialog's width (as openFor sized it) less its padding. */
function barWidth() {
  return barWidthFor(zoom(), viewport());
}

/** The Herdr window's size in px, or a guess before the first frame. */
function viewport() {
  try {
    return globalThis.window.viewport_size();
  } catch {
    return { width: 1440, height: 900 };
  }
}

/** Starts the watcher, or restarts it in place: opening the same key again replaces it. */
export function startWatcher() {
  return openOverlay({
    mod: "kessel", kind: "window", key: WATCH_KEY, keep: true, frame: "none",
    width: 4, height: 4, at: { x: 0, y: 0 }, props: { role: "watch" },
  });
}

/**
 * Opens the overlay for `h` (or the empty one), as tall as it needs, capped by the window.
 * @param {Handoff | null} h
 * @param {Handoff[]} others
 */
export function openFor(h, others) {
  replaceOpen();
  const id = openOverlay({
    mod: "kessel", kind: "dialog", frame: "none",
    ...dialogSize(OVERLAY.width, overlayNatural(h, others.length), zoom(), viewport()),
    props: { role: "overlay", terminal: h?.terminal ?? null },
  });
  open.id = id;
  open.beat = Date.now();
  watcher.sync?.();
  return id;
}

/**
 * Opens the overlay paging through `list` (every handoff, newest first) at
 * the one with id `at`, or the newest. It opens as tall as the tallest of
 * them, so paging never has to reopen it.
 * @param {Handoff[]} list
 * @param {string | null} [id]
 */
export function openHistory(list, id = null) {
  replaceOpen();
  open.id = openOverlay({
    mod: "kessel", kind: "dialog", frame: "none",
    ...dialogSize(OVERLAY.width, historyNatural(list), zoom(), viewport()),
    props: { role: "overlay", history: true, id: id ?? (list[0] ? handoffId(list[0]) : null) },
  });
  open.beat = Date.now();
  watcher.sync?.();
  return open.id;
}

/** Copies `text` and flashes `key` on `view` for a moment.
 * @param {{ flash: string | null }} view @param {string} key @param {string} text
 * @param {import("gpui-kit").Context} cx */
function copyAndFlash(view, key, text, cx) {
  cx.write_to_clipboard(text);
  view.flash = key;
  cx.notify();
  cx.timer.after(FLASH_MS, (acx) => {
    if (view.flash === key) view.flash = null;
    acx.notify();
  });
}

/** @typedef {import("gpui-kit").Context} Cx */

/**
 * The Run cards the rail asked for, read from scruffyherdr's model now.
 * @param {import("./runcards.js").Request} req
 */
function runCardsNow(req) {
  const found = cardsFor(shared(MODEL_KEY), req);
  return found ? { h: runHandoff(found, req), cards: found.cards } : null;
}

/**
 * A handoff's progress; for Run cards, with the ones that ran clean marked
 * done as if copied.
 * @param {Handoff} h
 */
function progressFor(h) {
  return progressWithRuns(h, progress(h));
}

/**
 * Opens the overlay on a Claude's Run cards, as the rail's ⤢ kessel asked.
 * @param {import("./runcards.js").Request} req
 */
export function openRun(req) {
  const now = runCardsNow(req);
  if (!now) return null;
  replaceOpen();
  open.id = openOverlay({
    mod: "kessel", kind: "dialog", frame: "none",
    ...dialogSize(OVERLAY.width, overlayHeight(now.h, 0), zoom(), viewport()),
    // The cards go along as they were at the click, so their order holds.
    props: { role: "overlay", run: req, cards: now.cards, name: now.h.app },
  });
  open.beat = Date.now();
  watcher.sync?.();
  return open.id;
}

/**
 * Copy all: the commands not yet copied up to the next wait or text block,
 * joined with &&, or the text block that's next, as written. Marks them
 * copied and returns the text, or null when all are copied.
 * @param {Handoff} h
 */
function copyStretch(h) {
  const plan = copyAllPlan(h, progressFor(h));
  if (!plan.indices.length) return null;
  markManyCopied(h, plan.indices);
  if (plan.indices.length === 1 && isText(h, plan.indices[0])) return copyText(h.commands[plan.indices[0]]);
  return chain(plan.indices.map((i) => h.commands[i]));
}

export default class Kessel extends View {
  /** @param {unknown} _p @param {Cx} cx */
  init(_p, cx) {
    this.role = roleOf(props());
    /** @type {Map<string, Handoff>} */
    this.records = new Map();
    this.flash = null;
    if (this.role === "watch") this.initWatch(cx);
    else if (this.role === "overlay") this.initOverlay(cx);
    else if (this.role === "update") this.initUpdate(cx);
    else if (this.role === "launch") this.initLaunch(cx);
    else if (this.role === "toast" && props()?.fade && MOTION.on) {
      // Reopened only to move (place.js): its first frame is clear, then it fades in.
      this.fadeAt = Date.now();
      cx.timer.after(ENTER_MS, (tcx) => tcx.notify());
    }
  }

  // The launcher ------------------------------------------------------------

  /** @param {Cx} cx */
  initLaunch(cx) {
    if (checking()) return;
    cx.spawn(async (acx) => {
      if (open.id) {
        // The hotkey again while the overlay is up: close it.
        closeOverlay(open.id);
        open.id = null;
      } else {
        this.records = await loadAll();
        const list = visible(this.records);
        startWatcher();
        openFor(list[0] ?? null, list.slice(1));
      }
      closeOverlay(props().overlay);
      acx.notify();
    });
  }

  // The watcher -------------------------------------------------------------

  /** @param {Cx} cx */
  initWatch(cx) {
    /** @type {string | null} the toast window's overlay id */
    this.toast = null;
    /** This watcher's sync, as the overlay calls it on opening and closing. */
    this.syncRef = () => this.sync();
    watcher.sync = this.syncRef;
    /** @type {string} what the toast window was last opened for */
    this.toastKey = "";
    /** @type {string} the same, without where it sits: a reopen that only moves it fades in */
    this.toastContent = "";
    /** When the toast last opened for new content: notifications are likely just after. */
    this.toastOpenedAt = 0;
    /** @type {{ count: number, lowerSince: number | null }} the notifications the toast makes room for */
    this.notes = { count: 0, lowerSince: null };
    /** @type {string | null} the agents' statuses at the last look, and when they last changed */
    this.agentsSeen = null;
    this.agentsChangedAt = 0;
    /** When to ask next, whether an ask is out, and how many in a row failed. */
    this.nextAskAt = 0;
    this.asking = false;
    this.askFailures = 0;
    /** @type {string | null} the layout whose notification mod is known, and that mod */
    this.noteLayout = null;
    /** @type {string | null} */
    this.noteMod = null;
    /** When this watcher started: a Run-cards request from before it is stale. */
    this.startedAt = Date.now();
    /** @type {number | null} the last request acted on */
    this.lastRunAt = null;
    /** @type {number | null} the at of this watcher's offer, so it withdraws only its own */
    this.offerAt = null;
    /** scruffyherdr's model as kessel found it, to tell a running kit from a saved one */
    this.kitSnap = JSON.stringify(shared(MODEL_KEY) ?? null);
    this.kitLive = false;
    /** @type {number | null} the at of this watcher's strip buttons, so it clears only its own */
    this.buttonsAt = null;
    /** @type {number | null} the last strip press acted on */
    this.lastPressAt = null;
    /** Whether herdr-scruffy's config lists kessel as an add-on, read with each offer. */
    this.listed = false;
    if (checking()) return;
    cx.spawn(async (acx) => {
      this.records = await loadAll();
      this.sync();
      acx.notify();
      for (;;) {
        let changed = [];
        try {
          this.watch = watchFolder(folder());
          changed = await this.watch;
        } catch {
          // No folder until the hook first writes: look again in a while.
          await acx.sleep(5000);
          this.records = await loadAll();
          this.sync();
          continue;
        }
        const what = folderChange(changed, folder());
        if (what.reload) this.records = await loadAll();
        else {
          for (const { path, terminal } of what.files) {
            const h = await loadOne(path);
            if (h) this.records.set(h.terminal, h);
            else this.records.delete(terminal);
          }
        }
        this.sync();
      }
    });
    // Agents' turns and dismissals arrive by render; the timer settles the toast between them.
    // It also rereads the handoffs now and then: Herdr can strand the folder watch above (it
    // logs "a reload stranded script tasks" as a dialog closes), and a handoff written after
    // that would otherwise never toast. A reread that finds nothing new changes nothing.
    let ticks = 0;
    let rereading = false;
    cx.timer.every(1500, (tcx) => {
      this.sync();
      if (++ticks % WATCH_REREAD_TICKS !== 0 || rereading || checking()) return;
      rereading = true;
      tcx.spawn(async () => {
        try {
          const records = await loadAll();
          if (recordsKey(records) !== recordsKey(this.records)) {
            this.records = records;
            this.sync();
          }
        } finally {
          rereading = false;
        }
      });
    });
    // Each handoff's space logo (icons.js): looked for at most every LOGO_EVERY_MS per
    // folder, never in render, and shared for the toast and overlay to draw in
    // place of the letter tile. Nothing found, or any failure: the tile stays.
    /** @type {Record<string, number>} folder -> when its logo was last looked for */
    const logoAt = {};
    /** @type {Record<string, string>} folder -> its cached logo */
    const logos = {};
    /** @type {string | null} the kit's logo settings at the last look */
    let logoConfig = null;
    /** @type {{ on: boolean, map: string | null }} the last kit settings that read */
    let logoSet = { on: true, map: null };
    let findingLogos = false;
    cx.timer.every(LOGO_TICK_MS, (tcx) => {
      if (findingLogos) return;
      findingLogos = true;
      tcx.spawn(async () => {
        try {
          // A config that doesn't read (saved mid-edit) keeps the last settings that did.
          const set = logoSettings(await readTextFile(`${home()}/.config/herdr-kit/config.json`).catch(() => null), home()) ?? logoSet;
          logoSet = set;
          // Other settings: every folder is looked for again now, as the kit does.
          if (JSON.stringify(set) !== logoConfig) {
            for (const k of Object.keys(logoAt)) delete logoAt[k];
            for (const k of Object.keys(logos)) delete logos[k];
            logoConfig = JSON.stringify(set);
          }
          const due = set.on ? logosDue([...this.records.values()].flatMap(logoFolders), logoAt, Date.now()) : [];
          if (due.length) {
            const mapText = set.map ? await readTextFile(set.map).catch(() => null) : null;
            const icons = set.map && mapText ? parseIconMap(mapText, set.map, home()) : {};
            for (const cwd of due) {
              logoAt[cwd] = Date.now();
              const file = await findLogo(cwd, { exec: /** @type {any} */ (exec), appHome: appHome(), icons });
              if (file) logos[cwd] = file;
              else delete logos[cwd];
            }
          }
          if (!sameLogos(shared(LOGOS_KEY), logos)) setShared(LOGOS_KEY, { ...logos });
        } finally { findingLogos = false; }
      });
    });
    // Herdr's notifications: while the toast is open, and only then, ask how many show (place.js).
    cx.spawn(async () => { await readMotion(); });
    cx.timer.every(POLL.fast, (tcx) => this.placeTick(tcx));
    // scruffyherdr's Run cards: offer ⤢ kessel while its model is there, and
    // answer the rail's clicks. Without scruffyherdr, neither writes anything.
    // The strip's ⬆ kessel button, while an update waits, the same way.
    this.announce();
    cx.timer.every(Math.min(OFFER_EVERY_MS, BUTTON_EVERY_MS), () => this.announce());
    cx.timer.every(300, () => { this.answerRun(); this.answerPress(); });
    // Updates: the cached answer at once, a check when one is due, and
    // then a look every half hour at whether one is due. Never in the way:
    // each runs in its own task, and git has its own time limits.
    const updateTick = async () => {
      if (!(await checkIfDue().catch(() => null))) await refreshLocal().catch(() => null);
      this.sync();
    };
    cx.spawn(async () => {
      await loadCache();
      this.sync();
      await updateTick();
    });
    cx.timer.every(UPDATE_TICK_MS, (tcx) => { tcx.spawn(updateTick); });
    // The clone moving by hand (a switch to main, a pull): a check of GitHub,
    // at most once a minute (update.js afterHeadsMove), so a merge there shows on the
    // card and the strip's button within HEADS_EVERY_MS plus the fetch.
    // origin/main moving alone (any fetch) rereads the clone, no network.
    /** @type {string | null} */
    let seenHeads = null;
    /** @type {number | null} */
    let moveFetchAt = null;
    // A move inside the minute after a fetch, kept until the next one may run.
    let movePending = false;
    let looking = false;
    cx.timer.every(HEADS_EVERY_MS, (tcx) => {
      // Not while an install moves them itself (it checks again as it ends), nor with checks off.
      if (looking || !checksOn() || installState().running) return;
      looking = true;
      tcx.spawn(async () => {
        try {
          const now = await heads();
          const step = afterHeadsMove(seenHeads, now, moveFetchAt, Date.now(), movePending);
          if (now != null) seenHeads = now;
          if (step === "fetch") {
            moveFetchAt = Date.now();
            movePending = false;
            await checkIfDue(true).catch(() => null);
            // The fetch moved origin/main: the next look starts from there, not as a move. A HEAD
            // or branch move made during the fetch is kept, for the fetch after this one.
            const after = await heads().catch(() => null);
            if (after != null) {
              if (now != null && afterHeadsMove(now, after, null, Date.now()) === "fetch") movePending = true;
              seenHeads = after;
            }
          } else if (step === "wait") {
            movePending = true;
            await refreshLocal().catch(() => null);
          } else if (step === "local") await refreshLocal().catch(() => null);
          if (step) this.sync();
        } finally { looking = false; }
      });
    });
    // The palette's commands.
    cx.spawn(async (acx) => {
      for (;;) {
        const a = paletteAction(await nextCommand());
        if (a?.kind === "stop") {
          this.withdraw();
          // Close the toast and this window, which then stays closed.
          if (this.toast) closeOverlay(this.toast);
          this.toast = null;
          closeOverlay(props().overlay);
        } else if (a?.kind === "update") {
          openUpdate({ checkNow: true });
        } else if (a?.kind === "history") {
          openHistory(await loadHistory(this.records));
        } else if (a?.kind === "scenes") {
          setScenes(a.on);
        } else if (a?.kind === "checks") {
          setChecks(a.on);
          this.sync();
          acx.notify();
        }
      }
    });
  }

  /** Offers ⤢ kessel on the rail, fresh, while scruffyherdr's model is there, and keeps the strip button in step. */
  announce(stopping = false) {
    if (!checking()) {
      readTextFile(`${home()}/.config/herdr-kit/config.json`).then((t) => { this.listed = listedAsAddon(t); }, () => { this.listed = false; });
    }
    const model = shared(MODEL_KEY);
    this.kitLive = kitLive(this.kitLive, this.kitSnap, model);
    const step = offerStep({ live: this.kitLive, mineAt: this.offerAt, standing: shared(OFFER_KEY), now: Date.now(), stopping });
    if (step.write) {
      setShared(OFFER_KEY, step.value);
      this.offerAt = step.value?.at ?? null;
    }
    this.publishButton(stopping);
  }

  /** Puts ⬆ kessel on herdr-scruffy's strip while an update waits, and takes it off when none does (strip.js). */
  publishButton(stopping = false) {
    const button = stripButton(lastChecked()?.result ?? null, updateCard());
    const step = buttonsStep({ live: this.kitLive && this.listed, button, mineAt: this.buttonsAt, standing: shared(BUTTONS_KEY), now: Date.now(), stopping });
    if (!step.write) return;
    setShared(BUTTONS_KEY, step.value);
    this.buttonsAt = step.value.at;
  }

  /** Opens the update dialog for a click on the strip button, once per click: the toast card's way in. */
  answerPress() {
    const press = freshPress(shared(PRESS_KEY), { startedAt: this.startedAt, lastAt: this.lastPressAt, now: Date.now() });
    if (!press) return;
    this.lastPressAt = press.at;
    openUpdate();
  }

  /** Takes the offer back, if this watcher made it. */
  withdraw() {
    this.announce(true);
  }

  /** Opens the Run cards the rail asked for, once per request, never while sharing. */
  answerRun() {
    const req = freshRequest(shared(REQUEST_KEY), { startedAt: this.startedAt, lastAt: this.lastRunAt, now: Date.now() });
    if (!req) return;
    this.lastRunAt = req.at;
    if (!sharing(shared(SHARE_KEY))) openRun(req);
  }

  /** Opens, moves or closes the toast window to match what should show. */
  sync() {
    // Until scruffyherdr shows it's running, look on every tick, so ⤢ kessel
    // appears soon after it does rather than at the next 15 s offer.
    if (!this.kitLive) this.announce();
    else this.publishButton();
    const plan = toastPlan({
      visible: visible(this.records), sharing: sharing(shared(SHARE_KEY)), update: updateCard(),
      updateKey: updateKey(lastChecked()?.result ?? null), undo: pendingUndo(), records: this.records,
      vp: viewport(), z: zoom(), lastKey: this.toastKey, notes: this.notes.count, overlayOpen: dialogAlive(open, Date.now()),
    });
    if (!plan.changed) return;
    this.toastKey = plan.key;
    // Only moved (to make room, or settling back): it fades in at its new spot, so the jump doesn't read as one.
    const moved = Boolean(this.toast) && plan.content === this.toastContent;
    if (plan.content !== this.toastContent) this.toastOpenedAt = Date.now();
    this.toastContent = plan.content;
    if (this.toast) closeOverlay(this.toast);
    this.toast = null;
    if (!plan.open) {
      // Closed: the next toast starts in its corner.
      this.notes = { count: 0, lowerSince: null };
      if (shared(TOAST_KEY) != null) setShared(TOAST_KEY, null);
      return;
    }
    const { frame, list, update, undo } = plan.open;
    const token = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
    setShared(TOAST_KEY, token);
    this.toast = openOverlay({
      mod: "kessel", kind: "window", frame: "none", width: frame.width, height: frame.height, at: frame.at,
      props: { role: "toast", list: list.map(slim), update, undo, fade: moved, token },
    });
  }

  /**
   * Once a second: while the toast is open, ask Herdr how many notifications
   * show, as often as place.js says, and make room for them. With no toast,
   * nothing is asked and the count starts over.
   * @param {Cx} cx
   */
  placeTick(cx) {
    if (this.closed) return;
    if (!this.toast || this.askFailures >= GIVE_UP_AFTER) {
      this.notes = { count: 0, lowerSince: null };
      this.nextAskAt = 0;
      return;
    }
    const now = Date.now();
    const seen = agentsKey(agents());
    if (this.agentsSeen != null && seen !== this.agentsSeen) this.agentsChangedAt = now;
    this.agentsSeen = seen;
    if (this.asking || now < this.nextAskAt) return;
    this.asking = true;
    cx.spawn(async () => {
      /** @type {number | null} */
      let count = null;
      try {
        // This Herdr's own window, even when it was started with another home.
        const r = await exec("env", [`HERDR_APP_HOME=${appHome()}`, "herdr-app", "status"], { timeout: 3000 });
        if (r.code === 0) {
          // A layout can name its own notification mod: count that one.
          const layout = layoutOf(r.stdout);
          if (layout && layout !== this.noteLayout) {
            this.noteLayout = layout;
            this.noteMod = noteModOf(await readTextFile(`${appHome()}/layouts/${layout}.json`).catch(() => null));
          }
          count = noteCount(r.stdout, this.noteMod ?? NOTE_MOD);
        }
      } catch {
        count = null;
      }
      this.askFailures = count == null ? this.askFailures + 1 : 0;
      this.asking = false;
      const at = Date.now();
      if (this.closed || !this.toast) return;
      const next = placeStep(this.notes, count, at);
      const changed = next.count !== this.notes.count;
      this.notes = next;
      this.nextAskAt = at + pollEvery({ openedAt: this.toastOpenedAt, changedAt: this.agentsChangedAt, settling: next.lowerSince != null }, at);
      if (changed) this.sync();
    });
  }

  async close() {
    if (this.role === "watch") this.withdraw();
    if (this.role === "watch" && this.toast) closeOverlay(this.toast);
    if (this.role === "watch") this.toast = null;
    if (this.role === "watch" && watcher.sync === this.syncRef) watcher.sync = null;
    // The overlay closing for good (not replaced by another, as Earlier replaces it): a handoff
    // with every step done is retired, else its toast comes back, as the watcher's sync shows.
    const replaced = this.role === "overlay" && open.replacing === props()?.overlay;
    if (replaced) open.replacing = null;
    if (this.role === "overlay" && (open.id === props()?.overlay || open.id === null)) {
      if (!replaced && !this.closed && !this.run && this.records) {
        const { h } = this.current();
        const live = isLive(h, visible(this.records));
        if (h && onOverlayClose({ h, progress: progressFor(h), live, paging: this.paging }) === "retire") retire(h);
      }
      open.id = null;
      watcher.sync?.();
    }
    if (this.role === "update" && updateOpen.id === props()?.overlay) updateOpen.id = null;
    this.closed = true;
    this.watch?.cancel?.();
    this.wake?.cancel?.();
  }

  // The overlay -------------------------------------------------------------

  /** @param {Cx} cx */
  initOverlay(cx) {
    this.terminal = props()?.terminal ?? null;
    /** @type {import("./runcards.js").Request | null} the Run cards this overlay shows, when the rail opened it */
    this.run = props()?.run ?? null;
    /** @type {boolean} paging through history rather than showing what waits */
    this.paging = Boolean(props()?.history);
    /** @type {string | null} the id of the handoff shown while paging */
    this.pageId = props()?.id ?? null;
    /** @type {Handoff[]} every handoff kessel keeps, newest first */
    this.history = [];
    /** @type {string | null} the handoff whose note is closed (Show less); any other's opens whole */
    this.noteId = null;
    this.focus = cx.focus_handle();
    this.focus.focus();
    if (checking()) return;
    cx.spawn(async (acx) => {
      this.records = await loadAll();
      this.history = await loadHistory(this.records);
      // Opened for the newest: it stays on that one when another arrives.
      if (!this.terminal && !this.paging && !this.run) this.terminal = visible(this.records)[0]?.terminal ?? null;
      acx.notify();
    });
    // The toast hides while this is open, so a handoff that arrives meanwhile shows here,
    // under "Also waiting", and paging history reaches it: a light reread on a timer, as
    // the watcher's, rather than a second watch of the folder.
    let rereading = false;
    cx.timer.every(OVERLAY_REREAD_MS, (tcx) => {
      // Alive: the watcher hides the toast only while this beats, in case close() never runs.
      if (!this.closed && open.id === props()?.overlay) open.beat = Date.now();
      if (rereading || this.closed || !this.records) return;
      rereading = true;
      tcx.spawn(async (acx) => {
        try {
          const records = await loadAll();
          if (this.closed || recordsKey(records) === recordsKey(this.records)) return;
          this.records = records;
          this.history = await loadHistory(this.records);
          acx.notify();
        } finally {
          rereading = false;
        }
      });
    });
    cx.spawn(async () => { await readMotion(); });
    // Keys bound to kessel.next and kessel.all (keys.json) reach the open overlay here.
    cx.spawn(async (acx) => {
      for (;;) {
        const c = overlayCommand(await nextCommand());
        if (c === "copyNext") this.copyNext(acx);
        else if (c === "copyAll") this.copyAll(acx);
      }
    });
  }

  /** @param {Cx} cx */
  copyAll(cx) {
    if (sharing(shared(SHARE_KEY))) return;
    const { h } = this.current();
    if (!h || !h.commands.length) return;
    const text = copyStretch(h);
    if (text != null) copyAndFlash(this, "all", text, cx);
  }

  /**
   * The handoff the overlay shows: the one asked for, else the newest.
   * @returns {{ h: Handoff | null, others: Handoff[], index?: number, cards?: import("./runcards.js").RunCard[] }}
   */
  current() {
    if (this.run) {
      /** @type {import("./runcards.js").RunCard[]} */
      const cards = refreshCards(props()?.cards ?? [], shared(MODEL_KEY), this.run.address);
      if (!cards.length) return { h: null, others: /** @type {Handoff[]} */ ([]), cards };
      const h = runHandoff({ name: props()?.name ?? this.run.address, cards }, this.run);
      return { h: /** @type {Handoff} */ ({ ...h, source: "run", runCards: cards }), others: /** @type {Handoff[]} */ ([]), cards };
    }
    return pickShown({
      paging: this.paging, history: this.history, pageId: this.pageId, visible: visible(this.records), records: this.records,
      terminal: this.terminal,
    });
  }

  /** Pages `by` handoffs: +1 is earlier, -1 later. @param {number} by @param {Cx} cx */
  page(by, cx) {
    if (!this.paging) return;
    const id = pageTo(this.history, this.current().index ?? 0, by);
    if (!id) return;
    this.pageId = id;
    this.flash = null;
    cx.notify();
  }

  /** Show all or Show less on `h`'s note. @param {Handoff} h @param {Cx} cx */
  flipNote(h, cx) {
    this.noteId = toggleNote(this.noteId, h);
    cx.notify();
  }

  /** @param {Handoff} h @param {number} i @param {Cx} cx */
  copyCommand(h, i, cx) {
    copyAndFlash(this, `cmd:${i}`, copyText(h.commands[i]), cx);
    markCopied(h, i);
  }

  /** @param {Cx} cx */
  copyNext(cx) {
    if (sharing(shared(SHARE_KEY))) return;
    const { h } = this.current();
    if (!h || !h.commands.length) return;
    const step = nextStep(h, progressFor(h));
    if (step.kind === "copy") this.copyCommand(h, step.i, cx);
    else if (step.kind === "hold") {
      // The first ↵ at a wait shows it; the next one goes past.
      markHeld(h, step.wait);
      cx.notify();
    }
  }

  // The update dialog -------------------------------------------------------

  /** @param {Cx} cx */
  initUpdate(cx) {
    const p = props() ?? {};
    /** @type {import("./update.js").Step | null} the install step under way, followed through shared state */
    this.installing = null;
    /** @type {import("./update.js").Installed | null} what the install this dialog started returned, once it has */
    this.returned = null;
    this.closed = false;
    /** @type {import("./motion.js").Event[]} the install's steps as this dialog saw them, each with when */
    this.timeline = [];
    /** @type {{ installed: import("./update.js").Installed | null, check: import("./update.js").Check | null } | null} how the install ended, held until the timeline shows it */
    this.ended = null;
    /** @type {import("gpui-kit").Task | null} the one timer for the timeline's next change */
    this.wake = null;
    /** @type {number | null} how long the run took, as shown */
    this.took = null;
    /** When the run landed, for the flash; 0 before. */
    this.landedAt = 0;
    /** @type {ReturnType<typeof present>} what the run shows, as of the last play: where the trip is */
    this.shown = null;
    this.focus = cx.focus_handle();
    /** The buttons last drawn, and since when: Enter waits a moment after they change. */
    /** @type {string} */
    this.buttonsSeen = "";
    this.buttonsChangedAt = Date.now();
    // An install another dialog started (or this one, before a reload) still shows here.
    // herdr-app check reads no install state, as before: it only loads the view.
    const was = checking() ? { running: null, ended: null } : installState();
    const start = updateOpening({ check: p.check ?? null, installed: p.installed ?? null, checkNow: Boolean(p.checkNow), was });
    /** @type {import("./update.js").Check | null} a check this dialog ran or was handed */
    this.check = start.check;
    /** @type {import("./update.js").Installed | null} */
    this.installed = start.installed;
    this.checking = start.checking;
    // The window's height in mod px, for the layout: the header gives way in a short one (update.js heroHeight).
    const want = dialogSize(UPDATE.width, UPDATE.height, zoom(), viewport()).height;
    this.room = (typeof p.height === "number" && p.height > 0 ? p.height : want) / zoom();
    if (checking()) return;
    // Opened at another size than it needs (an older kessel sized it for its own
    // words, as #8 did when its install landed): reopen at the right size, as it is.
    if (misSized(p.height, want)) {
      openUpdate({ check: this.check, installed: this.installed, checkNow: this.checking });
      this.closed = true;
      closeOverlay(p.overlay);
      return;
    }
    this.focus.focus();
    // A run this dialog's earlier self was showing (Herdr reloads kessel when an update rewrites mods/kessel/): pick it up.
    const kept = this.checking ? null : keptRun(shared(RUN_KEY), Date.now(), start.follow);
    if (kept && !start.follow && this.installed) {
      // It ended while the dialog reloaded: hold the result until the timeline shows it.
      this.ended = { installed: this.installed, check: this.check };
      this.installed = null;
      this.timeline = addEvent(kept, endOf(this.ended.installed, Date.now()));
    }
    // The step on screen from the first frame, so the body doesn't change under the opening.
    if (start.follow) this.installing = installState().running?.step ?? "fetch";
    else if (this.ended) this.installing = present(this.timeline, Date.now())?.step ?? "fetch";
    /** @type {string} the body on screen (motion.js bodyKey), and since when. Opening shows it at once; a resumed run eases in. */
    this.bodyKey = bodyKey(this.updateWords().kind);
    this.bodyAt = kept ? Date.now() : 0;
    if (kept) this.beats(cx, bodyBeats(this.bodyKey, MOTION.on));
    cx.spawn(async () => { await readMotion(); });
    if (start.follow) this.followInstall(cx, kept);
    else if (kept && this.ended) this.play(cx);
    cx.spawn(async (acx) => {
      if (this.checking) await this.recheck();
      else if (!this.installed && !this.installing) {
        // Opened from the card or the strip: the clone may have moved since the last check.
        await refreshLocal().catch(() => null);
        this.check = lastChecked()?.result ?? this.check;
      } else return;
      this.redraw(acx);
    });
  }

  /** Checks now, over the network, and keeps the answer. */
  async recheck() {
    this.checking = true;
    const checked = await checkIfDue(true).catch(() => null);
    this.checking = false;
    this.check = checked?.result ?? { kind: "offline" };
  }

  /**
   * Shows an install under way, step by step, until shared state says how it
   * ended. What it shows is a timeline of what it saw (motion.js): each step
   * stays at least its dwell, so a quick install still reads as a run.
   * @param {Cx} cx @param {import("./motion.js").Event[] | null} [kept] the run so far, when a reloaded dialog picks it up
   */
  followInstall(cx, kept = null) {
    const first = installState().running?.step ?? "fetch";
    this.keep(addEvent(kept ?? [], { at: Date.now(), step: first }));
    this.ended = null;
    this.took = null;
    this.landedAt = 0;
    this.play(cx);
    // A dialog opened on an install under way has seen it already.
    let seen = Boolean(installState().running);
    const poll = cx.timer.every(250, (tcx) => {
      if (this.closed) { poll.cancel(); return; }
      const now = installState();
      const at = followStep({ running: Boolean(now.running), seen, returned: this.returned != null });
      if (at === "waiting") return;
      if (at === "running" && now.running) {
        seen = true;
        const was = this.timeline;
        this.keep(addEvent(was, { at: Date.now(), step: now.running.step }));
        if (this.timeline !== was) this.play(tcx);
        return;
      }
      poll.cancel();
      // An install that never started (a held lock) shares no result: take the one it returned.
      this.ended = afterInstallEnded(seen ? now.ended : (this.returned ?? now.ended), this.check);
      this.keep(addEvent(this.timeline, endOf(this.ended.installed, Date.now())));
      this.play(tcx);
    });
  }

  /**
   * Shows the timeline as it stands now, and sets one one-shot timer for its
   * next change, if one is coming. Nothing here runs on render.
   * @param {Cx} cx
   */
  play(cx) {
    this.wake?.cancel();
    this.wake = null;
    if (this.closed) return;
    const now = Date.now();
    const shown = present(this.timeline, now);
    if (shown?.end && this.ended) {
      ({ installed: this.installed, check: this.check } = this.ended);
      this.ended = null;
      this.installing = null;
      this.took = runTook(this.timeline, now);
      // The flash is the landing's own moment: a dialog opened after it shows none.
      if (shown.end === "done") this.landedAt = shown.since;
      this.beats(cx, shown.end === "done" && MOTION.on && now - shown.since < LAND_FLASH_MS ? [LAND_FLASH_MS - (now - shown.since)] : []);
    } else if (shown && !shown.end) this.installing = shown.step;
    this.shown = shown;
    this.redraw(cx);
    const wait = nextChangeIn(this.timeline, now);
    if (wait != null) this.wake = cx.timer.after(wait, (tcx) => this.play(tcx));
  }

  /** The run's timeline, kept in shared state too, so a reloaded dialog picks it up. @param {import("./motion.js").Event[]} t */
  keep(t) {
    if (t !== this.timeline) setShared(RUN_KEY, t);
    this.timeline = t;
  }

  /**
   * The commit this dialog's run goes to, which picks the port: the install's own, so the port
   * can't change at the landing, then the answer it ended with, then what the words show.
   * @param {import("./update.js").DialogWords} w
   */
  runTarget(w) {
    /** @param {import("./update.js").Installed | null | undefined} i */
    const landed = (i) => (i?.kind === "done" ? i.target : null);
    return installState().running?.target ?? landed(this.ended?.installed) ?? landed(this.installed) ?? w.to;
  }

  /** One one-shot redraw after each of `delays` ms, for a motion's beats: each runs once and stops. @param {Cx} cx @param {number[]} delays */
  beats(cx, delays) {
    for (const ms of delays) cx.timer.after(ms, (tcx) => this.redraw(tcx));
  }

  /** What the dialog says now. */
  updateWords() {
    return dialogWords({
      check: this.checking ? null : (this.check ?? lastChecked()?.result ?? null),
      installing: this.installing, installed: this.installed, home: home(), took: this.took,
    });
  }

  /**
   * Redraws, unless closed. A new body (motion.js bodyKey) eases in: it is
   * marked here, as its state changes, and its beats are one-shot timers,
   * so nothing re-arms on render.
   * @param {Cx} cx
   */
  redraw(cx) {
    if (this.closed) return;
    if (this.role === "update") {
      const key = bodyKey(this.updateWords().kind);
      if (key !== this.bodyKey) {
        this.bodyKey = key;
        this.bodyAt = Date.now();
        this.beats(cx, bodyBeats(key, MOTION.on));
      }
    }
    cx.notify();
  }

  /** Starts the install of `c` in a task no view owns, so closing the dialog doesn't stop it, and follows it. @param {import("./update.js").Check} c @param {Cx} cx */
  startInstall(c, cx) {
    if (c.kind !== "ready") return;
    this.returned = null;
    cx.spawn(async () => { this.returned = await installUpdate(c); }, { owner: null });
    this.followInstall(cx);
    this.redraw(cx);
  }

  /** @param {string} id @param {Cx} cx */
  updateButton(id, cx) {
    const c = this.check ?? lastChecked()?.result ?? null;
    const a = updateButtonAction(id, { installed: Boolean(this.installed), check: c, installing: Boolean(this.installing), running: Boolean(installState().running) });
    if (a?.kind === "close") {
      if (a.forget) forgetInstall();
      closeOverlay(props().overlay);
    } else if (a?.kind === "restart") run("app.restart");
    else if (a?.kind === "recheck") {
      this.installed = null;
      forgetInstall();
      openUpdate({ checkNow: true });
    } else if (a?.kind === "again") {
      // Try again: a fresh check, then the install of what it finds ready; anything else shows as it is.
      this.installed = null;
      forgetInstall();
      this.checking = true;
      this.redraw(cx);
      cx.spawn(async (acx) => {
        await this.recheck();
        if (this.closed) return;
        if (this.check?.kind === "ready") this.startInstall(this.check, acx);
        else this.redraw(acx);
      });
    } else if (a?.kind === "install" && c) this.startInstall(c, cx);
  }

  /** Enter takes the main button, unless the buttons changed just now; Esc closes. @param {any} e @param {Cx} cx */
  updateKey(e, cx) {
    const ks = e.keystroke;
    if (ks === "escape") { this.updateButton("close", cx); cx.stop_propagation(); return; }
    if (ks !== "enter" || e.is_held) return;
    // Buttons can change between frames: count them changed from when this key sees them.
    const buttons = this.updateWords().buttons;
    if (buttonsKey(buttons) !== this.buttonsSeen) { this.buttonsSeen = buttonsKey(buttons); this.buttonsChangedAt = Date.now(); }
    const id = enterButton(buttons, this.buttonsChangedAt, Date.now());
    if (id) this.updateButton(id, cx);
    cx.stop_propagation();
  }

  // Rendering ---------------------------------------------------------------

  /** @param {Cx} _cx */
  render(_cx) {
    const { p, f } = look();
    if (this.role === "block") return div().size(0);
    if (this.role === "watch" || this.role === "launch") return div().size(2);
    if (this.role === "update") {
      const w = this.updateWords();
      const seen = buttonsKey(w.buttons);
      if (seen !== this.buttonsSeen) { this.buttonsSeen = seen; this.buttonsChangedAt = Date.now(); }
      return div().id("kessel-update-keys").size_full().track_focus(this.focus)
        .on_key_down((e, cx2) => this.updateKey(e, cx2))
        .child(updateDialog(w, p, f, (id, cx2) => this.updateButton(id, cx2), this.room,
          momentOf({
            bodyAt: this.bodyAt, landedAt: this.landedAt, travel: travelState(this.shown, w.kind), key: this.bodyKey,
            arriveAt: arrivedAt(this.shown), target: this.runTarget(w),
          }, Date.now(), MOTION.on)));
    }
    if (this.role === "toast" && toastStale(props()?.token, shared(TOAST_KEY))) {
      // Not the toast the watcher means to show: orphaned by a reload, or a dialog opened.
      const id = props()?.overlay;
      if (id && !this.closing) {
        this.closing = true;
        Promise.resolve().then(() => closeOverlay(id));
      }
      return div().size(2);
    }
    if (this.role === "toast") {
      // Sharing the screen: no handoff shows, even before the watcher's next
      // tick reopens this toast without them; an update or Undo card still does.
      /** @type {Handoff[]} */
      const list = toastList(props()?.list ?? [], sharing(shared(SHARE_KEY)));
      const update = props()?.update ?? null;
      const undo = props()?.undo ?? null;
      if (!list.length && !update && !undo) return div().size(2);
      const clear = entering(this.fadeAt ?? 0, Date.now(), MOTION.on);
      const fade = (/** @type {any} */ el) => (MOTION.on ? el.transition("opacity", MOVE_FADE) : el);
      return fade(div().id("kessel-toast-fade").size_full().flex().flex_col().justify_end().opacity(clear ? 0 : 1)).child(toastStack(list, update, progress, p, f, {
        scenes: scenesOn(),
        logos: shared(LOGOS_KEY),
        undo,
        undoDismiss: () => undoDismiss(),
        openUpdate: () => openUpdate(),
        dismissUpdate: () => dismissCard(lastChecked()?.result ?? null),
        flash: this.flash,
        open: (h) => openFor(h, list.filter((o) => o.terminal !== h.terminal)),
        dismiss: (h) => dismiss(h),
        copy: (h, i, cx2) => { copyAndFlash(this, `${h.terminal}:${i}`, copyText(h.commands[i]), cx2); markCopied(h, i); },
        copyAll: (h, cx2) => {
          const text = copyStretch(h);
          if (text != null) copyAndFlash(this, `${h.terminal}:all`, text, cx2);
        },
        copyMessage: (h, cx2) => {
          if (h.architect?.kind === "message") copyAndFlash(this, `${h.terminal}:msg`, copyText(h.architect.text), cx2);
        },
      }));
    }
    if (sharing(shared(SHARE_KEY))) {
      // Sharing the screen: no real command shows while it lasts.
      return div().id("kessel-overlay").size_full().child(sharingCard(p, f, () => closeOverlay(props().overlay)));
    }
    const cur = this.current();
    const { h, others } = cur;
    const pr = h ? progressFor(h) : null;
    const waiting = visible(this.records);
    const card = overlayCard(h, others, pr, p, f, {
      scenes: scenesOn(),
      logos: shared(LOGOS_KEY),
      results: this.run ? (cur.cards ?? []).map(runResult) : null,
      noteOpen: noteOpen(this.noteId, h),
      toggleNote: (cx2) => this.flipNote(h, cx2),
      live: isLive(h, waiting),
      earlierCount: this.run ? 0 : this.history.length,
      openHistory: () => openHistory(this.history, earlierFrom(this.history, h)),
      pager: this.paging ? {
        index: cur.index ?? 0,
        count: this.history.length,
        earlier: (cx2) => this.page(1, cx2),
        later: (cx2) => this.page(-1, cx2),
        back: waiting.length ? () => openFor(waiting[0], waiting.slice(1)) : null,
      } : null,
      flash: this.flash,
      height: null,
      barWidth: barWidth(),
      copy: (i, cx2) => this.copyCommand(h, i, cx2),
      copyAll: (cx2) => this.copyAll(cx2),
      copyMessage: (cx2) => {
        if (h.architect?.kind === "message") copyAndFlash(this, "msg", copyText(h.architect.text), cx2);
      },
      pick: (/** @type {Handoff} */ o, /** @type {Cx} */ cx2) => { this.terminal = o.terminal; cx2.notify(); },
      dismiss: () => { dismiss(h); closeOverlay(props().overlay); },
    });
    return div().id("kessel-overlay").size_full().track_focus(this.focus)
      .on_key_down((e, cx2) => {
        const k = overlayKey(e.keystroke);
        if (k?.kind === "copyNext") this.copyNext(cx2);
        else if (k?.kind === "page") this.page(k.by, cx2);
        else if (k?.kind === "toggleNote" && canToggleNote(h)) this.flipNote(h, cx2);
      })
      .child(card);
  }
}
