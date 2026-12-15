---
description: Scan a component for dead code candidates and remove after approval
argument-hint: ComponentName (e.g. AccountCard, PricingPage)
allowed-tools: [Bash, Read, Write]
---

# Deadcode

Scan a component file for unused code, list candidates with line numbers, wait for approval, then remove.

Steps:
1. Read `src/components/<ComponentName>.js` (or locate the file if path differs)
2. Identify dead code candidates:
   - useState variables that are set but never read in JSX or passed as props
   - Functions defined but never called within the file or exported
   - Commented-out blocks over 5 lines
   - Conditional branches that can never be true (e.g. hardcoded false, deprecated flags)
   - Imported modules that are never used
3. Output a numbered list of candidates with:
   - Line number(s)
   - Type (unused state / unreferenced function / dead branch / stale import / commented block)
   - One-line description of what it is
4. STOP and ask: "Remove all, remove specific items (list numbers), or cancel?"
5. On approval: remove selected items, preserve all other code exactly
6. Run a final read to confirm file is syntactically valid
