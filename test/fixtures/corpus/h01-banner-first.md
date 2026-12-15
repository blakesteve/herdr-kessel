━━━━ HANDOFF · demo-app ━━━━

The steep timer stops at zero now, uncommitted on `demo/steep-timer`. 212 tests pass.

Messaged the architect: `demo-app: steep timer done`

```bash
cd ~/Documents/workspace/demo-app
```

```bash
git add src/timer/SteepTimer.tsx
```

```bash
git commit -m "fix(timer): stop the steep timer at zero"
```

```bash
git push -u origin demo/steep-timer
```

`git status --short` should print nothing after the commit.
