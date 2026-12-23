// Layout tests only (test/layout.test.mjs): gpui-kit and gpui-base as an
// element recorder, so Node can build the toast and the overlay with ui.js's
// own code and measure what they draw. It records the calls that set a
// box's height (h, size, padding, border, gap, direction, absolute) and its
// children; every other call returns the element unchanged.

/** @typedef {{ kind: string, h: number | null, pt: number, pb: number, border: number, gap: number, dir: "col" | "row" | "block", absolute: boolean, children: unknown[] }} Box */

/** @param {string} kind @param {"col" | "row" | "block"} dir */
function make(kind, dir) {
  /** @type {Box} */
  const box = { kind, h: null, pt: 0, pb: 0, border: 0, gap: 0, dir, absolute: false, children: [] };
  const set = {
    h: (v) => { box.h = v; },
    size: (v) => { box.h = v; },
    p: (v) => { box.pt = v; box.pb = v; },
    py: (v) => { box.pt = v; box.pb = v; },
    pt: (v) => { box.pt = v; },
    pb: (v) => { box.pb = v; },
    border: (v) => { box.border = v; },
    gap: (v) => { box.gap = v; },
    flex: () => { if (box.dir === "block") box.dir = "row"; },
    flex_col: () => { box.dir = "col"; },
    absolute: () => { box.absolute = true; },
    child: (c) => { if (c !== null && c !== undefined) box.children.push(c); },
    children: (cs) => { for (const c of cs ?? []) if (c !== null && c !== undefined) box.children.push(c); },
  };
  const el = new Proxy(box, {
    get(target, prop) {
      if (prop === "__box") return target;
      if (prop === "when") return (cond, fn) => (cond ? fn(el) : el);
      if (prop in set) return (...args) => { set[prop](...args); return el; };
      // Styles, events, ids: recorded nowhere, the element goes on.
      return () => el;
    },
  });
  return el;
}

export const div = () => make("div", "block");
export const image = () => make("image", "block");
export const svg = () => make("svg", "block");
export const v_flex = () => make("v_flex", "col");
export const h_flex = () => make("h_flex", "row");
export const Avatar = { new: () => make("avatar", "block") };
export const AvatarImage = { new: () => make("avatar-image", "block") };
export const AvatarFallback = { new: () => make("avatar-fallback", "block") };
/** Markdown text, wrapped by Herdr: like a string, it can't be measured here, and nothing that's measured draws one. */
export const TextView = { markdown: () => make("text-view", "block"), html: () => make("text-view", "block") };

/**
 * A recorded element's height in px: its own when set, else its children's
 * stacked (a column or a plain div) or side by side (a row), plus padding,
 * border and gaps. Absolute children take no room. Text with no box of a
 * set height around it can't be measured here, so it throws.
 * @param {unknown} el @param {string} [path]
 * @returns {number}
 */
export function heightOf(el, path = "root") {
  if (typeof el === "string" || typeof el === "number") throw new Error(`unmeasured text at ${path}: ${el}`);
  const box = /** @type {any} */ (el).__box;
  if (box.h !== null) return box.h;
  const kids = box.children.filter((c) => !(typeof c === "object" && c.__box?.absolute));
  const hs = kids.map((c, i) => heightOf(c, `${path}/${box.kind}[${i}]`));
  const inner = box.dir === "row"
    ? Math.max(0, ...hs)
    : hs.reduce((a, b) => a + b, 0) + (box.dir === "col" ? Math.max(0, hs.length - 1) * box.gap : 0);
  return inner + box.pt + box.pb + 2 * box.border;
}
