# Prospector — context handoff, 2026-11-06 6:40 PM PT

Supersedes context-handoff-2026-11-04.md. Read it with claude/standing-rules.md (rules 10–13 are the planner's hard
rules — read them before the first reply). This handoff was written by the Fable planner chat for a fresh Opus planner
chat; Jack returns to the Fable chat on Monday Nov 10 when its quota resets — the Opus chat covers the gap.
- The live to-do list is `~/Projects/prospector/todo/TODO.txt`; line 1 = HEAD + current next steps; one line per item.
- The coder keeps todo/STATUS.txt + todo/RESUME.txt. Read TODO.txt before answering any "what's next" question.

## Roles + mechanics (unchanged — the parts a fresh chat gets wrong)
- **Planner (this chat):** writes AUDIT / SPEC / FIX files into `~/Projects/prospector/inbox/` over the device bridge:
  write to /mnt/user-data/outputs → device_commit_files → prove with `head -1` on the Mac. Never edits app code.
  - A spec exists only when the turn ends with its exact inbox filename and the landing proof (rule 10). One deliverable
    per turn (rule 11). "Added to the list" names the list and shows the line (rule 12).
  - **Rule 13:** every reply to a coder report ENDS with the next paste-ready fenced block (acceptance of HEAD + each
    choice with a reason + the next go). Bookkeeping (TODO / handoff) happens silently before it. Fenced blocks are for
    coder pastes only; a repeated report gets the same block alone. Jack corrected this ~8 times — it is the failure mode.
  - Verify HEAD = origin on the Mac with `git rev-parse --short HEAD; git ls-remote origin main | cut -c1-7` (never fetch).
  - UI stages: open the coder's side-by-side PNGs (mockup | build) yourself before accepting; deviations are numbered.
  - Revisions ship whole as REVISION N; the old file moves to `specs/superseded/`.
  - Specs must inline everything the coder needs — the coder cannot read project docs or design handoffs.
- **Coder:** Claude Code in Jack's terminal: `cd ~/Projects/prospector && claude --dangerously-skip-permissions`, then
  `/applaunch`. Builds, pushes, verifies, STOPs after each stage and at migrations (Jack runs SQL via
  `pbcopy < supabase/migrations/<file>` → Supabase SQL editor, replies "ran" + proof rows).
- **Bars:** committed < deployed < bundle-verified < live-verified (bar 4) < Jack's prod click-through (bar 5;
  "bar 5 ok <item>" makes the coder close it out and remove the inbox file).
- **Jack's standing rule:** build what he ordered; nothing ahead of his order without his yes. His order this month:
  pipeline + account cosmetics → dashboard → partner flows → later a full pipeline funnel view.
- **Design loop:** Jack runs a separate design chat (Claude Design); it writes `claude/design-<thing>-handoff-<date>.md`
  + mockups in `specs/design/<thing>/*.dc.html`; the planner folds the handoff into a spec (answering the handoff's
  numbered decisions as D-lines) and the coder builds to the mockups under the side-by-side rule.

## HEAD at handoff: bc8f73d (= origin/main) — plus one small coder commit pending ("scout-v2 REV3: list cap 15 in prose")

## What shipped this week (all at bar 4 — Jack's bar 5 owed on every one)
- **dashboard-v3** (5 stages: 84e0ab4 · 34622d3 · 0f515c6 · 3e32b81 · 72533b4; migration 20261105_dashboard_v3_stage1
  RUN). Home = pulse 7 tiles (GET goals/pulse) · Insights top 3 · Explorer (GET goals/explorer, layers/split/saved views)
  · donuts + we-owe (GET goals/dashboard). Email = pulse scope=email, Explorer delivery, mailbox tiles, Sequences with
  per-step expand (goals/sequence-steps). Scorecard = 8 metrics incl. human_open_rate; meetings = Outlook external-domain
  events from Jack's calendar only. Sources unchanged. "Sequenced" removed; Campaigns hidden until data. Huddle retired.
- **company-window-v4** (3874d2c · 42c0269 · aba9c42): facts as listbox menus with readiness red states, JourneyStrip
  (8 nodes, forward-only), FitRadar on RING_ORDER from GET goals/scores/:type/:id, Intel "Use n →", drawers on the kit
  Drawer (dense), state in localStorage prospector_company_drawers.
- **people-v2** (41455d4 migration 20261106_people_v2_stage1 RUN · 4f386e7 · 13dfbad): ONE People table on the kit
  DataTable from sales_person_activity (summarised on both syncs by personActivity.js; peopleMerge.js merges on Apollo id
  else name+company); GET goals/people/activity; chips Opened/Clicked/Replied/Identified visitor/Company visited/Buyer/Hot/
  Mine; DailyHuddle.js + PeopleSearch.js DELETED. Heat shows "—" until the next Apollo sync.
- **FIX visitor-email-period** (97afcba + a18f8c9) + **FIX visitor-email-v2** (35ebe19): calendar-day window (Mon =
  Fri–Sun), lists A0 "New yesterday" / A "Worth a look yesterday" / B "Top 10 right now — whole book" with trend, NEW /
  RETURNING filled tags, "How to read this", subject "Website visitors · Thu Nov 5 — 9 new, 16 worth a look, top: Hilton",
  Export visitors CSV/PDF with headcount, Send to team now (owner, double confirm). **Bar 5 = Monday's 07:00 email.**
- **scout-v2 REV3** (server 0f3bb32 · bar ec17372 · Stage 3 6bb9654 + bc8f73d) — spec inbox/2026-11-06-1645-scout-v2-REV3.txt.
  api/scout/{registry,search,ask,retrieve}.js; GET /api/scout/search (sessionAuth, not aiLimit) · POST /api/scout/ask
  (sessionAuth + aiLimit, 40/user/LA-day); retrieval only through existing reads via a per-module entity registry (core
  Scout names no workspace — grep-proved); callAnthropic STANDARD, thinking off, max_tokens 1200, callType scout_ask;
  records cited as [r1]…[rN] mapped on the server; note trim 600/300. Bar: 300→560 px, neon #39FF14 is Scout's hue only
  (D8), scope pill (pill-select), grouped hits in registry order, answer panel (kit DataTable sorted on Scout's field,
  Open via navTo, + Task via POST goals/week with link_type/link_id), six edge states, 390 sheet, thread in localStorage
  prospector_scout_thread. ledger/ScoutModal + buildScoutContext KEPT (ScoutModal imports it). Stage 3 measured 10 real
  asks total ($0.17); last 4 withheld 0/4; Open landed on all five record kinds.
  - Bugs Stage 3 found: the PII guard read record UUIDs and "2026-11-04 (2 d)" as phone numbers; Clients entity read a
    nonexistent column (launch_date → expected_launch); the answer panel couldn't scroll. All fixed with regression tests.
  - Later polish line (not spec'd): score pill on company rows, group totals for "+ n more".
- Earlier Nov 4–5 FIXes all bar 4: homelover-flow-v1 (all stages), map-fill-space d5a92be (every Map had drawn at 960 px
  since Oct 27), actions-all-weeks 385e095, pipeline-390-toolbar 54a15a9, visitor-email-top10 8e3c290·0ca3b76·db0580d,
  company-window-subtract (→ superseded by v4), dashboard-design-package-audit b36f424.

## Queue (TODO.txt is canonical; this is the order as of tonight)
1. **Jack's bar 5** on everything above (the coder is STOPped waiting for "bar 5 ok scout-v2").
2. **map-new-visitors-v1 REVISION 2** — planner writes. Old file inbox/2026-11-03-1700-map-new-visitors-v1.txt is half
   superseded by flow-v1/people-v2; REV2 trims to the New visitors view: Map toggle, Today | This week, companies +
   people, actionable rows. Jack moved it to #2 on Nov 6.
3. **left-nav-v2** — design done (claude/design-left-nav-handoff-2026-11-06.md, specs/design/left-nav-v2/LeftNav.dc.html);
   spec NOT written; not urgent. Decision 1 = where the workspace color lives (businesses.color + Admin field, Stage 2).
4. roadmap-ideas-v1 Stage 0 (inbox/2026-11-05-1010-roadmap-ideas-v1.txt written, waiting "roadmap next").
5. scout-actions-v1 (Scout actions beyond Add as task) · AUDIT actions-tab-bugs (parked by Jack: "don't worry about that
   right now") · weekly status PDF bundle · partner flows (needs a design run) · lead-routing (needs Mehdi as a member) ·
   AUDIT visitor-counts-reconcile (needs Apollo's 7 answers + a forwarded Apollo daily email).
- Parked: HumanKind items behind the HomeLover cap list (TODO.txt line ~33); D7 ("later later"); visual-nav-cleanup-v1
  (left-nav-v2 overlaps C2/C3 — reconcile before writing).

## Landmines (add to the Nov 4 list, which still stands in full)
- **Contract:** HomeLover will own "Prospector HomeLover"; the other workspace's code (src/hk, api/hk, api/mcp) is split
  out after signing via prospector-split-v1. Never name that workspace in HomeLover-side files or in the company Claude;
  core Scout uses the registry so it names no workspace.
- **Replace, don't stack:** every UI stage replaces the old block; "every fact once, every action once, empty blocks don't
  render". Stage 2 of flow-v1 once stacked on company-panel-v3 because the planner accepted a screenshot showing 6 blocks.
- **One commit per stage with deletions + additions together** (5e4e769 pushed deletions only → 2 min unbuildable).
- **No constant dollar figures in UI** — cost text only from usage rows. No new dependencies. Dark only. axe 0; N2 0 px at
  1440 and 390.
- **Neon #39FF14 (src/ui/tokens.js:8) belongs to Scout only** (D8). The left-nav design moves the wordmark off neon.
- **PII scrubber is shared and aggressive:** digit runs read as phone numbers — dates and counts must be written
  "2026-11-04 · 2 d ago", never "(2 d)" or "(25 companies)". The scrubber itself is unchanged by design.
- **Jack is the sender of the team emails, not a recipient** — "it never sent" usually means check the Sent folder.
- **Apollo:** person-level visitors exist only on the Engage › Website Visitors page; the list 'Prospector · Website
  visitors (export)' is fed by hand weekly; a scheduled workflow with the visitor filter once returned the whole DB
  (561,340) — deactivated. 0-credit reads only; never enrich/sequence/export.
- **SQL pasting:** `pbcopy < file` only — terminal copies drop the `*` in `count(*)` and the editor rolls back the batch.
- **Nothing depends on a cron:** the HomeLover LA-clock scheduler ticks per minute in the server; no page-load send path.
- **Fable quota:** Jack watches it; when a planner chat nears its cap, finish the file that needs this chat's context,
  refresh this handoff, then switch chats — never idle the coder waiting for a reset.

## Owed by Jack
- Bar 5s: scout-v2 (4 steps in the coder's report) · people-v2 · company-window-v4 · dashboard-v3 · visitor-email-period
  + v2 (Monday 07:00 email) · homelover-clients · team-emails · remove-legacy-pricing-reads.
- Render "Deploy live" hash + a company-card screenshot ("card updates never happened" — unresolved since Nov 5).
- Marina's connector add (company Claude); Mehdi as a member; the Apollo 7 answers + a daily Apollo email; the
  Seif-meeting personal items (TODO.txt line 5 area).

## Immediate next step
Jack's bar 5 on scout-v2, then the planner writes map-new-visitors-v1 REVISION 2 and ends the turn with the coder go.
