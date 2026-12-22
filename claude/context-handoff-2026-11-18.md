# Prospector — context handoff, 2026-11-18 3:00 PM PT

Supersedes context-handoff-2026-11-06.md. Read with claude/standing-rules.md (rules 10–13 are the planner's hard rules).
- Live to-do: `~/Projects/prospector/todo/TODO.txt` (planner's sheet; line 1 = HEAD + next steps). Coder keeps
  todo/STATUS.txt + todo/RESUME.txt. Read TODO.txt before any "what's next".
- Roles, bars, mechanics: unchanged from the Nov 6 handoff (planner writes inbox/ files over the device bridge, proves
  with `head -1`; every reply to a coder report ENDS with the next paste; verify HEAD = origin with
  `git rev-parse --short HEAD; git ls-remote origin main | cut -c1-7`; revisions ship whole; specs inline everything).
- Design loop: Jack's design chat writes `claude/design-<thing>-handoff-<date>.md` + `specs/design/<thing>/*.dc.html`;
  the planner answers its numbered decisions in a rulings file; the coder builds to the mockups side-by-side.

## HEAD at handoff: 276cfa9 (= origin/main). Nothing moved since Nov 13 — the coder never received the Stage 3 go.

## Shipped since Nov 6 (all bar 4 unless marked; Jack's bar 5 owed on all)
- **heat-size-v1** (5035b3e): heat counts website visits; Headcount sort + Size chips on Companies + People.
- **FIX scout-ask-routing** (9a6cc77): stems, people_visiting intent, no "Huddle"; superlatives rank.
- **heat-v2** — DONE bar 5 (2d3170c): ONE heat scale (S1 fade 7 d ×1 · ×0.5 to 30 d · ×0.25; human clicks only;
  band = bracket 40/10); sales_person_heat_days history since Nov 10 (Δ7 arrows from Nov 17; recalibrate Nov 24);
  People table to the Nov 9 design (pill word-first, Identified column, buyer tag, ⓘ popover, no footnote).
- **visitor-trend-v1** (b36622f): 30-day chart on Web visitors (one bar per pull window from the ROWS' seen_from/
  seen_to — run rows are overwritten), one is_new in visitRules.js, email 7-window strip, weekend switch
  (weekend_on, OFF; every pull measures 0 credits), ?window= reader.
- **email-funnel-v1 + FIX email-simplify** (3c19ef4 · f609b66): sales_email_delivered written by the weekly fetch
  (backfilled 828 rows, 0 credits), sales_funnel_days, funnelMath.js the one function, GET goals/funnel; company
  rate 30 d ≈ 3.2 %, person rate ≈ 0.3 %; tables + rate chart on Web visitors, Home tile; the email opens with the
  graph strip and hides the funnel tables behind funnel_tables (OFF).
- **AUDIT homelover-data-model-v1** (audits/homelover-data-model-v1-report.txt, 915 lines; rulings K1–K10 in
  inbox/2026-11-10-1700-data-model-rulings.txt): to-dos unrankable + no history (→ todo-events), no single employer
  key (→ data-keys-v1), Scout reads whole tables (→ scout-reads-v1), nothing learns about HomeLover (→
  company-context-v1), 25 empty tables (→ data-cleanup-v1), the verb catalogue, the Actions inventory.
- **scout-v3** (81c652c · 6dcab91 · 4bb2d80) + **FIX scout-action-feedback** (83c5c9b · cb58cd1): people are the
  record for "prospects", server-side part splitter (one read per part, sectioned answers), plan/act/undo protocol
  (the model never writes; verbs assign · mark contacted · not a fit · snooze (partners, people) · draft email (opens)
  · copy for Claude on briefs; can't-do for sends/stage moves/deletes/Apollo), confirm cards, 10-s Undo, Viewer 403;
  every menu item ends in a visible line; the PII phone check is per line.
- **todo-events-v1** (a721a12 · 2e9496f): ONE writer todoWrite.js for kind='todo' (flags/commitments/waiting keep
  theirs), sales_todo_events with before/after + origin + batch, server Undo (create-undo = dropped), expect on the
  six screens, real snooze_until hidden by one filter (+ "Snoozed (n)" chip), call-note to-dos link at Accept (12
  backfilled; 8 ambiguous listed), events in Pipeline moves + company window.
- **person-owner-v1** (e3f1f1e · 2aabd6e): owner_user_id on the three people tables (enum retired), one writer
  personWrite.js + sales_person_events + assign/undo routes, Owner column + Assign in four places, Mine = the person,
  Unassigned chip; Scout assigns the person. Live: Jack 294 · Cyrus 51 · Seif 2 · unassigned 162.
- **FIX visitor-people-filing** (bc8ccaf · ac6e414): people ALWAYS filed; a record only when web_visits holds the
  company and its row passes US 500+ / buyer title; unknown never a target; "Add as target" on People rows; partner
  marker 'identified_visitor' (migration). Facts: prod's Nov 12 06:30 pull read the grown list with the OLD filer →
  97 people (Seth Whitworth) + 77 targets; only 2 were junk (archived as not-a-fit), 75 have visit rows (48 below the
  size bar — data-cleanup-v1 decides). The Apollo list is fed BY HAND (Monday: Visited People → since last week →
  Add to list "Prospector · Website visitors (export)"); the only Apollo automation is account-level and adds
  non-visitors — not activated; the Apollo agent's draft workflows should be deleted.
- **top-targets-v1** Stages 0–2 (1d88d57 · 51bbeb0 · 276cfa9; Stage 3 NOT run): Pin = the hand-set priority clamp
  renamed (pinned_until · reason · by · at; one writer, event + Undo; partner hot = pin); NO impact component (size,
  stage, source already scored) — five grouped bars (Heat · Fit · Impact (source+stage) · Recency · Pin) sum to the
  score; Pipeline › Top targets page (pins first, then score; chips Mine · members · Team · Pinned · bands · Size; Why
  line assembled); Priority selects hidden everywhere, Top-opportunity checkbox gone, the clamp lifts only on a pin;
  Scout "my top targets" / "<member>'s top n" / "why is X a top target". Apple's reason = "was Top · priority set Oct
  22", expiry Nov 21.
- Apollo answers (claude/apollo-visitor-answers-2026-11-10.md): visitor data lags up to 7 d; a "visit" = a script
  fire per page/route; consent declines invisible; no daily digest; contact-level ID needs the Inbound add-on.

## Queue (TODO.txt is canonical)
1. Coder: **top-targets-v1 Stage 3** (live pin/renew/unpin + Scout "Cyrus's top 5") → **FIX people-assign-design-v1**
   (inbox/2026-11-13-1610; design claude/design-people-assign-handoff-2026-11-13.md; rulings A1–A6 inside).
2. Planner next files, in order: scout-v3.1 (task confirm cards on todo-events; follow-up conversation — "write an
   email for the second one"; inline drafts with the person passed to compose; count-fill "1 hot · 4 warm to make 5";
   brief grid; read-footer ids) · FIX visitor-auto-add-v1 (a company that passes the email's "worth a look" gate
   becomes a target automatically; the rest stay "Add →") · data-keys-v1 (K1–K10) · scout-reads-v1 (five summary
   reads + glossary cache) · company-context-v1 (HomeLover's own knowledge table from the audit's D4) · AUDIT → design
   → actions-v2 (Actions rebuilt on Scout's ranking; replaces the Goals-over-table overlap) · pulse-pacing-v1 ("This
   week" = pace vs same point last week + inline goal) · data-cleanup-v1 · left-nav-v2 (written) + Needs-attention
   button + FIX url-params-on-business · notifications-v1 · call-notes-to-account-v1 · marketing-ideas-v1 ·
   map-new-visitors REV2 · visitor-webhook-v1 · AUDIT visitor-counts-reconcile · scout polish.

## Landmines added since Nov 6
- The PII scrubber reads digit runs as phones — dates/counts must be "2026-11-04 · 2 d ago", never "(2 d)"; the phone
  check now runs per line, never across a break; a date at a line end + "(11/10)" on the next line once tripped it.
- Every to-do write goes through applyTodo; every person owner write through applyPerson; every pin through the pin
  writer — a direct write to those tables fails the grep test. Never reset a row directly to make a writer "see a
  change" (it happened once, declared; don't repeat without asking).
- Live-check caps are hard: a second Claude call past the cap = STOP and ask (happened once, 2 vs 1).
- Scout never writes: /plan → card → /act → existing route + event rows → /undo (2-min server, 10-s screen). No
  sends, stage moves, deletes, Apollo writes, client adds from Scout.
- The visitor list read carries no headcount/country: UNKNOWN never creates a target (UNKNOWN_COUNTRY_IS_US = false).
- web_visits windows come from the rows (seen_from/seen_to); visit_pull_runs' window columns get overwritten.
- sales_email_messages is engaged-only (47 vs 780 delivered) — rates use sales_email_delivered.
- Partner "deprioritize" exists twice (signal → paused; fit → deprioritized) — unify in data-cleanup-v1.
- Known, not fixed: Goals card overlaps the Actions table at 1440 (actions-v2 replaces the screen); ?business= URLs
  drop other params; PipelineView.test.js flakes under load (capture names next time).
- Rendering: Render deploys are rarely checked by the coder — Jack's bar 5 is after "Live" + hard refresh.

## Owed by Jack
- Bar 5s: top-targets (after Stage 3), person-owner, visitor-people-filing, todo-events, scout-v3 + feedback FIX,
  email-funnel/simplify/visitor-trend, heat-size, scout-ask-routing, scout-v2, people-v2, company-window-v4,
  dashboard-v3. Admin › Recompute once. Delete the Apollo agent's draft workflows; Monday list add.
- Design chats: actions-v2 after its audit. Seif items: CoreStream (Chris), Access Dev, JustWorks, Cyrus, Marina (SEO +
  Apollo script on every page after consent), Apollo seat for Seif (Mehdi), BenefitHub → Seif, Marina's connector.
- Dates: heat recalibration Nov 24.

## Immediate next step
Relaunch the coder and send the top-targets Stage 3 + people-assign go (TODO.txt line 1 carries it).
