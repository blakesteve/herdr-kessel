// @ts-check
// kessel: a toast when an agent hands off, opening into an overlay with its
// commands, each a click from the clipboard.
//
// One mod, four roles, by props().role:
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
import { View, div } from "gpui-kit";
import {
  checking, closeOverlay, exec, fonts, home, nextCommand, openOverlay, props, run, setShared, settings, shared, theme, watchFolder,
} from "herdr";
import {
  MODEL_KEY, OFFER_EVERY_MS, OFFER_KEY, REQUEST_KEY, SHARE_KEY, cardsFor, freshRequest, kitLive, offerStep, refreshCards, runHandoff, runResult,
  sharing, withRanClean,
} from "./runcards.js";
import { OVERLAY, chain, copyAllPlan, copyText, handoffId, nextStep, overlayHeight, shownKey, toastFrame, toastHeight } from "./data.js";
import { fontsFor, palette } from "./look.js";
import {
  dismiss, folder, loadAll, loadHistory, loadOne, markCopied, markHeld, markManyCopied, pendingUndo, progress, scenesOn, setScenes, slim,
  undoDismiss, visible,
} from "./store.js";
import { MOTION, overlayCard, sharingCard, toastStack, updateDialog, updateDialogSize } from "./ui.js";
import { cardWords, dialogWords } from "./update.js";
import {
  cardDismissed, checkIfDue, checksOn, dismissCard, forgetInstall, installState, installUpdate, lastChecked, loadCache,
  refreshLocal, setChecks, updateKey,
} from "./updater.js";

/** @typedef {import("./data.js").Handoff} Handoff */

const WATCH_KEY = "kessel-watch";
/**
 * The open overlay's id, so the hotkey closes it rather than stacking a
 * second. Module scope is shared by every copy of this build and starts
 * empty on each Herdr start, as no overlay survives one.
 * @type {{ id: string | null }}
 */
const open = { id: null };
/** The open update dialog's id, the same way. @type {{ id: string | null }} */
const updateOpen = { id: null };
const FLASH_MS = 1500;
/** How often the watcher asks whether an update check is due (update.js decides). */
const UPDATE_TICK_MS = 30 * 60 * 1000;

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
    MOTION.on = !(r.code === 0 && r.stdout.trim() === "1");
  } catch {
    // not macOS, or no defaults: keep motion on
  }
  motionKnown = true;
}

/** The update card's words for now, or null when there is none to show. */
function updateCard() {
  const c = lastChecked()?.result ?? null;
  return checksOn() && !cardDismissed(c) ? cardWords(c) : null;
}

/**
 * Opens the update dialog, sized to what it says; reopening replaces it.
 * @param {{ check?: import("./update.js").Check | null, installed?: import("./update.js").Installed | null, checkNow?: boolean }} [state]
 */
export function openUpdate(state = {}) {
  const z = zoom();
  const vp = viewport();
  const words = dialogWords({ check: state.checkNow ? null : (state.check ?? lastChecked()?.result ?? null), installed: state.installed ?? null, home: home() });
  const size = updateDialogSize(words);
  if (updateOpen.id) closeOverlay(updateOpen.id);
  const height = Math.min(size.height * z, vp.height * 0.9);
  updateOpen.id = openOverlay({
    mod: "kessel", kind: "dialog", frame: "none", modal: true,
    width: Math.min(size.width * z, vp.width - 32), height,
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
  const z = Number(settings()?.zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

/** The overlay's progress bar width in the mod's px: the dialog's width (as openFor sized it) less its padding. */
function barWidth() {
  const z = zoom();
  return Math.min(OVERLAY.width * z, viewport().width - 32) / z - 2 * OVERLAY.padX - 2; // and the card's 1 px border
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
  const z = zoom();
  const vp = viewport();
  const natural = h ? overlayHeight(h, others.length) : 180;
  if (open.id) closeOverlay(open.id);
  const id = openOverlay({
    mod: "kessel", kind: "dialog", frame: "none",
    width: Math.min(OVERLAY.width * z, vp.width - 32),
    height: Math.min(natural * z, vp.height * 0.9),
    props: { role: "overlay", terminal: h?.terminal ?? null },
  });
  open.id = id;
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
  const z = zoom();
  const vp = viewport();
  const natural = list.reduce((m, h) => Math.max(m, overlayHeight(h, 1)), 180);
  if (open.id) closeOverlay(open.id);
  open.id = openOverlay({
    mod: "kessel", kind: "dialog", frame: "none",
    width: Math.min(OVERLAY.width * z, vp.width - 32),
    height: Math.min(natural * z, vp.height * 0.9),
    props: { role: "overlay", history: true, id: id ?? (list[0] ? handoffId(list[0]) : null) },
  });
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
  const cards = /** @type {any} */ (h).runCards;
  return Array.isArray(cards) ? withRanClean(progress(h), cards) : progress(h);
}

/**
 * Opens the overlay on a Claude's Run cards, as the rail's ⤢ kessel asked.
 * @param {import("./runcards.js").Request} req
 */
export function openRun(req) {
  const now = runCardsNow(req);
  if (!now) return null;
  const z = zoom();
  const vp = viewport();
  if (open.id) closeOverlay(open.id);
  open.id = openOverlay({
    mod: "kessel", kind: "dialog", frame: "none",
    width: Math.min(OVERLAY.width * z, vp.width - 32),
    height: Math.min(overlayHeight(now.h, 0) * z, vp.height * 0.9),
    // The cards go along as they were at the click, so their order holds.
    props: { role: "overlay", run: req, cards: now.cards, name: now.h.app },
  });
  return open.id;
}

/**
 * Copy all: the commands not yet copied up to the next wait, joined with &&.
 * Marks them copied and returns the text, or null when all are copied.
 * @param {Handoff} h
 */
function copyStretch(h) {
  const plan = copyAllPlan(h, progressFor(h));
  if (!plan.indices.length) return null;
  markManyCopied(h, plan.indices);
  return chain(plan.indices.map((i) => h.commands[i]));
}

export default class Kessel extends View {
  /** @param {unknown} _p @param {Cx} cx */
  init(_p, cx) {
    this.role = props()?.role ?? "launch";
    /** @type {Map<string, Handoff>} */
    this.records = new Map();
    this.flash = null;
    if (this.role === "watch") this.initWatch(cx);
    else if (this.role === "overlay") this.initOverlay(cx);
    else if (this.role === "update") this.initUpdate(cx);
    else if (this.role === "launch") this.initLaunch(cx);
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
    /** @type {string} what the toast window was last opened for */
    this.toastKey = "";
    /** When this watcher started: a Run-cards request from before it is stale. */
    this.startedAt = Date.now();
    /** @type {number | null} the last request acted on */
    this.lastRunAt = null;
    /** @type {number | null} the at of this watcher's offer, so it withdraws only its own */
    this.offerAt = null;
    /** scruffyherdr's model as kessel found it, to tell a running kit from a saved one */
    this.kitSnap = JSON.stringify(shared(MODEL_KEY) ?? null);
    this.kitLive = false;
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
        if (changed.some((p) => p === folder() || p === `${folder()}/`)) {
          this.records = await loadAll();
        } else {
          for (const p of changed) {
            // macOS watches recursively: history/ files aren't live handoffs.
            if (!p.startsWith(`${folder()}/`) || p.slice(folder().length + 1).includes("/")) continue;
            const m = /\/([A-Za-z0-9_-]+)\.json$/.exec(p);
            if (!m) continue;
            const h = await loadOne(p);
            if (h) this.records.set(h.terminal, h);
            else this.records.delete(m[1]);
          }
        }
        this.sync();
      }
    });
    // Agents' turns and dismissals arrive by render; the timer settles the toast between them.
    cx.timer.every(1500, () => this.sync());
    // scruffyherdr's Run cards: offer ⤢ kessel while its model is there, and
    // answer the rail's clicks. Without scruffyherdr, neither writes anything.
    this.announce();
    cx.timer.every(OFFER_EVERY_MS, () => this.announce());
    cx.timer.every(300, () => this.answerRun());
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
    // The palette's commands.
    cx.spawn(async (acx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "stop") {
          this.withdraw();
          // Close the toast and this window, which then stays closed.
          if (this.toast) closeOverlay(this.toast);
          this.toast = null;
          closeOverlay(props().overlay);
        } else if (c === "update") {
          openUpdate({ checkNow: true });
        } else if (c === "history") {
          openHistory(await loadHistory(this.records));
        } else if (c === "scenes-off" || c === "scenes-on") {
          setScenes(c === "scenes-on");
        } else if (c === "updates-off" || c === "updates-on") {
          setChecks(c === "updates-on");
          this.sync();
          acx.notify();
        }
      }
    });
  }

  /** Offers ⤢ kessel on the rail, fresh, while scruffyherdr's model is there. */
  announce(stopping = false) {
    const model = shared(MODEL_KEY);
    this.kitLive = kitLive(this.kitLive, this.kitSnap, model);
    const step = offerStep({ live: this.kitLive, mineAt: this.offerAt, standing: shared(OFFER_KEY), now: Date.now(), stopping });
    if (!step.write) return;
    setShared(OFFER_KEY, step.value);
    this.offerAt = step.value?.at ?? null;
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
    // Sharing the screen: no real command shows, so the toast goes until it ends.
    const list = sharing(shared(SHARE_KEY)) ? [] : visible(this.records);
    const update = updateCard();
    // A dismissal's Undo, while it lasts and its handoff is still here to bring back.
    const u = pendingUndo();
    const undo = u && this.records.get(u.terminal)?.at === u.at ? { app: u.app } : null;
    const vp = viewport();
    const z = zoom();
    const key = `${shownKey(list)}|${update ? updateKey(lastChecked()?.result ?? null) : ""}|${undo ? `${u.terminal}@${u.at}` : ""}|${vp.width}x${vp.height}|${z}`;
    if (key === this.toastKey) return;
    this.toastKey = key;
    if (this.toast) closeOverlay(this.toast);
    this.toast = null;
    if (!list.length && !update && !undo) return;
    const frame = toastFrame(vp, toastHeight(list, Boolean(update), Boolean(undo)), z);
    this.toast = openOverlay({
      mod: "kessel", kind: "window", frame: "none", width: frame.width, height: frame.height, at: frame.at,
      props: { role: "toast", list: list.slice(0, 4).map(slim), update, undo },
    });
  }

  async close() {
    if (this.role === "watch") this.withdraw();
    if (this.role === "watch" && this.toast) closeOverlay(this.toast);
    if (this.role === "overlay" && open.id === props()?.overlay) open.id = null;
    if (this.role === "update" && updateOpen.id === props()?.overlay) updateOpen.id = null;
    this.closed = true;
    this.watch?.cancel?.();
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
    this.focus = cx.focus_handle();
    this.focus.focus();
    if (checking()) return;
    cx.spawn(async (acx) => {
      this.records = await loadAll();
      this.history = await loadHistory(this.records);
      acx.notify();
    });
    cx.spawn(async () => { await readMotion(); });
    // Keys bound to kessel.next and kessel.all (keys.json) reach the open overlay here.
    cx.spawn(async (acx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "next") this.copyNext(acx);
        else if (c === "all") this.copyAll(acx);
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

  /** The handoff the overlay shows: the one asked for, else the newest. */
  current() {
    if (this.run) {
      /** @type {import("./runcards.js").RunCard[]} */
      const cards = refreshCards(props()?.cards ?? [], shared(MODEL_KEY), this.run.address);
      if (!cards.length) return { h: null, others: /** @type {Handoff[]} */ ([]), cards };
      const h = runHandoff({ name: props()?.name ?? this.run.address, cards }, this.run);
      return { h: /** @type {Handoff} */ ({ ...h, source: "run", runCards: cards }), others: /** @type {Handoff[]} */ ([]), cards };
    }
    if (this.paging) {
      const i = Math.max(0, this.history.findIndex((x) => handoffId(x) === this.pageId));
      return { h: this.history[i] ?? null, others: /** @type {Handoff[]} */ ([]), index: i };
    }
    const list = visible(this.records);
    const h = (this.terminal && this.records.get(this.terminal)) || list[0] || null;
    return { h, others: list.filter((o) => o !== h) };
  }

  /** Pages `by` handoffs: +1 is earlier, -1 later. @param {number} by @param {Cx} cx */
  page(by, cx) {
    if (!this.paging) return;
    const { index } = this.current();
    const next = this.history[index + by];
    if (!next) return;
    this.pageId = handoffId(next);
    this.flash = null;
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
    /** @type {import("./update.js").Check | null} a check this dialog ran or was handed */
    this.check = p.check ?? null;
    /** @type {import("./update.js").Installed | null} */
    this.installed = p.installed ?? null;
    this.installing = false;
    this.closed = false;
    this.checking = Boolean(p.checkNow);
    if (checking()) return;
    // An install another dialog started (or this one, before a reload) still shows here.
    const was = installState();
    if (was.running) this.followInstall(cx);
    else if (!this.installed && !this.checking && was.ended) this.installed = was.ended;
    cx.spawn(async (acx) => {
      if (this.checking) {
        const checked = await checkIfDue(true).catch(() => null);
        this.checking = false;
        this.check = checked?.result ?? { kind: "offline" };
      } else if (!this.installed && !this.installing) {
        // Opened from the card: the clone may have moved since the last check.
        await refreshLocal().catch(() => null);
        this.check = lastChecked()?.result ?? this.check;
      } else return;
      this.resize(acx);
    });
  }

  /** Shows an install under way until shared state says how it ended. @param {Cx} cx */
  followInstall(cx) {
    this.installing = true;
    const poll = cx.timer.every(500, (tcx) => {
      const now = installState();
      if (now.running) return;
      poll.cancel();
      this.installing = false;
      this.installed = now.ended;
      if (this.installed?.kind === "moved") {
        this.check = this.installed.check;
        this.installed = null;
      }
      this.resize(tcx);
    });
  }

  /** What the dialog says now. */
  updateWords() {
    return dialogWords({
      check: this.checking ? null : (this.check ?? lastChecked()?.result ?? null),
      installing: this.installing, installed: this.installed, home: home(),
    });
  }

  /** Reopens the dialog at its new height when what it says no longer fits, else redraws. @param {Cx} cx */
  resize(cx) {
    if (this.closed) return;
    const want = Math.min(updateDialogSize(this.updateWords()).height * zoom(), viewport().height * 0.9);
    if (Math.abs(want - (props()?.height ?? 0)) > 12) openUpdate({ check: this.check, installed: this.installed });
    else cx.notify();
  }

  /** @param {string} id @param {Cx} cx */
  updateButton(id, cx) {
    if (id === "close") {
      if (this.installed) forgetInstall();
      closeOverlay(props().overlay);
    } else if (id === "restart") run("app.restart");
    else if (id === "check") {
      this.installed = null;
      forgetInstall();
      openUpdate({ checkNow: true });
    } else if (id === "install") {
      const c = this.check ?? lastChecked()?.result ?? null;
      if (c?.kind !== "ready" || this.installing || installState().running) return;
      // No view owns the install: closing this dialog doesn't stop it. This
      // dialog follows it through shared state, as any reopened one would.
      cx.spawn(async () => { await installUpdate(c); }, { owner: null });
      this.followInstall(cx);
      cx.notify();
    }
  }

  // Rendering ---------------------------------------------------------------

  /** @param {Cx} _cx */
  render(_cx) {
    const { p, f } = look();
    if (this.role === "watch" || this.role === "launch") return div().size(2);
    if (this.role === "update") return updateDialog(this.updateWords(), p, f, (id, cx2) => this.updateButton(id, cx2));
    if (this.role === "toast") {
      // Sharing the screen: no handoff shows, even before the watcher's next
      // tick reopens this toast without them; an update or Undo card still does.
      /** @type {Handoff[]} */
      const list = sharing(shared(SHARE_KEY)) ? [] : props()?.list ?? [];
      const update = props()?.update ?? null;
      const undo = props()?.undo ?? null;
      if (!list.length && !update && !undo) return div().size(2);
      return toastStack(list, update, progress, p, f, {
        scenes: scenesOn(),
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
      });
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
      results: this.run ? (cur.cards ?? []).map(runResult) : null,
      live: Boolean(h) && waiting.some((w) => handoffId(w) === handoffId(h)),
      earlierCount: this.run ? 0 : this.history.length,
      openHistory: () => openHistory(this.history, h ? handoffId(h) : null),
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
        if (e.keystroke === "enter") this.copyNext(cx2);
        else if (e.keystroke === "left") this.page(1, cx2);
        else if (e.keystroke === "right") this.page(-1, cx2);
      })
      .child(card);
  }
}
