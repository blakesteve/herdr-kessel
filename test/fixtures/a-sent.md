━━━━ HANDOFF · demo-app ━━━━

The steep timer now stops at zero, and the fix is uncommitted on `demo/steep-timer`. Each timer test now runs on a fake clock and logs the ticks it saw when it fails.

Messaged the architect: `demo-app: done`

```bash
cd ~/Documents/workspace/demo-app
```

```bash
git add src/timer/SteepTimer.tsx
```

```bash
git add src/timer/SteepTimer.test.tsx
```

```bash
git commit -m "fix(timer): stop the steep timer at zero"
```

```bash
git status --short
```

```bash
git push
```

`git status --short` should print nothing after the commit.
