---
description: The read-only live check for a stage - scaffold scripts/verify/<spec-stage>.mjs from the shared helpers on first use, run it under caffeinate, print PASS/FAIL, axe, N2, paid ledger, watched tables, restored.
argument-hint: <spec-stage> [--free] [--cap <seconds>] [--paid <n>]
allowed-tools: [Bash, Read, Write]
---

# /live — the live check

Every stage go asks for one. One script per stage: `scripts/verify/<spec-stage>.mjs`.

First use (the file does not exist): Write it from the template below — it IMPORTS the helpers in `scripts/verify/lib/`
and never re-implements them:
- `ownerSession.mjs` — a local server with schedulers off and NO Apollo key, signed in as Jack (owner)
- `readOnlyBrowser.mjs` — a browser whose writes are aborted
- `axe.mjs` — axe-core from node_modules; `axe(page)` → violations count
- `overflow.mjs` — `overflow(page, [1440, 390])` → px of sideways scroll per width (N2)
- `ledger.mjs` — paid calls: ask once, skip on a re-run; prints asked/cap and $ from the usage rows
- `watch.mjs` — watched tables counted before and after; `restored: yes` only when equal (declared kept writes listed)
Template body: the checks as `check('<name>', async () => …)` → PASS/FAIL lines; whole-page PNGs into
`.screenshots/<spec>/`; `audits/<spec-stage>-live.txt` written at the end.

Later uses: run it.
```
caffeinate -i node scripts/verify/<spec-stage>.mjs [--free] 2>&1 | grep -v -E 'MODULE_TYPELESS|Reparsing|eliminate this warning|trace-warnings|integrations\]' | cut -c1-420 | tail -60
```
Caps: `--cap` seconds (default 300) is the script's own alarm; `--paid <n>` is the HARD cap on Claude calls — the
ledger stops the script at n; a call past the cap is never made. Apollo is 0 unless the go declares a read count.

Print only: the declared scope and caps · PASS/FAIL lines · `axe 0 · N2 0 px @1440 · 0 px @390` · `paid: <asked>/<cap> · $<sum> · ledger skips <n>` · `watched tables: unchanged` (or the declared kept writes) · `restored: yes` · the PNG and audits paths.
A FAIL: fix, re-run. Median is 4 runs a session; say which run this is.
