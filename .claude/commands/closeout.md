---
description: Close a stage - undef lint, size check, build, suites green on this tree, newer-REV check, named-file commit, push, ls-remote, STATUS line, RESUME, the report skeleton. Replaces /ship-prospector, /spec, /compress.
argument-hint: <item> "<commit subject>" <file ...>
allowed-tools: [Bash, Read, Write]
---

# /closeout — one commit per stage, then the report

Stops at the first failure and prints why. Never `git add -A`: the tree holds hundreds of untracked files.

1. `npm run lint:undef` (or `node scripts/check-undef.js <changed files>`) → `undef 0`
2. `node scripts/check-size.js` → `size ok`
3. `DISABLE_ESLINT_PLUGIN=true npm run build | tail -3` → `build ok`
4. `/suites all` must have run green on THIS tree (`.suites-last` holds the tree hash) → `suites: green at <hash>`; else run it now.
5. `ls inbox/ | grep <slug> | sort | tail -3` → `newer REV: none` (else STOP: the go names an older REV).
6. `git add <each file by name>` — the stage's files, its verify script, its audits/*.txt report(s), its migration
   file, its deviations file. NOT .screenshots, NOT scratch. `git commit -q -m "<item>: <subject>"` with the
   Co-Authored-By trailer the repo uses.
7. `git show --stat --format='%h %s' HEAD`; `git push origin main`; `git rev-parse --short HEAD`;
   `git ls-remote origin main | cut -c1-7` → `pushed <hash> = origin/main`.
8. todo/STATUS.txt: rewrite line 1 (HEAD · state · next; NO "BEFORE THAT" chain — the lines below carry history)
   and insert the item's line at line 2 (`[PUSHED <hash> <date> · bar N · <item> (<spec file> + rulings) · <what> ·
   tests · cost · NEXT …]`). Closed lines live in todo/STATUS-done.txt (`/clean bar5` moves them).
9. todo/RESUME.txt: overwrite, ≤ 15 lines: HEAD · spec · just done · waits on · next · gotchas.
10. Print the report skeleton, filled: `Spec: <file> · HEAD <hash> (remote matches)` · the progress bar · bar reached
    (1 committed · 4 live on localhost; Render not checked unless it was) · What's new · Tests (counts, flaky named)
    · Live (n of n, axe, N2, paid, restored) · Cost · Choices to confirm (numbered) · Waiting on you (bar 5 phrase) · Next.
    Under 40 lines.
