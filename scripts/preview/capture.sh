#!/bin/bash
# The gallery poster's hero: kessel's real overlay, drawn by the mod itself in a
# throwaway Herdr (its own HOME and HERDR_APP_HOME under a temp folder, so your
# own Herdr, handoffs and keys are never touched), over an invented handoff.
# macOS, with herdr-app on PATH. Writes $1 (default: a temp file) and prints it.
# Run by scripts/preview/make-preview.sh; it can run alone to look at the shot.
set -e
REPO=$(cd "$(dirname "$0")/../.." && pwd)
OUT=${1:-$(mktemp -t kessel-hero).png}
T=$(mktemp -d -t kessel-preview)
# Herdr's socket goes in XDG_RUNTIME_DIR: a short path, as a socket's path is capped near 100 bytes.
RUN=$(mktemp -d /tmp/kp.XXXX)
P=
# On the way out: the throwaway window, then the herdr-core it started (which
# outlives a window by design; found by its socket in $RUN), then the folders.
cleanup() {
  [ -n "$P" ] && kill "$P" 2>/dev/null
  for c in $(pgrep -x herdr-core); do
    lsof -p "$c" 2>/dev/null | grep -q "$RUN" && kill "$c" 2>/dev/null
  done
  rm -rf "$T" "$RUN"
}
trap cleanup EXIT
mkdir -p "$T/home/.config/herdr-kessel" "$T/home/code/lighthouse" "$T/app/mods"
ln -s "$REPO/mods/kessel" "$T/app/mods/kessel"
AT=$(node -e 'console.log(Date.now() - 4 * 60 * 1000)')
HOME="$T/home" AT=$AT REPO=$REPO node --input-type=module - <<'JS'
import { join } from "node:path";
const { record, writeAtomic } = await import(join(process.env.REPO, "hook", "save-handoff.mjs"));
const b = (c) => "```bash\n" + c + "\n```\n\n";
const text = "━━━━ HANDOFF · lighthouse ━━━━\n\n"
  + "The tide-table import is ready on its branch, with tests for leap years and the new harbor feed.\n\n"
  + "Messaged the architect: lighthouse tide import done, 42 tests pass, ready for review\n\n"
  + b("cd ~/code/lighthouse") + b("git add src/tides.js test/tides.test.js")
  + b("git commit -m \"feat: import tide tables from the harbor feed\"") + b("git push -u origin tide-import")
  + b("gh pr create --fill") + "⏸ Wait: CI passes on the PR\n\n" + b("gh pr merge --squash");
const data = record({ last_assistant_message: text, cwd: join(process.env.HOME, "code", "lighthouse"), session_id: "preview" }, "t3", Number(process.env.AT));
writeAtomic(join(process.env.HOME, ".config", "herdr-kessel", "t3.json"), data);
JS
# Three commands copied, so the fourth is lit and the bar part filled. Update
# checks off: the mod is linked from this clone, and the shot needs no fetch.
node -e '
const at = Number(process.argv[2]);
require("fs").writeFileSync(process.argv[1], JSON.stringify({ "frame.welcomed": true, "kessel.updates": "off", "kessel.progress": { [`t3@${at}`]: { at, next: 3, done: [0, 1, 2] } } }));
' "$T/app/shared.json" "$AT"
export HOME="$T/home" HERDR_APP_HOME="$T/app" XDG_RUNTIME_DIR="$RUN"
herdr-app > "$T/app.log" 2>&1 &
P=$!
up=
for i in $(seq 1 30); do sleep 1; herdr-app status >/dev/null 2>&1 && { up=1; break; }; done
[ -n "$up" ] || { echo "the throwaway Herdr never answered; see $T/app.log" >&2; exit 1; }
sleep 3; herdr-app do overlay.close >/dev/null 2>&1 || true; sleep 1
herdr-app do mod.open --name kessel >/dev/null 2>&1 || true; sleep 5
herdr-app do overlay.close >/dev/null 2>&1 || true; sleep 2
herdr-app do mod.open --name kessel >/dev/null 2>&1 || true; sleep 4
herdr-app shot "$OUT" >/dev/null
echo "$OUT"
