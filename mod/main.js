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
// - "overlay": the overlay dialog for one handoff.
import { View, div } from "gpui-kit";
import {
  checking, closeOverlay, fonts, nextCommand, openOverlay, props, settings, shared, theme, watchFolder,
} from "herdr";
import { OVERLAY, chain, copyText, overlayHeight, shownKey, toastFrame, toastHeight } from "./data.js";
import { fontsFor, palette } from "./look.js";
import { dismiss, folder, loadAll, loadOne, markAllCopied, markCopied, progress, slim, visible } from "./store.js";
import { overlayCard, toastStack } from "./ui.js";

/** @typedef {import("./data.js").Handoff} Handoff */

const WATCH_KEY = "kessel-watch";
/**
 * The open overlay's id, so the hotkey closes it rather than stacking a
 * second. Module scope is shared by every copy of this build and starts
 * empty on each Herdr start, as no overlay survives one.
 * @type {{ id: string | null }}
 */
const open = { id: null };
const FLASH_MS = 1500;

/** The palette and fonts for this render. */
function look() {
  return { p: palette(theme(), shared("kit.tones")), f: fontsFor(fonts(), settings()) };
}

/** The app's zoom: overlay sizes are window px, the mod's own px scale with it. */
function zoom() {
  const z = Number(settings()?.zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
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

export default class Kessel extends View {
  /** @param {unknown} _p @param {Cx} cx */
  init(_p, cx) {
    this.role = props()?.role ?? "launch";
    /** @type {Map<string, Handoff>} */
    this.records = new Map();
    this.flash = null;
    if (this.role === "watch") this.initWatch(cx);
    else if (this.role === "overlay") this.initOverlay(cx);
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
    // "Kessel: stop" in the palette: close the toast and this window, which then stays closed.
    cx.spawn(async () => {
      for (;;) {
        if ((await nextCommand()) !== "stop") continue;
        if (this.toast) closeOverlay(this.toast);
        this.toast = null;
        closeOverlay(props().overlay);
      }
    });
  }

  /** Opens, moves or closes the toast window to match what should show. */
  sync() {
    const list = visible(this.records);
    const vp = viewport();
    const z = zoom();
    const key = `${shownKey(list)}|${vp.width}x${vp.height}|${z}`;
    if (key === this.toastKey) return;
    this.toastKey = key;
    if (this.toast) closeOverlay(this.toast);
    this.toast = null;
    if (!list.length) return;
    const frame = toastFrame(vp, toastHeight(list), z);
    this.toast = openOverlay({
      mod: "kessel", kind: "window", frame: "none", width: frame.width, height: frame.height, at: frame.at,
      props: { role: "toast", list: list.slice(0, 4).map(slim) },
    });
  }

  async close() {
    if (this.role === "watch" && this.toast) closeOverlay(this.toast);
    if (this.role === "overlay" && open.id === props()?.overlay) open.id = null;
    this.watch?.cancel?.();
  }

  // The overlay -------------------------------------------------------------

  /** @param {Cx} cx */
  initOverlay(cx) {
    this.terminal = props()?.terminal ?? null;
    this.focus = cx.focus_handle();
    this.focus.focus();
    if (checking()) return;
    cx.spawn(async (acx) => {
      this.records = await loadAll();
      acx.notify();
    });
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
    const { h } = this.current();
    if (!h || !h.commands.length) return;
    copyAndFlash(this, "all", chain(h.commands), cx);
    markAllCopied(h);
  }

  /** The handoff the overlay shows: the one asked for, else the newest. */
  current() {
    const list = visible(this.records);
    const h = (this.terminal && this.records.get(this.terminal)) || list[0] || null;
    return { h, others: list.filter((o) => o !== h) };
  }

  /** @param {Handoff} h @param {number} i @param {Cx} cx */
  copyCommand(h, i, cx) {
    copyAndFlash(this, `cmd:${i}`, copyText(h.commands[i]), cx);
    markCopied(h, i);
  }

  /** @param {Cx} cx */
  copyNext(cx) {
    const { h } = this.current();
    if (!h || !h.commands.length) return;
    const pr = progress(h);
    if (pr.next >= h.commands.length) return;
    this.copyCommand(h, pr.next, cx);
  }

  // Rendering ---------------------------------------------------------------

  /** @param {Cx} _cx */
  render(_cx) {
    const { p, f } = look();
    if (this.role === "watch" || this.role === "launch") return div().size(2);
    if (this.role === "toast") {
      /** @type {Handoff[]} */
      const list = props()?.list ?? [];
      if (!list.length) return div().size(2);
      return toastStack(list, progress, p, f, {
        flash: this.flash,
        open: (h) => openFor(h, list.filter((o) => o.terminal !== h.terminal)),
        dismiss: (h) => dismiss(h),
        copy: (h, i, cx2) => { copyAndFlash(this, `${h.terminal}:${i}`, copyText(h.commands[i]), cx2); markCopied(h, i); },
        copyAll: (h, cx2) => { copyAndFlash(this, `${h.terminal}:all`, chain(h.commands), cx2); markAllCopied(h); },
        copyMessage: (h, cx2) => {
          if (h.architect?.kind === "message") copyAndFlash(this, `${h.terminal}:msg`, copyText(h.architect.text), cx2);
        },
      });
    }
    const { h, others } = this.current();
    const pr = h ? progress(h) : null;
    const card = overlayCard(h, others, pr, p, f, {
      flash: this.flash,
      height: null,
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
      })
      .child(card);
  }
}
