---
description: Verify imports are clean and all exports have consumers after a split
argument-hint: ComponentName (e.g. AccountCard, PricingPage)
allowed-tools: [Bash, Read]
---

# Check-Imports

Verify a component's exports are all consumed and no imports are broken.

Steps:
1. Read `src/components/<ComponentName>.js` (and any newly created split files)
2. Extract all exports:
   - Default export name
   - All named exports
3. For each export, run `grep -r "from.*<ComponentName>" src/` and confirm:
   - At least one file imports it
   - The import name matches the export name exactly (catches renamed exports)
4. Check all imports at the top of the file:
   - Run a quick existence check that each imported path resolves to a real file
5. Output a report:
   - ✅ Exports with confirmed consumers (list)
   - ⚠️ Exports with no consumers (list — may be intentional, flag for review)
   - ❌ Broken import paths (list — must fix)
6. If any ❌ found, stop and report — do not auto-fix without explicit instruction
