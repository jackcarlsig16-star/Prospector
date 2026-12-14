# Design handoff — Funnel, in → out (emails and visiting companies → meetings → deals → customers)
Date: 2026-12-14 · From: Design chat (Fable) · To: the planner
Design only. Jack, Dec 14: "build a funnel view of the important metrics… emails visitors → meetings → deals → customers so the inputs and outputs are understood. Use the funnels we have here for reference."

Boards (repo, uncommitted), `specs/design/funnel-io/`:
- `FunnelInOut.dc.html` (1440) — the view, drawn on Home › Funnel
- `FunnelInOutPhone.dc.html` (390)
Canvas: HomeLover Sales IA, row 37 (note t31). Legends on the boards.

Sources: Jack's pasted funnel note (five stages in lives, the gate, the score, the five watch-outs) and the 2027 Sales Plan PDF (text of all 66 pages; I did not open its charts). Not read: the built Home › Funnel page, the account-funnel code, any Prospector read. Nothing here was checked against stored data.

## Numbered decisions
IO1. **Five boxes, left to right:** Emails delivered and Visiting companies (two inputs, one outlined box with a hairline between them) → First meetings → Deals → Customers. Each box: a mono label, one large count, a mono scope line, three small rows.
IO2. **The boxes are not a narrowing shape.** Emails, companies, meetings and deals are different units, so nothing is drawn to scale between boxes. Only the lives table below is to scale.
IO3. **"Where the two meet"** sits inside the inputs box: of the US visiting companies, how many were emailed then visited · visited then followed up · emailed from Outlook · not emailed (the deck's "two funnels blend at the visit").
IO4. **Rates sit under the arrows,** each with a tag: green "measured" or amber dashed "model". A model rate also prints its actual beside it ("actual: n of 27"), even when that is nothing yet.
IO5. **Deals at 0 is amber**, with the rule under it ("each first meeting = a deal"), because no deal is tracked today. It turns to the text ink once one exists.
IO6. **Below the boxes, the same funnel in lives** as a table with bars: Qualified employer audience · High-intent audience · In first meetings · Expected to sign · Registered users. Columns: 7 weeks (with companies beside lives) · a week · a year · rate in.
IO7. **One hue for the bars; solid = measured, hatched = model.** An amber dashed rule between stage 2 and stage 3 reads "measured above · model below, until real meetings exist". (The deck draws this line red; amber is the kit's "unproven", red stays "bad".)
IO8. **Companies beside lives** wherever a count exists (154 cos · 4.36M; 27 cos · 956K).
IO9. **Under the table, one line** for the two cautions: the direct pace vs the goal, and the concentration (63 % at 100K+ companies; Amazon 23 %), with the 4-week average.
IO10. **Two lists at the bottom:** Inputs (what we do: emails delivered · new employers reached · Fortune 500 reached · LinkedIn tasks · high-intent employers emailed) and Outputs (replies · new qualified lives this week · new high-intent lives this week · first meetings · covered lives signed), each value against its weekly target.
IO11. **"New … this week" counts new companies only,** so it can be compared with the 7-week pace (Jack's watch-out 1).
IO12. **Controls:** 7 weeks · This week · 2027 pace, and the Who filter. No other controls.
IO13. **Treatments:** K3 outlined boxes for the stages; K14 bars; K16 tables; K1 faded lines; no filled card; amber = a gap or a model.
IO14. **Phone:** the five boxes stacked, the rate and its tag on each arrow, then the table and lists as rows.

## Figures on the board, and where each is from
From the deck (dated Dec 1–10): 2,458 emails delivered (Aug 25 – Dec 1); 3 meetings, all Fitness, none since October; about one meeting per 820 emails; 0 open deals tracked; 544 visiting → 154 qualified (4.36M) → 27 high intent (956K); 82 new companies a week; 415 US visiting companies = 6 + 20 + 17 + 372; 23 of 27 high-intent emailed (91 % of lives); ~0.2 → 14.5 first meetings a week; 2 a week in December; Q1 48K; 2.4M goal; 63 % / 23 % concentration.
From Jack's note: the five lives stages (4.36M · 956K · 669K · 223K · 11.2K, with weekly and annual), the rates, 2 replies in the 8 weeks to Dec 10, the weekly activity targets.
From prod, via Jack (Dec 11): 222 of 300 emails this week.
Brackets: customers signed, covered lives, open deals, registered users, every "this week" output, the 4-week average, the actual meeting rate.

## Where the sources disagree (not resolved by me)
1. **Q1 covered lives:** 48K in the deck (pages 17, 24, 57), "Q1 255K" in Jack's note, "+360K" on the deck's page 19 quarterly split. The board prints 48K in the Customers box.
2. **Meetings to date:** the deck says Apollo shows 3 and Prospector 8. The board prints 3 with its source words.
3. **Tier C:** 127 companies in Jack's note; the Dec 2 prod count in the designer handoff was 122.
4. **Visiting "people" vs lives:** the funnel is in lives; the Home strip's "High-intent lives a week" counts repeats (Jack's watch-out 1).

## Questions for the planner
1. Which Q1 covered-lives figure does the view print?
2. One meeting source (Jack's note prefers Apollo deals created at first meeting; Prospector's strip says "Apollo deals not read"). Which count fills the First meetings box?
3. Does this replace the built Home › Funnel page, or sit beside it as a second view?
4. What counts as a Customer here: signed employers only, or partners too, and from signing, launch or enrollment (the deck's open decision for Seif)?
5. Can "emailed, then visited" and the other three groups be read from Prospector, or is that a one-off deck count?

## Planner's rulings (Dec 14, 9:25 AM): inbox/2026-12-14-0925-funnel-in-out-v1.txt
IO1–IO14 accepted; every figure on the view is a Prospector read, the deck's numbers are placeholders. Q1 the file's figure (the Q1-end row's Covered lives to date). Q2 the scorecard's meeting reader (one definition). Q3 it replaces Home › Funnel's top; the audience funnel IS the lives table; Funnel gaps stay. Q4 Customer = G6's definition (signed client × headcount + strategic partner at Live), from signing. Q5 yes, read from touches.js (per-company) × first visit. Builds after scout-v4 Stage 1.
