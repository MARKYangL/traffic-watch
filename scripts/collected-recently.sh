#!/usr/bin/env bash
# Was the last collection less than <minutes> ago? Prints true or false.
# The collect workflow asks this first, before Node, the browser and ffmpeg are set up, so a
# duplicate trigger (the external scheduler plus GitHub's own schedule) costs seconds and publishes
# nothing. It decides as collector/src/recent.ts does; collector/test/gate.test.ts holds the two
# together. NOW (an ISO time) stands in for the clock in tests.
# usage: scripts/collected-recently.sh <summary.json> <minutes>
set -euo pipefail
[ $# -eq 2 ] || { echo "usage: $0 <summary.json> <minutes>" >&2; exit 2; }
updated=$(jq -r '.updated // empty' "$1" 2>/dev/null || true)
[ -n "$updated" ] || { echo false; exit 0; }
last=$(date -u -d "$updated" +%s 2>/dev/null) || { echo false; exit 0; }
now=$(date -u -d "${NOW:-now}" +%s)
if [ $(( now - last )) -lt $(( $2 * 60 )) ]; then echo true; else echo false; fi
