---
description: Orient for a pinned go in one screen - HEAD, origin, tree, the named inbox file + newer REV check, RESUME, only the item's STATUS lines. Replaces /applaunch and /inbox.
argument-hint: <inbox-file> [REVn] [expected-hash]
allowed-tools: [Bash, Read]
---

# /go — orient for a pinned go

Replaces `/applaunch` (read a stale /handoffs file) and `/inbox` (read every inbox file). The truth is:
todo/RESUME.txt (what just happened), todo/STATUS.txt (the item's line), the ONE inbox file the go names.

Argument: `<inbox-file> [REVn] [hash]` — e.g. `2026-12-14-1450-targets-suggest-v1.txt` or `… REV2 23542a0`.
With no argument: print the orientation only (steps 1, 3, 5) and stop.

Run ONE Bash call:
```
git rev-parse --short HEAD; git ls-remote origin main | cut -c1-7; git status --porcelain --untracked-files=no | wc -l
test -f inbox/<file> && echo "file present" || echo "FILE MISSING"
ls inbox/ | grep "<slug>" | sort | tail -5            # the slug = the file name without date and .txt; any newer REV shows here
head -15 todo/RESUME.txt
grep -n "<slug>" todo/STATUS.txt | cut -c1-400         # only the item's lines; never cat the sheet
ls -t inbox/ | head -5
```
Then Read the named inbox file in full (and the rulings files it names).

Print, in this order, nothing else:
1. `HEAD <hash> · origin <hash> · tracked-dirty <n>` — STOP if origin differs from HEAD or the expected hash, or dirty > 0 (name the files).
2. `spec: <file> present · newer REV: none` — or STOP naming the newer file (never build an older REV).
3. RESUME (as read).
4. The item's STATUS lines (as read).
5. `ready: <spec> <stage>` and the stage's steps as a task list (copy them from the go; do not compose new ones).

Rules kept from CLAUDE.md: build only what the go names; one stage per session; STOP at a migration; the stop-and-ask
card = what happened · what was spent · 2–4 options, the recommended first.
