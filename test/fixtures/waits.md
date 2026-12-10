━━━━ HANDOFF · demo-app ━━━━

The tea timer release is ready on `demo/release-1-4`: the version is bumped and the changelog written. It ships in three stretches, with two waits between them.

Messaged the architect: `demo-app: release 1.4 ready`

```bash
cd ~/Documents/workspace/demo-app
```

```bash
git add package.json CHANGELOG.md
```

```bash
git commit -m "chore(release): 1.4.0"
```

```bash
git push -u origin demo/release-1-4
```

⏸ Wait: CI green on the PR, then squash-merge it in GitHub.

```bash
git switch main && git pull
```

```bash
git tag v1.4.0 && git push origin v1.4.0
```

⏸ Wait: the release workflow publishes 1.4.0 to the registry (its page shows the new version).

```bash
npm view demo-app version
```

`npm view` should print 1.4.0.
