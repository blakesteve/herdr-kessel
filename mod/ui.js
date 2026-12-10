// @ts-check
// How the toast and the overlay look: element builders only. The views in
// main.js hand in the data, the palette and what each click does.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { OVERLAY, TOAST, clock, doneCount, firstLine, initial, messageHeight, plain, summaryLines } from "./data.js";
import { tileFor } from "./look.js";

/** @typedef {import("./data.js").Handoff} Handoff */
/** @typedef {import("./data.js").Progress} Progress */
/** @typedef {import("./look.js").Palette} Palette */
/** @typedef {import("gpui-kit").Context} Cx */
/** @typedef {(e: import("gpui-kit").ClickEvent, cx: Cx) => void} Click */
/** @typedef {{ ui: string, mono: string }} Fonts */
/**
 * @typedef {{ flash: string | null, open: (h: Handoff) => void, dismiss: (h: Handoff) => void,
 *   copy: (h: Handoff, i: number, cx: Cx) => void, copyAll: (h: Handoff, cx: Cx) => void,
 *   copyMessage: (h: Handoff, cx: Cx) => void }} ToastActions
 */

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
  return [h.app, withBranch ? h.branch : null, `done ${clock(h.at)}`].filter(Boolean).join(" · ");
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
 * @param {(h: Handoff) => Progress} progressOf
 * @param {Palette} p
 * @param {Fonts} f
 * @param {ToastActions} on
 */
export function toastStack(list, progressOf, p, f, on) {
  const front = list[0];
  const behind = list.slice(1, 1 + TOAST.compacts).reverse();
  return v_flex().id("kessel-toasts").w(TOAST.width).justify_end().gap(TOAST.compactGap)
    .font_family(f.ui).text_color(p.ink)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .children(behind.map((h) => compactToast(h, p, on)))
    .child(frontToast(front, progressOf(front), p, f, on));
}

/** An older handoff, behind the front one: one line, click to open, × to dismiss.
 * @param {Handoff} h @param {Palette} p @param {ToastActions} on */
function compactToast(h, p, on) {
  const n = h.commands.length;
  const kind = h.architect?.kind === "sent" ? "A" : h.architect?.kind === "message" ? "B" : null;
  const words = [plain(h.title), kind, `${n} command${n === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  return button(`compact-${h.terminal}`, h_flex().h(TOAST.compact).flex_none().items_center().gap(10)
    .rounded(14).border(1).border_color(p.edgeQuiet).bg(p.compact).px(14)
    .hover((s) => s.border_color(p.edge))
    .child(tile(h.app, 22, 7, 11))
    .child(div().flex_none().text_size(13).font_weight(600).child(h.app))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(p.muted).child(words))
    .child(button(`compact-x-${h.terminal}`, div().flex_none().size(24).rounded(7).flex().items_center().justify_center()
      .text_size(13).text_color(p.muted).hover((s) => s.bg(p.hover)).child("×"), () => on.dismiss(h))),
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
      .child(div().truncate().text_size(11.5).text_color(p.muted).child(subline(h, false))))
    .child(button(`x-${h.terminal}`, div().flex_none().size(32).rounded(9).bg(p.well).flex().items_center().justify_center()
      .text_size(15).text_color(p.muted).hover((s) => s.bg(p.hover)).child("×"), () => on.dismiss(h)));

  const rows = shownRows.map((cmd, i) => {
    const isDone = pr.done.includes(i);
    const isNext = pr.next === i && !isDone;
    const line = firstLine(cmd);
    const flash = on.flash === `${h.terminal}:${i}`;
    return button(`row-${h.terminal}-${i}`, h_flex().h(TOAST.row).flex_none().items_center().gap(10).rounded(10).border(1)
      .border_color(isNext ? p.accent : p.rowEdge).bg(isNext ? p.accentWash : p.row).px(10)
      .hover((s) => s.bg(p.hover))
      .child(numberBox(p, i, isDone, isNext, 20, 6, 10.5))
      .child(div().flex_1().min_w(0).truncate().font_family(f.mono).text_size(12).text_color(isDone ? p.dim : p.ink).child(line.text))
      .when(line.more > 0, (el) => el.child(div().flex_none().text_size(11).text_color(p.dim).child(`+${line.more} lines`)))
      .when(flash, (el) => el.child(div().flex_none().text_size(11.5).font_weight(600).text_color(p.good).child("copied"))),
    (_e, cx) => on.copy(h, i, cx));
  });

  const allDone = n > 0 && doneCount(pr, n) === n;
  const buttons = h_flex().h(TOAST.buttons).flex_none().items_center().gap(10)
    .when(n > 0, (el) => el.child(button(`all-${h.terminal}`, div().flex_1().h_full().rounded(11).bg(p.button)
      .flex().items_center().justify_center().text_size(13).font_weight(600).text_color("#ffffff")
      .hover((s) => s.bg(p.buttonHover)).child(allDone ? `Copied all ${n} ✓` : `Copy all ${n}`), (_e, cx) => on.copyAll(h, cx))))
    .child(button(`open-${h.terminal}`, div().when(n === 0, (el) => el.flex_1()).h_full().px(14).rounded(11).border(1)
      .border_color("#ffffff1a").flex().items_center().justify_center().text_size(12.5).text_color(p.soft)
      .hover((s) => s.bg(p.hover)).child("Open ⤢"), () => on.open(h)));

  return button(`front-${h.terminal}`, div().flex_none().rounded(18).border(1).border_color(p.edge).bg(p.card).p(TOAST.pad)
    .child(v_flex().gap(TOAST.gap)
      .child(header)
      .child(architectStrip(h, p, f, on.flash === `${h.terminal}:msg`, (_e, cx) => on.copyMessage(h, cx)))
      .when(rows.length > 0, (el) => el.child(v_flex().gap(TOAST.rowGap).children(rows)
        .when(n > TOAST.rows, (c) => c.child(div().h(TOAST.more).text_size(11.5).text_color(p.dim)
          .child(`+ ${n - TOAST.rows} more · open to see them all`)))))
      .child(buttons)),
  () => on.open(h));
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
 * @param {{ flash: string | null, height: number | null, copy: (i: number, cx: Cx) => void, copyAll: (cx: Cx) => void,
 *   copyMessage: (cx: Cx) => void, pick: (h: Handoff, cx: Cx) => void, dismiss: () => void }} on
 */
export function overlayCard(h, others, pr, p, f, on) {
  const O = OVERLAY;
  const card = v_flex().w_full().h_full().rounded(22).border(1).border_color(p.edge).bg(p.cardSolid)
    .font_family(f.ui).text_color(p.ink).pt(O.padTop).pb(O.padBottom).px(O.padX).gap(O.gap);
  if (!h) {
    return card.justify_center().items_center()
      .child(div().text_size(15).font_weight(600).child("No handoffs waiting"))
      .child(div().text_size(12.5).text_color(p.muted).child("An agent's handoff shows here when its last message starts with the HANDOFF banner."));
  }
  const n = h.commands.length;
  const done = doneCount(pr, n);

  const header = h_flex().h(O.header).flex_none().items_center().gap(12)
    .child(tile(h.app, 34, 10, 15))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(div().truncate().text_size(17).font_weight(600).child(plain(h.title) || h.app))
      .child(div().truncate().text_size(12).text_color(p.muted).child(subline(h, true))))
    .when(Boolean(h.model), (el) => el.child(div().flex_none().px(9).py(3).rounded(999).bg(p.chip)
      .text_size(11).font_weight(600).text_color(p.chipInk).child(h.model)))
    .child(button("dismiss", div().flex_none().px(10).py(4).rounded(8).text_size(12).text_color(p.dim)
      .hover((s) => s.bg(p.hover).text_color(p.soft)).child("Dismiss"), () => on.dismiss()));

  const head = v_flex().flex_none().gap(10).child(header);
  const s = summaryLines(h);
  if (s) head.child(div().text_size(13.5).line_height(1.5).text_color(p.soft).max_h(s * O.summaryLine).overflow_hidden().child(plain(h.summary)));

  const body = v_flex().flex_1().min_h(0).gap(O.gap);

  if (others.length) {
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
    const rows = h.commands.map((cmd, i) => {
      const isDone = pr.done.includes(i);
      const isNext = pr.next === i && !isDone;
      const line = firstLine(cmd);
      const tag = on.flash === `cmd:${i}` ? "copied" : isDone ? "copied" : isNext ? "copy" : "";
      return button(`cmd-${i}`, h_flex().h(O.row).flex_none().items_center().gap(12).rounded(12).border(1)
        .border_color(isNext ? p.accent : p.rowEdge).bg(isNext ? p.accentWash : p.row).px(12)
        .hover((st) => st.bg(isNext ? p.accentWash : p.hover).border_color(p.accent))
        .tooltip(cmd)
        .child(numberBox(p, i, isDone, isNext, 22, 7, 11))
        .child(div().flex_1().min_w(0).truncate().font_family(f.mono).text_size(12.5).text_color(isDone ? p.dim : p.ink).child(line.text))
        .when(line.more > 0, (el) => el.child(div().flex_none().text_size(11).text_color(p.dim).child(`+${line.more} lines`)))
        .child(div().flex_none().w(44).text_size(11.5).font_weight(600).text_color(isDone || tag === "copied" ? p.good : p.accentInk).child(tag)),
      (_e, cx) => on.copy(i, cx));
    });
    body.child(v_flex().flex_none().gap(O.labelGap)
      .child(label(p, null, null, `Run these · ${done} of ${n}`, "copy one, paste, the next lights up"))
      .child(div().h(O.bar).flex_none().rounded(3).bg(p.track).child(div().h(O.bar).rounded(3).bg(p.accent).w(`${Math.round(pct * 100)}%`)))
      .child(v_flex().gap(O.rowGap).children(rows))
      .when(Boolean(h.after), (el) => el.child(div().h(O.after).truncate().text_size(12).text_color(p.dim).child(plain(h.after)))));
  }

  card.child(div().id("body").flex_1().min_h(0).overflow_y_scrollbar().child(body));

  const allDone = n > 0 && done === n;
  card.child(h_flex().h(O.footer).flex_none().items_center().gap(12)
    .when(n > 0, (el) => el
      .child(button("copy-all", div().flex_none().h_full().px(20).rounded(12).bg(p.button).flex().items_center()
        .text_size(13.5).font_weight(600).text_color("#ffffff").hover((st) => st.bg(p.buttonHover))
        .child(allDone ? `Copied all ${n} ✓` : `Copy all ${n}`), (_e, cx) => on.copyAll(cx)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(p.dim).child("joined with && · no newline, so nothing runs until you press Enter")))
    .when(n === 0, (el) => el.child(div().flex_1()))
    .child(h_flex().flex_none().gap(6).child(kbd(p, "↵ copy next")).child(kbd(p, "⎋ later"))));
  return card;
}
