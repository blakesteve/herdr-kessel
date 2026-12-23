// @ts-check
// How the toast and the overlay look: element builders only. The views in
// main.js hand in the data, the palette and what each click does; what each
// part says and which state it's in are view.js's, and tested there.
import { div, image, svg } from "gpui-kit";
import { Avatar, AvatarFallback, AvatarImage, TextView, h_flex, v_flex } from "gpui-base";
import {
  BODY_GLASS, GLASS, OVERLAY, SCENE_PX, TOAST, VEIL_TOP, copyAllPlan, handoffId, hasBreaks, heroVeil, isText, shownTitle, textCount, doneCount, firstLine, initial, messageHeight, plain, sceneFor, toastItems, toastSlot, waitsOf,
} from "./data.js";
import {
  compactWords, copyAllHint, headerButtons, itemsLabel, noteView, pagerState, rowState, subline, toastNote, waitNote, waitState,
} from "./view.js";
import { PALETTE, alpha, tileFor } from "./look.js";
import { ownMark, tileImages } from "./icons.js";
import { UPDATE, heroHeight, isMainButton } from "./update.js";
import {
  DEPARTURE, DRIFT, EASES, SHAKE_EASE, SPIN_MS, STREAKS, VANISH_X, bodyKey, destination, mawLook, outputHeight, portLook, scaleAbout, streakLook,
} from "./motion.js";

/** @typedef {import("./update.js").DialogWords} DialogWords */
/** @typedef {import("./update.js").StepView} StepView */

/** @typedef {import("./data.js").Handoff} Handoff */
/** @typedef {import("./data.js").Progress} Progress */
/** @typedef {import("./look.js").Palette} Palette */
/** @typedef {import("gpui-kit").Context} Cx */
/** @typedef {(e: import("gpui-kit").ClickEvent, cx: Cx) => void} Click */
/** @typedef {{ ui: string, mono: string }} Fonts */
/**
 * @typedef {{ flash: string | null, open: (h: Handoff) => void, dismiss: (h: Handoff) => void,
 *   copy: (h: Handoff, i: number, cx: Cx) => void, copyAll: (h: Handoff, cx: Cx) => void,
 *   copyMessage: (h: Handoff, cx: Cx) => void, openUpdate: () => void, dismissUpdate: () => void,
 *   scenes: boolean, undo: { app: string } | null, undoDismiss: () => void, logos?: unknown }} ToastActions
 */

/**
 * A card's backdrop: its handoff's scene, centered and cropped by the card,
 * under a glass dark enough to read every text color at 4.5:1 or better.
 * Absolute, so it takes no part in the card's layout; put it first, so the
 * card's content draws over it. Nothing in it moves.
 * @param {Handoff} h @param {Palette} p
 */
function backdrop(h, p) {
  return [
    div().absolute().inset_0().flex().items_center().justify_center()
      .child(image(`mods/kessel/scenes/${sceneFor(h)}.svg`).flex_none().w(SCENE_PX).h(SCENE_PX)),
    div().absolute().inset_0().bg(alpha(p.cardSolid, GLASS)),
  ];
}

/** Keeps a press on a control from reaching the window under it (a window drags on any press it isn't stopped). */
/** @template {import("gpui-kit").Element} E @param {E} el @returns {E} */
const still = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());

/**
 * A button: an id, a click that doesn't fall through to the card.
 * @template {import("gpui-kit").Element} E
 * @param {string} id
 * @param {E} el
 * @param {Click} onClick
 */
function button(id, el, onClick) {
  return still(el.id(id).cursor_pointer().on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); }));
}

/** How far each app's tile sits from the one before it, as a share of the tile: they overlap by the rest. */
const TILE_STEP = 0.72;
/** The ring around each of several overlapping tiles, in the card's color, so each one's edge shows. */
const TILE_RING = 2;

/**
 * The handoff's tile: for one app its logo (icons.js), kessel's mark for its
 * own handoffs, or the app's letter tile; for several apps each one's, in the
 * banner's order, overlapping from left to right.
 * @param {Handoff} h @param {unknown} logos the shared logos @param {number} size @param {number} radius @param {number} text */
function tile(h, logos, size, radius, text) {
  const tiles = tileImages(h, logos, PALETTE.cardSolid);
  if (tiles.length === 1) return oneTile(tiles[0], size, radius, text);
  const step = Math.round(size * TILE_STEP);
  const box = size + 2 * TILE_RING;
  return div().flex_none().relative().w(box + step * (tiles.length - 1)).h(box)
    .children(tiles.map((t, i) => div().absolute().top(0).left(i * step).size(box).rounded(radius + TILE_RING)
      .bg(PALETTE.cardSolid).p(TILE_RING).child(oneTile(t, size, radius, text))));
}

/** One app's tile: its logo, with its letter tile as the fallback for a cached copy that has gone, or the letter tile.
 * @param {{ name: string, image: string | null }} t @param {number} size @param {number} radius @param {number} text */
function oneTile(t, size, radius, text) {
  if (!t.image) return letterTile(t.name, size, radius, text);
  return Avatar.new().flex_none().size(size).rounded(radius).overflow_hidden()
    // AvatarImage.new, as gpui-kit's own example and kit-spaces call it; its type reads as a constructor.
    .image(/** @type {any} */ (AvatarImage).new(t.image).size_full())
    .fallback(AvatarFallback.new().size_full().bg(tileFor(t.name)).flex().items_center().justify_center()
      .text_size(text).font_weight(700).text_color("#ffffff").child(initial(t.name)));
}

/** The app's letter tile.
 * @param {string} app @param {number} size @param {number} radius @param {number} text */
function letterTile(app, size, radius, text) {
  return div().flex_none().size(size).rounded(radius).bg(tileFor(app))
    .flex().items_center().justify_center()
    .text_size(text).font_weight(700).text_color("#ffffff").child(initial(app));
}

/** The tag on a text block's row: copied whole, pasted somewhere other than a shell. @param {Palette} p */
function textChip(p) {
  return div().flex_none().px(6).py(1).rounded(6).border(1).border_color(p.edgeQuiet).bg(p.well)
    .text_size(10.5).font_weight(600).text_color(p.soft).child("Text");
}

/** A command row's number box: its number, or ✓ once copied.
 * @param {Palette} p @param {number} i @param {boolean} isDone @param {boolean} isNext
 * @param {number} size @param {number} radius @param {number} text */
function numberBox(p, i, isDone, isNext, size, radius, text) {
  return div().flex_none().size(size).rounded(radius).flex().items_center().justify_center()
    .bg(isDone ? p.goodFill : isNext ? p.accent : "#ffffff14")
    .text_size(text).font_weight(700).text_color(isDone ? p.goodMark : "#ffffff")
    .child(isDone ? "✓" : String(i + 1));
}

/**
 * The toast's slot under the header: the architect line, A or B, as one
 * 40 px strip; else the start of the handoff's own note; else nothing.
 * @param {Handoff} h
 * @param {Palette} p
 * @param {Fonts} f
 * @param {boolean} copied
 * @param {Click} onCopyMessage
 */
function architectStrip(h, p, f, copied, onCopyMessage) {
  const a = toastNote(h);
  const base = h_flex().h(TOAST.line).flex_none().items_center().gap(10).rounded(12).border(1).px(12);
  if (a?.kind === "sent") {
    return base.bg(p.goodWash).border_color(p.goodEdge)
      .child(div().flex_none().size(20).rounded(10).bg(p.goodSolid).flex().items_center().justify_center()
        .text_size(11).font_weight(700).text_color("#ffffff").child("✓"))
      .child(h_flex().flex_1().min_w(0).items_center().gap(4).text_size(12.5).text_color(p.goodInk)
        .child(div().flex_none().font_weight(600).child("A"))
        .child(div().flex_none().child("· Messaged the architect:"))
        .child(div().flex_1().min_w(0).truncate().font_family(f.mono).text_size(12).text_color("#ffffff").child(a.line)));
  }
  if (a?.kind === "message") {
    return base.bg(p.warmWash).border_color(p.warmEdge)
      .child(h_flex().flex_1().min_w(0).items_center().gap(4).text_size(12.5).text_color(p.warmInk)
        .child(div().flex_none().font_weight(600).text_color(p.warm).child("B"))
        .child(div().flex_1().min_w(0).truncate().child("· Message for the architect: paste it to t1")))
      .child(button(`msg-${h.terminal}`, div().flex_none().px(10).py(3).rounded(8).border(1).border_color(p.warmEdge)
        .bg(copied ? p.warmWashOn : p.warmWash).text_size(12).font_weight(600).text_color(p.warmInk)
        .hover((s) => s.bg(p.warmWashOn)).child(copied ? "Copied ✓" : "Copy"), onCopyMessage));
  }
  if (a?.kind === "note") {
    // The handoff's own words, the same the overlay leads with: two lines at most.
    return div().id(`note-${h.terminal}`).flex_none().h(2 * TOAST.notePad + a.lines * TOAST.noteLine).overflow_hidden()
      .rounded(12).border(1).border_color(p.wellEdge).bg(p.well).px(12).py(TOAST.notePad)
      .text_size(12.5).line_height(TOAST.noteLine / 12.5).text_color(p.soft).child(a.text);
  }
  return null;
}

/**
 * The toast window: the newest handoff in front, up to three older ones as
 * slim cards behind it.
 * @param {Handoff[]} list newest first
 * @param {{ title: string, line: string } | null} update the update card's words, while one waits
 * @param {(h: Handoff) => Progress} progressOf
 * @param {Palette} p
 * @param {Fonts} f
 * @param {ToastActions} on
 */
export function toastStack(list, update, progressOf, p, f, on) {
  const front = list[0];
  const behind = list.slice(1, 1 + TOAST.compacts).reverse();
  return v_flex().id("kessel-toasts").w(TOAST.width).justify_end().gap(TOAST.compactGap)
    .font_family(f.ui).text_color(p.ink)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .when(Boolean(update), (el) => el.child(updateCard(update, p, on)))
    .children(behind.map((h) => compactToast(h, p, on)))
    .when(Boolean(front), (el) => el.child(frontToast(front, progressOf(front), p, f, on)))
    .when(Boolean(on.undo), (el) => el.child(undoCard(on.undo, p, on)));
}

/** "Dismissed · Undo", in the dismissed toast's place for a few seconds.
 * @param {{ app: string }} u @param {Palette} p @param {ToastActions} on */
function undoCard(u, p, on) {
  return h_flex().id("undo-card").h(TOAST.undo).flex_none().items_center().gap(10)
    .rounded(14).border(1).border_color(p.edgeQuiet).bg(p.compact).px(14)
    .child(div().flex_none().text_size(13).font_weight(600).child("Dismissed"))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(p.muted).child(`${u.app} · it stays in earlier handoffs`))
    .child(button("undo", div().flex_none().px(12).py(4).rounded(8).bg(p.button).text_size(12.5).font_weight(600)
      .text_color("#ffffff").hover((s) => s.bg(p.buttonHover)).child("Undo"), () => on.undoDismiss()));
}

/** The update card: a slim card on top of the stack, click to see the update, × to put it away until a newer one.
 * @param {{ title: string, line: string }} w @param {Palette} p @param {ToastActions} on */
function updateCard(w, p, on) {
  return button("update-card", h_flex().h(TOAST.compact).flex_none().items_center().gap(10)
    .rounded(14).border(1).border_color(p.edge).bg(p.compact).px(14)
    .hover((s) => s.border_color(p.accent))
    .child(div().flex_none().size(22).rounded(7).bg(p.chip).flex().items_center().justify_center()
      .text_size(12).font_weight(700).text_color("#ffffff").child("↑"))
    .child(div().flex_none().text_size(13).font_weight(600).child(w.title))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(p.muted).child(w.line))
    .child(button("update-card-x", div().flex_none().size(24).rounded(7).flex().items_center().justify_center()
      .text_size(13).text_color(p.muted).hover((s) => s.bg(p.hover).text_color(p.soft)).child("×"), () => on.dismissUpdate())),
  () => on.openUpdate());
}


/** The dialog's motion at rest: what a dialog drawn without a moment shows. */
const STILL = /** @type {Moment} */ ({ entering: false, shake: 0, flash: false, travel: "dock", port: destination(null) });

/** @typedef {ReturnType<typeof import("./motion.js").momentOf>} Moment */

/** The glass under the header, top to bottom, 10 px a band, easing from its solid edge into the body's glass. */
const BODY_RAMP = [0.97, 0.92, 0.88, 0.86].map((a) => Math.max(a, BODY_GLASS));
/** The nebula behind the whole dialog, drawn this big and centered, so its drift never shows an edge. */
const NEBULA_PX = 960;

/**
 * The update dialog: one size in every state. A nebula drifts slowly behind
 * all of it, under glass; the maw's header over it; the body, which
 * crossfades in as the state changes; the buttons, which change in place.
 * @param {import("./update.js").DialogWords} w
 * @param {Palette} p
 * @param {Fonts} f
 * @param {(id: string, cx: Cx) => void} onButton
 * @param {number} [room] the height the window gives it, in mod px: the header gives way when it's short
 * @param {Moment} [m] the motion at this moment (motion.js momentOf)
 */
export function updateDialog(w, p, f, onButton, room = UPDATE.height, m = STILL) {
  const U = UPDATE;
  const buttons = w.buttons.map((b, i) => {
    const main = isMainButton(w.buttons, i);
    return button(`update-${b.id}`, div().flex_none().h(U.buttons).px(18).rounded(12).flex().items_center()
      .text_size(13.5).font_weight(main ? 600 : 500)
      .when(main, (el) => el.bg(p.button).text_color("#ffffff").hover((st) => st.bg(p.buttonHover)))
      .when(!main, (el) => el.border(1).border_color("#ffffff1a").text_color(p.soft).hover((st) => st.bg(p.hover)))
      .child(b.label), (_e, cx) => onButton(b.id, cx));
  });
  // A new body (a new state) is a new element: its first frame sits a few px low and clear, then eases in.
  const body = grow(grow(v_flex().id(`update-body-${bodyKey(w.kind)}`).relative().top(m.entering ? 8 : 0).opacity(m.entering ? 0 : 1), "opacity", EASES.body), "top", EASES.body)
    .flex_1().min_h(0).w_full().px(U.pad).pt(18).pb(4).gap(16).overflow_y_scrollbar()
    .when(w.lines.length > 0, (el) => el.child(v_flex().flex_none().w_full().gap(6)
      .children(w.lines.map((l) => div().w_full().text_size(13.5).text_color(p.soft).child(l)))))
    .when(w.steps.length > 0, (el) => el.child(v_flex().flex_none().w_full()
      .children(w.steps.map((st, i) => stepRow(st, i, i === w.steps.length - 1, p, m)))))
    .when(w.output !== "", (el) => el.child(v_flex().flex_none().w_full().gap(8)
      .child(heading("WHAT GIT SAID", p))
      // It slides open as the failure shows.
      .child(grow(div().id("update-output").w_full().h(m.entering ? 0 : outputHeight(w.output)).overflow_y_scrollbar()
        .rounded(10).bg(p.well).border(1).border_color(p.wellEdge)
        .p(10).font_family(f.mono).text_size(11.5).text_color(p.soft).child(w.output), "height", EASES.output))))
    .when(w.changes.length > 0, (el) => el.child(v_flex().flex_none().w_full()
      .child(div().mb(4).child(heading("WHAT'S IN THE SHIPMENT", p)))
      .children(w.changes.map((c, i) => h_flex().h(30).flex_none().items_center().gap(10)
        .when(i < w.changes.length - 1 || w.more > 0, (r) => r.border_b(1).border_color(p.rowEdge))
        .child(div().flex_none().text_color(p.accentInk).text_size(12).child("•"))
        .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(p.ink).child(c.text))
        .when(Boolean(c.pr), (r) => r.child(div().flex_none().text_size(12).text_color(p.muted).child(c.pr)))))
      .when(w.more > 0, (r) => r.child(div().h(30).flex().items_center().text_size(12.5).text_color(p.muted).child(`and ${w.more} more`)))));
  const left = -Math.round((NEBULA_PX - U.width) / 2);
  const nebula = div().id("update-nebula").absolute().top(-120).left(left).w(NEBULA_PX).h(NEBULA_PX)
    .when(MOTION.on, (el) => el.loop("left", { from: left - DRIFT.px / 2, to: left + DRIFT.px / 2, period: DRIFT.period, easing: "ease-in-out" }))
    .child(image(`mods/kessel/scenes/${BODY_SCENE}.svg`).w(NEBULA_PX).h(NEBULA_PX));
  return v_flex().id("kessel-update").relative().size_full().rounded(22).border(1).border_color(p.edge).bg(p.cardSolid).overflow_hidden()
    .font_family(f.ui).text_color(p.ink)
    .child(nebula)
    .child(div().absolute().inset_0().bg(alpha(p.cardSolid, BODY_GLASS)))
    // Under the header: a short ramp from its solid edge to the body's glass, so they meet without a line.
    .child(grow(v_flex().id("update-body-ramp").absolute().left(0).right(0).top(heroHeight(w.kind, room)).h(BODY_RAMP.length * 10)
      .children(BODY_RAMP.map((a) => div().flex_none().w_full().h(10).bg(alpha(p.cardSolid, a)))), "top", EASES.hero))
    .child(updateHero(w, p, f, room, m))
    .child(body)
    .child(h_flex().flex_none().w_full().px(U.pad).pt(14).pb(U.pad).gap(10).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(p.muted).child(w.foot))
      .children(buttons));
}

/** A small heading in the dialog's body. @param {string} text @param {Palette} p */
function heading(text, p) {
  return div().text_size(11).font_weight(600).text_color(p.muted).child(text);
}

/** The scene the update dialog's header shows until a run leaves it, and the one behind its body. */
export const UPDATE_SCENE = DEPARTURE;
export const BODY_SCENE = "nebula";

/** The update dialog header's scene, drawn this big so the maw (its ring and black hole, at about 65%, 42% of it) fills the header. */
const HERO_SCENE_PX = 680;
const MAW = { x: 0.65, y: 0.42 };
/** The ramp from the glass under the header's text up to the clear scene, in px. */
const VEIL_RAMP = 36;

/**
 * The update dialog's header: the maw, one of kessel's scenes, under a thin
 * veil, with the title and the versions over its lower edge, `from → to`.
 * Its height follows the state (update.js heroHeight), easing between them,
 * and the scene moves with it so the maw stays above the text. The veil
 * under the text is a card's full glass or more, laid from the bottom edge
 * so it follows the header as it grows; the text reads as well as on a card.
 *
 * The jump travels (motion.js TRAVEL): the maw grows and slides out past
 * you from the vanishing point as four layers of streaks, far to near, set
 * off from it one after another and quicken; on the arrival they rush on
 * out and fade as the port, another of kessel's scenes picked by the
 * target commit, eases in from the vanishing point. A brief flash as it
 * lands, and the thin veil lifts. With reduced motion the maw only fades
 * to the port.
 * @param {DialogWords} w @param {Palette} p @param {Fonts} f @param {number} room @param {Moment} m
 */
function updateHero(w, p, f, room, m) {
  const U = UPDATE;
  const h = heroHeight(w.kind, room);
  // The maw sits at a third of the clear room above the text's veil, and right of center, clear of the versions.
  const mawY = Math.max(56, Math.round((h - U.heroText - VEIL_RAMP) / 2) + 8);
  const mawX = Math.round(U.width * 0.78);
  const vp = { x: Math.round(U.width * VANISH_X), y: mawY };
  const maw = mawLook(m.travel, MOTION.on);
  const mawBox = scaleAbout({ left: mawX - Math.round(HERO_SCENE_PX * MAW.x), top: mawY - Math.round(HERO_SCENE_PX * MAW.y), size: HERO_SCENE_PX }, vp, maw.scale);
  const port = portLook(m.travel, MOTION.on);
  const portBox = scaleAbout({ left: Math.round((U.width - HERO_SCENE_PX) / 2), top: Math.round((h - HERO_SCENE_PX) / 2), size: HERO_SCENE_PX }, vp, port.scale);
  const lift = div().id("update-hero-veil").absolute().inset_0().bg(alpha(p.cardSolid, VEIL_TOP)).opacity(w.kind === "done" ? 0.15 : 1);
  const flash = div().id("update-hero-flash").absolute().inset_0().bg("#ffffff").opacity(m.flash ? 0.22 : 0);
  return grow(div().id("update-hero").relative().flex_none().w_full().h(h).overflow_hidden(), "height", EASES.hero)
    .child(sceneLayer("update-hero-scene", UPDATE_SCENE, mawBox, maw))
    .child(sceneLayer("update-hero-port", m.port, portBox, port))
    .when(MOTION.on, (el) => el.children(STREAKS.map((_, i) => streakLayer(i, vp, m.travel))))
    .child(grow(flash, "opacity", EASES.snap))
    .child(grow(lift, "opacity", EASES.land))
    .children(heroVeil(U.heroText, VEIL_RAMP).map((b) => div().absolute().left(0).right(0).bottom(b.bottom).h(b.h).bg(alpha(p.cardSolid, b.alpha))))
    .child(heroText(w, p, f));
}

/** The properties a header layer eases as it moves. */
const MOVES = /** @type {const} */ (["width", "height", "left", "top", "opacity"]);

/**
 * `el` easing each of MOVES by `ease`, its opacity by `fade` when given;
 * none when null. Reduced motion's crossfade comes through here too, so it
 * isn't tied to MOTION.on.
 * @template {import("gpui-kit").Element} E
 * @param {E} el @param {import("./motion.js").Ease | null} ease @param {import("./motion.js").Ease | null} [fade]
 * @returns {E}
 */
function moving(el, ease, fade = ease) {
  let out = /** @type {any} */ (el);
  for (const prop of MOVES) {
    const e = prop === "opacity" ? fade : ease;
    if (e) out = out.transition(prop, e);
  }
  return out;
}

/**
 * One of the header's scenes, the maw or the port, at its box and opacity
 * on the trip (motion.js mawLook, portLook).
 * @param {string} id @param {string} scene @param {{ left: number, top: number, size: number }} box @param {import("./motion.js").SceneLook} look
 */
function sceneLayer(id, scene, box, look) {
  return moving(div().id(id).absolute().left(box.left).top(box.top).w(box.size).h(box.size).opacity(look.opacity)
    .child(image(`mods/kessel/scenes/${scene}.svg`).size_full()), look.ease);
}

/**
 * Streak layer `i`, centered on the vanishing point, at its size and
 * brightness on the trip (motion.js streakLook).
 * @param {number} i @param {{ x: number, y: number }} vp @param {import("./motion.js").Travel} travel
 */
function streakLayer(i, vp, travel) {
  const look = streakLook(i, travel, true);
  return moving(div().id(`update-${STREAKS[i].art}`).absolute().left(vp.x - Math.round(look.size / 2)).top(vp.y - Math.round(look.size / 2))
    .w(look.size).h(look.size).opacity(look.opacity)
    .child(image(`mods/kessel/art/${STREAKS[i].art}.svg`).size_full()), look.ease, look.fade);
}

/** `el` easing `prop` by `ease`, unless motion is off. @template {import("gpui-kit").Element} E @param {E} el @param {"opacity" | "height" | "width" | "top" | "left"} prop @param {{ duration: number, easing: "linear" | "ease-in" | "ease-out" | "ease-in-out", delay?: number }} ease @returns {E} */
function grow(el, prop, ease) {
  return MOTION.on ? el.transition(prop, ease) : el;
}

/** The header's words: the title, then the versions and what's waiting, or the title alone. @param {DialogWords} w @param {Palette} p @param {Fonts} f */
function heroText(w, p, f) {
  const U = UPDATE;
  const text = v_flex().absolute().left(U.pad).right(U.pad).bottom(12).max_h(U.heroText - 12).gap(2);
  // kessel's mark beside the title, small and still: the one place the dialog shows it, in the text's band
  // under the veil, so it never meets the maw or the streaks, and nothing about it moves.
  const titled = (/** @type {number} */ size, /** @type {import("gpui-kit").Element} */ words) => h_flex().items_center().gap(Math.round(size / 3))
    .child(image(ownMark(p.cardSolid)).flex_none().size(size).opacity(0.9))
    .child(words);
  if (!w.to) return text.child(titled(26, div().text_size(22).font_weight(600).child(w.title)));
  return text
    .child(titled(18, div().text_size(13).font_weight(500).text_color(p.soft).child(w.title)))
    .child(h_flex().w_full().items_center().gap(12).font_family(f.mono)
      .when(Boolean(w.from), (r) => r
        .child(div().flex_none().text_size(24).text_color(p.muted).child(w.from))
        .child(div().flex_none().text_size(20).text_color(p.muted).child("→")))
      .child(div().flex_none().text_size(24).font_weight(700).text_color(p.ink).child(w.to)))
    .when(Boolean(w.lead), (el) => el.child(div().text_size(12.5).text_color(p.muted).child(w.lead)));
}

/** The last step's ✓ as the run lands: a beat after the step before it, with the veil's lift. */
const LAST_DELAY = 120;

/**
 * One install step: its circle, joined to the next by a line that fills as
 * the step is done, and its words. The circle's glyph carries the state
 * (✓, kessel's spinning ring, ↻, !, or empty for one still to come), so
 * color never stands alone. Ids keep each piece the same element from one
 * render to the next, so each change eases rather than jumps:
 * - the ✓ pops in, its circle growing from 80% to full size;
 * - the line to the next step fills top to bottom;
 * - the next step's label brightens from muted (an ink copy fades in over it);
 * - a failure's ! shakes once.
 * @param {StepView} st @param {number} i @param {boolean} last @param {Palette} p @param {Moment} m
 */
function stepRow(st, i, last, p, m) {
  const U = UPDATE;
  const line = U.step - U.dot;
  const done = st.mark === "done";
  const ring = st.mark === "restart" ? p.accent : st.mark === "stop" ? p.warm : p.wellEdge;
  const pop = last ? { ...EASES.pop, delay: LAST_DELAY } : EASES.pop;
  const disc = U.dot * (done ? 1 : 0.8);
  /** @param {any} el */
  const popped = (el) => ["width", "height", "left", "top", "opacity"].reduce((e, prop) => grow(e, /** @type {any} */ (prop), pop), el);
  const dot = div().id(`update-step-dot-${i}`).relative().flex_none().size(U.dot).rounded_full()
    .when(st.mark === "stop", (el) => grow(el.left(m.shake), "left", SHAKE_EASE))
    .border(done || st.mark === "now" ? 0 : 1.5).border_color(ring)
    .flex().items_center().justify_center().text_size(13).font_weight(700)
    .child(popped(div().id(`update-step-disc-${i}`).absolute().left((U.dot - disc) / 2).top((U.dot - disc) / 2).size(disc).rounded_full()
      .bg(p.goodFill).flex().items_center().justify_center().text_color(p.goodMark).opacity(done ? 1 : 0).child("✓")))
    .when(st.mark === "now", (el) => el
      .child(div().absolute().inset_0().rounded_full().border(1.5).border_color(p.track))
      .child(svg("mods/kessel/art/ring.svg").absolute().inset_0().size(U.dot).text_color(p.accentInk)
        .map((r) => (MOTION.on ? r.spin(SPIN_MS) : r))))
    .when(st.mark === "restart", (el) => el.child(div().text_color(p.accentInk).child("↻")))
    .when(st.mark === "stop", (el) => el.child(div().text_color(p.warm).child("!")));
  const todo = st.mark === "todo";
  const weight = 600;
  return h_flex().id(`update-step-${i}`).relative().flex_none().w_full().min_h(last ? U.dot : U.step).items_start().gap(14)
    .when(!last, (el) => el
      .child(div().absolute().left((U.dot - 2) / 2).top(U.dot).w(2).h(line).bg(p.track))
      .child(grow(div().id(`update-step-line-${i}`).absolute().left((U.dot - 2) / 2).top(U.dot).w(2)
        .h(done ? line : 0).bg(p.goodSolid), "height", EASES.line)))
    .child(dot)
    .child(v_flex().flex_1().min_w(0).pt(3)
      .child(div().relative().text_size(14.5).font_weight(weight)
        .child(div().text_color(st.mark === "stop" ? p.warm : p.muted).child(st.label))
        .when(st.mark !== "stop", (el) => el.child(grow(div().id(`update-step-label-${i}`).absolute().top(0).left(0)
          .text_color(p.ink).opacity(todo ? 0 : 1).child(st.label), "opacity", EASES.label))))
      .when(Boolean(st.note), (el) => el.child(div().text_size(12.5).text_color(p.muted).child(st.note))));
}

/** An older handoff, behind the front one: one line, click to open, × to dismiss.
 * @param {Handoff} h @param {Palette} p @param {ToastActions} on */
function compactToast(h, p, on) {
  const words = compactWords(h);
  return button(`compact-${h.terminal}`, h_flex().h(TOAST.compact).flex_none().items_center().gap(10)
    .rounded(14).border(1).border_color(p.edgeQuiet).bg(on.scenes ? p.cardSolid : p.compact).px(14)
    .hover((s) => s.border_color(p.edge))
    .when(on.scenes, (el) => el.relative().overflow_hidden().children(backdrop(h, p)))
    .child(tile(h, on.logos, 22, 7, 11))
    .child(div().flex_none().text_size(13).font_weight(600).child(h.app))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(p.muted).child(words))
    .child(button(`compact-x-${h.terminal}`, div().flex_none().size(24).rounded(7).flex().items_center().justify_center()
      .text_size(13).text_color(p.muted).hover((s) => s.bg(p.hover).text_color(p.soft)).child("×"), () => on.dismiss(h))),
  () => on.open(h));
}

/** The newest handoff: header, the architect line, the first five commands with their waits, Copy all and Open.
 * @param {Handoff} h @param {Progress} pr @param {Palette} p @param {Fonts} f @param {ToastActions} on */
function frontToast(h, pr, p, f, on) {
  const n = h.commands.length;
  const header = h_flex().h(TOAST.header).flex_none().items_center().gap(10)
    .child(tile(h, on.logos, 28, 9, 13))
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(14.5).font_weight(600).child(shownTitle(h)))
      .child(div().truncate().text_size(11.5).text_color(p.muted).child(waitNote(subline(h, false, Date.now()), h, pr))))
    .child(button(`x-${h.terminal}`, div().flex_none().size(32).rounded(9).bg(p.well).flex().items_center().justify_center()
      .text_size(15).text_color(p.muted).hover((s) => s.bg(p.hover).text_color(p.soft)).child("×"), () => on.dismiss(h)));

  // The first five commands, each wait in its place between them.
  const rows = toastItems(h).map((item) => {
    if (item.kind === "wait") return waitRow(item.wait, pr, n, p, "toast");
    const i = item.i;
    const { isDone, isNext } = rowState(pr, n, i);
    const line = firstLine(h.commands[i]);
    const flash = on.flash === `${h.terminal}:${i}`;
    return button(`row-${h.terminal}-${i}`, h_flex().h(TOAST.row).flex_none().items_center().gap(10).rounded(10).border(1)
      .border_color(isNext ? p.accent : p.rowEdge).bg(isNext ? p.accentWash : p.row).px(10)
      // Hover shows on the border: the row keeps the background its text is checked against.
      .hover((s) => s.border_color(p.accent))
      .child(numberBox(p, i, isDone, isNext, 20, 6, 10.5))
      .when(isText(h, i), (el) => el.child(textChip(p)))
      .child(div().flex_1().min_w(0).truncate().font_family(isText(h, i) ? f.ui : f.mono).text_size(12).text_color(isDone ? p.dim : p.ink).child(line.text))
      .when(line.more > 0, (el) => el.child(div().flex_none().text_size(11).text_color(isNext ? p.soft : p.dim).child(`+${line.more} lines`)))
      .when(flash, (el) => el.child(div().flex_none().text_size(11.5).font_weight(600).text_color(p.good).child("copied"))),
    (_e, cx) => on.copy(h, i, cx));
  });

  const buttons = h_flex().h(TOAST.buttons).flex_none().items_center().gap(10)
    .when(n > 0, (el) => el.child(button(`all-${h.terminal}`, div().flex_1().h_full().rounded(11).bg(p.button)
      .flex().items_center().justify_center().text_size(13).font_weight(600).text_color("#ffffff")
      .hover((s) => s.bg(p.buttonHover)).child(copyAllPlan(h, pr).label), (_e, cx) => on.copyAll(h, cx))))
    .child(button(`open-${h.terminal}`, div().when(n === 0, (el) => el.flex_1()).h_full().px(14).rounded(11).border(1)
      .border_color("#ffffff1a").flex().items_center().justify_center().text_size(12.5).text_color(p.soft)
      .hover((s) => s.bg(p.hover)).child("Open ⤢"), () => on.open(h)));

  return button(`front-${h.terminal}`, div().flex_none().rounded(18).border(1).border_color(p.edge)
    .bg(on.scenes ? p.cardSolid : p.card).p(TOAST.pad)
    .when(on.scenes, (el) => el.relative().overflow_hidden().children(backdrop(h, p)))
    .child(v_flex().gap(TOAST.gap)
      .child(header)
      .when(toastSlot(h) !== null, (el) => el.child(architectStrip(h, p, f, on.flash === `${h.terminal}:msg`, (_e, cx) => on.copyMessage(h, cx))))
      .when(rows.length > 0, (el) => el.child(v_flex().gap(TOAST.rowGap).children(rows)
        .when(n > TOAST.rows, (c) => c.child(div().h(TOAST.more).text_size(11.5).text_color(p.dim)
          .child(`+ ${n - TOAST.rows} more · open to see them all`)))))
      .child(buttons)),
  () => on.open(h));
}

/**
 * Motion, set once by main.js: off when the system asks for reduced motion.
 * @type {{ on: boolean }}
 */
export const MOTION = { on: true };

/** The bar's ease from its old fill to its new one, run natively (gpui-kit's `transition`). */
export const BAR_EASE = /** @type {const} */ ({ duration: 250, easing: "ease-out" });

/**
 * The progress bar's fill, in px: a transition eases between two lengths it
 * can compare, which a percentage isn't. Its id keeps it the same element
 * from one render to the next, so a new width eases from the old one; with
 * reduced motion it jumps.
 * @param {number} pct 0 to 1
 * @param {number} width the bar's full width in px
 * @param {Palette} p
 */
function progressFill(pct, width, p) {
  const fill = div().id("progress-fill").h(OVERLAY.bar).rounded(3).bg(p.accent).w(Math.round(pct * width));
  return MOTION.on ? fill.transition("width", BAR_EASE) : fill;
}

/** A wait row's sizes: the overlay's, and the toast's slimmer one. */
const WAIT_SIZES = {
  overlay: { h: OVERLAY.wait, gap: 10, radius: 12, px: 14, text: 12.5, hint: 11.5 },
  toast: { h: TOAST.wait, gap: 8, radius: 10, px: 10, text: 12, hint: 11 },
};

/**
 * A wait between two commands: amber, the ⏸ and what to wait for. It lights
 * up when the next command is the one after it, and says "Waiting" once ↵
 * has stopped there; once passed, it goes quiet. The toast and the overlay
 * draw the same row, the toast's a little slimmer and without the ↵ hint.
 * @param {import("./data.js").Wait} w @param {Progress} pr @param {number} n @param {Palette} p
 * @param {"overlay" | "toast"} [where]
 */
function waitRow(w, pr, n, p, where = "overlay") {
  const z = WAIT_SIZES[where];
  const { state, word, hint: keyHint } = waitState(w, pr, n);
  // ↵ works only in the overlay, so the toast's row leaves its key hint out.
  const hint = where === "toast" ? null : keyHint;
  const here = state === "here" || state === "held";
  const held = state === "held";
  const row = h_flex().h(z.h).flex_none().items_center().gap(z.gap).rounded(z.radius).border(1).px(z.px).text_size(z.text);
  if (state === "past") {
    return row.bg(p.well).border_color(p.wellEdge).text_color(p.muted)
      .child(div().flex_none().child("⏸")).child(div().flex_1().min_w(0).truncate().child(plain(w.text)));
  }
  return row.bg(held ? p.warmWashOn : p.warmWash).border_color(here ? p.warm : p.warmEdge).text_color(p.warmInk)
    .child(div().flex_none().font_weight(700).child("⏸"))
    .child(div().flex_none().font_weight(600).child(word))
    .child(div().flex_1().min_w(0).truncate().child(plain(w.text)))
    .when(Boolean(hint), (el) => el.child(div().flex_none().text_size(z.hint).font_weight(600).child(hint)));
}

/**
 * @typedef {{ index: number, count: number, earlier: (cx: Cx) => void, later: (cx: Cx) => void, back: (() => void) | null }} Pager
 *   paging through history: `index` 0 is the newest
 */

/** The history pager: ‹ Earlier · 3 of 27 · Later ›, and a way back to what's waiting.
 * @param {Pager} pg @param {Palette} p */
function pagerRow(pg, p) {
  /** @param {string} id @param {string} words @param {boolean} on @param {(cx: Cx) => void} go */
  const step = (id, words, on, go) => on
    ? button(id, div().flex_none().px(10).py(4).rounded(8).border(1).border_color(p.edgeQuiet).bg(p.well)
      .text_size(12).font_weight(600).text_color(p.soft).hover((st) => st.bg(p.hover)).child(words), (_e, cx) => go(cx))
    : div().flex_none().px(10).py(4).rounded(8).border(1).border_color(p.edgeQuiet).text_size(12).text_color(p.dim).child(words);
  const can = pagerState(pg);
  return h_flex().h(OVERLAY.others).flex_none().items_center().gap(8)
    .child(div().flex_none().text_size(11.5).font_weight(600).text_color(p.muted).child("EARLIER HANDOFFS"))
    .child(step("page-earlier", "‹ Earlier", can.earlier, pg.earlier))
    .child(div().flex_none().text_size(12).text_color(p.soft).child(can.text))
    .child(step("page-later", "Later ›", can.later, pg.later))
    .child(div().flex_1())
    .when(Boolean(pg.back), (el) => el.child(button("page-back", div().flex_none().px(10).py(4).rounded(8)
      .text_size(12).text_color(p.dim).hover((st) => st.bg(p.hover).text_color(p.soft)).child("Back to waiting"), () => pg.back())));
}

/**
 * The overlay while the screen is shared (scruffyherdr's share mode): no
 * command shows until sharing ends.
 * @param {Palette} p @param {Fonts} f @param {() => void} onClose
 */
export function sharingCard(p, f, onClose) {
  return v_flex().w_full().h_full().rounded(22).border(1).border_color(p.edge).bg(p.cardSolid)
    .font_family(f.ui).text_color(p.ink).justify_center().items_center().gap(8).p(28)
    .child(div().text_size(15).font_weight(600).child("Hidden while you share your screen"))
    .child(div().text_size(12.5).text_color(p.muted).child("The commands come back when sharing ends."))
    .child(button("sharing-close", div().mt(6).px(14).py(7).rounded(10).border(1).border_color(p.edge)
      .text_size(12.5).font_weight(600).text_color(p.soft).hover((st) => st.bg(p.hover)).child("Close"), () => onClose()));
}

/** A small uppercase section label.
 * @param {Palette} p @param {string | null} lead @param {import("gpui-kit").Color | null} leadColor
 * @param {string} words @param {string | null} right */
function label(p, lead, leadColor, words, right) {
  return h_flex().h(OVERLAY.label).flex_none().items_center().gap(8)
    .text_size(11).font_weight(600).text_color(p.muted)
    .when(Boolean(lead), (el) => el.child(div().text_color(leadColor).child(lead)))
    .child(div().child(words.toUpperCase()))
    .when(Boolean(right), (el) => el.child(div().ml_auto().font_weight(500).text_color(p.dim).child(right)));
}

/** A key cap: "↵ copy next".
 * @param {Palette} p @param {string} text */
function kbd(p, text) {
  return div().flex_none().px(6).py(2).rounded(6).border(1).border_color(p.kbd).text_size(11).text_color(p.muted).child(text);
}

/**
 * The overlay: one handoff, whole.
 * @param {Handoff | null} h
 * @param {Handoff[]} others the other handoffs waiting, to switch to
 * @param {Progress | null} pr
 * @param {Palette} p
 * @param {Fonts} f
 * @param {{ flash: string | null, height: number | null, barWidth: number, copy: (i: number, cx: Cx) => void, copyAll: (cx: Cx) => void,
 *   copyMessage: (cx: Cx) => void, pick: (h: Handoff, cx: Cx) => void, dismiss: () => void,
 *   scenes: boolean, live: boolean, earlierCount: number, openHistory: () => void, pager: Pager | null,
 *   results?: ({ kind: "clean" } | { kind: "failed", exit: number } | { kind: "running" } | null)[] | null,
 *   noteOpen?: boolean, toggleNote?: (cx: Cx) => void, logos?: unknown }} on
 */
export function overlayCard(h, others, pr, p, f, on) {
  const O = OVERLAY;
  const card = v_flex().w_full().h_full().rounded(22).border(1).border_color(p.edge).bg(p.cardSolid)
    .font_family(f.ui).text_color(p.ink).pt(O.padTop).pb(O.padBottom).px(O.padX).gap(O.gap);
  if (!h) {
    return card.justify_center().items_center()
      .child(div().text_size(15).font_weight(600).child("No handoffs waiting"))
      .child(div().text_size(12.5).text_color(p.muted).child("An agent's handoff shows here when its last message starts with the HANDOFF banner."))
      .when(on.earlierCount > 0, (el) => el.child(button("earlier", div().mt(6).px(14).py(7).rounded(10).border(1)
        .border_color(p.edge).text_size(12.5).font_weight(600).text_color(p.soft).hover((st) => st.bg(p.hover))
        .child(`Earlier handoffs · ${on.earlierCount}`), () => on.openHistory())));
  }
  if (on.scenes) card.relative().overflow_hidden().children(backdrop(h, p));
  const n = h.commands.length;
  const done = doneCount(pr, n);
  const extra = headerButtons({ paging: Boolean(on.pager), earlierCount: on.earlierCount, live: on.live });

  const header = h_flex().h(O.header).flex_none().items_center().gap(12)
    .child(tile(h, on.logos, 34, 10, 15))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(div().truncate().text_size(17).font_weight(600).child(shownTitle(h)))
      .child(div().truncate().text_size(12).text_color(p.muted).child(subline(h, true, Date.now()))))
    .when(Boolean(h.model), (el) => el.child(div().flex_none().px(9).py(3).rounded(999).bg(p.chip)
      .text_size(11).font_weight(600).text_color(p.chipInk).child(h.model)))
    .when(extra.earlier, (el) => el.child(button("earlier", div().flex_none().px(10).py(4).rounded(8)
      .text_size(12).text_color(p.dim).hover((s) => s.bg(p.hover).text_color(p.soft)).child("Earlier"), () => on.openHistory())))
    .when(extra.dismiss, (el) => el.child(button("dismiss", div().flex_none().px(10).py(4).rounded(8).text_size(12).text_color(p.dim)
      .hover((s) => s.bg(p.hover).text_color(p.soft)).child("Dismiss"), () => on.dismiss())));

  const head = v_flex().flex_none().gap(10).child(header);
  const note = noteView(h, Boolean(on.noteOpen));
  if (note) {
    // The prose before the commands as written: list items, bold, paragraphs. Closed, a long
    // note shows its first lines and offers Show all; open, it scrolls past its cap.
    const box = div().id("note").text_size(13.5).line_height(O.summaryLine / 13.5).text_color(p.soft)
      .max_h(note.maxLines * O.summaryLine);
    const text = TextView.markdown(`note-${handoffId(h)}`, note.markdown).raw_html(false).selectable(true);
    // It scrolls even when measured to fit: Markdown can take a line more than the estimate.
    head.child(box.overflow_y_scrollbar().child(text));
    if (note.toggle) {
      head.child(button("note-toggle", h_flex().flex_none().h(O.noteToggle).items_center()
        .text_size(12).font_weight(600).text_color(p.accentInk).hover((st) => st.text_color(p.ink))
        .child(`${note.toggle} ${note.toggle === "Show all" ? "↓" : "↑"}`), (_e, cx) => on.toggleNote?.(cx)));
    }
  }

  const body = v_flex().flex_1().min_h(0).gap(O.gap);

  if (on.pager) card.child(pagerRow(on.pager, p));
  else if (others.length) {
    card.child(h_flex().h(O.others).flex_none().items_center().gap(8)
      .child(div().text_size(11.5).text_color(p.dim).child("Also waiting:"))
      .children(others.map((o) => button(`other-${o.terminal}`, h_flex().flex_none().items_center().gap(6).px(8).py(4).rounded(8)
        .border(1).border_color(p.edgeQuiet).bg(p.well).hover((st) => st.bg(p.hover))
        .child(tile(o, on.logos, 16, 5, 9)).child(div().text_size(12).text_color(p.soft).child(o.app)), (_e, cx) => on.pick(o, cx)))));
  }
  card.child(head);

  const a = h.architect;
  if (a?.kind === "sent") {
    body.child(h_flex().h(O.sent).flex_none().items_center().gap(10).rounded(12).border(1).border_color(p.goodEdge).bg(p.goodWash).px(14)
      .child(div().flex_none().size(20).rounded(10).bg(p.goodSolid).flex().items_center().justify_center()
        .text_size(11).font_weight(700).text_color("#ffffff").child("✓"))
      .child(h_flex().flex_1().min_w(0).items_center().gap(6).text_size(13).text_color(p.goodInk)
        .child(div().flex_none().font_weight(600).child("Messaged the architect"))
        .child(div().flex_1().min_w(0).truncate().font_family(f.mono).text_size(12.5).text_color("#ffffff").child(a.line))));
  } else if (a?.kind === "message") {
    const copied = on.flash === "msg";
    body.child(v_flex().flex_none().gap(O.labelGap)
      .child(label(p, "B", p.warm, "For the architect · paste it to t1", null))
      .child(h_flex().h(messageHeight(a.text)).items_start().gap(12).rounded(14).border(1).border_color(p.wellEdge).bg(p.well).p(14).pl(16)
        .child(div().id("message").flex_1().min_w(0).h_full().overflow_y_scrollbar()
          .child(div().whitespace_normal().text_size(13.5).line_height(1.55).text_color(p.soft).child(a.text)))
        .child(button("copy-message", div().flex_none().h(36).px(14).rounded(10).border(1).border_color(p.warmEdge)
          .bg(copied ? p.warmWashOn : p.warmWash).flex().items_center().text_size(12.5).font_weight(600).text_color(p.warmInk)
          .hover((st) => st.bg(p.warmWashOn)).child(copied ? "Copied ✓" : "Copy"), (_e, cx) => on.copyMessage(cx)))));
  }

  if (n) {
    const pct = n ? done / n : 0;
    const waits = waitsOf(h);
    const rows = h.commands.map((cmd, i) => {
      // A Run card's last run, when the rail opened them: ran clean, failed, or running.
      const { isDone, isNext, tag, tone } = rowState(pr, n, i, { flashed: on.flash === `cmd:${i}`, result: on.results?.[i] ?? null });
      const line = firstLine(cmd);
      const tagColor = { good: p.good, warm: p.warm, soft: p.soft, accent: p.accentInk }[tone];
      return button(`cmd-${i}`, h_flex().h(O.row).flex_none().items_center().gap(12).rounded(12).border(1)
        .border_color(isNext ? p.accent : p.rowEdge).bg(isNext ? p.accentWash : p.row).px(12)
        .hover((st) => st.border_color(p.accent))
        .tooltip(cmd)
        .child(numberBox(p, i, isDone, isNext, 22, 7, 11))
        .when(isText(h, i), (el) => el.child(textChip(p)))
        .child(div().flex_1().min_w(0).truncate().font_family(isText(h, i) ? f.ui : f.mono).text_size(12.5).text_color(isDone ? p.dim : p.ink).child(line.text))
        .when(line.more > 0, (el) => el.child(div().flex_none().text_size(11).text_color(isNext ? p.soft : p.dim).child(`+${line.more} lines`)))
        .child(div().flex_none().min_w(44).text_size(11.5).font_weight(600).text_color(tagColor).child(tag)),
      (_e, cx) => on.copy(i, cx));
    });
    body.child(v_flex().id("run").flex_none().gap(O.labelGap)
      .child(label(p, null, null, `${itemsLabel(h).title} · ${done} of ${n}`, itemsLabel(h).hint))
      .child(div().id("progress-track").h(O.bar).flex_none().rounded(3).bg(p.track).child(progressFill(pct, on.barWidth, p)))
      .child(v_flex().gap(O.rowGap).children(rows.flatMap((row, i) => {
        const w = waits.find((x) => x.after === i);
        return w ? [row, waitRow(w, pr, n, p)] : [row];
      })))
      .when(Boolean(h.after), (el) => el.child(div().h(O.after).truncate().text_size(12).text_color(p.dim).child(plain(h.after)))));
  }

  card.child(div().id("body").flex_1().min_h(0).overflow_y_scrollbar().child(body));

  const plan = n ? copyAllPlan(h, pr) : null;
  card.child(h_flex().h(O.footer).flex_none().items_center().gap(12)
    .when(n > 0, (el) => el
      .child(button("copy-all", div().flex_none().h_full().px(20).rounded(12).bg(p.button).flex().items_center()
        .text_size(13.5).font_weight(600).text_color("#ffffff").hover((st) => st.bg(p.buttonHover))
        .child(plan.label), (_e, cx) => on.copyAll(cx)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(p.dim).child(copyAllHint(hasBreaks(h), textCount(h), n))))
    .when(n === 0, (el) => el.child(div().flex_1()))
    .child(h_flex().flex_none().gap(6)
      // Nothing to copy, nothing for ↵ to do: no key that promises a copy.
      .when(n > 0, (el) => el.child(kbd(p, "↵ copy next")))
      .when(Boolean(on.pager), (el) => el.child(kbd(p, "← → page")))
      .when(Boolean(note?.toggle), (el) => el.child(kbd(p, note.toggle === "Show all" ? "S show all" : "S show less")))
      .child(kbd(p, "⎋ later"))));
  return card;
}
