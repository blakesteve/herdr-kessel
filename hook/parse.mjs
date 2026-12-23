// Reads an agent's final message and, when it is a handoff, takes it apart.
// Pure: no I/O, so the tests and the hook share it.
//
// A handoff is laid out so (README, "The handoff format"):
//
//   ━━━━ HANDOFF · <app> ━━━━          among the first BANNER_LINES lines
//   One or two sentences on what's done.
//   Messaged the architect: <line>     (A) or
//   Message for the architect:         (B) then a fenced `text` block
//   ```bash  one command per block, in order  ```
//   ⏸ Wait: what to wait for         (optional) between two command blocks,
//                                      or after the last
//   One line on what `git status --short` should print.
//
// The format is read loosely, as agents write it: the banner a line or two
// down, other rules and separators, several commands in one block, a wait
// written as "Once CI is green:". A reply with no banner is a handoff too
// when it holds a command to run (a shell block, or a line that is only an
// inline command): `banner` is false on one. A reply with neither is never one.

/**
 * How many non-empty lines from the top the banner may sit on. Agents open
 * with a sentence or two now and then ("Here are the release steps."), and
 * the banner follows; a banner further down is a section inside a longer
 * reply, not its start.
 */
export const BANNER_LINES = 3;

/** Characters a banner's rules are drawn with: heavy and light box rules, dashes, equals. */
const RULE_CH = "━─═▬—–=\\-";
const LEAD_RULE = new RegExp(`^([${RULE_CH}]{2,})\\s*handoff(?![\\p{L}\\p{N}_])(.*)$`, "iu");
const TAIL_RULE = new RegExp(`(?:\\s*[━─═▬]+|\\s+[—–=\\-]+)\\s*$`, "u");
const SENT = /^\s*(?:\*\*)?Messaged the architect:(?:\*\*)?\s*(.*)$/;
const MESSAGE = /^\s*(?:\*\*)?Message for the architect:(?:\*\*)?\s*$/;
/** A wait between two command blocks: "⏸ Wait: CI green on the PR". */
const WAIT = /^\s*(?:\*\*)?⏸️?\s*Wait:(?:\*\*)?\s*(.*?)\s*$/;
const OPEN = /^( *)(`{3,}|~{3,})(.*)$/;
/** Fence tags that hold commands for the shell. */
const SHELL = new Set(["bash", "sh", "shell", "zsh"]);
/** Fences that may hold commands: untagged, or a terminal session. Their commands must look like ones (RUNNERS). */
const MAYBE_SHELL = new Set(["", "console", "shell-session", "terminal"]);
/** Fence tags that hold text to paste somewhere else (a message, a note): copied whole, never run. */
const TEXT = new Set(["text", "txt", "plaintext", "markdown", "md"]);
/**
 * Programs a command in an untagged fence, or a line of inline code, may start
 * with. `cd` counts only into a path from `~/` or `/`.
 */
export const RUNNERS = ["git", "gh", "npm", "npx", "herdr-app", "hc"];
const RUNNER = new RegExp(`^(?:cd\\s+[~/]|(?:${RUNNERS.join("|")})(?:\\s|$))`);
/** A line that is only an inline command: `git switch dev`, maybe after a list marker. */
const INLINE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(`{1,2})\s*([^`]+?)\s*\1\s*$/;
/** Shell words that open a block spanning lines: such a fence stays one command. */
const COMPOUND = /^\s*(?:for|while|until|if|case|select|function)\b|^\s*[\w-]+\s*\(\)|^\s*[{(]\s*$/;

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

/**
 * Lines kept as written, less blank lines at either end and runs of them
 * inside: a block of Markdown.
 * @param {string[]} lines
 */
function block(lines) {
  return lines.join("\n").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * A title from the prose's lines: the first sentence of its first line, so
 * a line introducing a list ("…all four are fixed:") never runs into it.
 * @param {string[]} lines
 */
function titleOf(lines) {
  const mark = /^\s*(?:[-*+]\s+|\d+[.)]\s+|#{1,6}\s+)/;
  const start = lines.findIndex((l) => l.trim());
  if (start < 0) return "";
  // A list item or heading first is a title alone; else the first paragraph,
  // to a blank line or a list, so a sentence wrapped over lines stays whole.
  if (mark.test(lines[start])) return firstSentence(lines[start].replace(mark, ""));
  const para = [];
  for (const l of lines.slice(start)) {
    if (!l.trim() || mark.test(l)) break;
    para.push(l.trim());
  }
  return firstSentence(para.join(" "));
}

/** The first sentence of a paragraph, for a title. */
export function firstSentence(text) {
  const m = /^(.+?[.!?])(?=\s+[A-Z0-9`"(]|$)/.exec(text.trim());
  return (m ? m[1] : text).trim();
}

/**
 * A banner line's app text ("" when it names none), or null when the line
 * isn't a banner. A banner starts with a rule of two or more, then HANDOFF in
 * any case; the app follows a separator (· • : | or a spaced dash), and a
 * rule may close it. A Markdown heading mark or bold around it is allowed.
 * An ASCII rule ("--", "==") needs three or more, and a separator before the app.
 * @param {string} line @returns {string | null}
 */
export function bannerApp(line) {
  let t = String(line).trim().replace(/^#{1,6}\s+/, "");
  t = t.replace(/^(\*\*|__)(.*?)\1?$/, "$2").replace(/(\*\*|__)$/, "").trim();
  const m = LEAD_RULE.exec(t);
  if (!m) return null;
  const ascii = /^[=-]+$/.test(m[1]);
  if (ascii && m[1].length < 3) return null;
  const rest = m[2].replace(TAIL_RULE, "");
  const sep = /^\s*(?:[·•:|]|[—–-](?=\s))\s*/u.exec(rest);
  let app;
  if (sep) app = rest.slice(sep[0].length);
  else if (!rest.trim()) app = "";
  else if (!ascii && /^\s/.test(rest)) app = rest;
  else return null;
  return app.replace(/[*`]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * The apps a banner names, in its order: "kessel + game-verdict", "a, b and c",
 * "a & b". A name with a space in it ("Game Verdict") stays whole. No repeats.
 * @param {string} app @returns {string[]}
 */
export function splitApps(app) {
  /** @type {string[]} */
  const out = [];
  for (const name of String(app).split(/\s*(?:\+|&|,|\band\b)\s*/i)) {
    const n = name.trim();
    if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n);
  }
  return out;
}

/**
 * Whether a prose line directly above a command reads as a wait: short, ends
 * in a colon, and opens with once, after, when, as soon as or wait for/until
 * ("Once CI is green:", "After the PR merges:"), or says CI or the checks
 * pass ("CI green, then:"). "Here's the release:", "Then run:" and "Now that
 * #7 is merged:" are not waits.
 * @param {string} line @returns {boolean}
 */
export function proseWait(line) {
  const t = String(line).trim().replace(/^(?:[-*+]\s+|\d+[.)]\s+)/, "").replace(/\*\*|__/g, "").trim();
  if (!t.endsWith(":") || t.length > 80) return false;
  const body = t.slice(0, -1);
  return /^(?:once|after|when|as soon as|wait(?:ing)? (?:for|until|on)|then,? (?:once|after|when))\b/i.test(body)
    || /\b(?:CI|checks?)\b.*\b(?:green|pass(?:es|ed)?|done|finish(?:es|ed)?)\b/i.test(body);
}

/**
 * The shell state after `line`, from `st`: an open quote (', " or `), and how
 * many parentheses are open (`$(`, `(`). A comment ends the scan.
 * @param {string} line @param {{ quote: string, depth: number }} st
 * @returns {{ quote: string, depth: number }}
 */
function scan(line, st) {
  let { quote: q, depth } = st;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q === "'") { if (c === "'") q = ""; continue; }
    if (q === '"' || q === "`") {
      if (c === "\\") i++;
      else if (c === q) q = "";
      else if (q === '"' && c === "$" && line[i + 1] === "(") { depth++; i++; }
      else if (q === '"' && c === ")" && depth > 0) depth--;
      continue;
    }
    if (c === "\\") i++;
    else if (c === "'" || c === '"' || c === "`") q = c;
    else if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) break;
  }
  return { quote: q, depth };
}

/** A heredoc a line opens (`<<EOF`, `<<-'EOF'`), not a here-string (`<<<`) or a shift (`1<<N`). */
const HEREDOC = /(?:^|[\s|;&(])<<(?!<)(-?)\s*(['"]?)([A-Za-z_][\w-]*)\2/;
/** A line that ends wanting the next: a backslash, &&, || or a pipe. */
const GOES_ON = /(\\|&&|\|\||\|)\s*$/;

/**
 * @typedef {{ kind: "command", text: string } | { kind: "wait", text: string }} FenceItem
 */

/**
 * A fence's text as commands, each one row, and the waits written between
 * them as comments (`# wait for CI`, `# ⏸ once CI is green`). `$ ` prompts come
 * off; other comments and blank lines drop; in a block with prompts, a line
 * without one is output and drops too. A line continued with `\`, &&, || or
 * a pipe, an open quote or `$(`, and a heredoc each keep their lines
 * together. A block with a loop, an if or a function stays one command.
 * @param {string} text @returns {FenceItem[]}
 */
export function fenceItems(text) {
  const lines = noTrailingNewline(text).split("\n");
  const prompted = lines.some((l) => /^\s*\$\s+/.test(l));
  /** @type {FenceItem[]} */
  const out = [];
  /** @type {string[]} */
  let cur = [];
  let st = { quote: "", depth: 0 };
  /** @type {{ end: string, dash: boolean } | null} */
  let doc = null;
  const open = () => Boolean(st.quote) || st.depth > 0;
  const flush = () => {
    if (cur.length) out.push({ kind: "command", text: cur.join("\n") });
    cur = [];
  };
  for (const raw of lines) {
    if (doc) {
      cur.push(raw);
      if ((doc.dash ? raw.replace(/^\t+/, "") : raw) === doc.end) {
        doc = null;
        if (!open() && !GOES_ON.test(cur[cur.length - 2] ?? "")) flush();
      }
      continue;
    }
    if (cur.length && (open() || GOES_ON.test(cur[cur.length - 1]))) {
      cur.push(raw);
    } else {
      flush();
      const hasPrompt = /^\s*\$\s+/.test(raw);
      const line = raw.replace(/^\s*\$\s+/, "");
      if (!line.trim()) continue;
      const comment = /^\s*#\s*(.*)$/.exec(line);
      if (comment) {
        if (out.some((x) => x.kind === "command") && commentWait(comment[1])) out.push({ kind: "wait", text: comment[1].replace(/^⏸\uFE0F?\s*/, "").replace(/^wait:\s*/i, "").replace(/:\s*$/, "").trim() });
        continue;
      }
      if (prompted && !hasPrompt) continue;
      if (COMPOUND.test(line)) return [{ kind: "command", text: noTrailingNewline(text) }];
      cur.push(line);
    }
    const last = cur[cur.length - 1];
    st = scan(last, st);
    // A heredoc inside "$(…)" counts too: the substitution is shell again.
    const here = st.quote && !st.depth ? null : HEREDOC.exec(last);
    if (here) { doc = { end: here[3], dash: here[1] === "-" }; continue; }
    if (!open() && !GOES_ON.test(last)) flush();
  }
  flush();
  return out;
}

/** Whether a comment in a fence is a wait: ⏸ or "Wait", or a line that reads as one with a colon. @param {string} t */
function commentWait(t) {
  return /^(?:⏸|wait\b)/i.test(t) || proseWait(t.endsWith(":") ? t : `${t}:`);
}

/** A fence's commands alone (fenceItems). @param {string} text @returns {string[]} */
export function commandsIn(text) {
  return fenceItems(text).filter((x) => x.kind === "command").map((x) => x.text);
}

/**
 * What a fence holds: commands and the waits between them, or nothing. A
 * shell fence's are its own; an untagged or terminal-session fence counts
 * only when each line opens with a `$ ` prompt or a known runner, so output
 * and examples stay prose.
 * @param {string} tag @param {string} text @returns {FenceItem[]}
 */
function fenceOf(tag, text) {
  if (SHELL.has(tag)) return fenceItems(text);
  if (!MAYBE_SHELL.has(tag)) return [];
  const heads = noTrailingNewline(text).split("\n").filter((l) => l.trim() && !/^\s*#/.test(l));
  if (!heads.length) return [];
  const prompted = heads.every((l) => /^\s*\$\s+/.test(l));
  const items = fenceItems(text);
  const cmds = items.filter((x) => x.kind === "command");
  return prompted || (cmds.length && cmds.every((c) => RUNNER.test(c.text))) ? items : [];
}

/**
 * The command on a line that is only inline code, or null: `cd ~/x && git
 * switch dev`, starting with `cd` into a path from ~/ or /, or a known
 * runner. A command named in a sentence ("pull it with `git pull`") isn't one.
 * @param {string} line @returns {string | null}
 */
export function inlineCommand(line) {
  const m = INLINE.exec(String(line));
  return m && RUNNER.test(m[2]) ? m[2] : null;
}

/**
 * The folder a command first moves into (`cd ~/x && …`), as written, or null.
 * @param {string} command @returns {string | null}
 */
export function cdTarget(command) {
  const m = /^\s*cd\s+("[^"]+"|'[^']+'|[^\s;&|]+)/.exec(String(command ?? ""));
  return m ? m[1].replace(/^(["'])(.*)\1$/, "$2") : null;
}

/**
 * @typedef {{ kind: "sent", line: string } | { kind: "message", text: string }} Architect
 * @typedef {{ after: number, text: string }} Wait a stop after command `after`: before the next, or after the last
 * @typedef {{
 *   app: string,
 *   apps: string[],
 *   banner: boolean,
 *   title: string,
 *   summary: string,
 *   intro: string,
 *   architect: Architect | null,
 *   commands: string[],
 *   kinds?: ("command" | "text")[],
 *   waits: Wait[],
 *   after: string,
 * }} Handoff
 *   `commands` holds every item to copy, in order. `kinds`, aligned with
 *   it, is there only when one of them is a text block; without it, all
 *   are commands. `summary` is the prose before the commands as one line;
 *   `intro` is the same prose with its lines kept (list items, bold,
 *   paragraphs), to draw as Markdown.
 */

/**
 * The handoff in `md`, or null when it is none: no banner among its first
 * BANNER_LINES non-empty lines (above any fence), and no command to run.
 * With a banner, a fence tagged as text (TEXT) is an item too, kept whole;
 * without one it's nothing, so text alone never makes a reply a handoff.
 * @param {string} md the agent's final message, raw markdown
 * @returns {Handoff | null}
 */
export function parseHandoff(md) {
  if (typeof md !== "string" || !md.trim()) return null;
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  let at = -1;
  let app = "";
  for (let i = 0, seen = 0; i < lines.length && seen < BANNER_LINES; i++) {
    if (!lines[i].trim()) continue;
    if (OPEN.test(lines[i])) break;
    const a = bannerApp(lines[i]);
    if (a !== null) { at = i; app = a; break; }
    seen++;
  }
  const banner = at >= 0;
  const apps = banner ? splitApps(app) : [];
  // Lines above the banner are an opening the summary leads with.
  const parts = splitFences(lines.filter((_, i) => i !== at).join("\n"));

  /** @type {string[]} */
  const summary = [];
  /** @type {Architect | null} */
  let architect = null;
  /** @type {string[]} */
  const commands = [];
  /** @type {("command" | "text")[]} */
  const kinds = [];
  /** @type {string[]} */
  let after = [];
  /** @type {Wait[]} */
  const waits = [];
  /** A wait line seen since the last command: it counts once a command follows it. @type {string[]} */
  let pending = [];
  let summaryOpen = true;
  let wantMessage = false;
  /** @param {string[]} cmds @param {"command" | "text"} [kind] */
  const add = (cmds, kind = "command") => {
    if (!cmds.length) return;
    if (pending.length && commands.length) waits.push({ after: commands.length - 1, text: pending.join(" ") });
    commands.push(...cmds);
    kinds.push(...cmds.map(() => kind));
    pending = [];
    after = [];
  };

  for (let k = 0; k < parts.length; k++) {
    const part = parts[k];
    if (part.kind === "fence") {
      summaryOpen = false;
      if (wantMessage) {
        architect = { kind: "message", text: noTrailingNewline(part.text) };
        wantMessage = false;
        continue;
      }
      if (TEXT.has(part.tag)) {
        if (banner && part.text.trim()) add([noTrailingNewline(part.text)], "text");
        continue;
      }
      // An empty block isn't a command: a wait before it still waits for the next.
      for (const item of fenceOf(part.tag, part.text)) {
        if (item.kind === "command") add([item.text]);
        else if (item.text) pending.push(item.text);
      }
      continue;
    }
    // A prose line right above a command (a block of them, or a line of inline code) may read as a wait.
    const next = parts[k + 1];
    const lastLine = next?.kind === "fence" && !wantMessage && fenceOf(next.tag, next.text).some((x) => x.kind === "command")
      ? part.lines.findLastIndex((l) => l.trim() !== "")
      : -1;
    /** @param {number} i */
    const aboveInline = (i) => {
      const j = part.lines.findIndex((l, n) => n > i && l.trim() !== "");
      return j > 0 && inlineCommand(part.lines[j]) !== null;
    };
    part.lines.forEach((line, i) => {
      // A second banner further down adds its apps: one reply for several.
      const more = banner ? bannerApp(line) : null;
      if (more) {
        for (const a of splitApps(more)) if (!apps.some((x) => x.toLowerCase() === a.toLowerCase())) apps.push(a);
        return;
      }
      const sent = SENT.exec(line);
      if (sent && !architect) {
        architect = { kind: "sent", line: unwrap(sent[1]) };
        summaryOpen = false;
        return;
      }
      if (MESSAGE.test(line) && !architect) {
        wantMessage = true;
        summaryOpen = false;
        return;
      }
      const wait = WAIT.exec(line);
      if (wait && commands.length) {
        // Before another command it's a break; after the last, a closing wait.
        const text = wait[1].replace(/\*\*\s*$/, "").trim();
        if (text) pending.push(text);
        return;
      }
      if ((i === lastLine || aboveInline(i)) && commands.length && !pending.length && proseWait(line)) {
        pending.push(line.trim().replace(/\*\*|__/g, "").replace(/^(?:[-*+]\s+|\d+[.)]\s+)/, "").replace(/:\s*$/, ""));
        return;
      }
      const inline = inlineCommand(line);
      if (inline) {
        summaryOpen = false;
        add([inline]);
        return;
      }
      if (summaryOpen) {
        // Without a banner the summary is the opening paragraph alone.
        if (!banner && summary.some((l) => l.trim()) && !line.trim()) summaryOpen = false;
        else summary.push(line);
      } else if (commands.length) after.push(line);
    });
  }

  if (!banner && !commands.length) return null;
  // A wait after the last command: nothing left to hold back, but still a wait.
  if (pending.length && commands.length) waits.push({ after: commands.length - 1, text: pending.join(" ") });
  const text = paragraph(summary);
  return {
    app: apps.join(" + "),
    apps,
    banner,
    title: titleOf(summary),
    summary: text,
    intro: block(summary),
    architect,
    commands,
    ...(kinds.includes("text") ? { kinds } : {}),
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
