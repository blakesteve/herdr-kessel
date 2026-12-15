#!/bin/bash
# Remakes preview.png, the Herdr gallery poster. macOS, with herdr-app on PATH.
# 1. capture.sh shots kessel's real overlay in a throwaway Herdr.
# 2. Quick Look draws the four scenes as PNGs, blur and all.
# 3. make-preview.swift lays the poster out.
set -e
DIR=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$DIR/../.." && pwd)
T=$(mktemp -d -t kessel-poster)
trap 'rm -rf "$T"' EXIT
"$DIR/capture.sh" "$T/shot.png" >/dev/null
mkdir -p "$T/scenes"
qlmanage -t -s 1200 -o "$T/scenes" "$REPO"/mods/kessel/scenes/*.svg >/dev/null 2>&1
swift "$DIR/make-preview.swift" "$T/shot.png" "$T/scenes"
