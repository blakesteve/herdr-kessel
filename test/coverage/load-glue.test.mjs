// Coverage only: imports the mod's Herdr glue so the report counts it (see
// stub-herdr.mjs). Asserts nothing about behavior: the other tests do that.
import { test } from "node:test";
import assert from "node:assert/strict";

test("the Herdr glue loads, so coverage counts every file", async () => {
  for (const f of ["main.js", "ui.js", "store.js", "updater.js"]) {
    assert.ok(await import(`../../mods/kessel/${f}`), f);
  }
});
