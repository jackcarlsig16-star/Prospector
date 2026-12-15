---
description: Repo clutter - report it, close an item at bar 5 (the only deleting step), or list stale screenshots and dead verify scripts. Replaces /cleanup.
argument-hint: report | bar5 <item> | stale
allowed-tools: [Bash, Read, Write]
---

# /clean — report · bar5 · stale

`report` — read-only. Print the clutter table from the tree: untracked files by category (audits, specs, claude,
scratch), .screenshots by spec with MB and last touched and the spec's STATUS state, inbox files by kind, verify
scripts that cannot load (an import names a file that is gone), src files nothing imports (reachability from
src/index.js; then a string-literal grep in server.js and api/ before calling any of them dead), stale
.claude/commands. Each row: count · MB · last touched · verdict · the rule. Deletes nothing.

`bar5 <item>` — run only when Jack has said "bar 5 ok <item>". The ONLY step that deletes, and only for that item:
1. STATUS: the item's line → `[DONE — bar 5 ok <date>] …`, moved to todo/STATUS-done.txt; line 1 updated.
2. The SPEC and its rulings files: copy to `specs/<item>/` (the record), then `rm inbox/*<slug>*` — the spec AND
   every rulings file for it. A data file that fed it (xlsx/csv with contact emails): rm, never archive into the repo.
3. `.screenshots/<item>*`: rm (the script re-makes them). Copy ledger.json / *-before.json to audits/ first if a
   report cites them.
4. `git mv scripts/verify/<item>*.mjs scripts/verify/_done/<item>/`.
5. One commit "closeout <item>: bar 5". Print every path touched and the MB freed.

`stale` — lists, deletes nothing without a typed `yes <folder>` per folder:
- .screenshots folders untouched for 30 days whose spec is not the current item → the archive is OUTSIDE the repo:
  `~/Prospector-archive/screenshots/<spec>/` (move, not delete); print the MB.
- verify scripts that cannot load → delete only when their spec is at bar 5 or superseded; else list.
- `handoffs/` (replaced by RESUME Oct 1): `git mv` tracked files to `specs/superseded/handoffs/`.
Never touch: scripts/verify/lib, specs/design, audits/*.txt, todo/, inbox files of open items.
The Mac keeps ≥ 10 GB free: print `df -h /` at the end.
