#!/bin/bash
# The one suite runner (/suites). One file per command, 240 s cap each; a red file is re-run alone once at the end.
#   scripts/run-suites.sh [all | sales | changed | <file ...>]        (caffeinate is the caller's)
#   scripts/run-suites.sh hash        prints the hash of the tree as it is now (/closeout compares it to .suites-last)
# Lists come from find, never from globs: zsh drops a whole command when one glob is empty and bash 3.2 has no
# globstar. Green is the exit status AND the summary line, never a grep for a cross (passing titles contain them).
# .suites-last is written only by a green `all`: the hash of the tree the sweep ran on (see tree_hash).

cd "$(dirname "$0")/.." || exit 2
MODE="${1:-all}"
START=$(date +%s)
TMP=$(mktemp -d "${TMPDIR:-/tmp}/run-suites.XXXXXX")
JEST_LIST="$TMP/jest.list"; NODE_LIST="$TMP/node.list"; RED_LIST="$TMP/red.list"; RESULTS="$TMP/results"
: > "$JEST_LIST"; : > "$NODE_LIST"; : > "$RED_LIST"; : > "$RESULTS"
rm -f .suites-red-*.out

# src, api, scripts, server.js and the package files as they are on disk (untracked files included), over HEAD.
# Reports, CLAUDE.md and .screenshots do not move it, so a live check written after the sweep keeps it valid.
tree_hash() {
  local idx="$TMP/index"
  GIT_INDEX_FILE="$idx" git read-tree HEAD &&
  GIT_INDEX_FILE="$idx" git add -A -- src api scripts server.js package.json package-lock.json 2>/dev/null &&
  GIT_INDEX_FILE="$idx" git write-tree | cut -c1-7
}

if [ "$MODE" = hash ]; then tree_hash; rm -rf "$TMP"; exit 0; fi

case "$MODE" in
  all)
    find src -name '*.test.js' | sort > "$JEST_LIST"
    find api scripts src -name '*.test.mjs' | sort > "$NODE_LIST"
    ;;
  sales)
    find src/components/salesAnalytics -name '*.test.js' | sort > "$JEST_LIST"
    find api/sales src/components/salesAnalytics -name '*.test.mjs' | sort > "$NODE_LIST"
    ;;
  changed)
    { git diff --name-only origin/main; git ls-files -o --exclude-standard -- src api scripts; } | sort -u | while IFS= read -r f; do
      case "$f" in
        *.test.js|*.test.mjs) [ -f "$f" ] && echo "$f" ;;
        *.js|*.mjs|*.cjs|*.jsx)
          base="${f%.*}"
          [ -f "$base.test.js" ] && echo "$base.test.js"
          [ -f "$base.test.mjs" ] && echo "$base.test.mjs"
          ;;
      esac
    done | sort -u > "$TMP/changed.list"
    grep -E '^src/.*\.test\.js$' "$TMP/changed.list" > "$JEST_LIST"
    grep -E '\.test\.mjs$' "$TMP/changed.list" > "$NODE_LIST"
    ;;
  *)
    for f in "$@"; do
      if [ ! -f "$f" ]; then echo "no such file: $f"; exit 2; fi
      case "$f" in
        *.test.js) echo "$f" >> "$JEST_LIST" ;;
        *.test.mjs) echo "$f" >> "$NODE_LIST" ;;
        *) echo "not a test file (*.test.js or *.test.mjs): $f"; exit 2 ;;
      esac
    done
    ;;
esac

count() { wc -l < "$1" | tr -d ' '; }
echo "jest $(count "$JEST_LIST") files · node $(count "$NODE_LIST") files"

# run_one <jest|node> <file> -> sets GREEN (1/0), PASSED, TOTAL, WHY; the file's output stays in $OUT
run_one() {
  local kind="$1" f="$2" status line
  OUT="$TMP/$(echo "$f" | tr '/' '_').out"
  if [ "$kind" = jest ]; then
    CI=true perl -e 'alarm 240; exec @ARGV' npx react-scripts test --watchAll=false "$f" < /dev/null > "$OUT" 2>&1
    status=$?
    line=$(grep -E '^Tests:' "$OUT" | tail -1)
    PASSED=$(echo "$line" | grep -oE '[0-9]+ passed' | grep -oE '[0-9]+')
    TOTAL=$(echo "$line" | grep -oE '[0-9]+ total' | grep -oE '[0-9]+')
    FAILED=$(echo "$line" | grep -oE '[0-9]+ failed' | grep -oE '[0-9]+')
  else
    perl -e 'alarm 240; exec @ARGV' node --test "$f" < /dev/null > "$OUT" 2>&1
    status=$?
    PASSED=$(grep -E '^(ℹ|#) pass [0-9]+' "$OUT" | tail -1 | grep -oE '[0-9]+')
    TOTAL=$(grep -E '^(ℹ|#) tests [0-9]+' "$OUT" | tail -1 | grep -oE '[0-9]+')
    FAILED=$(grep -E '^(ℹ|#) fail [0-9]+' "$OUT" | tail -1 | grep -oE '[0-9]+')
  fi
  PASSED=${PASSED:-0}; TOTAL=${TOTAL:-0}; FAILED=${FAILED:-0}
  GREEN=0; WHY=""
  if [ "$status" -eq 142 ]; then
    WHY="timed out at 240 s"
    pkill -f 'react-scripts/scripts/test.js' 2>/dev/null
  elif [ "$status" -ne 0 ]; then WHY="exit $status"
  elif [ "$TOTAL" -eq 0 ]; then WHY="no summary line"
  elif [ "$FAILED" -ne 0 ]; then WHY="$FAILED failed"
  else GREEN=1
  fi
}

sweep() {
  local kind="$1" list="$2" f t0
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    t0=$(date +%s)
    run_one "$kind" "$f"
    if [ "$GREEN" -eq 1 ]; then
      echo "ok   $kind $f $PASSED/$TOTAL $(( $(date +%s) - t0 ))s"
      echo "$kind $PASSED $TOTAL $f" >> "$RESULTS"
    else
      echo "RED  $kind $f $PASSED/$TOTAL ($WHY) $(( $(date +%s) - t0 ))s"
      echo "$kind $f" >> "$RED_LIST"
    fi
  done < "$list"
}
sweep jest "$JEST_LIST"
sweep node "$NODE_LIST"

REAL_RED=0
while IFS=' ' read -r kind f; do
  [ -n "$f" ] || continue
  run_one "$kind" "$f"
  echo "$kind $PASSED $TOTAL $f" >> "$RESULTS"
  if [ "$GREEN" -eq 1 ]; then
    echo "flaky: $f (red in the sweep, green alone)"
  else
    REAL_RED=$((REAL_RED + 1))
    cp "$OUT" ".suites-red-$(basename "$f").out"
    echo "REAL RED: $f $PASSED/$TOTAL ($WHY) - red in the sweep AND red alone · output: .suites-red-$(basename "$f").out"
  fi
done < "$RED_LIST"

sum() { awk -v k="$1" -v c="$2" '$1 == k { n += $c } END { print n + 0 }' "$RESULTS"; }
ELAPSED=$(( $(date +%s) - START ))
HASH=$(tree_hash)
TALLY="jest $(count "$JEST_LIST") $(sum jest 2)/$(sum jest 3) · node $(count "$NODE_LIST") $(sum node 2)/$(sum node 3) · elapsed $((ELAPSED / 60)):$(printf '%02d' $((ELAPSED % 60))) · tree $HASH"
echo "$TALLY"

if [ "$MODE" = all ]; then
  if [ "$REAL_RED" -eq 0 ]; then printf '%s\n%s\n' "$HASH" "$TALLY" > .suites-last; else rm -f .suites-last; fi
fi
rm -rf "$TMP"
[ "$REAL_RED" -eq 0 ] || exit 1
