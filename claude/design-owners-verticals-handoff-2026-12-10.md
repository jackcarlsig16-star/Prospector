# Design handoff — owners-and-verticals-v1: Settings › Verticals, Settings › Owners, the hub
Date: 2026-12-10 · From: Design chat (Fable) · To: the planner
Design only. This is the handoff the spec owes before Stage 2 (`inbox/2026-12-01-1400-owners-and-verticals-v1.txt`, V1–V10).

Boards (repo, uncommitted), `specs/design/owners-verticals/`:
- `Verticals.dc.html` (1440) — Settings › Verticals: the list, with the Edit vertical modal open
- `Owners.dc.html` (1440) — Settings › Owners: a drag mid-way, the confirm card, the done line, the chip menu, initials, hygiene
- `Mine.dc.html` (1440) — the hub at /mine: Cyrus's, opened by the owner
- `MinePhone.dc.html` (390) — the hub on a phone
Canvas: HomeLover Sales IA, row 33 (OV*.dc.html, note t27). Each board carries its legend.

Read: the spec in full; `src/constants/verticals.js` (the 14 rows' ids and labels) at 8221893; kit-v2 rulings; the Board 3 colour rulings (K23).
Not read: `buckets.js`, the campaigns list and suggestions card as built, the Scorecard goal read, the plan lines' rows, the built Settings page (its tabs are Board 5's work, so these boards show a breadcrumb, not a tab row). No Stage 0 report exists yet, so every count on the boards is a bracket.

## Numbered decisions
### Settings › Verticals
O1. **A hairline table, no box, 16 rows.** Columns: drag handle · Vertical · Code · Kind · Play · Promise · Fit · Lead · Rules · Edit. Row order is the order every list uses; drag the handle to reorder.
O2. **Play, Promise and Fit start empty on every row** and read "— Set ▸" in amber. Nothing is seeded. "Set ▸" opens the modal on that field.
O3. **Gaps are amber words in the cell:** "no code" (Membership, General), "No lead" (nine rows).
O4. **One guarded Modal (560) edits everything on a row:** label · code · kind · play (five-way segmented: Lead now · Fix and push · Harvest inbound · Later · Partner) · promise 1–5 · fit 1–5 · rules (industries, NAICS sectors, name words, each a token field). The key shows in the modal's head, read-only: "key hospitality · never changes".
O5. **"＋ Vertical" is a soft button, not the primary.** The screen's one primary stays "＋ To-do". It opens the same modal, empty; the key is made from the label once.
O6. **Archive sits in the modal's footer, left, in the danger colour,** and asks with the one confirm card. Archived verticals fold into one line under the table ("Archived: n") that opens them with "Bring back". No delete anywhere.
O7. **Lead is read-only on this page** (a member dot and name). It is changed on Owners. Clicking it goes there.
O8. **Rules show as a count line** ("n industries · n NAICS · n words"); the lists live in the modal.

### Settings › Owners
O9. **Columns are the members; "Unassigned" is the first column.** A vertical with no lead is on screen, not in a hidden pool. Hairlines between columns, no cards.
O10. **Two sections, same columns:** Verticals, then Responsibilities. Each under a faded line.
O11. **A chip is a soft 8 px box with a grip.** Solid edge + "Lead" tag = lead. Dashed edge + "Support" tag = support. A vertical appears once as lead and may appear again as support in another column.
O12. **Drag mid-way:** the lifted chip takes the accent edge and a shadow; where it came from stays as a faint dotted chip; the column under the pointer shows one dashed accent slot that says what the drop does ("Drop to make Cyrus lead"). Dropping on a column's lower half adds support ("Drop to add Cyrus as support"); only the lead slot is drawn.
O13. **Every drop asks once** with the confirm card ("Move Retail lead to Cyrus?" or "Move Hospitality lead: Jack → Cyrus"), then one done line with Undo.
O14. **The same moves from a Popover on any chip:** Make lead ▸ · Add support ▸ · Open vertical ▸ · Unassign. This is the keyboard and phone path; on a phone there is no drag.
O15. **Responsibilities start with all eight in Unassigned.** I found no assignment for them in what I read; see question 2.
O16. **Initials:** a three-row list. JC → Jack, CY → Cyrus, each with "Change ▸". CL · FS · MK · SS sit on one row: "Not a member yet. Their sequences file as 'owner unknown'." with "Map ▸".
O17. **Hygiene is a list of counts in amber, each with "Open ▸"** to its filtered list: verticals with no lead · plan lines whose owner is not the lead · sequences with no code · code and owner disagree · campaign play is not the vertical's play · initials that match no member. The "use lead" click for a plan line lives in that opened list, not on this page.
O18. **A non-owner never sees this page.** No read-only variant is drawn.

### The hub (/mine)
O19. **The nav item is the member's own name,** under Home. The owner gets a member switch beside the page title; a member sees only their own hub and no switch. The breadcrumb says "viewing as owner" when it is someone else's.
O20. **The header is the page's one filled card (K4):** left, the verticals and responsibilities as read-only chips with Lead/Support tags; right, four figures: Meetings this week "n of goal" · Active opportunities · Signed · Lives.
O21. **Two columns under it.** Left = campaigns: Campaigns · Next for <name> · Content for <name> · Hygiene. Right = today's work: Today's queue · Visiting companies · Pipeline.
O22. **Campaigns list by family.** One row per family (the code without the version), v1 and v2 side by side in mono with the same measure, then the verdict pill: green "Scale", red "Stop or rewrite", neutral otherwise. A partial campaign reads "n of n held". Outlook-only touches are one muted computed row, "Outlook · Cyrus".
O23. **Next for <name>:** each suggestion is one row with its "why" line in mono and two links, "Plan it ▸" and "Draft a brief ▸". No rainbow edge: Draft a brief copies a text pack and runs no AI (K23).
O24. **Content for <name> is a dashed placeholder** saying it arrives with Stage 3 and what a row will read. Stage 2 builds a–h minus d; the slot is held so the page does not move later.
O25. **Today's queue:** the Today rows for his verticals' targets. The two enrol rules are amber flags on the row ("touched by Jack n d ago", "3 people here this week"), never a block.
O26. **Visiting companies:** company · vertical · "n page views" (and "active a weeks") · "in a campaign" or amber "untouched". Dec 9 glossary wording; no "visits".
O27. **Pipeline is eight stage counts in one hairline strip,** each a link to Pipeline filtered to owner + stage. No chart.
O28. **Hygiene on the hub = the same count rows, his only.**
O29. **Phone:** the header card with the four figures in a 2 × 2, then six 56 px rows (Today's queue · Campaigns · Next · Visiting companies · Pipeline · Hygiene), each opening its list as a full-screen sheet. The member switch is 44 px.
O30. **Treatments:** K2 hairlines for every table and column; K1 faded line per section; K4 only the hub header; K7 chips, buttons, segmented picks; K8 code, Lead/Support and initials tags; K6 verdict pills and the primaries; K18 one dot grid per page, behind the title area only. Amber = gap. No section colours on these pages: the Board 3 section identities belong to the account card's sections.

## Real vs placeholder
Real: the 14 labels and keys from `verticals.js`, plus Education and Rental rewards from the spec; the short codes the spec lists; leads Cyrus = Hospitality, Seif = Real estate, Jack = the other five of the seven constituencies (the spec's sentence on the plan lines); nine verticals with no lead (16 − 7); the eight responsibility labels; initials JC, CY and the four unmapped; HOS-PUSH-COLD (the spec's bar-5 example); Hilton, 5 active weeks; the play words; the stage names.
Placeholder: every count and rate; kind for Government and Rental rewards; the code for Manufacturing (drawn "[AER]"); the code-to-vertical pairing in general (see question 1); Retail under Cyrus on the hub (it assumes the Owners board's drag); the rule lists in the modal; the other campaign families; the suggestions.

## Questions for the planner
1. Codes: the spec lists 14 short codes for 16 rows. I paired HOS, REA, CU, GOV, BRK, MKP, FIT, RET, HLT, FIN, TEC, EDU, RRW by name, guessed AER = Manufacturing, and left Membership and General with "no code". Correct?
2. Responsibilities: who leads each of the eight today, or do they all start unassigned?
3. Is Seif a column on Owners? He has view access but leads Real estate on the plan. Drawn as a column.
4. O12: is "drop on the lower half = support" acceptable, or should support only come from the chip menu?
5. O19: the hub's place in the nav (the member's name under Home). The Board 2 shell has Home · Today · Pipeline · Settings; this adds a fifth item.
6. O24: keep the dashed Content slot in Stage 2, or leave it out until Stage 3?
7. Kinds for Government and Rental rewards.

## Planner's rulings (Dec 10, 1:35 PM): inbox/2026-12-10-1335-owners-verticals-design-rulings.txt
Q1 AER = Manufacturing; Membership = MEM, General = GEN (Prospector-assigned, editable). Q2 all eight unassigned; Jack drags from the plan's table (that is the bar 5). Q3 Seif is a column. Q4 drop = lead only; support from the chip menu (amends O12). Q5 fifth nav item, the member's first name. Q6 no Content placeholder in Stage 2 (amends O24). Q7 Government = employer, Rental rewards = partner. "No lead" muted not amber; verdict words = campaign-tracking's; identified people on O26 rows.
