# Design handoff — facade-v1 Board 4: Pipeline + Home (Stage 4, P7 + P8) and the K10 gauge tile
Date: 2026-12-11 · From: Design chat (Fable) · To: the planner
Design only.

Boards (repo, uncommitted), `specs/design/facade-v1/pipeline-home/`:
- `Home.dc.html` (1440) — Home › Overview: the "2027 targets" strip as K10 gauge tiles, one Period control, Insights, no Export
- `Pipeline.dc.html` (1440) — Pipeline › Companies: the pin popover, the owner list, the Next step cell, the Add menu, the done lines
- `PipelineStates.dc.html` (1440) — the Add modal and its five flows, a pinned star's menu, the campaign's Angle and Note, the renames
- `HomePhone.dc.html` (390) — the strip two tiles wide; the pin as a bottom sheet
Canvas: HomeLover Sales IA, row 35 (FacadeHome*, FacadePipeline*, note t29). Each board carries its legend.

Read: facade-v1 spec P7, P8 and Stage 4; `TargetsStrip.js` in full and the gauge builder in `api/sales/weeklyTargets.js` at 15b8593; scorecard-2027 S2's colour rule and its Stage 2 rulings; the audit's lines on pins, the four owner controls, the Add flows, the inline Next step cell, Home's blocks, Period and Export; kit-v2 K10; the Board 5 rulings.
Not read: `PipelineView.js`, `HomeView.js`, the campaign drawer, `AddFlows.js`, `PinControl.js`, Top targets, Map, the Scorecard / Today / Partner workflow pages that receive an Export. The Companies column set and the Home sub-tab names past Scorecard are my reading, not checked against the build. The audit's four "did nothing" sort headers are not named in what I read.

## Numbered decisions
### The gauge tile (K10, gauge variant)
H1. **Same tile, one change:** the 44 × 3 px colour tick becomes a full-width track at the same place. Track: 6 px tall, 2 px corners (K8), the ground colour with a 1 px inset edge. Everything under it (number 28 / 600, label, mono lines, last week) is as built.
H2. **Fill = actual ÷ target, in the threshold colour,** capped at the end of the track. The line under the label still prints the true per cent and the colour's word (on target · gap · miss · not started), so colour is never alone.
H3. **A thin mark on the track at the green threshold** (the settings row, 90 % by default). No mark for amber.
H4. **Grey = a target exists and nothing is counted:** an empty track with its mark.
H5. **No target, Emails tile:** the fill is against the cap, in the accent blue (not a status colour), no threshold mark. The line reads "222 of 300 · daily cap", then "no target set".
H6. **No target or no source, any other tile:** no track. A 1 px dotted rule sits where the track would be, so the tiles' numbers stay on one line. "No list" keeps its amber word and gains where to fix it.
H7. **Not a chart:** no axis, no legend, no hover layer beyond the tile's existing title. The track has role=img with the line's text as its label.
H8. **Phone:** two tiles wide, the track spans each tile.

### Home
H9. **One Period control** (7 d · 30 d · 90 d) on the title's baseline, shared by Overview and Email. The "2027 targets" strip ignores it (it is the week); its scope line says so.
H10. **Export leaves Home.** Scorecard, Today and Partner workflow each get their own "Export CSV".
H11. **Insights on Overview is Email's component, top 3,** with one link: "All on Email ▸".
H12. **Order:** sub-tabs · 2027 targets · Pulse (eight figures, hairline-divided, no box) · Insights · three lists (Employers by stage · Partners by status · We owe · they owe). The strip is the page's one outlined box; no filled card.
H13. **Pulse tile wording:** "Visiting companies" with "n page views" under it (Dec 9 glossary).

### Pipeline
H14. **One pin behaviour** on Companies, Top targets and the card: star → Popover ("Pin <company> for 30 days", an optional "Why?" field, Cancel · Pin) → done line with Undo. On a phone, the bottom sheet.
H15. **A pinned star opens a menu:** the days left, the reason if typed, Edit reason · Renew 30 days · Unpin.
H16. **Top targets' star no longer requires a reason.** Its Tier column, Tier filter and "Qualified (A+B)" line stay.
H17. **One owner control:** the Assign list (members, then Unassigned; one pick saves; done line with Undo) on Companies, Map ("Claim it"), the card and Partner workflow. The opportunity panel's free-text Owner field is not drawn anywhere.
H18. **Next step cell:** Enter or Save writes, Esc restores. A click outside no longer saves; the typed value stays with a blue edge until Save or Esc. A done line with Undo follows.
H19. **Sort headers:** a head that sorts is a button and shows an arrow when active; a head that does not sort is plain text.
H20. **One "＋ Add ▾" menu** on Pipeline: Employer · Target · Client · Person, a hairline, Partner (paid dot, "research").
H21. **One Add shape, the Stage 0 Modal:** head with one ✕ · fields in two columns · a duplicate line when the name exists ("n records already have this name. Open it ▸") · DirtyGuard · Discard + a primary named for what it adds. 560 wide; Add client 760. After Save: done line with Undo, and the new record opens.
H22. **Add person:** Esc clears the company pick first, then asks the guard. Today it closes the whole form.
H23. **Add partner honours the picked owner everywhere** (Partner workflow's Who filter overwrites it today).
H24. **The campaign opens as a Modal (680),** not a side panel. Angle and Note each have their own Save and their own done line; saving one never touches the other.
H25. **Names:** Sources' card → "Source stages" · Home › Funnel stays "Funnel" · the visitor report's → "Email → site" · "Open Today ▸" → "Open the week ▸" · Explorer "Share" → "Download" · Funnel gaps "Link" → "Add as target" · Plan "n notes" only when editable · Scorecard "Set <Month> goals" opens the editor or goes.
H26. **Treatments:** K16 tables as built; K10 for the strip; K1 faded line per section; K7 buttons and fields; K6 pills and owner dots (K24); Popover, Modal, Toast and confirm card are the Stage 0 ones. No rainbow edge on these boards: see question 3.

## Real vs placeholder
Real: the six gauge labels, the colour words, "Apollo deals not read", "Qualified lives visiting", the "Also this week" measures, "no target set", "222 of 300" (Jack, from prod today); Hilton · Cyrus · 78; Snap-on · C · Watch · Jack · 43 · Dec 10; Flowserve 63; ADP TotalSource; Qubika; the five Add flows and their old widths; the renames.
Placeholder: every other figure; the fills' per cents (92, 64, 33); the insight rows; the Add modal's fields per flow.

## Questions for the planner
1. H5: the Emails tile counts the week's delivered emails, and Jack's line is "222 of 300" against the daily cap. Is the fill the week against a daily cap, today against the daily cap, or the week against the week's capacity? The builder computes one `cap` for the week.
2. H3: keep the green-threshold mark, or a clean bar?
3. K23: Add partner starts a Claude research run. Drawn with the paid dot and no rainbow edge, because the button adds a record. Should it carry the edge? Today's paid verbs and the person card were owed the edge "in the Board 4 pass"; neither page is on this board.
4. H24: the campaign as a Modal 680. Accept?
5. H18: outside click no longer saves the Next step cell. Accept?
6. H10: where each Export sits on Scorecard, Today and Partner workflow (not drawn).
7. H19: which four Companies headers failed the click pass.

## Planner's rulings (Dec 11, 3:40 PM): inbox/2026-12-11-1540-facade-v1-board4-rulings.txt
H1–H26 accepted. Q1 the week against the week's capacity (emailCapacity = per-day × senders × 5; "week's capacity", never "daily cap"). Q2 keep the mark. Q3 yes: the Add partner Modal's primary carries the rainbow edge (the call runs there); Today's paid verbs get it by class in Stage 4. Q4, Q5 accepted. Q6 Scorecard title row · Today day-title row · Partner workflow filter row end; export reads on click only. Q7 Companies TYPE / STAGE / PRIORITY, Map SOURCE — re-tested in Stage 4's Stage 0. The gauge tile (H1–H8) builds first as scorecard-2027-v1 Stage 3b; the rest in facade Stage 4 after the scout audit, the explorer and owners-verticals Stage 3. Old Home › Scorecard stays the monthly goals page.
