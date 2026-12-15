---
description: Write the stage's migration file, print it in a COPY THIS block with the proof query and expected rows, and STOP for Jack's pasted proof rows.
argument-hint: <spec-stage>
allowed-tools: [Bash, Read, Write]
---

# /migration — the file, the proof, the STOP

1. Write `supabase/migrations/<YYYYMMDD>_<spec>_<stage>.sql`: idempotent (IF NOT EXISTS / DO $$ … $$); a header
   comment that says what each table / column / settings row is and that NOTHING IS SEEDED; RLS (members read via
   the existing read policy; every write is the server's with the service key); at the end a proof SELECT that
   returns N rows (`n, item, found`) — the expected `found` for each row in the header.
2. Print, in this order:
   - the path
   - `COPY THIS` → the whole file in one fenced block (Jack runs `pbcopy < <path>` → Supabase SQL editor → Run)
   - the expected proof rows as a table
   - `STOP — paste the proof rows`
3. Do nothing else until the rows arrive. With rows pasted: compare each `found` to expected; print
   `proof: <n> of <n> match` or name the row that differs and STOP again. Never edit a migration that has run:
   a change is a NEW file.
The migration file is committed with the stage that needed it (never alone, unless the planner says so).
