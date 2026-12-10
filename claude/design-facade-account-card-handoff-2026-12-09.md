# Design handoff — facade-v1 Board 3: the account card (Stage 3, P5)
Date: 2026-12-09 · From: Design chat (Fable) · To: the planner
Design only. The coder builds to the boards after the planner's rulings.

Boards (repo, uncommitted), `specs/design/facade-v1/account-card/`:
- `AccountCard.dc.html` (1440) — the employer window (Hilton) over the dimmed Pipeline, numbered callouts, legend
- `AccountCardStates.dc.html` (1440) — A Add a note (dirty guard) · B Edit details · C Journey confirm · D stale-screen guard · E Jump to stage · F done lines · the person card and to-do panel
- `AccountCardLayouts.dc.html` (1440) — the employer window with More ▾ open · the partner layout · the target layout
- `AccountCardPhone.dc.html` (390)
Canvas: HomeLover Sales IA, row 32 (FacadeCard*.dc.html, note t26).

Read: facade-v1 spec P5; kit-v2 rulings; Board 1 and 2 rulings; `audits/facade-v1-report.txt` § E (a–g); `CompanyActions.js`, `CompanyDrawers.js`, `topTargets/TierChip.js` at 64e04ca; the Dec 9 visitor glossary.
Not read in full: `controls-company.csv` row by row, `OpportunityPanel.js` (the 19 fields are drawn as 12 named + "the remaining seven"), the person card and partner row components. Counts below are the audit's and the spec's.

## What changes, block by block
| Block | Today | Board 3 | Kit |
|---|---|---|---|
| Shell | centre window, footer with "Open full card →" · "Esc closes" · Close | same window, no footer | Modal shell; K20 no box inside |
| Head | name · type chip · Pin · Intent link (a Recompute trigger) · site · ⋯ · ✕ | name · type tag · tier chip + always-on flag · Intent tag (not a button) · Pin · site · ✕ | K6 chip, K8 tags, K7 Pin and ✕ |
| Actions | grouped Reach / Capture / Learn / Decide, plus ⋯ menu | one row: Note · To-do · + Decision maker · Draft email ● · Research ● · Make client · More ▾ | K7 |
| Facts | facts row + three single lines (Vertical, Campaigns, Meetings) | one hairline strip of eight | K2 |
| Journey | card; nodes forward, "Researched" and "Client" nodes double as triggers | band; the next node moves forward, nothing else is a trigger | K2, K6 nodes |
| Blanks | seven placeholder rows and cards | one "Not set:" line | K2 |
| Drawers | seven rows with "+ Note", "+ Add", "+ Contact", "+ Upload" | seven rows, each with one "Add ▸" / "Open ▸" / "Files ▸" link | K1 header, K2 rows |
| Fit, Intel | cards; Fit has Recompute, Intel has Run research / Refresh | sections under a faded line; no buttons | K1 |
| Forms | inline, under the head | guarded Modals over the window | Modal + DirtyGuard |

## Controls: kept, merged, removed (audit: 160 controls, 49 duplicates)
- **Research ×4 → 1.** Kept: the Actions button (paid dot). Removed: the bare R key, Intel › Run research / Refresh, the Journey "Researched" node as a trigger.
- **Recompute ×3 → 1.** Kept: More › Recompute score. Removed: the Intent link in the head, the Intent breakdown button, Fit › Recompute score.
- **Note / To-do / Contact ×3 → 1 each.** Kept: the Actions buttons (N / T / C are shortcuts for those buttons). The drawer rows' "Add ▸" open the same modal; they are the same trigger in a second place by the spec's own rule.
- **Close ×4 → 1 + Esc.** Kept: ✕ and Esc. Removed: footer Close, backdrop click.
- **Source ×3 → 1.** Kept: More › Source. The Source fact is read-only; "Set it" goes.
- **Stage ×2 → 1 control, 1 route.** The Journey's next node, and More › Jump to stage, both on the advance route with `expect`.
- **Make client ×2–4 → 1.** Kept: the Actions button. The Client row's link reads "Make client ▸" and opens the same modal; the Journey "Client" node is not a trigger.
- **Owner on a live partner ×2 → 1.** The Owner fact.
- **Follow up ×3 → 1.** Draft email.

## Numbered decisions
A1. **Head order:** name · type tag · tier chip · always-on flag (plain muted text after the chip, as built) · Intent tag · spacer · Pin · site ↗ · ✕. The tier chip is the built `TierChip`: "A · Hot" in the accent, "B · Qualified" in text, "C · Watch" soft, "NQ" muted; the why on hover.
A2. **Intent is a square tag ("Intent 78"), not a link.** Recompute moved to More. The tag's title says so.
A3. **One actions row, no groups.** Order: capture (Note · To-do · + Decision maker) | reach and learn (Draft email ● · Research ●) | Make client · More ▾. Thin dividers between the three sets. Key hints sit inside the buttons.
A4. **No round primary in the window at rest.** The window sits over a page whose header already has "+ To-do" (one primary per screen). Save in a modal is the round primary (T9).
A5. **"+ Decision maker" on an employer, "+ Contact" on a partner** (the spec's relabel). On an employer it still appends to `decision_makers`; the "Not set" line names it "Decision maker" so the word matches.
A6. **Draft email opens the Board 2 Write email modal (T1), with the paid dot.** On a visitor or Apollo-only row, where it only copies a prompt, the button reads "Copy email prompt" with no dot.
A7. **More ▾ is one Popover, 250 px,** free items first, then a hairline, then the destructive ones. Employer: Source · Website · Jump to stage · Edit details · Recompute score · Check Apollo | Deprioritize · Mark lost. Partner: Add referred company · Add referred client · Book check-in · Source · Jump to stage · Recompute score · Check Apollo | Deprioritize. Target: Source · Website · Recompute score · Check Apollo | Not a fit. A deprioritized record shows "Bring back" in place of Deprioritize.
A8. **Sub-lists swap in place.** Jump to stage replaces More's rows with the stage list and a back row (the people-assign pattern). No nested popover.
A9. **Facts are one hairline strip, eight cells for an employer:** Owner · Team · Priority · Employees · Type · Source · Touches · Page views. A "▾" marks the editable ones (Owner, Team, Employees, Type). Owner opens the Assign Popover; the others open a small guarded Modal. Priority, Source and Touches are read-only here.
A10. **Page views, not visits (Dec 9 glossary, R12).** The Website fact becomes "Page views: n this week" with "active a of b weeks" under it. The Signals row previews "Page view · /path · date". Fit's first axis is "Page views". The drawer "Signals & visits" is renamed "Signals".
A11. **Vertical, Campaigns and Meetings single lines leave the head.** They move into Edit details (Vertical) and the Activity rows' previews. See question 3.
A12. **The Journey is a hairline band and the one stage control.** Done nodes are green with their date; the current node is white; the next node is dashed in the link colour and says "click to move". Only the next node is clickable.
A13. **A Journey click asks once,** with the one confirm card: "Move Hilton to Replied? Contacted → Replied, dated today. You can undo it for 2 minutes." Cancel · Move to Replied.
A14. **Stale screen = the same card, one button:** "Hilton changed while this was open. [Cyrus] moved it to Meeting [2 minutes ago]. Nothing was written." Reload the card.
A15. **"Not set:" is one line** under the Journey: the amber word, then each blank as a link with "Add ▸" (Next step · Champion · Terms · Decision maker for Hilton). Each opens that field's modal. The line is absent when nothing is blank.
A16. **Activity = the seven drawer rows under one faded line:** Signals · People · Open to-dos · Waiting on them · Notes & touches · Client · Files. Each row: label · count · one-line preview · one link. Links: "Open ▸" (Signals), "Add ▸" (People, Open to-dos, Waiting on them, Notes & touches), "Make client ▸" (Client), "Files ▸" (Files). Clicking the row still opens the drawer in place.
A17. **Intel says "researched [date] · refresh with Research"** in its header and has no button.
A18. **Every form is a guarded Modal over the window** (560 default): Note, Decision maker / Contact, Source, Website, Deprioritize (reason), the small fact editors. To-do uses the Board 2 Quick capture modal with the company filled in. Esc, ✕ and the backdrop ask the DirtyGuard when dirty.
A19. **Edit details is one guarded Modal, 760 wide, three columns,** from More. It holds the opportunity panel's 19 fields in the panel's order. Stage is not in it. This replaces "Open full card →" for employers.
A20. **Make client is a guarded Modal** (was a 620 side sheet portaled to body). Esc closes the modal only; the window stays.
A21. **Done lines use the one Toast:** "Hilton: Replied." Undo 2:00 · "Note saved on Hilton." Undo · "Hilton is a client." Undo · "Research started on Hilton. It lands in Intel." (no Undo). Save note and Save contact gain an Undo; today they have none.
A22. **Partner layout = the same skeleton.** Facts: Owner · Team · Category (read-only) · Reach · Source · Touches · Next step. Journey walks the partner steps. A Network section sits above Activity. No Client or Files row.
A23. **The live-partner layout is retired.** A live partner uses A22's layout; "Live since <date>" is the current Journey node's date. The facts strip returns, so Owner, Team and Reach are editable again on a live partner. This is the layout Partner workflow's expanded row renders.
A24. **Target layout:** actions are Note · To-do | Draft email ● · Research ● | "Add as employer + mark contacted" · More ▾. Facts drop Priority and Next step. No Pin. The Journey sits on Target; its next node opens Add to pipeline.
A25. **"Log referral" becomes "Add referred company"; "+ Add referred client" stays "Add referred client".** The spec's relabel list maps Log referral to "Add referred client", but that label already belongs to the action that makes a client. Log referral creates a target, so it gets a different word. See question 1.
A26. **"Book check-in" only on a partner,** in More, with the sub-label "next step + to-do" so it does not read as a calendar booking.
A27. **Person card:** Open company · Owner (the Assign Popover) · Draft email ● (the Write email modal) · Log call · + To-do (the Quick capture modal; the inline text + date + Save form goes) · Mark contacted · Not a fit (danger). Same Toast.
A28. **To-do panel:** nothing new. A to-do opened from the card uses the Board 2 Tasks row and Popovers (T7).
A29. **Viewer:** no actions row, no "▾" on facts, no "Add ▸" links, Journey nodes inert. One line under the head: "You have view access, so this is read-only."
A30. **Phone:** a full-screen sheet with one 44 px ✕. Head wraps; the always-on flag takes its own line. Actions scroll sideways (Note · To-do · Draft email · Research · More); "+ Decision maker" and "Make client" move into More. Facts in two columns. The Journey shows the current step as a green pill and one dashed "Move to <next>" button, with "Step 3 of 8". Activity rows are 52 px. The Fit radar is desktop only; the phone lists the five parts.
A31. **Treatments:** K2 hairlines for facts, Journey, Not-set and Activity rows; K1 faded lines under Activity, Fit, Intel and Network; no K3 box (K20); no dot grid. The Interest band, when shown, is the window's one K4 filled card in a green tint, above the actions.

## Real vs placeholder
Real: Hilton · Employer · 182,000 employees · P1 78 · pinned · Contacted since Oct 21 (first touch, a call) · 35 touches · active 5 weeks · owner Cyrus · the always-on flag text; the record names ADP TotalSource and Qubika; the tier words.
Placeholder (bracketed): Hilton's tier letter (drawn "[A · Hot]"; I did not read its row), team, source, dates, page-view counts, the Fit parts, Intel text, every partner and target value, the note text, the seven unnamed Edit-details fields.

## Questions for the planner
1. A25: is "Add referred company" acceptable for Log referral, or did the spec mean to merge the two partner actions into one?
2. A23: retiring the live-partner layout removes the Next step and Came-from cards and the Network tree at the top. Is that intended by "REUSES the window's partner layout", or should a live partner keep its body under the shared head?
3. A11: Vertical, Campaigns and Meetings lose their own lines. Vertical is editable today (with an event undo); is Edit details the right home, or does it need a ninth fact?
4. A16: "Add ▸" on Waiting on them is new (the row has no action today). Keep, or leave that row without a link?
5. Close: backdrop click no longer closes the window (A-controls list). Confirm; the guard makes an accidental close costly.
6. A9: which facts get a Popover and which a Modal? Drawn: Owner = Popover, the rest = Modal.
7. Hilton's tier letter and the "b" in "active 5 of b weeks", for the board's last brackets.
