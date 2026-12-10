━━━━ HANDOFF · demo-app ━━━━

I've built the tea shelf sort to the spec. Lint, typecheck and the full test suite each passed once (412 tests), and the work is uncommitted on `demo/tea-shelf`.

Message for the architect:

```text
For the architect
- Everything is in SHELF_WORDS (src/shelf/shelf-words.ts). New: sortedBySteep,
  sortedByName, nothingOnTheShelf, steepUnknown. The sort button now reads
  "Sort by steep time".
- TeaCard.tsx: a tea with no steep time sorts last and shows "steep unknown"
  instead of "0:00".
- Behaviour change: the shelf used to sort by the order teas were added. It now
  sorts by steep time, shortest first, and remembers the choice.
- No device check is needed: this only changes order and words.
```

origin/main hasn't moved since 4f2a9c1.

```bash
cd ~/Documents/workspace/demo-app
```

```bash
git add README.md src/shelf/TeaShelf.tsx src/shelf/shelf-words.ts
```

```bash
git add src/shelf/TeaCard.tsx src/shelf/TeaCard.test.tsx src/shelf/sort-teas.ts
```

```bash
git commit -m "feat(shelf): sort the tea shelf by steep time"
```

```bash
git status --short
```

```bash
git push -u origin demo/tea-shelf
```

```bash
T="feat(shelf): sort the tea shelf by steep time"
```

```bash
gh pr create -B main -t "$T" -F ../pr-bodies/demo-app-tea-shelf.md
```

`git status --short` should print nothing after the commit.
