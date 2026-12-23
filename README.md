<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/blakesteve/herdr-kessel/main/docs/assets/kessel-logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/blakesteve/herdr-kessel/main/docs/assets/kessel-logo-light.png">
    <img src="https://raw.githubusercontent.com/blakesteve/herdr-kessel/main/docs/assets/kessel-logo-light.png" alt="kessel: a K whose stem is split by a ringed planet, with a cyan streak and an orange swoosh" width="160">
  </picture>
</p>

# kessel

Every handoff an agent makes is a delivery. kessel is a Herdr
mod and a Claude Code hook: when an agent's last message is a handoff, a
toast slides in at the bottom right of Herdr. Click it and the handoff opens
whole, with its commands numbered, each one a click from the clipboard.

<p>
  <img src="docs/toast.png" alt="The toast: the newest handoff in front, its first five commands, Copy all and Open; an older handoff as a slim card behind it" width="360">
  &nbsp;
  <img src="docs/overlay.png" alt="The overlay: the handoff's title, summary and model, the message for the architect with Copy, then the numbered commands with the next one lit" width="420">
</p>

- **The toast**, one per agent, stacked, newest in front. Click it to open the
  overlay; × dismisses it, and for a few seconds **Dismissed · Undo** takes
  its place. Its rows copy too. Under the title it shows whether the agent
  messaged the architect (A) or left a message to paste (B); otherwise, the
  first two lines of the handoff's own note. It hides while the overlay is
  open, and comes back when the overlay closes with steps left; closed with
  every step copied (or a handoff with nothing to copy), the handoff is done
  and its toast stays gone; closing a page of earlier handoffs never does that. A handoff
  that arrives while the overlay is open shows in it under **Also waiting**.
- **The overlay**: the app, title, branch and time, and the handoff's note:
  everything written before the first command, its lists and bold kept,
  whole (a long one scrolls; **Show less**, or S, shortens it). The title is
  the handoff's first sentence when it fits on its line, else "Handoff",
  never a sentence cut short. Then whether
  the agent messaged the architect (A) or left a message to paste (B, with
  Copy); then the commands. Click a command to copy it and the next one lights; ↵ copies the
  next; **Copy all** joins them with ` && `. The progress bar eases to its new
  fill on each copy. Esc closes it and keeps the handoff.
- **Earlier handoffs**: every handoff is kept, so one you dismissed or
  answered comes back. **Earlier** in the overlay goes back one handoff from
  the one shown, then pages back through them, newest first, each as it was,
  with its copy progress (**Kessel: earlier handoffs** from the palette
  starts at the newest). ← and → page.
- **Space scenes**: each handoff gets one of four illustrated scenes behind
  its glass (a nebula, the Maw's black holes, a hyperspace jump, an asteroid
  run), the same one in the toast, the overlay and history. Nothing in them
  moves. **Kessel: turn space scenes off** gives plain glass.
- **Copy is exact**: the command's own text from the agent's message, never
  from the screen. A multi-line command (a heredoc commit message) stays whole.
  Nothing copied ever ends in a newline, so a paste never runs anything until
  you press Enter.

A handoff stays in the toast until you dismiss it or send that agent your
next message; it stays in earlier handoffs after that. A message another
agent sends it with `hc send` doesn't count (see [Running a team](#running-a-team)).
A turn the agent starts on its own, such as when a background task finishes,
leaves it up.

## Install

You need Herdr (the app, with `herdr-app` on your `PATH`), Node 18 or later,
and Claude Code. kessel has no dependencies and no build step.

From the [Herdr gallery](https://herdr.dev/mods/blakesteve/herdr-kessel/),
tell your agent:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: herdr.dev/mods/blakesteve/herdr-kessel
```

The gallery's usual install copies `mods/kessel/` into Herdr. kessel needs a
clone instead, for its hook and its updates, so its [`RECIPE.md`](RECIPE.md)
has the agent do the steps below, after telling you what kessel runs, what it
reaches on the network and which files it reads. The repo's root is the
gallery's folder: `mods/kessel/`, `RECIPE.md`, `preview.png` and `keys.json`
(the hotkey, merged into yours). By hand:

1. Clone it and link the mod into Herdr:

   ```sh
   git clone https://github.com/blakesteve/herdr-kessel.git
   ln -s "$PWD/herdr-kessel/mods/kessel" ~/.config/herdr-app/mods/kessel
   ```

   The mod lives in `mods/kessel/`, the folder the Herdr gallery expects. A
   link made before it moved there, to the clone's `mod`, keeps working:
   `mod` is now a link to `mods/kessel`, so that install still loads and
   updates.

2. Add the hook to `~/.claude/settings.json`, under `hooks`, twice: as one more
   `Stop` entry and one more `UserPromptSubmit` entry, beside any you have (use
   the absolute path to your clone). `Stop` saves a handoff; `UserPromptSubmit`
   clears it when you send that agent its next message.

   ```json
   "Stop": [
     {
       "hooks": [
         { "type": "command", "command": "node \"/path/to/herdr-kessel/hook/save-handoff.mjs\"", "async": true }
       ]
     }
   ],
   "UserPromptSubmit": [
     {
       "hooks": [
         { "type": "command", "command": "node \"/path/to/herdr-kessel/hook/save-handoff.mjs\"", "async": true }
       ]
     }
   ]
   ```

3. Bind the hotkey in `~/.config/herdr-app/keys.json`, in `global`:

   ```json
   "cmd-shift-o": "mod.open:kessel"
   ```

4. Press ⌘⇧O (Cmd-Shift-O, the letter) once (or run **Kessel: open the latest handoff** from the
   palette). That starts kessel's watcher, an invisible 4 px window that Herdr
   then reopens on every start. It belongs to the layout it was started in:
   switch layouts and press ⌘⇧O once there too.

kessel ships Inter (SIL OFL) in `mods/kessel/fonts/`. Herdr loads a mod's fonts when it
starts, so the toast takes Inter from the next start; until then it uses your
UI font, else Geist.

## Keys

| Key | Where | What |
| --- | --- | --- |
| ⌘⇧O (the letter O) | anywhere | Open the newest handoff; again to close it |
| ↵ | the overlay | Copy the next command; at a wait, stop once, then go on |
| ← → | earlier handoffs | Page to an earlier or later one |
| S | the overlay | Show less of a long note, or all of it again (only when it's long) |
| Esc | the overlay | Close it; the handoff stays |

⌘⇧O is free in Herdr's default keys and in herdr-scruffy's. To pick another,
change the line in `keys.json`. `kessel.next` and `kessel.all` (copy the next
command, copy all) can be bound too, for example
`"cmd-shift-;": "kessel.next"`; they act on the open overlay.

## The handoff format

kessel reads a message best when it is laid out like this. Any agent can adopt
it: put it in the agent's instructions. With several agents, only the one that
hands you commands uses the banner; see [Running a team](#running-a-team).

1. **The banner, on top:** `━━━━ HANDOFF · <app> ━━━━` on a line of its own,
   first or after an opening sentence or two (any of the first three lines
   with text, above any command). For several apps, name each:
   `━━━━ HANDOFF · demo-app + demo-api ━━━━`. The app picks the logo and the
   branch (see [How it works](#how-it-works)).
2. **One or two sentences:** what's done, plainly. The first sentence is the
   title when it fits on the header's line (about 44 letters), else the title
   reads "Handoff". Everything before the first command shows whole in the
   overlay, lists and bold included, so a warning there is never cut; a
   first sentence shown as the title isn't repeated under it.
3. **The architect, one of two:**
   - **A.** `Messaged the architect: <the exact line sent>`, when the note went
     by message already.
   - **B.** `Message for the architect:` and then the whole note in one fenced
     block tagged `text`, ready to paste.
4. **The commands:** one per fenced block tagged `bash`, in the order to run
   them. Each block's text is copied exactly as written.
   - **A wait**, where you must stop between two commands (CI must pass, a PR
     must be merged, a publish must land): one line between the two blocks,
     starting `⏸ Wait:`, saying what to wait for. The overlay and the toast
     draw it as an amber break, the commands keep their numbers across it, and **Copy all**
     and ↵ stop there (see below). A wait after the last command closes the
     list: it lights once every command is copied, and holds nothing back. A
     wait before the first command is plain text.
   - **Text to paste somewhere else** (a message to send, a note for a
     thread): its own fenced block tagged `text`, `txt`, `plaintext`,
     `markdown` or `md`, in its place among the commands. It gets a numbered
     row tagged **Text**, in plain type, and ↵ or a click copies it whole,
     exactly as written. It's never run: **Copy all** stops before it and
     copies it on its own (see below). A block tagged `text` right after
     `Message for the architect:` is the architect's note (B), not a row.
5. **One line after them**, such as what `git status --short` should print.
   The overlay shows it under the commands.

````markdown
━━━━ HANDOFF · demo-app ━━━━

The steep timer now stops at zero, and the fix is uncommitted on `demo/steep-timer`.

Messaged the architect: `demo-app: done`

```bash
cd ~/Documents/workspace/demo-app
```

```bash
git add src/timer/SteepTimer.tsx src/timer/SteepTimer.test.tsx
```

```bash
git commit -m "fix(timer): stop the steep timer at zero"
```

```bash
git push
```

`git status --short` should print nothing after the commit.
````

**Copy all** copies only the commands not copied yet, so nothing already run
runs twice. With waits it copies one stretch at a time, up to the next wait,
and its label says so ("Copy 4, to the wait"); after the wait, the next press
copies the next stretch. Once every command is copied it reads "Copied all N
✓" and copies nothing. A text block is a stretch of its own: Copy all
copies the commands up to it ("Copy 2, to the text"), then the text alone
("Copy the text"), then the commands after it, so no text reaches a shell.
A handoff whose only item is a text block offers "Copy the text". One with
nothing to copy shows no Copy all and no ↵ key. ↵ copies up to a wait,
then stops: the first press
there lights the wait ("Waiting: CI green…"), the next goes past it. Once
every command is copied, the first ↵ lights a closing wait the same way. The toast
shows each wait among its first five commands as a row in its place; while the
next command sits after a wait further down, its subtitle says what it waits on.

kessel reads the format loosely, the way agents slip from it:

- **The banner** can be drawn with other rules (`────`, `════`, `————`,
  `----`), in any case, with a colon, `•`, `|` or a spaced dash for the dot,
  with spaces missing or doubled, in bold or under a `##`. A rule of `-` or
  `=` needs three or more and a separator before the app. Apps split on `+`,
  `&`, commas and "and"; a name with a space in it ("Demo App") stays whole.
  A second banner further down adds its app to the handoff.
- **A wait written as prose:** a short line ending in a colon, right above a
  command (a block, or a line of inline code), after one, that opens with "Once", "After", "When", "As soon as",
  "Wait for" or "Then, once", or says CI or the checks pass ("Once CI is
  green:", "After the PR merges:", "CI green, then:"). It's a wait like a
  `⏸ Wait:` line, so Copy all stops there. "Here's the release:" and "Then
  run:" aren't waits.
- **Several commands in one block** each get a row: `$ ` prompts come off,
  and comment and blank lines drop. In a block with prompts, a line without
  one is output and drops too. A comment that reads as a wait (`# wait for
  CI green`) is a wait. A line continued with `\`, `&&`, `||` or `|`, a
  quote or `$(` over several lines, and a heredoc stay one command. A block
  with a loop, an `if` or a function stays one command, as written. Blocks
  tagged `sh`, `shell` or `zsh` hold commands too, and so does an untagged
  one when each line has a `$ ` prompt or starts with `git`, `gh`, `npm`,
  `npx`, `herdr-app`, `hc` or `cd` into a path.
- **A line that is only an inline command** (`` `cd ~/code/demo-app && git
  switch dev` ``, maybe after a list marker) is a command, when it starts
  with `cd` into a path from `~/` or `/`, or one of those programs. A command
  named in a sentence ("clear it with `git pull`") isn't one.

**A reply without the banner** still gets a toast when it holds a command to
run (a shell block, or a line that is only an inline command) and its session
has handed off with the banner before, by its copies in history: in practice
the architect. Any other session needs the banner, so an engineer's handback,
whose commands its architect reviews first, never shows. Its title is the
reply's first sentence, and its app is the folder its first `cd` goes into
(that folder's Herdr space name, else its repo's folder name), else the
session's folder. It's the quieter kind: it sits behind every handoff with a
banner, so it never takes the front of the toast from one. A text block in
it is left out: text alone never makes a reply a handoff. A reply with
neither a banner nor a command to run is not a handoff, and the hook writes
nothing for it.

## Running a team

kessel is built for one person running several Claude Code agents in Herdr,
each in its own pane: one **architect** and a few **engineers**. Engineers do
the work. The architect briefs them, checks what they hand back against the
code, and is the only one that hands you commands. kessel shows you one
handoff per piece of work, the architect's, ready to run.

```text
you ──brief──▶ architect (t1) ──hc send t2 "<brief>"──▶ engineer (t2)
                    ▲                                        │
                    └───────── hc send t1 "demo-app: done" ──┘
                    │
architect's reply: ━━━━ HANDOFF · demo-app ━━━━ ──▶ kessel ──▶ you run it
```

- **Only the architect's message carries the banner.** An engineer ends its
  work with a handback in the same format (the sentences, the architect
  line, the commands, the waits), but without the banner. kessel shows no
  toast for it, since its session has never handed off with the banner;
  the architect reviews it and hands the commands on under its own banner,
  so you see each piece of work once, reviewed. A reply of the architect's
  that holds a command but no banner shows as the quieter kind.
- **One banner per reply, on top.** When a reply covers several apps, name
  them all in it (`HANDOFF · demo-app + demo-api`): the toast shows each
  app's logo. Their commands share one numbered list, so put a `⏸ Wait:`
  line between them (`⏸ Wait: demo-app is pushed; next, demo-api`), and Copy
  all stops there.
- **Waits** go on their own `⏸ Wait:` line between two command blocks, or
  after the last to close the list, never inside a fence or a sentence.
- **Engineers report with `hc send`**, one short line to the architect's pane
  (`hc send t1 "demo-app: done, ready for review"`), and record it in their
  handback as `Messaged the architect: <that line>` (A). A note too long for
  one line goes in the handback as B instead.
- **A message an agent sends with `hc send` isn't your reply.** It arrives as
  `<hc from="t2">…` (a long one wrapped in a `<pasted_content …>` tag), and
  kessel leaves the receiving agent's handoff up either way; only a message
  you send it takes the toast down.
- **Check a pane before sending to it.** `hc read t1` prints its screen. `hc
  send` waits while you're typing a draft there and holds off a pane that's
  blocked (a permission prompt or another dialog); never pass `--force`,
  which types into the dialog. `hc read t2 --lines 300` prints the history
  above the screen too, for a long handback. Text on a pane's input line in `hc read` can be the client's own
  suggestion, not something you typed.
- **No agent runs a git write.** The commands come to you, and you run each
  one from kessel. That's the pattern kessel is built for; a team that lets
  agents commit can still use it for what's left.

To set one up:

1. Install kessel (above), so its hook runs for every agent.
2. Start each agent in its own Herdr pane, as Claude Code. `hc ls` lists the
   panes with their ids (`t1`, `t2`). Open each in a new Herdr pane, or start
   one with a name from a shell: `hc run --bg --no-parent --name architect claude`.
   A name works anywhere an id does.
3. Paste [docs/agents/architect.md](docs/agents/architect.md) into the
   architect's instructions and [docs/agents/engineer.md](docs/agents/engineer.md)
   into each engineer's: its `CLAUDE.md`, or the first message of its session.
   In the engineer's, replace `t1` with the architect's id or name.
4. Brief the architect. It briefs the engineers, and its handoffs reach you in
   kessel.

## How it works

- **The hook** (`hook/save-handoff.mjs`) runs when a Claude Code turn ends. It
  leaves at once outside Herdr (no `HC_TERMINAL_ID`) and in background
  sessions. It reads the turn's last assistant text (`last_assistant_message`,
  else the tail of the transcript), and when that's a handoff writes
  `~/.config/herdr-kessel/<terminal>.json` atomically: the app, title, summary
  (and the same prose with its lines kept, to draw as Markdown),
  the A line or B note, the commands, the apps with each one's folder, the
  branch, the model and the time. The banner's app decides the folder, not
  the session's: an agent's shell can sit in another app's repo, or in no
  repo. In order, the folder is the session's own when its repo's folder has
  the app's name; else the folder of the Herdr space named for the app
  (`herdr-app ls`), else of a space whose folder has its name. Names match
  apart from case, spaces and dashes, so "Game Verdict" finds a space called
  `game-verdict`. A space's folder gives way to the session's when both are
  the same repo (a subfolder or a worktree), so the branch is the one the
  agent is on. When no folder is found the handoff shows no logo and no
  branch, never the session's. One app shows its branch; several show none.
  A banner naming no app keeps the session's folder and branch. It keeps a copy in `~/.config/herdr-kessel/history/`
  (the newest 50 handoffs, none older than 30 days). When you send that agent
  a message (`UserPromptSubmit`), it removes the live file; the copy in
  history stays. A prompt herdr-scruffy types for the agent when a Run card's
  command ends (it starts `[herdr-kit] ▶ Run`) isn't a reply, so the handoff
  stays. It always exits 0, and it never blocks Claude. Everything it
  writes stays in `~/.config/herdr-kessel/`, never in the clone.
- **The mod** (`mods/kessel/`) watches that folder, and rereads it every 6
  seconds as well, since Herdr can drop a mod's folder watch as a dialog
  closes. Its watcher keeps one toast window in the bottom right in step with
  what should show, hidden while the overlay, a dialog, is open; the overlay
  rereads the folder every 2 seconds while it's open. Each toast carries a
  token the watcher keeps in Herdr's shared state, and a toast whose token
  isn't the current one closes itself: so a toast left behind when the mod
  reloads goes too, and opening the overlay clears the token.
  A handoff hides once you dismiss it or its file goes. The agent's status in
  Herdr plays no part, so a turn a background task or subagent starts doesn't
  hide it.
- **The toast makes room for Herdr's notifications.** Herdr draws its own
  notifications (an agent finished, herdr-scruffy's, any mod's `notify()`) in
  a stack in the same corner, over every window. Herdr has no way for a mod to
  see them, but `herdr-app status` lists each one, so while kessel's toast is
  open, and only then, the watcher asks: about once a second for ten seconds
  after the toast opens or an agent's status changes (when Herdr posts "agent
  finished"), and about every five seconds otherwise. A call costs about 7 ms
  of CPU, about 0.7% of one core at once a second. While notifications show,
  the toast sits just above them, never above the window's top, and fades in
  at its new spot (no fade with reduced motion). It settles back a couple of
  seconds after they clear, so it doesn't bounce between two. If
  `herdr-app` can't be run, kessel stops asking and the toast stays in its
  corner. A layout that names its own notification mod (`"toast"`) gets that
  one counted. kessel allows 70 px a notification, Herdr's own one-line card:
  a notification whose body wraps to more lines can still cover the toast's
  bottom edge. The toast can't be dragged; kessel places it.
- **Each handoff wears its apps' logos.** The tile beside a handoff is the
  repo's own icon when it has one, from each app's folder (one tile per app,
  overlapping, in the banner's order), the one herdr-scruffy's spaces list shows
  in the sidebar, and a colored letter otherwise. kessel looks for it the way
  herdr-scruffy does, in the same order: the file the `space_icons` map in
  `~/.config/herdr-kit/config.json` names for the repo; then `favicon.svg`,
  `favicon.png`, `favicon.ico`, `icon.svg` and `apple-touch-icon.png` in
  `public/`, `static/`, `app/`, `src/app/`, `web/` or the repo's root; then the
  best match among the files git tracks, skipping `docs/`, tests, `dist/`,
  `node_modules/` and the like. It copies the find into Herdr's home under the
  same name herdr-scruffy uses (`favicons/<hash>-<mtime>`), so a copy either
  made is the other's. The watcher looks at most every five minutes a folder,
  never while drawing; `"favicons": false` in that config turns logos off in
  both. Without herdr-scruffy it looks the same way, with logos on. A logo kept
  in `docs/` isn't found: name it in a `space_icons` map, a JSON file such as
  `{"~/code/site": "~/code/site/docs/assets/logo.png"}`. kessel's own
  handoffs wear kessel's mark.
- **Copy all** joins the commands with ` && `, so they run in order and stop at
  the first failure. A heredoc's closing word must stand alone on its line, so
  after a command with a heredoc the `&&` goes at the end of its `<<` line and
  the next command starts after the closing word. Bash reads that as one chain.

## Updates

kessel runs from your clone, so updating it means bringing the clone up to
date with `origin/main`. It does that for you, and only when you say so.

- **It checks quietly.** About every six hours (every hour after a failed try),
  the watcher runs one `git fetch` of `origin main` in the clone, given up after
  20 seconds. The answer is cached in `~/.config/herdr-app/data/kessel/`, so a
  Herdr start shows it without touching the network.
- **It tells you.** When `origin/main` has commits your clone doesn't, a slim
  card sits on top of the toast stack: **New shipment at the spaceport**. ×
  puts it away until a newer update arrives (or, for one it can't install,
  until your clone's standing changes). Between those checks it follows your
  clone: every 10 seconds the watcher looks at the clone's `HEAD` and its
  fetched `origin/main`. When `HEAD` moves (a branch switch, a pull, a
  commit), it checks GitHub again at once, at most once a minute, so a PR
  merged there shows on the card and the strip's button within about 10
  seconds of a `git switch main`, plus the fetch. When the last check of
  GitHub was under a minute ago (Herdr just started, or `HEAD` moved a moment
  before), the check waits for the minute to pass. When only `origin/main`
  moves (a fetch by anyone), it rereads the clone without the network.
- **It shows only an update you haven't pulled.** The card and the button
  wait on `origin/main` being ahead of your clone, and the button also on the
  clone being on `main`, clean, with no commits of its own. A clone you
  develop in rarely gets there: on a feature branch an update can't install
  (the card can show, its dialog saying why, but the button doesn't), and a
  `git pull` straight after `git switch main` brings the clone up to date
  before the watcher's next look, so neither ever shows. To get them, switch
  to `main` after a merge and don't pull: **Install update** does the pull.
- **You choose.** Click the card, kessel's **⬆ kessel** button on
  herdr-scruffy's strip (below), or run **Kessel: check for an update** to
  see what's new: the changes waiting, one line each with their PR number,
  under the maw (kessel's ringed black hole) and the commit it goes
  `from → to`, and whether Herdr needs a restart after. A merged pull
  request shows its own title, a squash commit its subject. It walks
  `origin/main`'s own history (`git log --first-parent`), so a PR's inner
  commits don't show again, and no "Merge pull request" or "Merge branch"
  line ever shows. **Install update** fast-forwards the
  clone to exactly the commit shown. Nothing installs by itself.
- **You see each step.** The dialog walks through them with a circle each,
  joined by a line: **Fetching main** again, **Making the jump** (the
  fast-forward, only if nothing moved since the dialog showed it), then
  **Reloading kessel**. A step under way has kessel's ring spinning on it.
  As it finishes, its ✓ pops in, the line to the next step fills, and the
  next step's name brightens. One that needs Herdr restarted shows ↻ with
  **Restart Herdr**. Each step stays on screen a moment at least (under a
  second), so an install that takes a quarter second still reads as a run.
- **It feels like travel.** A nebula drifts slowly behind the whole
  dialog, under glass. The jump takes about a second and a half
  (`mods/kessel/motion.js` TRAVEL):
  - **Departure** (about 0.4 s): the maw grows and slides out of the header
    past you, and the stars set off from a vanishing point.
  - **Hyperspace** (about 0.7 s): four layers of streaks, far to near, each
    set off a moment after the last and quickening. The far ones are short,
    thin and dim; the near ones long, thick and bright.
  - **Arrival** (about 0.35 s): the streaks rush on out and fade as another
    of kessel's scenes eases in from the vanishing point. The target commit
    picks it, so an update always lands at the same port, and never back at
    the maw.

  Then a brief flash, the veil over the scene lifts, the last ✓ lands, and
  the run is made over the new scene: "Run made in 2.1 s, under twelve
  parsecs." Between states the body crossfades and rises a few px; a
  failure's ! shakes once and git's words slide open. With reduced motion
  on, nothing moves or streaks: the maw crossfades to the new scene, each
  state shows as it ends, and the steps still show in turn.
- **It keeps going.** Closing the dialog doesn't stop an install. A dialog
  opened again, or reloaded by the install itself (Herdr reloads kessel when
  an update rewrites `mods/kessel/`), picks the run up where it was, jump and all.
  Enter takes the main button (not in the moment the buttons change, so a
  double press can't install by accident); Esc closes.
- **It always fits its window.** The dialog keeps one size. If an older
  kessel opened it at another size (kessel #8 reopened it, as its install
  landed, at the height its own words needed), it reopens itself at its own.
  In a window shorter than the dialog, the header gives way first, so the
  buttons always show and it can always be closed.
- **A failure says what failed.** The step that stopped shows !, the dialog
  says in plain words what happened and whether the clone changed, shows
  what git said, and offers **Try again**, which checks afresh and installs
  what it finds.
- **It only checks a kessel clone.** The repo must be the one whose
  `mods/kessel/` the link points into (through `mod`, for an older link) and
  must hold the hook, so a mod copied into a folder some other repo tracks
  (dotfiles keeping `~/.config`) is never offered an update, and neither is a
  copy outside any repo, as the gallery's usual install makes.
- **It never touches a clone that's yours to sort out.** With local changes,
  on a branch other than `main`, or with commits `main` doesn't have, it says
  so and stops, without listing commits.
- **The hook** takes the update from its next run. **The toast and overlay**
  keep their code until Herdr restarts, so when an update changes `mods/kessel/`, the
  dialog offers **Restart Herdr** (your agents keep running).

An update changes only the clone. It never edits your Claude settings or
Herdr keys; if one needs a change there, its notes say so.

To turn checks off, run **Kessel: turn update checks off** from the palette;
**Kessel: turn update checks on** brings them back. You can always update by
hand with `git pull --ff-only` in the clone.

## Releases

kessel's releases are tags, from 1.0.0, made by
[release-please](https://github.com/googleapis/release-please)
(`.github/workflows/release.yml`). Each push to `main` keeps one release
PR open, titled like "chore(main): release 1.1.0", with the next version
and its changelog, written from the Conventional Commit titles merged since
the last release. The repo squash-merges, so each PR's title is its line in
the changelog: keep it a Conventional Commits title. To release, merge that
PR (`gh pr merge --squash`): release-please tags it
(`v1.1.0`), adds the changes to `CHANGELOG.md`, sets the version in
`package.json` and publishes a GitHub release. Nothing deploys: a release
marks a point in `main` for the changelog.

- **The updater doesn't use releases.** It still compares your clone with
  `origin/main`, fetched without tags, so an open release PR shows nothing.
  Its squash is one more commit on `main`, so the update card offers it as
  one change, "chore(main): release 1.1.0", with no restart.
- **CI on the release PR may wait for approval.** release-please opens the
  PR with the workflow's own token, and GitHub doesn't start workflows for
  that token on its own. Approve the run on the PR (about 20 seconds) or merge
  without it: the PR changes only `CHANGELOG.md`,
  `.release-please-manifest.json` and `package.json`'s version, and `main`
  requires no checks.
- **Actions minutes:** the release job runs on pushes to `main` only, never
  runs tests, and takes about 15 seconds.
- **It needs one repository setting:** Settings, Actions, General, Workflow
  permissions, "Allow GitHub Actions to create and approve pull requests".

## With herdr-scruffy

kessel's look is made to sit in
[herdr-scruffy](https://github.com/ball42/herdr-scruffy) (MIT; it was called
scruffyherdr until v0.1.69), and borrows its starry glass: dark cards, a
violet accent, Inter and JetBrains Mono. kessel doesn't need it. When
herdr-scruffy is installed, kessel reads the scene's tones it publishes in
Herdr's shared state (`kit.tones`) and takes the scene's warm color for the B
accent; without it, kessel's own palette stands. kessel's space scenes are its
own, drawn in code, and stay inside its cards, so they sit beside
herdr-scruffy's background rather than over it.

### Run cards from herdr-scruffy's rail

herdr-scruffy turns the commands a Claude asks you to run into Run cards on
its rail. With herdr-scruffy v0.1.64 or later and its config `run_cards` on,
kessel offers to open them: a Claude with two or more Run cards gets a
**⤢ kessel** button on its `▶ RUNS` line, and a click opens those cards in
kessel's overlay, in the rail's order, with kessel's numbering, exact copy,
↵ and Copy all. A card that ran clean from the rail shows **ran ✓** and
counts as done, so ↵ and Copy all pass over it; a failed one shows its exit
code, and one still going shows **running**.

- kessel offers the button only while its watcher runs and herdr-scruffy is
  running: it stamps `kit.addon.runOpen` every 15 seconds and clears it when
  it stops, so the button goes within a minute of kessel stopping. Herdr keeps
  shared state across restarts, so kessel waits to see herdr-scruffy's model
  change before it offers; a model left behind by an uninstall gets no offer.
- The overlay keeps the cards it opened with, in their order, and follows
  each one's result as it runs. A card the Claude drops meanwhile stays put.
- It reads the cards from herdr-scruffy's model and never writes them.
- **Sharing your screen** (herdr-scruffy's share mode): kessel hides every
  real command. The toast drops its handoffs and the overlay says so, until
  sharing ends.
- Without herdr-scruffy, none of this runs and kessel writes none of its keys.

herdr-scruffy's own Run report (the prompt it types into a session when a
card's run ends) isn't a reply, so it doesn't clear a handoff.

### kessel's button on the strip

While an update waits, kessel can put a **⬆ kessel** button on herdr-scruffy's
strip, after `◎ focus`, with how many commits wait beside it (`+3`). A click
opens the same update dialog as the toast's card. The button shows only for an
update kessel can install (the clone on `main`, clean, with nothing of its
own, behind `origin/main`); it goes when the update is installed or pulled,
when you put the card away, and when update checks are off. A clone you keep
up to date with your own `git pull` never shows it (see
[Updates](#updates), "It shows only an update you haven't pulled").

To see it, in a clone on a feature branch whose PR was just merged, with Herdr
open for at least a minute:

```bash
git switch main
```

Don't pull. Within about 15 seconds (10 for the watcher's look, the rest for
the fetch), the toast's **New shipment at the spaceport** card and
**⬆ kessel +N** on the strip show. When the last check of GitHub was under a
minute ago, allow up to a minute and a half. `git pull`, or **Install update**
from the dialog, clears both within about 10 seconds.

herdr-scruffy draws add-on buttons only while its config lists an add-on, so
list kessel there. In `~/.config/herdr-kit/config.json`:

```json
{ "addons": ["kessel"] }
```

Keep any add-on already in the list, then rerun herdr-scruffy's
`./install.sh`. That does two things:

- herdr-signals starts reading the add-on keys, so kessel's button shows
  within 15 seconds of an update waiting.
- herdr-scruffy's layout gains a 0 px block for kessel beside the strip. kessel
  does nothing in it: no window, no second watcher. kessel's own watcher
  still runs as before and publishes the button.

kessel owns `kit.addon.buttons`: it writes that key and no other add-on key
(no badges, rows or groups). herdr-scruffy keeps one writer per key, so
kessel can run beside an add-on that writes badges and rows, such as
kit-jira, but not beside another add-on that writes buttons. kessel writes
the key only while the config lists it and it has seen herdr-scruffy's model
change since its watcher started. It stamps the button every 15 seconds while
it shows, and clears it when it goes, when kessel stops, or when the config
drops kessel. It answers only
presses of its own button made since its watcher started. Without
herdr-scruffy, kessel writes none of these keys.

## Remove it

1. Run **Kessel: stop watching for handoffs** from Herdr's palette. It closes
   the toast and the watcher, and Herdr stops reopening it.
2. Delete the `cmd-shift-o` line from `~/.config/herdr-app/keys.json`.
3. Delete kessel's `Stop` and `UserPromptSubmit` entries from
   `~/.claude/settings.json`.
4. Remove the link, the saved handoffs and the update cache:

   ```sh
   rm ~/.config/herdr-app/mods/kessel
   rm -r ~/.config/herdr-kessel ~/.config/herdr-app/data/kessel
   ```

## Development

```sh
npm test                           # node --test: every test, no dependencies
npm run coverage                   # the tests again, with coverage of every mods/kessel/ and hook/ file, and its floor
node scripts/make-scenes.mjs       # redraw mods/kessel/scenes/*.svg from code
node scripts/make-art.mjs          # redraw mods/kessel/art/*.svg (the step ring and the four layers of hyperspace streaks) from code
swift scripts/make-social-preview.swift  # macOS: redraw docs/assets/social-preview.png, the repo's 1280x640 social preview
scripts/preview/make-preview.sh    # macOS: remake preview.png, the Herdr gallery poster (the real overlay, shot in a throwaway Herdr)
npm run typecheck                  # tsc over the whole mod, against Herdr's own .d.ts files
npm run typecheck:ci               # tsc over the mod's pure modules only, as CI runs it
npm run check                      # herdr-app check on the installed mod
node scripts/check-clipboard.mjs   # in a running Herdr on macOS: every copy, byte for byte
node scripts/corpus.mjs            # this machine's replies through the parser; --pin re-pins test/fixtures/corpus/
```

### Tests

The tests use Node's own runner, so there's nothing to install. They test
kessel's decisions, not Herdr: every rule lives in a module with no Herdr
import, and a test imports it directly.

- `mods/kessel/data.js`: handoffs, copy progress, waits, dismissals, sizes.
- `mods/kessel/view.js`: what the toast and overlay say, and which row and wait are lit.
- `mods/kessel/plan.js`: what the watcher, the overlay and the update dialog decide:
  sizes, folder changes, the toast window, paging, palette commands and keys,
  and which role a copy plays.
- `mods/kessel/update.js`: the updater's checks, its install's steps, its rules and
  its dialog's words.
- `mods/kessel/place.js`: where the toast sits around Herdr's notifications, and how
  often the watcher asks how many show.
- `mods/kessel/motion.js`: the update dialog's timing.
- `mods/kessel/runcards.js`: herdr-scruffy's Run cards.
- `mods/kessel/strip.js`: kessel's button on herdr-scruffy's strip: when it shows,
  publishing and clearing it, and the presses it answers.
- `mods/kessel/look.js`, and the hook's `hook/parse.mjs` and `hook/save-handoff.mjs`.

What isn't tested is the Herdr glue: `main.js`, `ui.js`, `store.js` and
`updater.js`, which open windows, read and write shared state and files,
draw with gpui-kit, and run git. They hold no decisions of their own; that's
the rule for changing them. A change that adds one puts it in a pure module,
with a test.

`npm run coverage` counts every file under `mods/kessel/` and `hook/`. Node lists
only the files a test loads, and the glue imports Herdr's modules, which
exist only inside Herdr. So for this run alone, `test/coverage/stub-herdr.mjs`
lets Node load the glue: each Herdr name is a stub that throws if called.
Loading runs only a file's top level, so the glue's functions count as
untested rather than vanishing from the report. No test asserts through the
stubs. Read the glue's rows with that in mind: their 0% of functions is the
true figure; their line figure is only what loading runs (imports,
constants, declarations), and their branches show 100% because a function
that never runs reports none.

The run fails when coverage falls under its floor: 73% of lines, 94% of
branches, 68% of functions, across every file, the glue included. Raise the
floor when coverage rises.

**CI** (`.github/workflows/ci.yml`) runs on every pull request and every push
to `main`: `npm test`, `npm run coverage` and `npm run typecheck:ci`, on
Ubuntu 24.04 and the Node in `.nvmrc`. It can't run `herdr-app check`, which
needs Herdr, or the full `npm run typecheck`, which needs the declarations
Herdr writes on each start; run both locally before a pull request.

**Discord** (`.github/workflows/discord.yml`) posts to the project's channel
when CI finishes a push to `main`: "kessel updated" when it's green, with the
PRs merged since the last green push (or the commit's subject, for a commit
with no PR), and "CI failed on main" when it's red, with each failed job and
step. A post names the commit. The release path is kept from the shared
file, but release-please publishes with the workflow's own token, which
starts no workflow, so a release doesn't post; its squash posts as an
update with the commit's subject. The webhook is the `DISCORD_WEBHOOK_URL`
secret; without it, the workflow posts nothing and passes. `test/discord.test.mjs`
runs its real script with stand-ins for `gh` and `curl`, and needs jq 1.7.

`npm run typecheck` runs through the installed link, so the mod's
`jsconfig.json` finds `herdr.d.ts` in `~/.config/herdr-app` and the
`gpui-kit.d.ts` Herdr writes beside the mod (git-ignored; both are rewritten
on every Herdr start). It fetches TypeScript with `npx`.

`scripts/check-clipboard.mjs` feeds each fixture through the real hook, opens
the overlay, has the mod copy every command and Copy all, and compares
`pbpaste` with the fixture byte for byte. It puts your clipboard back after.

Open kessel windows don't always pick up a change to the mod (through the
link, Herdr may not see the save): after changing it, run **Kessel: stop
watching for handoffs**, close any kessel overlay, and press ⌘⇧O to start
fresh copies on the new code. Herdr also keeps a scene it has drawn: after
redrawing the scenes, restart Herdr to see them.

The update dialog's motion follows one rule, the lesson of the Landed
freeze: nothing re-arms a timer on render. Each motion is either native
(a transition, a loop or a spin, which Herdr runs only while the dialog is
drawn) or a one-shot timer set when the dialog's state changes, never in
`render`. The install's steps play from a timeline (`mods/kessel/motion.js`): what
shows at a moment is a pure function of the steps seen and the clock, the
dialog sets one timer for the next change and none once the run has landed,
and a closed dialog cancels it. The timeline is pure and tested, as is every
timing (the ranges are in `test/motion.test.mjs`).

The scenes are SVG files that `scripts/make-scenes.mjs` draws from shapes
and a seeded random generator, so they're kessel's own art under its MIT
license. Each card shows its scene under a glass at 76% opacity, and the
update dialog's body its nebula under 86%. The contrast
test checks every text color, on every layer it's drawn on, against each
scene's brightest 12 px patch (about a letter's size; a star is smaller), at
4.5:1 or better. The patches are measured by `scripts/scene-peaks.swift`
(macOS), and the test fails when a scene changes until it's measured again.

`test/layout.test.mjs` builds the toast and the overlay with `ui.js`'s own
code, through a recorder that stands in for gpui (`test/layout/gpui.mjs`), and
checks that each window kessel opens is exactly as tall as the card drawn in
it: commands, waits between and closing, the note, the architect line.

The test fixtures are invented handoffs for a made-up app, laid out as real ones are: A and B, a heredoc commit, a 120-character command, a release with two waits, a banner that isn't first, and no banner.

`test/corpus.test.mjs` holds the parser to a pinned corpus in
`test/fixtures/corpus/`: invented replies shaped like real ones, handoffs and
replies that must never toast. A change that widens or narrows what parses
changes a result there. After a deliberate change, `node scripts/corpus.mjs
--pin` rewrites `expected.json`; read its diff. `node scripts/corpus.mjs` with
no flag runs this machine's own replies, which stay out of the repo: every
handoff in `~/.config/herdr-kessel/history/` must parse to the same commands,
and the turn-final replies in `~/.claude/projects/` are counted by what they
become, a reply without the banner counted as shown only when its session
made a banner handoff earlier.

## License

MIT, © kessel contributors. Inter is © The Inter Project Authors, under the
SIL Open Font License 1.1 (`mods/kessel/fonts/OFL.txt`).
