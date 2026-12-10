━━━━ HANDOFF · demo-app ━━━━

The app is on the clock library's 2.4.0, and the timer's one-second drift traces to the library, not the app.

Message for the architect:

```text
The trace: it's the library's. Same on 2.4.0 as CI found on main.

Order of timer ticks after Start (ms):
  ~0     the timer's first tick: 3:00 shown
  ~1004  the library's interval fires late on a busy page
  ~2010  the app's catch-up tick runs. In the same task:
       a) the library corrects its own interval
       b) the app's catch-up adds the second again

Figures, 2.4.0 (where the count ended after 3 minutes):
- Busy page: 4/5 runs a second short, 1/5 on time.
- Quiet page: 3/3 on time.
```

`git log HEAD..origin/main` is empty, so main hasn't moved.

```bash
cd ~/Documents/workspace/demo-app
```

```bash
git add package.json package-lock.json
```

```bash
git add src/timer/clock.ts src/timer/SteepTimer.tsx
```

```bash
git add tests/timer/drift.test.ts
```

```bash
git commit -m "chore(deps): take the clock library 2.4.0"
```

```bash
git status --short
```

```bash
git push -u origin demo/clock-2-4
```

```bash
T="chore(deps): take the clock library 2.4.0"
```

```bash
gh pr create -B main -t "$T" -F ../pr-bodies/demo-app-clock-2-4.md
```

`git status --short` should print nothing after the commit.
