# Handoff — 2026-11-06 — people-v2 Stage 3 shipped, scout-v2 REV2 Stage 1 shipped

HEAD 0f3bb32 = origin/main. Tracked tree clean. todo/STATUS.txt + todo/RESUME.txt are current (written at this save point).

## What this session built
1. **people-v2 Stage 3 (13dfbad)** — the 1440 fit for Pipeline › People (widths 1096 px in the 1100 px card; Identified / Buyer
   as glyph columns ◉ / ✓; Emails + Company visits two-line cells; visible head "Emails") + the live read-only check
   `scripts/verify/people-v2-stage3.mjs` 24/24 (chip counts = raw queries merged by the P2 rule; 10 named people vs the summary
   table, /huddle/live, web_visits; Hilton's visits; the Identified date; CSV no "@"; Viewer; 390; the saved view's POST +
   DELETE the only writes, sales_settings restored). Jack ACCEPTED Stage 3 + choices 1-3. Bar 5 ("bar 5 ok people-v2") pending.
2. **scout-v2 REV2 Stage 0** — reported (registry seam needs no decision; open-by-key readers: only the company window has one;
   ledger/ScoutModal is LIVE via LedgerPage.js:13 — do not remove; D1 read functions listed with file:line).
3. **scout-v2 REV2 Stage 1 (0f3bb32)** — server only: `api/scout/{registry,search,retrieve,ask}.js`, `api/sales/scoutEntities.js`
   (11 entities, openers, vocabulary, D7 glossary from the data), `api/sales/scoutIntents.js` (10 intents via the `salesReads`
   seam + standing context), `api/hk/scoutEntities.js` (brands + contacts); `GET /api/scout/search` (sessionAuth) and
   `POST /api/scout/ask` (sessionAuth + aiLimit) in server.js; `fakeSupabase` gained ilike / or / contains / "data->>name".
   Tests scout 6 + scoutEntities 3; full suite node 1109/1109 (126) + Jest 685/685 (105). 0 Claude, 0 Apollo.

## Unresolved (waiting on Jack)
- scout-v2 Stage 1 choices: (1) search NOT behind aiLimit, only ask; (2) "emails doing" = goals/pulse only; (3) PII rule =
  cleanText then hasPii-drop; (4) the hk module's readers are already registered.
- people-v2 bar 5 click-through on prod. visitor-email-v2 bar 5 = Monday's 07:00 email.

## Next session, first
- Re-orient per CLAUDE.md (STATUS/RESUME, rev-parse + ls-remote = 0f3bb32, ls inbox/ — scout-v2 REV2 only).
- On "go scout-v2 Stage 2": rewrite PersistentScout / ScoutCommandBar per D3 (scope pill `prospector_scout_scope`, grouped
  results, answer panel with Records + the observed cost, thread ≤ 6, Add as task via `goalsApi.createWeekGoal` kind todo),
  navTo readers per D2 (People `?open=person:<key>`, Actions `?open=todo:<id>`, Accounts `?account=` — none exist today;
  the company window already reads `?open=<type>-<id>` at salesNav.js:89), remove ScoutActionButtons + buildScoutContext
  (no other importers), KEEP ledger/ScoutModal. Jest + prod build + N2 0 px at 1440 / 390 + the coder's own side-by-side PNG.
- Stage 3 after that: 5 real asks as Jack on HomeLover (declared cap Claude 5, Apollo 0, one Add-as-task row deleted by id).

## Gotchas
- Run live verifies sequentially, never under the suite loops; node suites one file at a time parsing the "ℹ pass" line; Jest
  one file per command (4-min cap); the local server serves build/ — rebuild before a browser verify.
- Playwright `getByRole(name)` matches substrings — use `exact: true` beside "Delete view <name>" buttons.
- Never `git add` inbox/, todo/, handoffs/ (untracked by convention).
