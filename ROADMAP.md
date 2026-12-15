# Roadmap

| What | State |
|---|---|
| The first version: the Stop hook, the toast, the overlay, exact copy and Copy all, ⌘⇧O | Merged in #1 |
| A handoff stays until you dismiss it or send its agent a message (the hook on `UserPromptSubmit`); American English; the hotkey named as the letter O | Merged in #2 |
| An updater in kessel's own voice: a quiet check of `origin/main`, a card on the toast stack, a dialog with the commits waiting, a fast-forward install under a lock with a recheck, and a restart offered only when `mod/` changed | Merged in #3 |
| The overlay's progress bar eases to its new fill on each copy (250 ms, ease-out), and jumps when the system asks for reduced motion | Merged in #3 |
| Earlier handoffs: every handoff kept in `~/.config/herdr-kessel/history/` (newest 50, 30 days), paged in the overlay with its copy progress; Undo for a few seconds after a dismissal | Merged in #4 |
| Four illustrated space scenes drawn in code behind the toast and overlay glass, one per handoff, text at 4.5:1 or better; a palette switch for plain glass | Merged in #4 |
| Waits between commands: a `⏸ Wait:` line becomes a highlighted break; ↵ and Copy all stop at it; the toast says what it waits on | Merged in #5 |
| scruffyherdr's Run report (`[herdr-kit] ▶ Run`) no longer clears a handoff as if it were a reply | Merged in #5 |
| scruffyherdr's rail opens a Claude's Run cards in kessel (⤢ kessel, scruffyherdr v0.1.64): ran-clean cards ticked, failures with their exit code, commands hidden in share mode | Merged in #6 |
| Honest coverage of every `mod/` and `hook/` file with a floor, the views' decisions moved into tested pure modules, and CI on every pull request | Merged in #7 |
| A long note in the overlay is cut with an ellipsis and opens with Show all (or S); the toast shows the handoff's own words when no architect line applies, never "No note for the architect" | Merged in #8 |
| A ⬆ kessel button on herdr-scruffy's strip while an update waits and the clone, on `main`, hasn't pulled it (kessel owns `kit.addon.buttons`, and stays inert in the layout block herdr-scruffy's install gives an add-on); the update dialog rebuilt with a scene header, what's new, steps (fetch, jump, reload) with ✓, a spinner and ↻, eased motion, a failure state with git's words and Try again, and Enter guarded against a double press | Merged in #9 |
| The update from kessel #8 no longer leaves a cropped Landed dialog that can't be closed: a dialog opened at another size than it needs reopens at its own, and in a short window its header gives way so the buttons always show | Merged in #10 |
| The update dialog moves like a Kessel Run: a nebula behind it; the step ring spins, a ✓ pops, the line fills; the body crossfades between states; hyperspace streaks on the jump that snap back as it lands, with the run's time in parsecs; a failure shakes once; each step stays on screen long enough to read, across a reload mid-install; nothing moves with reduced motion. What's new lists PR titles and squash subjects, never merge lines; a pull or branch switch by hand checks again within 10 seconds | Merged in #11 |
| Herdr's notifications no longer land on kessel's toast: while it's open, kessel asks `herdr-app status` how many show (about once a second when they're likely, every five seconds otherwise, never with no toast) and sits just above them, settling back after they clear | Merged in #12 |
| The jump travels: the maw streaks away, four layers of streaks at different depths rush past, and the run lands at another of kessel's scenes, picked by the target commit; reduced motion crossfades. kessel also checks GitHub when the clone moves by hand (a switch to main, a pull), at most once a minute, so a merged PR shows within about 10 seconds of `git switch main` | Merged in #13 |
| Each handoff's tile wears its space's logo, found the way herdr-scruffy's spaces list finds it and cached under the same name, the letter tile otherwise; kessel's own logo: the mark on its own handoffs and beside the update dialog's title, the full logo atop this README, and a social preview | Merged in #14 |
| The toast shows each wait as its own row between the commands, with the overlay's states (ahead, here, held, past), and grows to fit; its subtitle names the wait only when the wait is past the five rows it shows | Merged in #15 |
| Discord notices: "kessel updated" with the PRs merged since the last green push to `main`, and red CI on `main` with its failed job and step, from the shared notices workflow | Merged in #16 |
| Running a team: a README section and ready-to-paste instructions for an architect and its engineers (`docs/agents/`); another agent's `hc send` no longer takes a handoff down; a `⏸ Wait:` after the last command is a closing wait row | Merged in #17 |
| A long `hc send`, which arrives wrapped in a `<pasted_content …>` tag, no longer takes a handoff down | Merged in #18 |
| The README says when the update card and the ⬆ kessel button show: only for an update not yet pulled, so not in a clone kept current by hand; with the steps to see them | Merged in #19 |
| Listed in the Herdr gallery: the mod moved to `mods/kessel/` (`mod` stays as a link, so older installs load and update), a `RECIPE.md` that installs the hook too, a `keys.json` snippet, and a `preview.png` poster remade by `scripts/preview/make-preview.sh` | On `bb/gallery-listing` |
| A reply covering several apps opens one handoff per app, split at each banner | Proposed, not briefed |
| herdr-scruffy draws any running mod's strip buttons, as it does `kit.addon.runOpen`, so kessel needn't be listed in `addons` | Needs a change in herdr-scruffy |
| Herdr tells a mod its notifications (a `notifications()` list or an event), or takes a place option for their stack, so kessel needn't ask `herdr-app status` | Needs a change in Herdr |
| A toast when an agent ends its turn on a question, not only on a handoff | Proposed, not briefed |
| Releases or tags, so the updater can show a version rather than a commit count, and release notes in place of What's new | Later: kessel is young; until it tags releases, the updater compares the clone with `origin/main` and What's new lists the PRs on its first-parent history |
| More ports to land at: a scene or two drawn only for arrivals (a ringed world, a station), so the jump has more than the nebula and the asteroids to choose from | Later: each needs its contrast measured |
| A toast you can drag: a press on a card that moves drags it, one that doesn't still opens it, and kessel opens it where you dropped it from then on. Herdr pins a keyed window where it first opened for the session, so kessel would key it only once dragged | Later: needs a drag tried by hand in Herdr |
| Linux and Windows: the hook and the mod are plain Node and JS; the tests run on Linux in CI, but the mod is only tried in Herdr on macOS, and the reduced-motion read is macOS only | Open |
