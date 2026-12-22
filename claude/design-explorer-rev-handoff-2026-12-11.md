# Design handoff — Board 6: the Explorer card REV (Team, then Members)
Date: 2026-12-11 · From: Design chat (Fable) · To: the planner
Design only. Jack on prod today: "a ton of filters but no toggle between me and Cyrus; Person gives a really complex graph with tons of colors."

## Which Explorer, which chart (the planner asked for file:line)
- **Not the Nov 30 handoff's explorer.** `claude/design-vertical-explorer-handoff-2026-11-30.md` is the vertical explorer: a treemap of companies in a vertical, a route off the Plan. It has no "Person" chart, no member split, and is not built (designed REV 4, ruled, spec owed). Nothing in it is revised here.
- **This board revises the Explorer card:** `src/components/salesAnalytics/goals/ExplorerView.js` (259 lines), mounted on Home › Overview at `goals/HomeView.js:113` and on Home › Email at `AnalyticsView.js:149` (HEAD b37dc3d).
- **The "Person" chart** is that card with Split set to Person:
  - the Split control: `ExplorerView.js:199` (a dense Segmented over `SPLITS`)
  - the options: `src/constants/explorerLayers.js:17` — Team · Person · Mailbox · Sequence · Cohort
  - one series per member per layer, in the member's colour: `api/sales/explorerMath.js:58` (and which layers split: `:39-46`)
  - drawn with `stroke={s.color}`: `ExplorerView.js:89`; the colour legend under the chart: `ExplorerView.js:248-249`
  - Home's default is four layers (`explorerLayers.js:23`). With three members and Unassigned, the email layers alone can draw twelve coloured lines; sixteen if every layer split.
- **The "ton of filters":** the nine layer chips (`ExplorerView.js:183-195`), then Show · By · Split · Height on one row (`:197-200`), then Saved views · Save view · Share (`:203-206`).

Boards (repo, uncommitted), `specs/design/explorer-rev/`:
- `ExplorerTeam.dc.html` (1440) — the Team view, what opens
- `ExplorerMembers.dc.html` (1440) — Members, alone; Members, over the team
- `ExplorerStates.dc.html` (1440) — View ▾, the hover card, Measure ▾, the table, an empty member, was → is
- `ExplorerPhone.dc.html` (390)
Canvas: HomeLover Sales IA, row 36 (note t30). Each board carries its legend.

Read: `ExplorerView.js` (the comment block, the controls, the draw and legend lines), `explorerLayers.js` in full, `explorerMath.js:36-62`, the test's member colours. Not read: `explorerModel.js`, the saved-views routes, the Scorecard's use of the same chart (`WeeklyChart.js`), the Email page's defaults beyond `AnalyticsView.js:30` (it opens on Split › Mailbox, Tall).

## Numbered decisions
### Controls
E1. **"Who" replaces Split:** a two-way switch, Team · Members. It is the first control on the card.
E2. **Team is the default** on Home and what a reset returns to.
E3. **Layers are renamed "Measures".** Same nine, same glyphs (square = a count, dash = a rate), same colours. In Team, any number can be on (as built). A colour on this card always means a measure, never a person.
E4. **Everything else moves into one "View ▾" Popover:** Show (Lines · Columns · Table) · By (Week · Day) · Height · Break down the team by (Mailbox · Sequence · Cohort) · Saved views · Save this view… · Download. Two rows of controls instead of five.
E5. **Mailbox, Sequence and Cohort open as a table, not a chart.** They are the other source of one coloured line per thing. See question 2.

### Members
E6. **One measure at a time in Members.** Measures becomes a single pick ("Sent ▾"). The glyph beside it is grey.
E7. **A second switch, only in Members:** Alone · Over the team.
E8. **Member chips:** one per member, a round dot in the member's colour and the first name; yours says "· you".
E9. **Alone = one small chart per member, side by side,** same y-axis. The member's line is solid in the text ink with the built points; the team's line is dashed grey behind it. Head of each panel: dot · name · "n sent · n % of the team". All chips are on; clicking one leaves that panel alone at full width.
E10. **Over the team = one chart.** The team is dashed grey. The picked member is 2.5 px in the text ink with points. The other members are 1.5 px grey without points. Exactly one chip is on; it opens on the viewer.
E11. **Member colour appears only as the round dot (K24):** on the chip, at a panel's head, at the end of a line beside the name, in the hover card and the table head. No line, column or area takes a member's colour. The colour legend under the chart goes.
E12. **End labels:** dot · name · last value. The picked member's is bold.
E13. **Counts vs rates:** a count draws the member's count against the team's total; a rate draws the member's rate against the team's rate.
E14. **Unassigned** (mailboxes with no member) gets no chip and no panel. It is a row in the hover card and a column in the table, and the Alone view prints its total in the line under the panels.
E15. **A measure that cannot split by member is listed and marked "team only"** (Visitors; `explorerMath.js:39`). Picking it is not possible in Members.
E16. **A member with nothing:** a flat line at zero and "no sends in these 9 weeks". The panel stays.

### Shared
E17. **Hover card:** the bucket and the measure, then Team, then the picked member in bold, then the others, then Unassigned. Dots, not swatches.
E18. **Show › Table** in Members: Week of · Team · one column per member · Unassigned. It is the accessible view of both Members positions.
E19. **Phone:** Who is full width; View ▾ beside it. Members opens Over the team only. No end labels: rows under the chart carry dot, name and this week's value, and tapping a row picks the member.
E20. **Treatments:** no card round the Explorer; a K1 faded line under its title. K7 switches and buttons, K8 measure tags, K6 dots, K16 table. The built chart marks stay: 2 px lines, round points, the hollow current point, the shaded current bucket.

## Dataviz checks
- Members uses no categorical palette: text ink (#E9ECF0), muted (#A8B2C0) and faint (#6B7480) on #0B0D10, with dash and weight as the second cue. So the palette validator was not run; there is nothing categorical to validate.
- The faint grey lines are 3.8:1 on the ground: above the 3:1 graphics floor, below text contrast. Their end labels are in the muted ink (8.5:1).
- Team keeps the built nine measure colours unchanged; I did not re-validate them.
- One axis per chart in Members. Team keeps the built left (counts) and right (rates) axes; the right axis is not drawn on the board.

## Real vs placeholder
Real: the file:line references above; the nine measure names, glyph kinds and colours; the five split names; Show, By and Height options; the three members and their dot colours; "8 weeks + this week".
Placeholder: every value ([n]); every line's shape (illustrative, not data); the week labels' dates; "n % of the team".

## Questions for the planner
1. Home › Email opens the same card on Split › Mailbox, Tall (`AnalyticsView.js:30`). With E5 that default becomes a table. Should Email open on Team instead?
2. E5: tables for Mailbox · Sequence · Cohort, or keep their charts and only fix Person?
3. E15: the "Visitors" layer. The Dec 9 glossary has no count called "visitors". What does this layer count (visiting companies, or page views), so the measure can be renamed?
4. E9: is "n % of the team" wanted in the panel head for counts, or only the count?
5. Saved views store `split`. What should an old view saved with Split › Person open as: Members › Alone on its first layer?
6. Does a Viewer see Members? Drawn with no gate (it is read-only data).

## Planner's rulings (Dec 11, 4:00 PM): inbox/2026-12-11-1600-scorecard-stage3-and-board6-rulings.txt Part 2
E1–E20 accepted → explorer-card-rev-v1. Q1 Email opens on Team, Tall. Q2 tables. Q3 "Visiting companies" (unique visiting companies per bucket, explorerMath.js:143), team only. Q4 both, as drawn. Q5 Members › Over the team on the first layer, the viewer picked; the saved row untouched until re-saved. Q6 yes. Member dots = the K24 colours on file; Team's nine measure colours run through the validator and are reported, not changed. Builds after scorecard Stage 3b, before the scout audit.
