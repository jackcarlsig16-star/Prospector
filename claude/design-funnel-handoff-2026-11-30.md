# Design handoff — audience-funnel-v1: the account funnel for investors (HomeLover) — REVISION 2
Date: 2026-11-30 · From: Design/IA chat · To: the planner
Design only. A polish pass on top of the coder's kit-table version; nothing here is a spec. REV 2 replaces REV 1 whole.

**What changed in REV 2 (Jack, 11:58 AM: "this is all just bar charts"):** the lead visual is now ONE flow picture (new board `FunnelFlow.dc.html`, decisions D38–D46). The email's seven bar rows are replaced by a table-built version of the same flow plus four outcome tiles (D14, D15 rewritten). The bar rows (D1–D10) stay as the table view under the flow. Everything else is unchanged.

Mockups, `specs/design/funnel/`:
1. `FunnelFlow.dc.html` (1440) — NEW: the one flow picture. This is the deck screenshot.
2. `FunnelEmail.dc.html` — the email at 640, investor and internal, REV 2
3. `FunnelSteps.dc.html` (1440) — the bar rows (now the table view) and the compact form for a goal row
4. `FunnelGaps.dc.html` (1440) — the Gaps panel and the tier settings table
5. `FunnelTab.dc.html` (1440) and `FunnelTabPhone.dc.html` (390) — Dashboard › Funnel (drawn with the bar rows on top; put the flow above them per D45)
Also: `FunnelAudit.dc.html` — see `claude/design-funnel-audit-handoff-2026-11-30.md` (A1–A22).
Not drawn (later): the source Sankey (source-sankey-v1) and the Company plan page (its own handoff).

Read: `inbox/2026-11-30-1100-audience-funnel-v1.txt` (T1–T9), the rulings files (T9, Q1–Q9, transcript A1–A4), `audits/audience-funnel-v1-stage1-report.txt`. Every figure in the mockups is from that report unless bracketed.

## Numbered decisions

### The flow (REV 2 — the lead visual)
D38. **One flow diagram, three columns: Approached → Visited after we reached out → Came back.** Those three are truly nested, so ribbons are honest for them.
D39. **Ribbon thickness = employees (the audience), not companies.** Each node is labelled with both: "23 of 466" large, "620,802 employees" under it, unknowns in amber.
D40. **Every split shows where the rest went, in grey:** "443 not on the site yet" and "12 visited in one week only". Those two company counts are subtractions; no audience figure is printed for them.
D41. **The unknown audience is on the picture:** a dashed, hatched block under the Approached node, "363 companies, size not known · not in the 3,430,157 · not to scale". No ribbon leaves it.
D42. **Identified, Replied, Meeting and Client are tiles beside the flow, not ribbons.** Card title "Also happened", with the line "Counted on the same 466. Not sub-steps of the flow, so they are not drawn as ribbons." Each tile: n of 466 · audience · unknowns.
D43. **Partner reach is a second, separate flow under a dashed rule,** teal, its own scale, headed "A separate flow · never added to the audience above".
D44. **Colour:** employer blue, partner teal, grey for "did not go further", amber only for gaps. All label text is in text ink, never in the series colour. Legend above the chart; nodes are direct-labelled.
D45. **On the tab, the flow sits first; the bar rows (D1–D10) follow as "table view".** Hovering a ribbon or node shows its two numbers (companies and people).
D46. **Not a source Sankey.** This flow is approached → site. The source → contacted → responded → meeting → client Sankey is source-sankey-v1's job and can reuse these ribbons and colours.

### The bar rows (now the table view)
D1. **Horizontal bars, one row per step, each count "n of 466".** The later steps are not nested, so this view never tapers.
D2. **No percentages anywhere.** Shares are written with their base. (Planner Q2: the built page prints "23 of 466" first, the share in grey after it; the investor email prints counts only.)
D3. **Two bar columns, each with its own stated scale, never one chart with two axes.** Column 1: companies, bar scale 466, neutral ink. Column 2: employer audience, bar scale 3,430,157, blue.
D4. **The number carries the row; the bar is support.** 2 px minimum. No zoomed or broken scale.
D5. **Gap counts sit on the number they affect,** in amber with a warning glyph.
D6. **The unknown audience is drawn** as a dashed, hatched block after the Approached bar.
D7. **Partner reach is its own dashed-border card below,** teal, own scale, never summed.
D8. **"What is missing" strip,** five dashed amber chips, then two sentences on the Oct 26 limit, held visitor counts, and the inbound-before-outreach companies.
D9. **Row notes say what the step means, once.**
D10. **Client 0 is printed as 0** with an empty track.
D11. **Tiers line:** "None typed yet. All 466 companies are untiered. The owners type every likelihood; nothing here is computed."
D12. **Compact form** (one 64 px row): seven step counts with 4 px bars, then audience with its unknown count. This sits under a goal row on the plan page.
D13. **Colours (validated):** on dark, employer #7089F0 and partner #23B09F; in the email, #3B5BDB and #0E9384 on white. Amber reserved for gaps.

### The email (640, white) — REV 2
D14. **Tables only, no SVG, no images. The flow is built from table rows** with widths = audience shares; grey lines between rows say where the rest went; a four-cell row of outcome tiles under it.
D15. **Order:** masthead · title + scope line · The funnel (flow rows + tiles) · Partner reach · By month of first touch · Likelihood tiers · Ten largest audiences that came back · How to read this · footer.
D16. **Two versions differ in exactly two places:** the ten-accounts table (investor: Company · Employees; internal: adds Weeks on site · Stage · Owner) and the footer line.
D17. **Investor version has no people names, no stages, no scores.**
D18. **Tier table has two separate columns, "Typed by the owners" and "Observed · clients of reached".** Under a base of 20 the cell adds an amber "too few to rely on".
D19. **The distinct-visitor tier is printed greyed with "paused until visitor counts are settled".**
D20. **No expected value is shown while nothing is typed.**
D21. **Method box "How to read this":** seven two-column rows.
D22. **Gaps print in amber tags inline,** readable in greyscale print.

### Gaps panel
D23. **Five rows, one per kind, each: count · name · one sentence · "Affects <number>" · CSV · one action.**
D24. **"Affects" names the roll-up number the gap changes.**
D25. **Fill all exists only on the audience row.** Typing is per row.
D26. **The Gaps button on the tab shows the number of kinds with a count above zero,** amber border.

### Tier settings (Settings › Funnel model)
D27. **Columns:** Tier rule · Companies now · Typed likelihood · Observed · Note · Set by.
D28. **Seven suggested rule shapes are listed with empty fields.** No number is seeded.
D29. **A filled row reads:** rule · "[x] %" · "typed by [owner] on [date]" · "0 of 11" · "too few to rely on".
D30. Viewers and members read; owners type.

### The tab
D31. **Dashboard sub-tabs: Home · Email · Scorecard · Sources · Calls · Funnel.**
D32. **Control row:** "First touch in" segmented (All · months · Range) · count and snapshot line · right: Gaps n · Export CSV · Copy for Claude.
D33. **Page order:** the flow (D38–D45) · the bar rows as table view · missing strip · By month of first touch · account chips · account table.
D34. **Month table** repeats the gap per row.
D35. **Account chips with counts:** Visited · Came back · Identified · Replied · Meeting · Client | Unknown headcount · Before outreach.
D36. **Account table columns:** Company · First touch · Emailed · Employees · Weeks on site · Visitors (amber "held" where inconsistent) · Replied · Meeting · Client · Tier.
D37. **Phone:** segmented cohort + Gaps button · one card of steps · partner card as a plain list · chips scroll · account cards. Export and Copy move into ⋯. The flow is desktop-only.

## Questions for the planner (answered: inbox/2026-11-30-1235-funnel-design-rulings.txt, 1–10)
1. Drop "of previous step"? 2. Print "23 of 466", the percentage, or both? 3. "Replied 5 · audience 950 · 4 unknown" wording. 4. The ninth and tenth account. 5. "Visited, never touched" after Stage 1. 6. Gaps button counts kinds or companies? 7. Weeks on site in the investor version? 8. Partner counts per step. 9. Does the route hold the overlaps? 10. The flow SVG in Stage 2 or after draft 1?
