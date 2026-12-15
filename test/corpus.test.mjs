// The parser held to a pinned corpus: invented replies shaped like real ones
// (handoffs with the banner first, under an opening line, drawn another way,
// for two apps; replies with only a command to run; and replies that must
// never toast). A change that widens or narrows what parses changes a result
// here, so it shows in review. After a deliberate change:
//   node scripts/corpus.mjs --pin
// and read the diff of test/fixtures/corpus/expected.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fixtures, pinned } from "../scripts/corpus.mjs";
import { record } from "../hook/save-handoff.mjs";

const expected = JSON.parse(readFileSync(new URL("./fixtures/corpus/expected.json", import.meta.url), "utf8"));

test("every reply in the corpus parses as pinned", () => {
  const all = fixtures();
  assert.deepEqual(Object.keys(all), Object.keys(expected));
  for (const [name, md] of Object.entries(all)) assert.deepEqual(pinned(md), expected[name], name);
});

test("no false toasts: a reply with neither a banner nor a command to run parses to nothing", () => {
  const never = Object.entries(fixtures()).filter(([name]) => name.startsWith("n"));
  assert.ok(never.length >= 9);
  for (const [name, md] of never) assert.equal(pinned(md), null, name);
});

test("a reply with commands but no banner is the quieter kind", () => {
  for (const [name, md] of Object.entries(fixtures()).filter(([n]) => n.startsWith("l"))) {
    assert.equal(pinned(md).banner, false, name);
  }
});

test("a reply without a banner shows only from a session that handed off with one before", () => {
  const env = (had) => ({ spaces: () => [], home: "/nowhere", bannerBefore: () => had });
  for (const [name, md] of Object.entries(fixtures())) {
    const input = { last_assistant_message: md, cwd: "/nowhere", session_id: "s1" };
    const shown = (had) => record(input, "t2", 1, env(had)) !== null;
    if (name.startsWith("n")) assert.deepEqual([shown(false), shown(true)], [false, false], name);
    if (name.startsWith("l")) assert.deepEqual([shown(false), shown(true)], [false, true], name);
    if (name.startsWith("h")) assert.deepEqual([shown(false), shown(true)], [true, true], name);
  }
});
