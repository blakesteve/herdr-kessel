// @ts-check
// kessel and scruffyherdr's Run cards: the pure rules. The rail draws a
// "⤢ kessel" button on a Claude's Run cards while kessel offers it; a click
// asks kessel to open those cards in its own command list.
//
// The contract is scruffyherdr's docs/addons.md, "Opening Run cards in
// another mod" (v0.1.64):
// - kessel offers: kit.addon.runOpen = { at, label } every 15 s, null on stop.
// - the rail asks: kit.run.open = { at, address, ids }, the cards to open.
// - the cards: shared("herdr-kit").agents[].runs[] = { id, label, command,
//   step?, of?, state }, read-only; state is the last run, { state, exit }.
// - share mode: shared("kit.share") true means the screen is shared, so no
//   real command may show.
// Without scruffyherdr none of these keys exist, and nothing here runs.
// No herdr or gpui imports, so `node --test` runs it as it is.

/** @typedef {import("./data.js").Handoff} Handoff */

export const OFFER_KEY = "kit.addon.runOpen";
export const REQUEST_KEY = "kit.run.open";
export const MODEL_KEY = "herdr-kit";
export const SHARE_KEY = "kit.share";
/** How often the offer is stamped again: the rail drops one older than a minute. */
export const OFFER_EVERY_MS = 15000;
export const LABEL = "kessel";

/**
 * @typedef {{ at: number, address: string, ids: string[] }} Request
 * @typedef {{ id: string, label: string, command: string, step?: number, of?: number,
 *   state: { state: string, exit?: number } | null }} RunCard
 */

/** The offer to publish now. @param {number} now */
export function offer(now) {
  return { at: now, label: LABEL };
}

/**
 * What the watcher writes to the offer key now:
 * - a fresh offer while scruffyherdr is running (`live`);
 * - null to take back the offer, when it stops or kessel does, but only if
 *   the offer standing is still this watcher's own (`mineAt`): a newer
 *   watcher's offer stays;
 * - otherwise nothing, so kessel never writes a scruffyherdr key on a
 *   machine without it.
 * @param {{ live: boolean, mineAt: number | null, standing: unknown, now: number, stopping?: boolean }} s
 * @returns {{ write: false } | { write: true, value: { at: number, label: string } | null }}
 */
export function offerStep({ live, mineAt, standing, now, stopping = false }) {
  if (!stopping && live) return { write: true, value: offer(now) };
  const at = /** @type {any} */ (standing)?.at;
  return mineAt != null && at === mineAt ? { write: true, value: null } : { write: false };
}

/**
 * Whether scruffyherdr is running, not just once installed: Herdr keeps
 * shared state across restarts, so its model can outlive it. It counts as
 * running once the model has changed since kessel started (`startSnap` is the
 * model's JSON then), and stays so while the model is there.
 * @param {boolean} wasLive @param {string} startSnap @param {unknown} model
 */
export function kitLive(wasLive, startSnap, model) {
  if (!kitPresent(model)) return false;
  return wasLive || JSON.stringify(model) !== startSnap;
}

/**
 * The cards an open overlay shows: the ones it opened with, in that order,
 * each with its state read from the model now. A card gone from the model
 * stays as it was, so positions (and copy progress) never shift.
 * @param {RunCard[]} snapshot @param {unknown} model @param {string} address
 * @returns {RunCard[]}
 */
export function refreshCards(snapshot, model, address) {
  const agent = kitPresent(model) ? /** @type {any} */ (model).agents.find((/** @type {any} */ a) => a?.address === address) : null;
  const runs = Array.isArray(agent?.runs) ? agent.runs : [];
  return snapshot.map((c) => {
    const now = runs.find((/** @type {any} */ r) => r?.id === c.id);
    return now ? { ...c, state: now.state ?? null } : c;
  });
}

/** Whether scruffyherdr is there to offer to: its model is published. @param {unknown} model */
export function kitPresent(model) {
  return Boolean(model) && typeof model === "object" && Array.isArray(/** @type {any} */ (model).agents);
}

/**
 * The rail's request, when kessel should act on it, else null: well formed,
 * from since kessel started (shared state survives a restart), not one
 * already acted on, and not stamped in the future.
 * @param {unknown} req shared("kit.run.open")
 * @param {{ startedAt: number, lastAt: number | null, now: number }} seen
 * @returns {Request | null}
 */
export function freshRequest(req, seen) {
  const r = /** @type {any} */ (req);
  if (!r || typeof r !== "object") return null;
  if (typeof r.at !== "number" || !Number.isFinite(r.at)) return null;
  if (typeof r.address !== "string" || !r.address || !Array.isArray(r.ids)) return null;
  if (r.at < seen.startedAt || r.at > seen.now + 60000) return null;
  if (seen.lastAt != null && r.at <= seen.lastAt) return null;
  return { at: r.at, address: r.address, ids: r.ids.filter((/** @type {unknown} */ x) => typeof x === "string") };
}

/**
 * The cards the request names, in its order, read from the model now: a
 * card can go between the click and the read, and one without a command is
 * left out. Null when the Claude isn't in the model or no card is left.
 * @param {unknown} model shared("herdr-kit")
 * @param {Request} req
 * @returns {{ name: string, cards: RunCard[] } | null}
 */
export function cardsFor(model, req) {
  if (!kitPresent(model)) return null;
  const agent = /** @type {any} */ (model).agents.find((/** @type {any} */ a) => a?.address === req.address);
  if (!agent || !Array.isArray(agent.runs)) return null;
  /** @type {RunCard[]} */
  const cards = [];
  for (const id of req.ids) {
    const c = agent.runs.find((/** @type {any} */ r) => r?.id === id);
    if (c && typeof c.command === "string" && c.command.trim()) {
      cards.push({ ...c, label: typeof c.label === "string" ? c.label : "" });
    }
  }
  if (!cards.length) return null;
  return { name: typeof agent.name === "string" && agent.name ? agent.name : req.address, cards };
}

/**
 * The cards as a handoff kessel's overlay draws like any other: the same
 * numbering, exact copy, ↵ and Copy all. Its id is the Claude's address and
 * the request's `at`, so copy progress is its own.
 * @param {{ name: string, cards: RunCard[] }} found
 * @param {Request} req
 * @returns {Handoff}
 */
export function runHandoff(found, req) {
  const n = found.cards.length;
  return {
    v: 1,
    terminal: `run-${req.address}`,
    at: req.at,
    app: found.name,
    title: `${n} Run card${n === 1 ? "" : "s"} from ${found.name}`,
    summary: found.cards.map((c) => c.label).filter(Boolean).join(" · "),
    architect: null,
    commands: found.cards.map((c) => c.command),
    waits: [],
    after: "",
    cwd: null,
    branch: null,
    model: null,
  };
}

/**
 * How each card's last run went: "clean" (exit 0, shown done like a copied
 * command), "failed" with its exit code, "running", or null before a run.
 * @param {RunCard} card
 * @returns {{ kind: "clean" } | { kind: "failed", exit: number } | { kind: "running" } | null}
 */
export function runResult(card) {
  const s = card?.state;
  if (!s || typeof s !== "object") return null;
  if (s.state === "running") return { kind: "running" };
  if (s.state === "done" && typeof s.exit === "number") return s.exit === 0 ? { kind: "clean" } : { kind: "failed", exit: s.exit };
  return null;
}

/**
 * Progress with the cards that ran clean marked done, as if copied: Copy
 * all and ↵ then pass over them.
 * @param {import("./data.js").Progress} p
 * @param {RunCard[]} cards
 * @returns {import("./data.js").Progress}
 */
export function withRanClean(p, cards) {
  const clean = cards.map((c, i) => (runResult(c)?.kind === "clean" ? i : -1)).filter((i) => i >= 0);
  if (!clean.length) return p;
  const done = [...new Set([...p.done, ...clean])].sort((a, b) => a - b);
  return { ...p, done };
}

/** Whether the screen is being shared: kessel then shows no real command. @param {unknown} share */
export function sharing(share) {
  return share === true;
}
