// @ts-check
// How the toast and the overlay look: element builders only. The views in
// main.js hand in the data, the palette and what each click does.
import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  GLASS, OVERLAY, SCENE_PX, TOAST, clock, copyAllPlan, dayLabel, doneCount, firstLine, initial, messageHeight, plain, sceneFor,
  summaryLines, firstUndone, waitShort, waitingOn, waitsOf,
} from "./data.js";
import { alpha, tileFor } from "./look.js";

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
 *   scenes: boolean, undo: { app: string } | null, undoDismiss: () => void }} ToastActions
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

/** The app's letter tile.
 * @param {string} app @param {number} size @param {number} radius @param {number} text */
function tile(app, size, radius, text) {
  return div().flex_none().size(size).rounded(radius).bg(tileFor(app))
    .flex().items_center().justify_center()
    .text_size(text).font_weight(700).text_color("#ffffff").child(initial(app));
}

/** "demo-app · demo/branch · done 5:52 PM" */
/** @param {Handoff} h @param {boolean} withBranch */
function subline(h, withBranch) {
  if (h.source === "run") return `${h.app} · Run cards on the rail · opened ${clock(h.at)}`;
  const day = dayLabel(h.at, Date.now());
  return [h.app, withBranch ? h.branch : null, `done ${day ? `${day}, ` : ""}${clock(h.at)}`].filter(Boolean).join(" · ");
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
 * The architect line, A or B, as one 40 px strip (the toast's).
 * @param {Handoff} h
 * @param {Palette} p
 * @param {Fonts} f
 * @param {boolean} copied
 * @param {Click} onCopyMessage
 */
function architectStrip(h, p, f, copied, onCopyMessage) {
  const a = h.architect;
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
  return base.bg(p.well).border_color(p.wellEdge)
    .child(div().text_size(12.5).text_color(p.muted).child("No note for the architect in this handoff"));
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

/** The update dialog's size in px for `w`: its width, and a height that fits what it says.
 * @param {import("./update.js").DialogWords} w */
export function updateDialogSize(w) {
  const U = UPDATE;
  const textW = U.width - 2 * U.pad;
  const lines = w.lines.reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 7.7) / textW)), 0);
  const lineGaps = Math.max(0, w.lines.length - 1) * U.lineGap;
  const changes = w.changes.length ? U.label + U.labelGap + w.changes.length * U.change + (w.more ? U.change : 0) + U.gap : 0;
  return { width: U.width, height: U.pad + U.title + U.gap + lines * U.line + lineGaps + U.gap + changes + U.buttons + U.pad + 12 };
}

const UPDATE = { width: 520, pad: 24, title: 30, gap: 16, line: 20, lineGap: 6, label: 16, labelGap: 8, change: 24, buttons: 40 };

/**
 * The update dialog.
 * @param {import("./update.js").DialogWords} w
 * @param {Palette} p
 * @param {Fonts} f
 * @param {(id: string, cx: Cx) => void} onButton
 */
export function updateDialog(w, p, f, onButton) {
  const U = UPDATE;
  const changes = v_flex().gap(0)
    .child(div().h(U.label).mb(U.labelGap).text_size(11).font_weight(600).text_color(p.muted).child("WHAT'S IN THE SHIPMENT"))
    .children(w.changes.map((c) => h_flex().h(U.change).items_center().gap(8)
      .child(div().flex_none().text_color(p.accent).text_size(12).child("·"))
      .child(div().flex_1().min_w(0).truncate().font_family(f.mono).text_size(12).text_color(p.soft).child(c.text))
      .when(Boolean(c.pr), (el) => el.child(div().flex_none().text_size(11.5).text_color(p.dim).child(c.pr)))))
    .when(w.more > 0, (el) => el.child(div().h(U.change).text_size(12).text_color(p.dim).child(`and ${w.more} more`)));
  const buttons = w.buttons.map((b, i) => {
    const main = i === w.buttons.length - 1 && b.id !== "close";
    return button(`update-${b.id}`, div().flex_none().h(U.buttons).px(18).rounded(12).flex().items_center()
      .text_size(13.5).font_weight(main ? 600 : 500)
      .when(main, (el) => el.bg(p.button).text_color("#ffffff").hover((st) => st.bg(p.buttonHover)))
      .when(!main, (el) => el.border(1).border_color("#ffffff1a").text_color(p.soft).hover((st) => st.bg(p.hover)))
      .child(b.label), (_e, cx) => onButton(b.id, cx));
  });
  return v_flex().id("kessel-update").size_full().rounded(22).border(1).border_color(p.edge).bg(p.cardSolid)
    .font_family(f.ui).text_color(p.ink).p(U.pad).gap(U.gap)
    .child(h_flex().h(U.title).flex_none().items_center().gap(10)
      .child(div().flex_none().size(28).rounded(9).bg(p.chip).flex().items_center().justify_center()
        .text_size(14).font_weight(700).text_color("#ffffff").child("↑"))
      .child(div().flex_1().text_size(18).font_weight(600).child(w.title))
      .when(w.busy, (el) => el.child(div().flex_none().text_size(13).text_color(p.accentInk).frames(["◐", "◓", "◑", "◒"], 120))))
    .child(v_flex().flex_none().w_full().gap(U.lineGap).children(w.lines.map((l) => div().w_full().text_size(13.5).text_color(p.soft).child(l))))
    .when(w.changes.length > 0, (el) => el.child(changes))
    .child(div().flex_1())
    .child(h_flex().flex_none().justify_end().gap(10).children(buttons));
}

/** An older handoff, behind the front one: one line, click to open, × to dismiss.
 * @param {Handoff} h @param {Palette} p @param {ToastActions} on */
function compactToast(h, p, on) {
  const n = h.commands.length;
  const kind = h.architect?.kind === "sent" ? "A" : h.architect?.kind === "message" ? "B" : null;
  const words = [plain(h.title), kind, `${n} command${n === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  return button(`compact-${h.terminal}`, h_flex().h(TOAST.compact).flex_none().items_center().gap(10)
    .rounded(14).border(1).border_color(p.edgeQuiet).bg(on.scenes ? p.cardSolid : p.compact).px(14)
    .hover((s) => s.border_color(p.edge))
    .when(on.scenes, (el) => el.relative().overflow_hidden().children(backdrop(h, p)))
    .child(tile(h.app, 22, 7, 11))
    .child(div().flex_none().text_size(13).font_weight(600).child(h.app))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(p.muted).child(words))
    .child(button(`compact-x-${h.terminal}`, div().flex_none().size(24).rounded(7).flex().items_center().justify_center()
      .text_size(13).text_color(p.muted).hover((s) => s.bg(p.hover).text_color(p.soft)).child("×"), () => on.dismiss(h))),
  () => on.open(h));
}

/** The newest handoff: header, the architect line, the first five commands, Copy all and Open.
 * @param {Handoff} h @param {Progress} pr @param {Palette} p @param {Fonts} f @param {ToastActions} on */
function frontToast(h, pr, p, f, on) {
  const n = h.commands.length;
  const shownRows = h.commands.slice(0, TOAST.rows);
  const header = h_flex().h(TOAST.header).flex_none().items_center().gap(10)
    .child(tile(h.app, 28, 9, 13))
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().text_size(14.5).font_weight(600).child(plain(h.title) || h.app))
      .child(div().truncate().text_size(11.5).text_color(p.muted).child(waitNote(subline(h, false), h, pr))))
    .child(button(`x-${h.terminal}`, div().flex_none().size(32).rounded(9).bg(p.well).flex().items_center().justify_center()
      .text_size(15).text_color(p.muted).hover((s) => s.bg(p.hover).text_color(p.soft)).child("×"), () => on.dismiss(h)));

  const rows = shownRows.map((cmd, i) => {
    const isDone = pr.done.includes(i);
    const isNext = firstUndone(pr, n) === i;
    const line = firstLine(cmd);
    const flash = on.flash === `${h.terminal}:${i}`;
    return button(`row-${h.terminal}-${i}`, h_flex().h(TOAST.row).flex_none().items_center().gap(10).rounded(10).border(1)
      .border_color(isNext ? p.accent : p.rowEdge).bg(isNext ? p.accentWash : p.row).px(10)
      // Hover shows on the border: the row keeps the background its text is checked against.
      .hover((s) => s.border_color(p.accent))
      .child(numberBox(p, i, isDone, isNext, 20, 6, 10.5))
      .child(div().flex_1().min_w(0).truncate().font_family(f.mono).text_size(12).text_color(isDone ? p.dim : p.ink).child(line.text))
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
      .child(architectStrip(h, p, f, on.flash === `${h.terminal}:msg`, (_e, cx) => on.copyMessage(h, cx)))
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

/** The toast's subline, with what the next command waits on, when it sits after a wait.
 * @param {string} line @param {Handoff} h @param {Progress} pr */
function waitNote(line, h, pr) {
  const w = waitingOn(h, pr);
  return w ? `${line} · waits on ${waitShort(plain(w.text))}` : line;
}

/**
 * A wait between two commands: amber, the ⏸ and what to wait for. It lights
 * up when the next command is the one after it, and says "Waiting" once ↵
 * has stopped there; once passed, it goes quiet.
 * @param {import("./data.js").Wait} w @param {Progress} pr @param {number} n @param {Palette} p
 */
function waitRow(w, pr, n, p) {
  const at = firstUndone(pr, n);
  const here = at === w.after + 1;
  const held = here && (pr.seen ?? []).includes(w.after);
  const past = at > w.after + 1;
  const row = h_flex().h(OVERLAY.wait).flex_none().items_center().gap(10).rounded(12).border(1).px(14).text_size(12.5);
  if (past) {
    return row.bg(p.well).border_color(p.wellEdge).text_color(p.muted)
      .child(div().flex_none().child("⏸")).child(div().flex_1().min_w(0).truncate().child(plain(w.text)));
  }
  return row.bg(held ? p.warmWashOn : p.warmWash).border_color(here ? p.warm : p.warmEdge).text_color(p.warmInk)
    .child(div().flex_none().font_weight(700).child("⏸"))
    .child(div().flex_none().font_weight(600).child(held ? "Waiting:" : "Wait:"))
    .child(div().flex_1().min_w(0).truncate().child(plain(w.text)))
    .when(here, (el) => el.child(div().flex_none().text_size(11.5).font_weight(600).child(held ? "↵ goes on" : "↵ stops here")));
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
  return h_flex().h(OVERLAY.others).flex_none().items_center().gap(8)
    .child(div().flex_none().text_size(11.5).font_weight(600).text_color(p.muted).child("EARLIER HANDOFFS"))
    .child(step("page-earlier", "‹ Earlier", pg.index < pg.count - 1, pg.earlier))
    .child(div().flex_none().text_size(12).text_color(p.soft).child(`${pg.index + 1} of ${pg.count}`))
    .child(step("page-later", "Later ›", pg.index > 0, pg.later))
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
 *   results?: ({ kind: "clean" } | { kind: "failed", exit: number } | { kind: "running" } | null)[] | null }} on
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

  const header = h_flex().h(O.header).flex_none().items_center().gap(12)
    .child(tile(h.app, 34, 10, 15))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(div().truncate().text_size(17).font_weight(600).child(plain(h.title) || h.app))
      .child(div().truncate().text_size(12).text_color(p.muted).child(subline(h, true))))
    .when(Boolean(h.model), (el) => el.child(div().flex_none().px(9).py(3).rounded(999).bg(p.chip)
      .text_size(11).font_weight(600).text_color(p.chipInk).child(h.model)))
    .when(!on.pager && on.earlierCount > 1, (el) => el.child(button("earlier", div().flex_none().px(10).py(4).rounded(8)
      .text_size(12).text_color(p.dim).hover((s) => s.bg(p.hover).text_color(p.soft)).child("Earlier"), () => on.openHistory())))
    .when(on.live, (el) => el.child(button("dismiss", div().flex_none().px(10).py(4).rounded(8).text_size(12).text_color(p.dim)
      .hover((s) => s.bg(p.hover).text_color(p.soft)).child("Dismiss"), () => on.dismiss())));

  const head = v_flex().flex_none().gap(10).child(header);
  const s = summaryLines(h);
  if (s) head.child(div().text_size(13.5).line_height(1.5).text_color(p.soft).max_h(s * O.summaryLine).overflow_hidden().child(plain(h.summary)));

  const body = v_flex().flex_1().min_h(0).gap(O.gap);

  if (on.pager) card.child(pagerRow(on.pager, p));
  else if (others.length) {
    card.child(h_flex().h(O.others).flex_none().items_center().gap(8)
      .child(div().text_size(11.5).text_color(p.dim).child("Also waiting:"))
      .children(others.map((o) => button(`other-${o.terminal}`, h_flex().flex_none().items_center().gap(6).px(8).py(4).rounded(8)
        .border(1).border_color(p.edgeQuiet).bg(p.well).hover((st) => st.bg(p.hover))
        .child(tile(o.app, 16, 5, 9)).child(div().text_size(12).text_color(p.soft).child(o.app)), (_e, cx) => on.pick(o, cx)))));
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
      const isDone = pr.done.includes(i);
      const isNext = firstUndone(pr, n) === i;
      const line = firstLine(cmd);
      // A Run card's last run, when the rail opened them: ran clean, failed, or running.
      const res = on.results?.[i] ?? null;
      const ran = res?.kind === "clean" ? "ran ✓" : res?.kind === "failed" ? `exit ${res.exit}` : res?.kind === "running" ? "running" : null;
      const tag = on.flash === `cmd:${i}` ? "copied" : ran ?? (isDone ? "copied" : isNext ? "copy" : "");
      const tagColor = res?.kind === "failed" ? p.warm : res?.kind === "running" ? p.soft : isDone || tag === "copied" ? p.good : p.accentInk;
      return button(`cmd-${i}`, h_flex().h(O.row).flex_none().items_center().gap(12).rounded(12).border(1)
        .border_color(isNext ? p.accent : p.rowEdge).bg(isNext ? p.accentWash : p.row).px(12)
        .hover((st) => st.border_color(p.accent))
        .tooltip(cmd)
        .child(numberBox(p, i, isDone, isNext, 22, 7, 11))
        .child(div().flex_1().min_w(0).truncate().font_family(f.mono).text_size(12.5).text_color(isDone ? p.dim : p.ink).child(line.text))
        .when(line.more > 0, (el) => el.child(div().flex_none().text_size(11).text_color(isNext ? p.soft : p.dim).child(`+${line.more} lines`)))
        .child(div().flex_none().min_w(44).text_size(11.5).font_weight(600).text_color(tagColor).child(tag)),
      (_e, cx) => on.copy(i, cx));
    });
    body.child(v_flex().id("run").flex_none().gap(O.labelGap)
      .child(label(p, null, null, `Run these · ${done} of ${n}`, "copy one, paste, the next lights up"))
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
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(p.dim).child(waitsOf(h).length
        ? "joined with &&, never past a wait · nothing runs until you press Enter"
        : "joined with && · no newline, so nothing runs until you press Enter")))
    .when(n === 0, (el) => el.child(div().flex_1()))
    .child(h_flex().flex_none().gap(6).child(kbd(p, "↵ copy next"))
      .when(Boolean(on.pager), (el) => el.child(kbd(p, "← → page")))
      .child(kbd(p, "⎋ later"))));
  return card;
}
