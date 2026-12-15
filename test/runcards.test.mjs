// kessel and scruffyherdr's Run cards: the offer, the rail's request, the
// cards read from the model, ran-clean ticks and share mode. The model and
// cards here are invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PROGRESS_KEEP, copyAllPlan, nextStep, progressOf, withProgress } from "../mods/kessel/data.js";
import {
  LABEL, OFFER_EVERY_MS, cardsFor, freshRequest, kitLive, kitPresent, offer, offerStep, refreshCards, runHandoff, runResult, sharing,
  withRanClean,
} from "../mods/kessel/runcards.js";

const card = (id, command, state = null, extra = {}) => ({ id, label: `step ${id}`, command, state, ...extra });
const model = {
  agents: [
    { address: "t3", name: "Demo engineer", runs: [
      card("a1", "cd ~/Documents/workspace/demo-app"),
      card("a2", "npm test", { state: "done", exit: 0 }),
      card("a3", "npm run build", { state: "done", exit: 2 }),
      card("a4", "npm run deploy", { state: "running" }),
      card("a5", "  ", null),
    ] },
    { address: "t5", name: "", runs: [card("b1", "git push")] },
  ],
};
const seen = (over = {}) => ({ startedAt: 1000, lastAt: null, now: 5000, ...over });

test("announce: an offer is a fresh at and the label, renewed well inside the rail's minute", () => {
  assert.deepEqual(offer(1234), { at: 1234, label: "kessel" });
  assert.ok(LABEL.length >= 1 && LABEL.length <= 40);
  assert.ok(OFFER_EVERY_MS <= 15000);
});

test("announce: offer while scruffyherdr runs; without it, write nothing at all", () => {
  assert.deepEqual(offerStep({ live: true, mineAt: null, standing: null, now: 10 }), { write: true, value: { at: 10, label: "kessel" } });
  assert.deepEqual(offerStep({ live: false, mineAt: null, standing: null, now: 10 }), { write: false });
  assert.equal(kitPresent(null), false);
  assert.equal(kitPresent({ agents: "no" }), false);
});

test("announce: stopping, or scruffyherdr going, takes back only kessel's own standing offer", () => {
  assert.deepEqual(offerStep({ live: true, mineAt: 10, standing: { at: 10 }, now: 20, stopping: true }), { write: true, value: null });
  assert.deepEqual(offerStep({ live: false, mineAt: 10, standing: { at: 10 }, now: 20 }), { write: true, value: null });
  assert.deepEqual(offerStep({ live: true, mineAt: null, standing: null, now: 20, stopping: true }), { write: false });
  // A newer watcher (the hotkey starts one) already offered: the old one's stop leaves it.
  assert.deepEqual(offerStep({ live: true, mineAt: 10, standing: { at: 15 }, now: 20, stopping: true }), { write: false });
});

test("announce: a model saved from before a restart isn't a running scruffyherdr until it changes", () => {
  const snap = JSON.stringify(model);
  assert.equal(kitLive(false, snap, model), false, "unchanged since kessel started: maybe uninstalled");
  const moved = { ...model, agents: [...model.agents, { address: "t7", runs: [] }] };
  assert.equal(kitLive(false, snap, moved), true);
  assert.equal(kitLive(true, snap, model), true, "once seen running, it stays so");
  assert.equal(kitLive(true, snap, undefined), false, "until the model goes");
});

test("open: a fresh request is acted on", () => {
  assert.deepEqual(freshRequest({ at: 2000, address: "t3", ids: ["a1", "a2", 7] }, seen()), { at: 2000, address: "t3", ids: ["a1", "a2"] });
});

test("open: a request from before kessel started is stale (shared state survives a restart)", () => {
  assert.equal(freshRequest({ at: 999, address: "t3", ids: ["a1"] }, seen()), null);
});

test("open: the same at, or an older one, is acted on once only", () => {
  assert.equal(freshRequest({ at: 2000, address: "t3", ids: ["a1"] }, seen({ lastAt: 2000 })), null);
  assert.equal(freshRequest({ at: 1500, address: "t3", ids: ["a1"] }, seen({ lastAt: 2000 })), null);
  assert.ok(freshRequest({ at: 2001, address: "t3", ids: ["a1"] }, seen({ lastAt: 2000 })));
});

test("open: malformed, missing or far-future requests are ignored", () => {
  for (const r of [null, undefined, "x", {}, { at: "2000", address: "t3", ids: [] }, { at: 2000, ids: [] },
    { at: 2000, address: "t3" }, { at: 999999, address: "t3", ids: [] }]) {
    assert.equal(freshRequest(r, seen()), null, JSON.stringify(r));
  }
});

test("open: the cards come from the model, in the request's order, the ones gone or empty left out", () => {
  const found = cardsFor(model, { at: 2000, address: "t3", ids: ["a3", "a1", "gone", "a5"] });
  assert.equal(found.name, "Demo engineer");
  assert.deepEqual(found.cards.map((c) => c.id), ["a3", "a1"]);
});

test("open: an unknown address, no model, or no card left opens nothing", () => {
  assert.equal(cardsFor(model, { at: 2000, address: "t9", ids: ["a1"] }), null);
  assert.equal(cardsFor(undefined, { at: 2000, address: "t3", ids: ["a1"] }), null);
  assert.equal(cardsFor(model, { at: 2000, address: "t3", ids: ["gone"] }), null);
});

test("open: the cards become a handoff with every command exact, named for the Claude", () => {
  const req = { at: 2000, address: "t3", ids: ["a1", "a2", "a3"] };
  const h = runHandoff(cardsFor(model, req), req);
  assert.deepEqual(h.commands, ["cd ~/Documents/workspace/demo-app", "npm test", "npm run build"]);
  assert.equal(h.title, "3 Run cards from Demo engineer");
  assert.equal(h.terminal, "run-t3");
  assert.equal(h.at, 2000);
  const nameless = cardsFor(model, { at: 2000, address: "t5", ids: ["b1"] });
  assert.equal(nameless.name, "t5");
});

test("ran clean: exit 0 is done, a failure keeps its exit code, running and unrun are told apart", () => {
  const [a1, a2, a3, a4] = model.agents[0].runs;
  assert.equal(runResult(a1), null);
  assert.deepEqual(runResult(a2), { kind: "clean" });
  assert.deepEqual(runResult(a3), { kind: "failed", exit: 2 });
  assert.deepEqual(runResult(a4), { kind: "running" });
  assert.equal(runResult({ state: { state: "skipped" } }), null);
});

test("ran clean: ticked like a copied command, so ↵ and Copy all pass over it", () => {
  const req = { at: 2000, address: "t3", ids: ["a1", "a2", "a3"] };
  const found = cardsFor(model, req);
  const h = runHandoff(found, req);
  const p = withRanClean(progressOf({}, h), found.cards);
  assert.deepEqual(p.done, [1]);
  assert.deepEqual(copyAllPlan(h, p).indices, [0, 2], "Copy all skips the one that ran clean");
  assert.deepEqual(nextStep(h, p), { kind: "copy", i: 0 });
  assert.equal(copyAllPlan(h, withRanClean(p, found.cards.map((c) => ({ ...c, state: { state: "done", exit: 0 } })))).label, "Copied all 3 ✓");
});

test("share mode: only true hides the commands", () => {
  assert.equal(sharing(true), true);
  for (const v of [false, null, undefined, "true", 1]) assert.equal(sharing(v), false);
});

test("open: cards keep the order they opened with, a state refreshes, and a card gone keeps its place", () => {
  const req = { at: 2000, address: "t3", ids: ["a1", "a2", "a3"] };
  const snap = cardsFor(model, req).cards;
  const later = { agents: [{ address: "t3", runs: [card("a2", "npm test", { state: "done", exit: 0 }), card("a3", "npm run build", { state: "done", exit: 0 })] }] };
  const now = refreshCards(snap, later, "t3");
  assert.deepEqual(now.map((c) => c.id), ["a1", "a2", "a3"], "a1 left the model but keeps position 0");
  assert.deepEqual(now.map((c) => runResult(c)?.kind ?? null), [null, "clean", "clean"]);
});

test("progress: Run-card views keep their own cap and never push out a handoff's", () => {
  const handoff = { terminal: "t4", at: 1 };
  let all = withProgress({}, handoff, { at: 1, next: 1, done: [0] });
  for (let i = 0; i < PROGRESS_KEEP + 5; i++) all = withProgress(all, { terminal: `run-t${i}`, at: 100 + i }, { at: 100 + i, next: 1, done: [0] });
  assert.ok(all["t4@1"], "the handoff's progress stays");
  assert.equal(Object.keys(all).filter((k) => k.startsWith("run-")).length, 10);
});
