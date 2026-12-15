---
description: Propose and execute a file split for an oversized component
argument-hint: ComponentName (e.g. AccountCard, PricingPage)
allowed-tools: [Bash, Read, Write]
---

# Split

Safely split a large component into smaller focused modules.

Steps:
1. Read `src/components/<ComponentName>.js` (or locate the file if path differs)
2. Identify extraction candidates:
   - Panels or modals that are self-contained
   - State variables that only serve one sub-section
   - Render blocks over ~150 lines with a clear single responsibility
3. Output a split plan listing:
   - New filenames and what moves into each
   - What stays in the parent
   - Any props/callbacks the parent will need to pass down
4. STOP and ask for approval
5. On approval: create new files, move code, update imports in parent and across codebase
6. Run `grep -r "from.*<ComponentName>" src/` to confirm no broken imports
