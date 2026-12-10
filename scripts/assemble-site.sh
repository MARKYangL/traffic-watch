#!/usr/bin/env bash
# Assemble the Pages site: the built dashboard plus the collected data under data/.
# usage: scripts/assemble-site.sh <web-dist> <data-dir> <out>   (data-dir may be missing: no data yet)
set -euo pipefail
[ $# -eq 3 ] || { echo "usage: $0 <web-dist> <data-dir> <out>" >&2; exit 2; }
dist=$1 data=$2 out=$3
[ -f "$dist/index.html" ] || { echo "$dist/index.html missing: build web first" >&2; exit 1; }
rm -rf "$out"
mkdir -p "$out"
cp -R "$dist/." "$out/"
mkdir -p "$out/data"
if [ -d "$data" ]; then cp -R "$data/." "$out/data/"; fi
# Lens loads the learned camera views from here by default: always publish the file, empty at first
[ -f "$out/data/presets.json" ] || echo '{}' > "$out/data/presets.json"
echo "site: $(find "$out" -type f | wc -l) files, data: $(find "$out/data" -type f | wc -l)"
