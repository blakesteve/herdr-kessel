━━━━ HANDOFF · demo-app ━━━━

The tea shelf reads each steep time aloud to screen readers. Lint, typecheck and 418 unit tests pass.

Messaged the architect: `demo-app: done`

```bash
cd ~/Documents/workspace/demo-app
```

```bash
git add src/shelf/TeaShelf.tsx src/shelf/TeaShelf.test.tsx src/shelf/spoken-steep-time-of-each-tea-on-shelf.ts src/xy.ts
```

```bash
git commit -F - <<'EOF'
feat(shelf): read each tea's steep time aloud

Each card reads "{name}: n minutes" to a screen reader.
Nothing else on the shelf changed.
EOF
```

```bash
git push -u origin demo/steep-labels
```

`git status --short` should print nothing after the commit.
