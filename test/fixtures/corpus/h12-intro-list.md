━━━━ HANDOFF · tea-shop ━━━━

The new menu screenshots show all four problems fixed:
- The steep timer stays on one line.
- The price sits under the name, not beside it.
- The oolong card shows its origin.
- The footer keeps its tape.

**Do not merge the release PR yet.** It holds until the menu PR merges, so no customer sees half of it.

```bash
cd ~/Documents/workspace/tea-shop
```

```bash
git push -u origin demo/menu-fixes
```

⏸ Wait: green CI.

```bash
gh pr merge --squash
```

The newsletter draft is still waiting on the editor.
