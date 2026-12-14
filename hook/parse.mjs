// Reads an agent's final message and, when it is a handoff, takes it apart.
// Pure: no I/O, so the tests and the hook share it.
//
// A handoff is laid out so (README, "The handoff format"):
//
//   ━━━━ HANDOFF · <app> ━━━━          first line, nothing above it
//   One or two sentences on what's done.
//   Messaged the architect: <line>     (A) or
//   Message for the architect:         (B) then a fenced `text` block
//   ```bash  one command per block, in order  ```
//   ⏸ Wait: what to wait for         (optional) between two command blocks,
//                                      or after the last
//   One line on what `git status --short` should print.

/** The banner: heavy rules either side of "HANDOFF · <app>". */
const BANNER = /^\s*━{2,}\s*HANDOFF\s*[·•]\s*(.+?)\s*━{2,}\s*$/;
const SENT = /^\s*(?:\*\*)?Messaged the architect:(?:\*\*)?\s*(.*)$/;
const MESSAGE = /^\s*(?:\*\*)?Message for the architect:(?:\*\*)?\s*$/;
/** A wait between two command blocks: "⏸ Wait: CI green on the PR". */
const WAIT = /^\s*(?:\*\*)?⏸\uFE0F?\s*Wait:(?:\*\*)?\s*(.*?)\s*$/;
const OPEN = /^( *)(`{3,}|~{3,})(.*)$/;
/** Fence tags that hold a command for the shell. */
const SHELL = new Set(["bash", "sh", "shell", "zsh"]);

/**
 * @typedef {{ kind: "prose", lines: string[] } | { kind: "fence", tag: string, text: string }} Part
 */

/**
 * The message as prose runs and fenced blocks, in order. A fence's text is
 * its lines exactly as written, less the fence's own indent, joined with
 * "\n", with no newline at the end. A fence left open runs to the end, as in
 * CommonMark.
 * @param {string} md
 * @returns {Part[]}
 */
export function splitFences(md) {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  /** @type {Part[]} */
  const parts = [];
  let prose = [];
  for (let i = 0; i < lines.length; i++) {
    const m = OPEN.exec(lines[i]);
    // A backtick fence's info string can't hold a backtick.
    if (!m || (m[2][0] === "`" && m[3].includes("`"))) {
      prose.push(lines[i]);
      continue;
    }
    if (prose.length) parts.push({ kind: "prose", lines: prose });
    prose = [];
    const indent = m[1].length;
    const mark = m[2];
    const tag = m[3].trim().split(/\s+/)[0].toLowerCase();
    const close = new RegExp(`^ *${mark[0] === "`" ? "`" : "~"}{${mark.length},}\\s*$`);
    const body = [];
    let j = i + 1;
    for (; j < lines.length && !close.test(lines[j]); j++) {
      // Drop up to the fence's own indent from each line, never more.
      const lead = /^ */.exec(lines[j])[0].length;
      body.push(lines[j].slice(Math.min(lead, indent)));
    }
    parts.push({ kind: "fence", tag, text: body.join("\n") });
    i = j;
  }
  if (prose.length) parts.push({ kind: "prose", lines: prose });
  return parts;
}

/** Text with every trailing newline (and a CR before one) taken off; nothing else changes. */
export function noTrailingNewline(text) {
  return String(text).replace(/[\r\n]+$/, "");
}

/** Prose lines as one paragraph: whitespace runs to one space. */
function paragraph(lines) {
  return lines.join(" ").replace(/\s+/g, " ").trim();
}

/** "`demo-app: done`" or "\"demo-app: done\"" to demo-app: done. */
function unwrap(line) {
  const t = line.trim();
  const m = /^(`+)([\s\S]*)\1$/.exec(t) ?? /^"([\s\S]*)"$/.exec(t);
  return m ? m[m.length - 1].trim() : t;
}

/** The first sentence of a paragraph, for a title. */
export function firstSentence(text) {
  const m = /^(.+?[.!?])(?=\s+[A-Z0-9`"(]|$)/.exec(text.trim());
  return (m ? m[1] : text).trim();
}

/**
 * @typedef {{ kind: "sent", line: string } | { kind: "message", text: string }} Architect
 * @typedef {{ after: number, text: string }} Wait a stop after command `after`: before the next, or after the last
 * @typedef {{
 *   app: string,
 *   title: string,
 *   summary: string,
 *   architect: Architect | null,
 *   commands: string[],
 *   waits: Wait[],
 *   after: string,
 * }} Handoff
 */

/**
 * The handoff in `md`, or null when it has no banner on its first line.
 * @param {string} md the agent's final message, raw markdown
 * @returns {Handoff | null}
 */
export function parseHandoff(md) {
  if (typeof md !== "string" || !md.trim()) return null;
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  const banner = BANNER.exec(lines[first] ?? "");
  if (!banner) return null;
  const app = banner[1].trim();
  const parts = splitFences(lines.slice(first + 1).join("\n"));

  /** @type {string[]} */
  const summary = [];
  /** @type {Architect | null} */
  let architect = null;
  /** @type {string[]} */
  const commands = [];
  /** @type {string[]} */
  let after = [];
  /** @type {Wait[]} */
  const waits = [];
  /** A wait line seen since the last command: it counts once a command follows it. @type {string[]} */
  let pending = [];
  let summaryOpen = true;
  let wantMessage = false;

  for (const part of parts) {
    if (part.kind === "fence") {
      summaryOpen = false;
      if (wantMessage) {
        architect = { kind: "message", text: noTrailingNewline(part.text) };
        wantMessage = false;
        continue;
      }
      if (SHELL.has(part.tag)) {
        const cmd = noTrailingNewline(part.text);
        // An empty block isn't a command: a wait before it still waits for the next.
        if (cmd.trim()) {
          if (pending.length && commands.length) waits.push({ after: commands.length - 1, text: pending.join(" ") });
          commands.push(cmd);
          pending = [];
          after = [];
        }
      }
      continue;
    }
    for (const line of part.lines) {
      const sent = SENT.exec(line);
      if (sent && !architect) {
        architect = { kind: "sent", line: unwrap(sent[1]) };
        summaryOpen = false;
        continue;
      }
      if (MESSAGE.test(line) && !architect) {
        wantMessage = true;
        summaryOpen = false;
        continue;
      }
      const wait = WAIT.exec(line);
      if (wait && commands.length) {
        // Before another command it's a break; after the last, a closing wait.
        const text = wait[1].replace(/\*\*\s*$/, "").trim();
        if (text) pending.push(text);
        continue;
      }
      if (summaryOpen) summary.push(line);
      else if (commands.length) after.push(line);
    }
  }

  // A wait after the last command: nothing left to hold back, but still a wait.
  if (pending.length && commands.length) waits.push({ after: commands.length - 1, text: pending.join(" ") });
  const text = paragraph(summary);
  return {
    app,
    title: firstSentence(text),
    summary: text,
    architect,
    commands,
    waits,
    after: paragraph(after),
  };
}

/**
 * The text of the last assistant message in a Claude Code transcript (JSONL),
 * or "". A partial first line (a tail read) is skipped.
 * @param {string} transcript
 */
export function lastAssistantText(transcript) {
  let out = "";
  for (const line of String(transcript ?? "").split("\n")) {
    if (!line.includes('"assistant"')) continue;
    try {
      const rec = JSON.parse(line);
      const m = rec?.message;
      if (rec?.type !== "assistant" && m?.role !== "assistant") continue;
      const c = m?.content;
      const t = typeof c === "string"
        ? c
        : Array.isArray(c)
          ? c.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n")
          : "";
      if (t.trim()) out = t;
    } catch {
      // a cut first line, or not JSON
    }
  }
  return out;
}

/**
 * The model of the last assistant record in a transcript, for people:
 * "claude-opus-5-5" is "Opus 5.5". Null when there's none.
 * @param {string} transcript
 */
export function lastModel(transcript) {
  let id = null;
  for (const line of String(transcript ?? "").split("\n")) {
    if (!line.includes('"model"')) continue;
    try {
      const m = JSON.parse(line)?.message;
      if (m?.role === "assistant" && typeof m.model === "string") id = m.model;
    } catch {
      // a cut first line, or not JSON
    }
  }
  return modelLabel(id);
}

/** "claude-opus-5-5" (or "claude-opus-5-5-20261101") to "Opus 5.5"; other ids as they are; null for none. */
export function modelLabel(id) {
  if (typeof id !== "string" || !id || id === "<synthetic>") return null;
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  if (!m) return id;
  const family = m[1][0].toUpperCase() + m[1].slice(1);
  return m[3] ? `${family} ${m[2]}.${m[3]}` : `${family} ${m[2]}`;
}
