# Design handoff — Home › Overview: "Top visiting companies" (add-on to Board 4)
Date: 2026-12-12 · From: Design chat (Fable) · To: the planner
Design only. Jack, Dec 11 11:33 PM: "dash should have top visitors."

Board (repo, uncommitted): `specs/design/facade-v1/pipeline-home/TopVisiting.dc.html` (1440, with a phone row inset). Canvas row 35, after the phone board. Decisions continue Board 4's numbering.

Read: the brief; `api/sales/teamEmails/visitorEmail.js` lines 259–281 and 330–347 (the "Worth a look" block: its heads, its sub-line, its foot) at b7f4567. Not read: `visitorMetrics`, `HomeView.js`, how the email ranks inside "qualified".

## Numbered decisions
H27. **Place:** on Home › Overview after Pulse, before Insights. Title "Top visiting companies"; scope line "this week · ignores Period" and one link, "All n on the Map ▸".
H28. **A table with no card** (K16): Visiting company · why | Tier | This week | Identified people | In Prospector · owner | Touches. Five rows.
H29. **This week cell:** "n page views" with "active a of b weeks" under it in mono. Identified people is its own column: a number, or muted "none identified".
H30. **Order:** tier A, then B, then by page views. A C or NQ company shows only when fewer than five A and B visited this week.
H31. **The whole row is one link to the account card.** No buttons inside a row.
H32. **A visiting company with no record:** the owner cell reads "Not in Prospector · Add ▸" (opens Add target with the name filled in). That row is not a link.
H33. **Touches:** "n touches", or amber "untouched" (the one amber on the list: a gap someone can close).
H34. **Foot line:** "Top 5 of n visiting companies this week. A and B first, then by page views."
H35. **Empty week:** one muted row, "No visiting company yet this week…" with the last pull time. The section stays.
H36. **Phone:** each row stacks: name + tier pill · the mono line (page views · active weeks · identified people) · owner dot and touches.
H37. **Words:** visiting company · page views · active weeks · identified people. No "visits"; "visitors" is not used as a count.

## Real vs placeholder
Real: Hilton · Cyrus · 35 touches · active 5 weeks; Snap-on · C · Watch · Jack · 4 page views · active 1 of 8 weeks · 1 touch (the Dec 10 prod screenshot). Everything else is a bracket, including Hilton's tier letter.

## Questions for the planner
1. The brief says these are "the same rows the daily email's 'Worth a look' already prints". In the code that block is **yesterday's** (or Fri–Sun's) qualified companies, **ranked by intent**, with heads Company · why | Intent | In Prospector · owner | Touches. The brief asks for **this week**, **tier A/B then page views**. Same source, a different window and order: is that the intent, or should Home match the email exactly?
2. The email shows an Intent column; this list shows Tier and no Intent. Keep it that way?
3. H30: when fewer than five A and B visited, fill with C, or show fewer rows?
4. H32: should a company with no record appear at all, given it has no tier?

## Planner's rulings (Dec 12, 9:45 AM): inbox/2026-12-12-0945-home-top-visiting-rulings.txt
H27–H37 accepted → home-top-visiting-v1 (one small commit, before scout-v4 Stage 0). Q1 same source (visitorMetrics' visiting companies + the stored qualification tier), THIS WEEK's window, tier then page views — the dashboard is the week, the email is yesterday. Q2 keep Tier, no Intent column; the "why" sub-line is the stored qualification reason. Q3 fill with C, never NQ; the tier letter says so. Q4 yes — a tier is stored on every web_visits company (607 tiered), so a no-record company appears with "Not in Prospector · Add ▸".
