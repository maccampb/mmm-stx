#!/usr/bin/env bash
# capture.sh - capture sample data from a Stratux for MMM-stx test fixtures.
# Version: V0.2.0
#
# Usage: tools/capture.sh <stratux-host> [seconds]   (default 30 seconds)
# Output: captures/<timestamp>/ (gitignored: contains your GPS position)
#   situation.json, status.json     one-shot HTTP snapshots
#   traffic.jsonl, situation.jsonl  WebSocket streams, one message per line
# Needs: curl, node/npx (fetches wscat on first run). Read-only requests only.
set -u

HOST="${1:-}"
SECS="${2:-30}"
if [ -z "$HOST" ]; then
  echo "usage: $0 <stratux-host> [seconds]" >&2
  exit 2
fi
case "$SECS" in ''|*[!0-9]*) echo "seconds must be a number" >&2; exit 2;; esac

OUT="$(cd "$(dirname "$0")/.." && pwd)/captures/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
echo "Capturing from $HOST for ${SECS}s into $OUT"

# One-shot HTTP snapshots.
for ep in getSituation getStatus; do
  name="$(echo "${ep#get}" | tr '[:upper:]' '[:lower:]')"
  if curl -sS --max-time 10 "http://$HOST/$ep" -o "$OUT/$name.json"; then
    echo "  ok   /$ep -> $name.json ($(wc -c < "$OUT/$name.json" | tr -d ' ') bytes)"
  else
    echo "  FAIL /$ep" >&2
  fi
done

# WebSocket streams, captured in parallel. The sleep keeps wscat's stdin open
# for SECS seconds, then closing it makes wscat exit. wscat prefixes received
# messages with "< "; strip it so each line is raw JSON.
capture_ws() {
  path="$1"; file="$2"
  ( sleep "$SECS" ) | npx -y wscat --no-color -c "ws://$HOST/$path" 2>"$OUT/$file.err" \
    | sed -e 's/^< //' | grep '^{' > "$OUT/$file"
}
capture_ws traffic traffic.jsonl &
capture_ws situation situation.jsonl &
wait

for f in traffic.jsonl situation.jsonl; do
  echo "  $f: $(wc -l < "$OUT/$f" | tr -d ' ') messages"
done
for f in "$OUT"/*.err; do [ -s "$f" ] && { echo "--- $(basename "$f")"; cat "$f"; }; done
echo "Done. Review $OUT before sharing (situation files contain your location)."
