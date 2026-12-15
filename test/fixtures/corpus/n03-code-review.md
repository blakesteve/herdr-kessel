Two problems in the change:

```ts
export function rank(a: Item, b: Item) {
  return a.score - b.score;
}
```

It sorts lowest first. The fix flips it.

```diff
-  return a.score - b.score;
+  return b.score - a.score;
```
