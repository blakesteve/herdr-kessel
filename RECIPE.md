# kessel

When an agent ends its turn on a handoff (a message that opens with a `━━━━ HANDOFF · <app> ━━━━` banner and lists the commands to run), a toast slides in at the bottom right of Herdr. It shows the first five commands, each a click from the clipboard, with Copy all and Open. Open shows the whole handoff: its note, whether the agent messaged its architect, and every command numbered, with the next one to run lit. Every handoff is kept, so a dismissed one comes back from Earlier. This is a piece added to the person's current layout, not a whole window, and it comes with a Claude Code hook that saves the handoffs.

![kessel](preview.png)

This file is the brief: enough to build kessel from an empty folder. The files beside it (`mods/kessel/`, `hook/`, `keys.json`) are one build of it. Installing it is not a plain copy: see Watch out, "Install it from a clone".

## What you see

- **The toast**, bottom right, 460px wide, 24px from the right edge and 40px above the bottom, over every window. Nothing is added to the layout. One card per agent with a handoff, newest in front; older ones are slim cards behind it.
- **A card**: a 32px header with the space's logo (the repo's own icon, else a colored letter tile), the handoff's first sentence as its title, the app and the time (`lighthouse · done 9:52 AM`) and ×. Under it, either `Messaged the architect <line>` with a green ✓, or the agent's message to paste, or the first two lines of its note. Then up to five command rows, 40px each with 6px gaps, in a monospace face on a faint well, each numbered, copied ones with a green ✓ and `copied`. A wait between two commands is its own slimmer row, 30px, with ⏸, `Wait:` and what to wait for, in amber. `+N more` when there are more than five. Last, a 42px row of two buttons: **Copy all** (violet `#7b68ff`, white text) and **Open ⤢**.
- **The overlay**, opened from a card, 720px wide and as tall as its content, centered: the app's tile, the title and `app · branch · time`, the note (three lines, then **Show all**), the architect line or the message with its own Copy, `RUN THESE · 3 OF 6` over a 3px progress bar in violet, then every command as a 44px row (the next one outlined in violet with `copy`), waits as 36px amber rows, a line the agent wrote after the commands, and a footer: **Copy all** (or `Copy 2, to the wait`), a hint, `↵ copy next` and `later`. **Earlier** pages back through past handoffs.
- **Colors**: kessel's own night palette: card `#100e1c` at 97%, text `#ece9f7`, soft `#d9d4ea`, muted `#a7a1bd`, accent `#8b7bff`, borders white at 7–8%. Text is Inter (shipped in `mods/kessel/fonts/`), commands in the theme's monospace face. With herdr-scruffy running, its scene's accent tints the accent.
- **A space scene** behind each card's glass, one of four (Nebula, The Maw, Hyperspace, Asteroid run, from `mods/kessel/scenes/`), the same one for that handoff everywhere. Nothing in them moves.
- **The update card**, when the clone is behind `origin/main`: a slim card on top of the stack, **New shipment at the spaceport** · `Update · 2 changes`. Its dialog lists the changes with their PR numbers, `from → to`, and **Install update**.

## How it behaves

- kessel follows handoffs, not agent statuses: working, blocked, done and idle change nothing. A handoff shows when the hook saves one and stays until it's dismissed or the person sends that agent their next message. A message another agent sends with `hc send`, or a prompt a tool types for the agent, doesn't clear it.
- **Clicks**: a command row copies that command and the next one lights; **Copy all** copies every command joined with ` && `, stopping at the first wait; the card opens the overlay; × dismisses, and for a few seconds **Dismissed · Undo** takes its place. Copy is the command's own text from the message, never from the screen, and never ends in a newline, so a paste runs nothing until Enter.
- **Keys**: `cmd-shift-o` (from `keys.json`) opens the newest handoff and closes it again. In the overlay, Enter copies the next command (at a wait it stops once, then goes on), S shows all of a long note, ← and → page through earlier handoffs, Esc closes and keeps the handoff.
- **Palette**: Kessel: open the latest handoff, earlier handoffs, stop watching for handoffs, check for an update, turn update checks off or on, turn space scenes off or on.
- **Motion**: the toast slides in and fades; the progress bar eases to its new fill on each copy; the update dialog's install plays a short hyperspace jump. Reduced motion (macOS) turns all of it into crossfades.
- **Room for notifications**: while the toast is open, it moves up above Herdr's own notifications in the same corner, and settles back a couple of seconds after they clear.
- **Updates**: about every six hours (hourly after a failed try), when the clone's `HEAD` moves, and on **Kessel: check for an update**, kessel fetches `origin main` and shows the update card when the clone, on `main` and clean, is behind. Nothing installs until **Install update**, which fast-forwards the clone.

## Built from

- **One mod**, `mods/kessel/`, `place: "none"`, its `mod.json` declaring a 2×2px popup and the palette entries above. The first open starts an invisible watcher window that Herdr reopens on every start; the watcher opens the toast as its own overlay window, sized from the same constants the view draws with (`data.js` `TOAST`, `OVERLAY`), and the overlay as a dialog.
- **The hook**, `hook/save-handoff.mjs` with `hook/parse.mjs`: a Claude Code `Stop` and `UserPromptSubmit` hook, Node 18 or later, no dependencies. On `Stop` it reads the turn's last assistant text, parses the banner, note, architect line, commands (one fenced `bash` block each) and `⏸ Wait:` lines, and writes `~/.config/herdr-kessel/<terminal>.json` atomically, with a copy in `history/` (the newest 50, none older than 30 days). On a person's `UserPromptSubmit` it removes the live file. It runs only inside Herdr (`HC_TERMINAL_ID`), skips background sessions and always exits 0.
- **The view** uses `gpui-kit` and `gpui-base`, `theme()`, `fonts()` and `settings()`. Pure modules hold every decision (`data.js`, `view.js`, `plan.js`, `place.js`, `motion.js`, `update.js`, `strip.js`, `runcards.js`, `look.js`) and have tests; `main.js`, `ui.js`, `store.js`, `updater.js` and `icons.js` do the I/O.
- **Herdr functions**: `readTextFile`, `writeTextFile`, `exec`, `run` (`app.restart`), `openOverlay`, `closeOverlay`, `shared` and `setShared` (copy progress, dismissals, the update answer), `nextCommand` for the palette, `cx.write_to_clipboard`.
- **Programs it runs**: `git` (in the clone: `fetch`, `rev-list`, `status`, `log`, `diff`, `merge --ff-only`; in each space's folder: `rev-parse` and `ls-files` to find its logo), `/bin/sh` with `stat`, `cp`, `sips`, `mkdir`, `mv` and `rm` to copy a logo into Herdr's home, `herdr-app status` (through `env`) to see Herdr's notifications, `env` to run git without prompts, `defaults read com.apple.universalaccess reduceMotion`, and `find`, `mkdir` and `rmdir` for the update lock.
- **Art**: `mods/kessel/scenes/*.svg` (four scenes, drawn by `scripts/make-scenes.mjs`), `mods/kessel/art/` (the update dialog's ring, the jump's streaks, kessel's mark), Inter in `mods/kessel/fonts/` (SIL OFL). `preview.png` is the real overlay, shot in a throwaway Herdr over an invented handoff, with the four scenes, laid out by `scripts/preview/make-preview.sh`.

## Watch out

- **Install it from a clone, not a copy.** The gallery's usual install copies `mods/kessel/` into Herdr, which loads the mod but leaves out the hook, so no handoff ever shows, and leaves out updates, which need a git clone. Do this instead, after telling the person what's below:
  1. `git clone https://github.com/blakesteve/herdr-kessel.git` into a folder the person picks (for example `~/code/herdr-kessel`), and link the mod: `ln -s <clone>/mods/kessel ~/.config/herdr-app/mods/kessel`. If `kessel` is taken there, stop and ask: the updater finds the clone through that exact name.
  2. In `~/.claude/settings.json`, under `hooks`, add one more entry to `Stop` and one more to `UserPromptSubmit`, beside any already there, each `{ "hooks": [ { "type": "command", "command": "node \"<clone>/hook/save-handoff.mjs\"", "async": true } ] }`, with the clone's absolute path. Keep the file valid JSON and every existing hook.
  3. Merge `keys.json` into `~/.config/herdr-app/keys.json`; ask before replacing a `cmd-shift-o` already bound.
  4. `herdr-app check <clone>/mods/kessel`, then `mod.open kessel` once to start the watcher. Herdr loads Inter at its next start.
- **Tell the person before adding it**: kessel runs programs (`git`, `env`, `/bin/sh` with `stat`, `cp`, `sips`, `mkdir`, `mv` and `rm`, `herdr-app`, `defaults`, `find`, `rmdir`). It reaches the network only through `git fetch` of `origin main` in its own clone (GitHub): about every six hours (hourly after a failed try), when the clone's `HEAD` moves, and on **Kessel: check for an update**; **Kessel: turn update checks off** stops that. **Install update** runs `git merge --ff-only` in the clone. kessel itself runs no `hc` and no `git pull`.
- **Files outside its folder**: the hook writes `~/.config/herdr-kessel/` (the live handoff per terminal and `history/`) and reads the agent's transcript and the session folder's `.git/HEAD`; the mod reads `~/.config/herdr-kessel/`, the clone (through git), each space's repo (to find its logo), `~/.config/herdr-kit/config.json` and its `space_icons` map when herdr-scruffy is installed, and the current layout in Herdr's `layouts/`; it writes logo copies to Herdr's `favicons/` and its update answer and lock to Herdr's `data/kessel/`.
- **Only Claude Code's handoffs show**, as the hook is Claude Code's. Another agent needs its own hook writing the same file. A message shows only when it follows the handoff format in the README: the banner alone on the first line, one fenced `bash` block per command.
- Herdr's notifications can't be seen by a mod, so kessel polls `herdr-app status` while the toast is open; it assumes 70px per notification, and one that wraps can cover the toast's bottom edge.
- The update card and the strip button show only while the clone sits on `main`, clean, behind `origin/main`. A clone someone develops in and pulls by hand never shows them.
- A watcher that started before the mod's files changed keeps running the old code until **Kessel: stop watching for handoffs** and `cmd-shift-o`, or a Herdr restart.
- Follow the installed `herdr.d.ts` and `gpui-kit.d.ts`; never modify shipped mods.

## Done when

- `herdr-app check mods/kessel` passes, and `npm test` passes in the clone.
- A Claude Code turn in a Herdr terminal that ends on a handoff writes `~/.config/herdr-kessel/<terminal>.json`, and the toast shows within a second, with the message's first sentence as its title and its commands numbered.
- Clicking a command row puts exactly that command on the clipboard, with no trailing newline, and the next row lights; **Copy all** stops at the first `⏸ Wait:`.
- `cmd-shift-o` opens the overlay; Enter copies the next command; Esc closes it and the toast stays.
- × dismisses, **Undo** brings it back, and **Earlier** shows it again after the person's next message clears it.
- A message from another agent through `hc send` leaves the toast up; the person's own next message takes it down.
- In a clone on `main` one commit behind `origin/main`, the update card shows within about 15 seconds of the switch to `main`, and **Install update** fast-forwards it.
