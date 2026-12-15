---
description: Run the Jest and node suites one at a time under caffeinate with a 240 s cap per file, re-run a red file alone, print one tally line. Backed by scripts/run-suites.sh - never a fresh runner.
argument-hint: [all | sales | changed | <file ...>]
allowed-tools: [Bash, Read]
---

# /suites — the suite sweep, one way

The runner is `scripts/run-suites.sh` (tracked). NEVER write another runner into the scratchpad: the one script
holds the fixes for the zsh empty-glob drop, bash 3.2 without globstar, the cross-grep that hit passing titles.

Argument:
- `all` (default) — every `src/**/*.test.js` (Jest) and `api/**/*.test.mjs scripts/**/*.test.mjs src/**/*.test.mjs` (node).
- `sales` — the salesAnalytics + api/sales subset. Skip it when `all` already ran green on this tree (the script
  records the tree hash in `.suites-last`); say "suites: green at <hash> (from /suites all)" instead.
- `changed` — the test files beside files changed since origin/main.
- `<file ...>` — those files.

Run in the background: `caffeinate -i scripts/run-suites.sh <arg> > .suites.log 2>&1` and poll `tail -3 .suites.log`.
The script, per file: `CI=true perl -e 'alarm 240; exec @ARGV' npx react-scripts test --watchAll=false <file>` or
`perl -e 'alarm 240; exec @ARGV' node --test <file>`; one line per file; a red file is re-run ALONE once at the end.

Print only:
- the file counts before it starts: `jest <n> files · node <n> files`
- one line per red file as it happens
- `flaky: <file> (red in the sweep, green alone)` for each re-run that passed
- the tally: `jest <files> <passed>/<total> · node <files> <passed>/<total> · elapsed m:ss · tree <hash>`
Exit 1 on a real red (red in the sweep AND red alone). A real red stops the stage: fix, then `/suites changed`, then `/suites all` once before the commit.

Measured: a full sweep is 5–8 minutes (313 files, Dec 14). Not 25.
