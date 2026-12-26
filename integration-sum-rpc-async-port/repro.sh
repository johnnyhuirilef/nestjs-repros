#!/usr/bin/env bash
# Usage: ./repro.sh <path to a nestjs/nest checkout with dependencies installed>
set -u
NEST="${1:?path to a nestjs/nest checkout}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SPEC=integration/microservices/e2e/sum-rpc-async.spec.ts
LOG="$(mktemp)"
OUT="$(mktemp)"

cp "$HERE/vitest.repro.mts" "$NEST/vitest.repro.mts"
(cd "$NEST" && REPRO_SETUP="$HERE/hold-port.ts" REPRO_LOG="$LOG" NO_COLOR=1 \
  npx vitest run --config vitest.repro.mts "$SPEC" >"$OUT" 2>&1)
CODE=$?
rm -f "$NEST/vitest.repro.mts"

echo "nest commit: $(git -C "$NEST" rev-parse --short=9 HEAD)"
cat "$LOG"
grep -E "EADDRINUSE|^ *Tests +[0-9]" "$OUT" | sed 's/^ *//' | sort -u
rm -f "$LOG" "$OUT"

if [ "$CODE" -eq 0 ]; then
  echo "RESULT: FIXED: the spec passes while port 6222 is busy."
else
  echo "RESULT: BUG: the spec fails when its random port is already in use."
fi
exit "$CODE"
