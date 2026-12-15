The search fix is done on `demo/search-rank`, uncommitted, and lint, types and 140 tests pass.

Messaged the architect: `demo-app: search rank done, ready for review`

```bash
cd ~/Documents/workspace/demo-app
```

```bash
git add src/search/rank.ts src/search/rank.test.ts
```

```bash
git commit -m "fix(search): rank exact names first"
```

```bash
git push -u origin demo/search-rank
```

`git status --short` should print nothing after the commit.
