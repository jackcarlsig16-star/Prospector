# Design handoff — the Company plan page (HomeLover)
Date: 2026-11-30 · From: Design/IA chat · To: the planner (for SPEC company-plan-v1)
Design only. Nothing here is a spec.

Mockups, `specs/design/plan/`: Plan.dc.html (1440) · PlanGoal.dc.html (edit + drill to Today) · PlanEmail.dc.html (640, investor + internal) · PlanPhone.dc.html (390). Canvas: HomeLover Sales IA, row 27.
Read: `claude/company-plan-overview-2026-11-30.txt`, `inbox/2026-11-30-1235-funnel-design-rulings.txt`, the funnel handoffs (the compact form is D12).
**Every number is a bracketed placeholder.** There are no 2027 targets yet.

## Numbered decisions
### The page
P1. Dashboard › Plan, the last sub-tab (Home · Email · Scorecard · Sources · Calls · Funnel · Plan).
P2. Top: one vision sentence, nothing else from a V2MOM. Label "2027 · where we are going", a pencil for the owner.
P3. Right of it: year select · Export CSV · + Goal (primary). Under it one line: the date, "week n of 52", and "every 'to date' is read from the Scorecard or the Funnel, never typed".
P4. One tree table, not five pages. Columns: Goal (indented, caret, name, measure tag) · Owner · Period · To date · bar · Goal · Status · ⋯.
P5. Default open state: company goals → quarters. The current quarter opens to months, the current month to weeks. The page remembers what you opened.
P6. Company goals on inset rows, 46 px; children 40 px, indent 22 px per level. Month and week rows inherit the measure tag.
P7. The current week's row is tinted with a "This week" tag and "Open Today ▸".
P8. The bar is a bullet: track = goal, fill = to date, a 2 px accent tick = where pace says you should be today. One scale per row.
P9. Pace is printed as a count, "on pace for ~n". No percentage anywhere.
P10. Status is a word in a pill with a glyph: ▲ Ahead · ● On pace · ▼ Behind · ✓ Done · ○ Not started. Never colour alone.
P11. Gaps are dashed amber rows, not omissions: "No target yet", "No owner". The bar becomes a dashed empty track; To date and Goal read "—".
P12. A measure tag says where the actual comes from: "Outcome", "Funnel · audience", "Funnel · approached", "Scorecard · meetings".
### Under a goal row
P13. Opening a company goal shows a detail band before its quarters: the compact funnel (D12) for companies first approached in the plan year, "Open the Funnel ▸" · How Prospector moves this · Obstacle · Last change.
P14. "How Prospector moves this" is a row of generated-look chips (Creamsicle outline, spark), one per attached feature; clicking opens that feature.
P15. Obstacle is one line, 140 characters. Last change is the newest note with "n notes".
P16. The compact funnel appears only on company-level goals.
### Owners and verticals
P17. A separate card under the tree, one row per vertical: Vertical · Owner · Goal lines · Approached · Audience · Meetings · Clients · Status.
P18. First row "Go-to-market overall · Jack" on an inset ground: everything rolls up here.
P19. Rows: Hospitality · Cyrus; Real estate · Claire; Wealth · banks · credit unions · "Owner to be named"; Government, Brokers · consultants, PEO · platforms, Membership · "No owner".
P20. An unowned vertical keeps its actuals; only Owner and Status are gaps ("No owner · Assign", "No goal lines").
P21. The card's header carries the count: "5 of 7 verticals have no owner".
P22. Assign is the people-assign list. Assigning an owner offers "+ Goal for <vertical>" next.
P23. A vertical owner's goal is a child of Jack's matching company goal (same measure); it shows in the tree under that goal and in this card as "n lines".
### Editing a goal line
P24. Edit opens from ⋯ or the pencil as a 520 px panel: Name · Measured by + Owner · Target + Period · Split across months · To date (read-only, says where it is read from) · How Prospector moves this · Obstacle · Notes · Archive / Cancel / Save.
P25. "Measured by" is a one-click list in three groups: Outcome (a count you confirm · yes/no by a date) · Funnel (companies approached, audience approached, came back, meetings, clients) · Scorecard (the weekly registry's goalable rows). Nothing new is computed for the plan.
P26. Split: "Evenly" or "Typed". Weeks are always split evenly from the month and written into the Scorecard's weekly goals.
P27. To date is never editable. For an Outcome goal measured by "a count you confirm", the confirm is a separate "+1 confirmed" action with a note, logged as an event.
P28. Every save takes an optional note and writes one line to Notes (who · what changed · when).
P29. Archive, never delete.
P30. Permissions: the workspace owner edits every line; a member edits the lines they own; a Viewer sees no pencil, no ⋯ and no + Goal.
### Drill-down to Today
P31. A breadcrumb carries the path: 2027 › Q1 › February › Week of Feb 8 › Today.
P32. The week view states the line in this week's terms: to date · on pace for · this week's goal, and one sentence on what carries the line this week.
P33. Five day tiles, Mon to Fri, today outlined in the accent, future days dimmed.
P34. "On Today that moves this line · n" lists the to-dos that count, in Today's row style with their Scout verb, and "Open Today with this filter ▸".
P35. Home's pulse reads the current week's row of the first company goal, with the same status pill.
### The monthly email (640)
P36. Tables only. Order: masthead · "2027 plan · <month> snapshot" · scope line · the vision sentence · Goals · The lead goal by quarter · By vertical · the account funnel as four tiles · (internal only) Obstacles · How to read this · footer.
P37. Investor version strips people, internal scores and obstacles. Goals table has no Owner column. An unowned vertical reads "Not yet staffed".
P38. Status in the email is a glyph and a word in bold; gaps are amber tags. It reads in greyscale.
P39. No percentages. "On pace for ~n" is a count, and the method box says it is not a forecast.
### Phone 390
P40. Goal cards, one per company goal; open, the children are 44 px rows that indent; the current week is tinted.
P41. Owners and verticals is a plain list with the "5 of 7 no owner" chip. Editing is a full-height sheet. Export is in ⋯.

## Real vs placeholder
Real: the five levels; the sub-tab list; member names and roles as briefed; the seven verticals and which are unowned; the measure groups; the feature names on the "how" chips. Placeholder: every number, date, target, status and bar length; the goal names; the vision sentence; the obstacle and note lines; the three to-dos in the drill-down; Claire's colour.

## Questions for the planner (answered in inbox/2026-11-30-1300-company-plan-v1.txt, Q1–Q10)
1 Is Claire a member? 2 How a vertical line rolls up. 3 Which field carries a company's vertical. 4 How wide "On pace" is. 5 "Clients signed" from the Clients stage or by hand. 6 Which to-dos move a line. 7 Obstacles in the investor version. 8 Quarters with no target. 9 Before Jan 1, 2027. 10 Add the overview to the project docs.
