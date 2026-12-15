━━━━ HANDOFF · kettle-ui ━━━━

Release 2.2.0 is ready on `demo/release-2-2-0`.

```bash
cd ~/Documents/workspace/kettle-ui
git add package.json package-lock.json
git commit -m "chore(release): 2.2.0"
git push -u origin demo/release-2-2-0
```

After the PR merges:

```bash
git switch main && git pull
git tag v2.2.0 && git push origin v2.2.0
npm publish
```
