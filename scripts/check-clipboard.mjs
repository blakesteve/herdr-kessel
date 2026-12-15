#!/usr/bin/env node
// The clipboard check, end to end, in a running Herdr on macOS: each fixture
// goes through the real hook, the overlay opens on it, and every copy is made
// by the mod itself (cx.write_to_clipboard, driven by the kessel.next and
// kessel.all commands a key could send). pbpaste must give back each command
// byte for byte, with no newline at the end. The clipboard and the check's
// own handoff file are put back afterwards.
//
//   node scripts/check-clipboard.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseHandoff } from "../hook/parse.mjs";
import { chain, copyText } from "../mods/kessel/data.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TERMINAL = "kessel-check";
const FILE = join(homedir(), ".config", "herdr-kessel", `${TERMINAL}.json`);
const env = { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const herdr = (...args) => execFileSync("herdr-app", args, { env, encoding: "utf8" });
const paste = () => execFileSync("pbpaste", [], { env });
const overlays = () => JSON.parse(herdr("status")).overlays.length;

/** Toggles the overlay with the hotkey's own command, and waits for it to settle. */
async function toggle() {
  herdr("do", "mod.open", "--name", "kessel");
  await sleep(1200);
}

const saved = paste();
let failures = 0;
try {
  for (const f of readdirSync(join(ROOT, "test", "fixtures")).filter((x) => x.endsWith(".md")).sort()) {
    const md = readFileSync(join(ROOT, "test", "fixtures", f), "utf8");
    const h = parseHandoff(md);
    if (!h) continue;
    const input = JSON.stringify({ hook_event_name: "Stop", session_id: "check", cwd: ROOT, last_assistant_message: md });
    spawnSync(process.execPath, [join(ROOT, "hook", "save-handoff.mjs")], {
      input, env: { ...env, HC_TERMINAL_ID: TERMINAL, CLAUDE_CODE_SESSION_KIND: "", CLAUDE_JOB_DIR: "" },
    });
    await sleep(800);
    const before = overlays();
    await toggle();
    if (overlays() <= before) await toggle();
    const results = [];
    for (let i = 0; i < h.commands.length; i++) {
      herdr("do", "kessel.next");
      await sleep(350);
      const got = paste();
      const want = Buffer.from(copyText(h.commands[i]), "utf8");
      const ok = got.equals(want) && got.at(-1) !== 0x0a;
      results.push(ok ? "ok" : "FAIL");
      if (!ok) {
        failures++;
        console.log(`  ${f} #${i + 1}: want ${JSON.stringify(want.toString())}, got ${JSON.stringify(got.toString())}`);
      }
    }
    herdr("do", "kessel.all");
    await sleep(350);
    const all = paste();
    const allOk = all.equals(Buffer.from(chain(h.commands), "utf8")) && all.at(-1) !== 0x0a;
    if (!allOk) failures++;
    console.log(`${f}: ${h.commands.length} commands ${results.join(" ")} · Copy all ${allOk ? "ok" : "FAIL"} (${all.length} bytes)`);
    await toggle();
  }
} finally {
  rmSync(FILE, { force: true });
  execFileSync("pbcopy", [], { input: saved, env });
}
console.log(failures ? `${failures} failed` : "every copy matched byte for byte, none ending in a newline");
process.exit(failures ? 1 : 0);
