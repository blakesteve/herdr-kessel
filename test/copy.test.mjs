// What reaches the clipboard: each command byte for byte as the agent wrote
// it, never a trailing newline, and a Copy all chain bash runs as written.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { parseHandoff } from "../hook/parse.mjs";
import { chain, copyText } from "../mods/kessel/data.js";

const dir = new URL("./fixtures/", import.meta.url);
const handoffs = readdirSync(dir).filter((f) => f.endsWith(".md"))
  .map((f) => ({ f, md: readFileSync(new URL(f, dir), "utf8") }))
  .map(({ f, md }) => ({ f, md, h: parseHandoff(md) }))
  .filter(({ h }) => h);

/** Every ```bash block in `md`, cut out by hand, independent of the parser. */
function fencesByHand(md) {
  const out = [];
  const lines = md.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== "```bash") continue;
    const body = [];
    for (i++; lines[i] !== "```"; i++) body.push(lines[i]);
    out.push(body.join("\n"));
  }
  return out;
}

const bash = (script, input) => execFileSync("/bin/bash", input === undefined ? ["-c", script] : [], { input, encoding: "utf8" });

test("every fixture command copies byte for byte, with no newline at the end", () => {
  let n = 0;
  for (const { f, md, h } of handoffs) {
    const expected = fencesByHand(md);
    assert.equal(h.commands.length, expected.length, f);
    h.commands.forEach((cmd, i) => {
      const copied = copyText(cmd);
      assert.ok(Buffer.from(copied, "utf8").equals(Buffer.from(expected[i], "utf8")), `${f} #${i + 1}`);
      assert.ok(!copied.endsWith("\n") && !copied.endsWith("\r"), `${f} #${i + 1} ends in a newline`);
      n++;
    });
  }
  assert.ok(n >= 25);
});

test("copyText strips only trailing newlines", () => {
  assert.equal(copyText("git push\n"), "git push");
  assert.equal(copyText("git push\r\n\n"), "git push");
  assert.equal(copyText("  git push  "), "  git push  ");
  assert.equal(copyText("a\n\nb"), "a\n\nb");
});

test("Copy all joins with ' && ' and ends without a newline", () => {
  const h = handoffs.find(({ f }) => f === "a-sent.md").h;
  const all = chain(h.commands);
  assert.equal(all, h.commands.join(" && "));
  assert.ok(!all.endsWith("\n"));
});

test("Copy all of every fixture is valid bash, heredoc and all", () => {
  for (const { f, h } of handoffs) {
    const all = chain(h.commands);
    assert.ok(!all.endsWith("\n"), f);
    // -n: parse only. Pasted text runs line by line, so check it read from stdin too.
    execFileSync("/bin/bash", ["-n", "-c", all]);
    execFileSync("/bin/bash", ["-n"], { input: `${all}\n` });
  }
});

test("Copy all with a heredoc runs every command, in order, the heredoc's body intact", () => {
  const cmds = [
    "printf 'one\\n'",
    "cat <<'EOF'\nbody $NOT_EXPANDED\n  indented\nEOF",
    'T="title"',
    'printf \'%s\\n\' "$T"',
    "cat <<-EOF\n\t$T two\n\tEOF",
    "printf 'last\\n'",
  ];
  const expected = "one\nbody $NOT_EXPANDED\n  indented\ntitle\ntitle two\nlast\n";
  const all = chain(cmds);
  assert.equal(bash(all), expected);
  // As a paste into an interactive shell: read line by line, Enter pressed after it.
  assert.equal(bash(undefined, `${all}\n`), expected);
});

test("Copy all stops at the first failure", () => {
  const all = chain(["printf 'a\\n'", "false", "printf 'never\\n'"]);
  let out = "";
  try {
    bash(all);
  } catch (e) {
    out = e.stdout;
  }
  assert.equal(out, "a\n");
});

test("a here-string is not a heredoc", () => {
  assert.equal(chain(["cat <<< hi", "printf 'x\\n'"]), "cat <<< hi && printf 'x\\n'");
});

test("empty commands are skipped by Copy all", () => {
  assert.equal(chain(["a", "", "  ", "b"]), "a && b");
});
