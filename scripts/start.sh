#!/bin/sh
# sync-memory-v1 D2 - the start command. The owner-typed plan limit (render_memory_mb) x 0.5 becomes V8's old-space
# limit and the semi-space is held to 16 MB, so the whole heap limit V8 reports is about 0.6 x the plan and it collects
# earlier instead of reserving up to the plan's ceiling. No typed limit, or a read that fails
# or times out: neither flag is passed and the server starts as it always did.
HEAP=$(node scripts/heap-limit.mjs 2>/dev/null)
case "$HEAP" in
  ''|*[!0-9]*) exec node --dns-result-order=ipv4first server.js ;;
  *) exec node --dns-result-order=ipv4first --max-old-space-size="$HEAP" --max-semi-space-size=16 server.js ;;
esac
