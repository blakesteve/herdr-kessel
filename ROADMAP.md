# Roadmap

| What | State |
|---|---|
| The first version: the Stop hook, the toast, the overlay, exact copy and Copy all, ⌘⇧O | Merged in #1 |
| A handoff stays until you dismiss it or send its agent a message (the hook on `UserPromptSubmit`); American English; the hotkey named as the letter O | Merged in #2 |
| An updater in kessel's own voice: a quiet check of `origin/main`, a card on the toast stack, a dialog with the commits waiting, a fast-forward install under a lock with a recheck, and a restart offered only when `mod/` changed | On `bb/updater-and-progress` |
| The overlay's progress bar eases to its new fill on each copy (250 ms, ease-out), and jumps when the system asks for reduced motion | On `bb/updater-and-progress` |
| A toast when an agent ends its turn on a question, not only on a handoff | Proposed, not briefed |
| Releases or tags, so the updater can show a version rather than a commit count | Open: the updater compares the clone with `origin/main` until tags exist |
| Linux and Windows: the hook and the mod are plain Node and JS, but only macOS is checked, and the reduced-motion read is macOS only | Open |
