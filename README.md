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
  overlay; × dismisses it. Its rows copy too.
- **The overlay**: the app, title, branch and time; whether the agent messaged
  the architect (A) or left a message to paste (B, with Copy); then the
  commands. Click a command to copy it and the next one lights; ↵ copies the
  next; **Copy all** joins them with ` && `. The progress bar eases to its new
  fill on each copy. Esc closes it and keeps the handoff.
- **Copy is exact**: the command's own text from the agent's message, never
  from the screen. A multi-line command (a heredoc commit message) stays whole.
  Nothing copied ever ends in a newline, so a paste never runs anything until
  you press Enter.

A handoff stays until you dismiss it or send that agent your next message.
A turn the agent starts on its own, such as when a background task finishes,
leaves it up.

## Install

You need Herdr (the app, with `herdr-app` on your `PATH`), Node 18 or later,
and Claude Code. kessel has no dependencies and no build step.

1. Clone it and link the mod into Herdr:

   ```sh
   git clone https://github.com/blakesteve/herdr-kessel.git
   ln -s "$PWD/herdr-kessel/mod" ~/.config/herdr-app/mods/kessel
   ```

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

kessel ships Inter (SIL OFL) in `mod/fonts/`. Herdr loads a mod's fonts when it
starts, so the toast takes Inter from the next start; until then it uses your
UI font, else Geist.

## Keys

| Key | Where | What |
| --- | --- | --- |
| ⌘⇧O (the letter O) | anywhere | Open the newest handoff; again to close it |
| ↵ | the overlay | Copy the next command |
| Esc | the overlay | Close it; the handoff stays |

⌘⇧O is free in Herdr's default keys and in scruffyherdr's. To pick another,
change the line in `keys.json`. `kessel.next` and `kessel.all` (copy the next
command, copy all) can be bound too, for example
`"cmd-shift-;": "kessel.next"`; they act on the open overlay.

## The handoff format

kessel shows a message only when it is laid out like this. Any agent can adopt
it: put it in the agent's instructions.

1. **The first line, alone:** the banner, with nothing above it.
   `━━━━ HANDOFF · <app> ━━━━`
2. **One or two sentences:** what's done, plainly. The first sentence is the
   toast's title.
3. **The architect, one of two:**
   - **A.** `Messaged the architect: <the exact line sent>`, when the note went
     by message already.
   - **B.** `Message for the architect:` and then the whole note in one fenced
     block tagged `text`, ready to paste.
4. **The commands:** one per fenced block tagged `bash`, in the order to run
   them. Each block's text is copied exactly as written.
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

A message without the banner is not a handoff, and the hook writes nothing for
it. Blocks tagged `sh`, `shell` or `zsh` count as commands too; untagged blocks
and other languages don't.

## How it works

- **The hook** (`hook/save-handoff.mjs`) runs when a Claude Code turn ends. It
  leaves at once outside Herdr (no `HC_TERMINAL_ID`) and in background
  sessions. It reads the turn's last assistant text (`last_assistant_message`,
  else the tail of the transcript), and when that's a handoff writes
  `~/.config/herdr-kessel/<terminal>.json` atomically: the app, title, summary,
  the A line or B note, the commands, the branch at the session's folder, the
  model and the time. When you send that agent a message (`UserPromptSubmit`),
  it removes the file. It always exits 0, and it never blocks Claude.
- **The mod** (`mod/`) watches that folder. Its watcher keeps one toast window
  in the bottom right in step with what should show; the overlay is a dialog.
  A handoff hides once you dismiss it or its file goes. The agent's status in
  Herdr plays no part, so a turn a background task or subagent starts doesn't
  hide it.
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
  until your clone's standing changes). Between fetches it follows your clone
  locally, so a pull by hand or a branch switch updates the card at once.
- **You choose.** Click the card (or run **Kessel: check for an update**) to
  see the commits waiting and whether Herdr needs a restart after. **Install
  update** fast-forwards the clone to exactly the commit shown, after checking
  again that nothing moved. Nothing installs by itself, and closing the dialog
  doesn't stop an install that has started.
- **It only checks a kessel clone.** The repo must be the one whose `mod/` the
  link points into and must hold the hook, so a mod copied into a folder some
  other repo tracks (dotfiles keeping `~/.config`) is never offered an update.
- **It never touches a clone that's yours to sort out.** With local changes,
  on a branch other than `main`, or with commits `main` doesn't have, it says
  so and stops, without listing commits.
- **The hook** takes the update from its next run. **The toast and overlay**
  keep their code until Herdr restarts, so when an update changes `mod/`, the
  dialog offers **Restart Herdr** (your agents keep running).

An update changes only the clone. It never edits your Claude settings or
Herdr keys; if one needs a change there, its notes say so.

To turn checks off, run **Kessel: turn update checks off** from the palette;
**Kessel: turn update checks on** brings them back. You can always update by
hand with `git pull --ff-only` in the clone.

## With scruffyherdr

kessel's look is made to sit in [scruffyherdr](https://github.com/ball42/scruffyherdr)
(MIT), and borrows its starry glass: dark cards, a violet accent, Inter and
JetBrains Mono. kessel doesn't need it. When scruffyherdr is installed, kessel
reads the scene's tones it publishes in Herdr's shared state (`kit.tones`) and
takes the scene's warm color for the B accent; without it, kessel's own
palette stands.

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
npm test                           # node --test: the parser, the hook, copy, Copy all, the updater
npm run typecheck                  # tsc over the mod, against Herdr's own .d.ts files
npm run check                      # herdr-app check on the installed mod
node scripts/check-clipboard.mjs   # in a running Herdr on macOS: every copy, byte for byte
```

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
fresh copies on the new code.

The test fixtures are invented handoffs for a made-up app, laid out as real ones are: A and B, a heredoc commit, a 120-character command, a banner that isn't first, and no banner.

## License

MIT, © kessel contributors. Inter is © The Inter Project Authors, under the
SIL Open Font License 1.1 (`mod/fonts/OFL.txt`).
