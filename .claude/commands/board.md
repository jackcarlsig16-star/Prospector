---
description: Side-by-side PNGs of a built screen against its .dc.html board at 1440 and 390, plus the numbered deviations file. Run inside or after /live.
argument-hint: <spec> <board.dc.html> [<screen-url-path>]
allowed-tools: [Bash, Read, Write]
---

# /board — build vs board

For a stage built to a designer's board (`specs/design/**/<Name>.dc.html`).

1. Render the board at 1440 (and the phone board at 390 when one exists) to `.screenshots/<spec>/board-<Name>.png`
   with the read-only browser (`scripts/verify/lib/readOnlyBrowser.mjs`).
2. Screenshot the built screen, same width, signed in as Jack, real data: `.screenshots/<spec>/<Name>-1440.png` and `-390.png`.
3. Compose `sidebyside-<Name>.png` (board left, build right) — `scripts/verify/lib/sidebyside.mjs`.
4. Write `audits/<spec>-deviations.txt`: numbered, "as drawn" NOT listed; each deviation = what the board shows · what
   is built · why (a ruling, a kit rule, real data, a missing read). The planner rules on each number.

Print: the side-by-side paths · `deviations: <n> → audits/<spec>-deviations.txt`.
Never edit the board. Never change the build to match a placeholder figure — the build prints real data, the board brackets.
