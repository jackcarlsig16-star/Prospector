# Design handoff — facade-v1 Board 5: Settings (P9)
Date: 2026-12-10 · From: Claude Code (the coder, at Jack's ask while he was out) · To: the planner
Design only. Nothing here is built. This is the board Stage 5 owes (`inbox/2026-12-02-0830-facade-v1.txt`, P9), plus the Settings › Plan rows from `inbox/2026-12-10-1340-scorecard-2027-v1.txt` (S1, S4, S6).

Boards (repo, uncommitted), `specs/design/facade-v1/settings/`:
- `Settings.dc.html` (1440) — the one list, the Workspace page with a cap mid-edit, the done line, the import card, the tier Delete card, the two read-only Company context settings
- `SettingsPhone.dc.html` (390) — the list, Workspace's caps, Plan's four actions

Read: P8, P9 and Stage 5 of the facade spec; scorecard S1, S4, S6; `salesNav.js` (today's Settings tabs: Team emails · Funnel model · Company context · Plan); the setting names found in `api/sales` (`auto_create_daily_cap`, `people_search_daily_cap`, `context_import_cap`, `call_cap`, `visitor_window`, `untouched_days`, `plan_tolerance`, `weekend`).
Not read: the built Settings pages themselves, the stored values, the setting names for people-per-company, headcount credits and the plan switch (drawn `[key]`), the Fathom card on Connections. Every value is a bracket.

## Numbered decisions
S1. **Settings is one list of seven pages, drawn in the page:** Workspace · Funnel model · Team emails · Company context · Connections · Voice profile · Admin (Team · Switches). Hairlines, no cards. The shell's nav keeps one "Settings" item.
S2. **Verticals · Owners sit at the end of the list, muted,** until owners-and-verticals-v1 ships them. Then the list is nine names.
S3. **Workspace is four sections under faded lines:** Daily caps · Visitors and schedule · Plan · Capacity and gauges.
S4. **All six daily caps are one hairline table:** cap · what it limits and how much is used today · the setting name in mono · the value. People per company, Headcount credits and Context import carry a "new here" tag (no screen before).
S5. **Fathom extract's cap is a row in that table,** tagged "moved here". It leaves the Fathom card on Connections.
S6. **A value is a button.** Click it, type, Enter saves, Esc cancels. The edited value takes the accent edge, the row a faint wash, and "was 25" prints under it. One value at a time; no Save bar and no dirty guard.
S7. **Every write on every Settings page ends with one done line:** "People search cap: 25 → 40 a day. Undo 8 s". After Undo: "Undone. People search cap is 25 a day again." The event row is written by the server and is not listed on the page.
S8. **Switches** (Weekends, Plan on Home) are round toggles and write the same way, with the same done line.
S9. **The scorecard's four actions are rows in the Plan section,** each saying what is stored before its button: Import weekly targets (CSV) · Import Fortune 500 (CSV) · Write last week's actuals · Export weekly targets + actuals (CSV).
S10. **An import asks once with the diff** on the one confirm card ("[n] new · [n] changed · [n] the same; the TOTAL row is not stored"), then a done line with the changed-row count and Undo.
S11. **"No list yet" on the Fortune 500 row is the page's only amber:** a gap a click on this page fixes.
S12. **Capacity and gauges** holds the scorecard's settings rows as plain values: email cap per person a day (30 until Jan 18, then 60) · people sending (2) · gauge colours (90 % · 50 %) · engine targets a week (3 · 1.5 · 1.5).
S13. **Funnel model's tier Delete** asks with the one confirm card and ends with an undoable done line.
S14. **Company context shows compose_prompt and compose_rules read-only,** dashed, labelled "typed by SQL today". No Edit.
Phone: the list is the first screen (seven 56 px rows); a page opens full-screen with "‹ Settings"; values and buttons are 44 px; setting names are not shown.
Treatments: K2 hairlines throughout, K1 per section, no K4, K7 values and buttons, K8 the two tags, K6 only "＋ To-do". No section colours and no rainbow: nothing on Workspace runs AI.

## Real vs placeholder
Real: the seven page names; the eight setting names listed under "Read"; the four Plan action labels; 30 → 60 on Jan 18; 2 people; 90 % / 50 %; 3 · 1.5 · 1.5.
Placeholder: every [n], [date] and [key]; "25 → 40"; the diff lines in the import card; the tier name; that a tier's companies "fall to the tier below"; the one-line descriptions of each cap.

## Questions for the planner
1. **Plan's place.** Scorecard S1/S4 name the page "Settings › Plan". Facade P8/P9 fold Settings › Plan into Workspace. Drawn as a Plan section on Workspace. Keep that, or is Plan an eighth page?
2. **Capacity rows.** The scorecard's settings rows (cap, cap date, people, thresholds ×3, engine targets ×3) are drawn editable on Workspace. The scorecard spec does not say they get a screen. Editable here, or SQL-only like buyer_titles?
3. **The event rows.** P9 asks for a record of every change; the board shows only the done line. Should a page list recent changes (key · old → new · who · when)?
4. **"Used today"** beside each cap needs a count per cap. Is that read available for all six, or do some rows drop it?
5. **Undo on an import and on Write last week's actuals.** Drawn undoable for the imports. Is the actuals write undoable, or is a re-run the only correction (S4 says the writer is idempotent)?

## Also changed today, to the 1:35 PM rulings (`specs/design/owners-verticals/`)
- `Verticals.dc.html`: MEM and GEN as dashed code tags (Prospector-assigned); AER without brackets; Government = Employer, Rental rewards = Partner; "No lead ▸" in the muted ink, linking to Owners; the legend's amber rule rewritten.
- `Owners.dc.html`: the drop slot always reads "Drop to make <name> lead"; the section note and legend say a drop means lead only and support comes from the chip menu.
- `Mine.dc.html`: the Content placeholder and its legend mark removed (marks renumbered); "[verdict]" → "Keep testing"; "identified people: [n]" after page views. Not re-rendered after the edit.

## Not done
Board 4 (Pipeline + Home, P7 + P8) is not started. LogTouchForm and PartnerDomains' kit pass (ruling 1355, choice 5) belongs to it.
