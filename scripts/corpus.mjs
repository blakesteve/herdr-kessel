#!/usr/bin/env node
// The parser over a corpus of replies, to see what a change to it widens.
//
//   node scripts/corpus.mjs --pin   rewrites test/fixtures/corpus/expected.json
//                                   from the invented replies beside it, which
//                                   test/corpus.test.mjs holds the parser to
//   node scripts/corpus.mjs         reads this machine's own replies, which
//                                   stay out of the repo: every handoff saved in
//                                   ~/.config/herdr-kessel/history must parse to
//                                   the same commands, and the turn-final replies
//                                   in ~/.claude/projects are counted by what
//                                   they become (banner; no banner, shown from
//                                   a session with a banner before, or held
//                                   back; nothing)
import { createReadStream, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseHandoff } from "../hook/parse.mjs";

const HERE = fileURLToPath(new URL("../test/fixtures/corpus/", import.meta.url));

/** What a reply parses to, in short: what the test pins. @param {string} md */
export function pinned(md) {
  const h = parseHandoff(md);
  return h && { banner: h.banner, apps: h.apps, title: h.title, commands: h.commands, ...(h.kinds ? { kinds: h.kinds } : {}), waits: h.waits };
}

/** The invented replies, by file name. */
export function fixtures() {
  return Object.fromEntries(readdirSync(HERE).filter((f) => f.endsWith(".md")).sort()
    .map((f) => [f, readFileSync(join(HERE, f), "utf8")]));
}

async function local() {
  const hist = join(homedir(), ".config", "herdr-kessel", "history");
  let same = 0;
  const changed = [];
  for (const f of existsSync(hist) ? readdirSync(hist).filter((n) => n.endsWith(".json")) : []) {
    const saved = JSON.parse(readFileSync(join(hist, f), "utf8"));
    const now = parseHandoff(saved.markdown ?? "");
    if (now && JSON.stringify(now.commands) === JSON.stringify(saved.commands)) same++;
    else changed.push(f);
  }
  console.log(`history: ${same} parse to the same commands, ${changed.length} differ`, changed);

  const root = join(homedir(), ".claude", "projects");
  // A reply without the banner shows only from a session that made a banner handoff earlier (the hook's hadBanner).
  const counts = { replies: 0, banner: 0, noBanner: 0, noBannerHeld: 0, nothing: 0 };
  for (const d of existsSync(root) ? readdirSync(root) : []) {
    const dir = join(root, d);
    if (!statSync(dir).isDirectory()) continue;
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".jsonl"))) {
      let last = null;
      let hadBanner = false;
      const count = () => {
        if (last === null) return;
        counts.replies++;
        const h = parseHandoff(last);
        if (!h) counts.nothing++;
        else if (h.banner) { counts.banner++; hadBanner = true; }
        else if (hadBanner) counts.noBanner++;
        else counts.noBannerHeld++;
        last = null;
      };
      for await (const line of createInterface({ input: createReadStream(join(dir, f)), crlfDelay: Infinity })) {
        if (line.length > 5e6) continue;
        let r;
        try { r = JSON.parse(line); } catch { continue; }
        if (r?.isSidechain) continue;
        const c = r?.message?.content;
        if (r?.type === "assistant" && Array.isArray(c)) {
          const t = c.filter((b) => b?.type === "text").map((b) => b.text).join("\n");
          if (t.trim()) last = t;
        } else if (r?.type === "user" && (typeof c === "string" || (Array.isArray(c) && c.some((b) => b?.type === "text")))) count();
      }
      count();
    }
  }
  console.log("turn-final replies:", counts);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--pin")) {
    const out = Object.fromEntries(Object.entries(fixtures()).map(([f, md]) => [f, pinned(md)]));
    writeFileSync(join(HERE, "expected.json"), JSON.stringify(out, null, 1) + "\n");
    console.log(`pinned ${Object.keys(out).length} replies`);
  } else await local();
}
