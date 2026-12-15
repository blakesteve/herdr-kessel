I checked the two new migrations against the code the server runs now. Here are the release steps.

━━━━ HANDOFF · tea-shop ━━━━

```bash
cd ~/Documents/workspace/tea-shop && git switch main && git pull
```

```bash
cd ~/Documents/workspace/tea-shop && npm run db:migrate
```

⏸ Wait: the migration log says both ran.

```bash
cd ~/Documents/workspace/tea-shop && gh release create v1.4.0 --generate-notes
```
