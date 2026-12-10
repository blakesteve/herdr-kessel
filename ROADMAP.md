# Roadmap

| What | State |
|---|---|
| The first version: the Stop hook, the toast, the overlay, exact copy and Copy all, ⌘⇧O | Merged in #1 |
| A handoff stays until you dismiss it or send its agent a message (the hook on `UserPromptSubmit`); American English; the hotkey named as the letter O | Merged in #2 |
| An updater in kessel's own voice: a quiet check of `origin/main`, a card on the toast stack, a dialog with the commits waiting, a fast-forward install under a lock with a recheck, and a restart offered only when `mod/` changed | Merged in #3 |
| The overlay's progress bar eases to its new fill on each copy (250 ms, ease-out), and jumps when the system asks for reduced motion | Merged in #3 |
| Earlier handoffs: every handoff kept in `~/.config/herdr-kessel/history/` (newest 50, 30 days), paged in the overlay with its copy progress; Undo for a few seconds after a dismissal | Merged in #4 |
| Four illustrated space scenes drawn in code behind the toast and overlay glass, one per handoff, text at 4.5:1 or better; a palette switch for plain glass | Merged in #4 |
| Waits between commands: a `⏸ Wait:` line becomes a highlighted break; ↵ and Copy all stop at it; the toast says what it waits on | On `bb/handoff-waits` |
| scruffyherdr's Run report (`[herdr-kit] ▶ Run`) no longer clears a handoff as if it were a reply | On `bb/handoff-waits` |
| Clicking a scruffyherdr Run card opens kessel: needs a small click event from scruffyherdr (`notes/kessel-run-cards-findings.md`) | Agreed with scruffyherdr's maintainer (a kessel button on the rail); briefed once it ships there |
| A toast when an agent ends its turn on a question, not only on a handoff | Proposed, not briefed |
| Releases or tags, so the updater can show a version rather than a commit count | Open: the updater compares the clone with `origin/main` until tags exist |
| Linux and Windows: the hook and the mod are plain Node and JS, but only macOS is checked, and the reduced-motion read is macOS only | Open |
