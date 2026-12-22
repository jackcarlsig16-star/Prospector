#!/bin/sh
# sync-memory-v1 D2 - the start command. The owner-typed plan limit (render_memory_mb) x 0.6 becomes V8's old-space
# limit, so it collects earlier instead of reserving up to the plan's ceiling. No typed limit, or a read that fails
# or times out: the flag is not passed and the server starts as it always did.
HEAP=$(node scripts/heap-limit.mjs 2>/dev/null)
case "$HEAP" in
  ''|*[!0-9]*) exec node --dns-result-order=ipv4first server.js ;;
  *) exec node --dns-result-order=ipv4first --max-old-space-size="$HEAP" server.js ;;
esac
