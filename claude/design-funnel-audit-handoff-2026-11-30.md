# Design handoff — account funnel: drill-down to audit, the client row, the audience range (HomeLover)
Date: 2026-11-30 · From: Design/IA chat · To: the planner
Design only. A separate add-on to `claude/design-funnel-handoff-2026-11-30.md` (REV 2), which stays as written. Decisions here are numbered A1–A22 so they don't collide with D1–D46.

Source: Jack, Nov 30, 12:11 PM: "we should be able to drill down on each of the ones that we have had meetings with or that replied, to audit. It comes down to accuracy and checking. We have one tracked client currently, so if their audience / employee count is unknown that should have a red indicator so we can add it and show the full picture. Also there can be an error bar in total audience."

Mockup (repo): `specs/design/funnel/FunnelAudit.dc.html` (1440). Canvas: HomeLover Sales IA, board 26c.

## Numbered decisions

### Drill-down: every count opens the companies behind it
A1. **Every count on the Funnel tab is a button:** the flow's nodes, the four outcome tiles, the bar rows, the month table's cells. It opens the list of companies that make up that number, in place, under the tile row. One list open at a time. Each tile ends with "See the 8 ▸" so it is plainly clickable.
A2. **The list's job is to show why each company counts.** Header: "Meeting · the 8 companies" · one line on the sources ("calendar 1 · logged 7 · stage 1") · "n of 8 checked" · CSV.
A3. **Meeting columns:** Company (opens the record) · Counted because (tags: Calendar · Logged · Stage; a company can carry two, which is why the sources add up to 9) · Date · The evidence (one plain line: what was found and who logged it) · Employees · Check.
A4. **Replied columns:** Company · Reply date · Kind of reply (tag) · Who replied (internal only; never in the investor email or CSV) · Employees · Check.
A5. **Weakest evidence sorts last and says so.** A meeting that counts only because the stage says so, with no dated meeting, reads "Stage is Meeting or later; no dated meeting found".
A6. **Check has two buttons per row: "Looks right" and "Not a meeting" / "Not a reply"** (the second in red text). After "Looks right" the cell reads a green tick and "Checked · <first name>, <date>".
A7. **"Not a meeting / reply" takes the company out of the count,** logs who marked it and when, and shows the done line with Undo. The footer of the list says so.
A8. **"n of N checked" is the audit's progress** and prints on the tile once anything is checked ("8 · 3 checked").
A9. **Unknown size stays amber inside these lists.** Clicking it opens the type-it field from the Gaps panel.
A10. **Identified and Visited/Came back open the same kind of list** (not drawn): Identified shows the person count and the date identified; Visited shows first visit after touch and weeks on site.
A11. **Viewer:** lists open, no Check buttons, checked marks are read-only.

### The client
A12. **The Client tile reads "0 of 466" and under it "+ 1 client outside this funnel".** The one tracked client came by referral, not from our outreach, so it is not one of the 466 (ruling Q9). Hiding it made the picture wrong; folding it into the 466 would make the funnel wrong.
A13. **The client list is a red-bordered card when anything is missing:** "Client · 1 tracked, outside this funnel" and a red chip "1 client with no employee count".
A14. **Columns mirror the Clients table:** Client · Status · Eligible lives · Launch · Referred by · Owner · Employees (audience).
A15. **Missing employee count = red glyph + "Missing" + a type-it field + Save, in the row.** Once saved the cell reads the number and the red goes.
A16. **Red means one thing on this page: a client whose audience is missing.** An unknown size on a prospect stays amber. (Red text on the "Not a meeting" button is the kit's danger style, not a status.)
A17. **Eligible lives and employees are two columns.** The client's own eligible-lives figure is not used as the audience.
A18. **The same red chip appears in the "What is missing" strip and counts toward the Gaps button.**
A19. **Flow and email:** the Client tile carries the "+ 1 client outside this funnel" line in both. The investor email names the client only if Jack says so (question 4).

### The audience range ("error bar")
A20. **The headline audience becomes a floor plus a range:** "3,430,157 known · the floor" then "[low] to [high] likely, with the 363 unknown · estimate". The word "estimate" is amber.
A21. **Drawn as one bar:** solid blue to 3,430,157, then a thin amber line with whiskers at [low] and [high] and a pale amber band between them, labelled "range from 363 companies of unknown size".
A22. **The range is a model and is labelled as one; it is never added into the 3,430,157.** A sentence under the bar states the rule in words and that the range narrows each time a size is filled in. The same floor-and-range treatment applies to the Approached node in the flow (the hatched block becomes the range) and to each cohort month.

## Real vs placeholder
Real: 466; 3,430,157 over 75; 363 unknown; the four tile counts and audiences; meeting sources 1 / 7 / 1; "all five replied before Oct 26"; "audience known for 1 of 5" (950, 4 unknown); the client row (from Jack's paste).
Placeholder (bracketed): every company in the Meeting and Replied lists, their dates, evidence lines, reply kinds and people; "Checked · [Jack, Nov 30]"; [low] and [high]; the rule for the range. The client's employee count is drawn as missing because that is the state Jack asked to see.

## Questions for the planner (answered: inbox/2026-11-30-1235-funnel-design-rulings.txt, A-1…A-6)
1. A20–A22 against the spec's landmine ("unknown kept, never guessed") — needs a ruling and a rule.
2. Which rule for the range? Quartiles of the 75 known sizes, or Apollo size bands. Seif picks; the label names it.
3. Is "checked" stored (who, when, per company per step), and does "Not a meeting" write to the touch or only exclude it from the funnel?
4. Does the investor email name the client?
5. A toggle "include clients from outside outreach"? Not drawn.
6. Does the route return the per-company evidence line for meetings, or only the source word?
