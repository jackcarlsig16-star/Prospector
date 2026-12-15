# AUDIT — builds-audit-2026-10-06 (read-only, report only)

Date: 2026-10-06 · Base: `77a621e` · Inbox: `inbox/2026-10-06-1700-builds-audit-oct6.txt`
Covers what shipped since the auth-v1 audit: nav-admin-cleanup-v1 (3 stages), sales-partners-pipeline-v1 (4),
sales-huddle-v2 REVISION 1 (5), the §2 infra-list fix, the pre-commit undefined-name check.
Calls: 0 Apollo, 0 Anthropic, 0 data writes by the audit. Temp users (owner / member / viewer on HomeLover) for
the timings and UI smoke were deleted afterwards — **restored: yes** for everything the audit created.
(The before/after count of `sales_week_goals` moved 24 → 27 during the run: those are Jack's own real flags
created 22:21–22:22 UTC, not audit rows — see L7.) Runtime ≈ 45 min.

## Summary

| | Count | Headline |
|---|---|---|
| Critical | 0 | — |
| High | 1 | Members can write 10 Goals tables straight from the browser, bypassing every API rule (history, finalize freeze, who-flagged) |
| Medium | 6 | Concurrent partner clicks lose an update and undo restores the wrong value; Huddle undo overwrites others; duplicate flags (happened for real); any member can delete any flag; two owner identity systems; scorecard 2.9 s |
| Low | 7 | Non-atomic flag completion; partner owner editable without history; 2 unpaged pipeline reads; hard-coded HomeLover/Seif text; legacy work on load; trigger search_path; test flag left in real data |

What passed: anon key reads nothing on 11 tables and can't touch `sales_partner_events`; every new route is
workspace-scoped server-side (ids re-checked against the workspace), Viewer writes are refused (salesGate), the
features switch and Salesforce/Access Log/Zoom/Outreach tabs are platform-owner only; UI smoke 38 screens
(Goals ×4 views, Overview, Huddle, Admin) × owner / member / viewer × 1440 / 390 — 0 console errors, 0 blocked
writes on load, 0 broken links, 0 sideways scroll, Admin shown only to the owner; hand-checks below all match.

## Findings

### High

**H1 — 10 Goals tables accept direct browser writes from any Member.**
`sales_goals`, `sales_week_goals`, `sales_week_goal_steps`, `sales_metric_targets`, `sales_week_report`,
`sales_week_report_sections`, `sales_infra_items`, `sales_cadence_plan`, `sales_month_goals`, `sales_week_notes`
still carry the REV3/REV4 `s5_write` policy (`has_role(business_id,'member')`). The app never writes any of them
from the browser (0 `from('sales_…')` calls in `src/`) — every write goes through `/api/sales/*` with the service key.
- Failure scenario: a Member opens the browser console with their own session and runs
  `supabase.from('sales_goals').update({ pipeline_status: 'live' }).eq('id', …)` → no `sales_partner_events` row,
  scorecard "pilot/live" and history disagree, undo breaks. Same route: un-finalize a week by updating
  `sales_week_report.status`, edit a finalized week's numbers in `sales_metric_targets` (API refuses with 409),
  or set `flagged_by` on a to-do to someone else.
- Not a cross-workspace leak (still member-scoped), but it removes every invariant the API enforces.
- Fix: migration dropping `s5_write` on those 10 tables (keep `s5_read`). Same pattern as `sales_partner_events`.

### Medium

**M1 — Two partner clicks at the same moment: one change is lost, and undo restores the wrong value.**
`api/sales/partnerSignals.js` `write()` (≈ line 70) reads the partner, then updates unconditionally.
- Scenario: Jack clicks ↩ Replied while Cyrus clicks 📅 Meeting booked on the same partner. Both read
  `first_email_sent`; both write; final status = whichever lands last; both events record
  `from_status: first_email_sent`. Undoing the latest restores `first_email_sent`, silently dropping the other
  click. The drift guard passes because the field still equals the latest event's value.
- Fix: conditional update — add `.eq(field, goal[field])` for every patched field and treat 0 rows updated as
  409 "changed by someone else — refresh"; the UI already shows server errors on the card.

**M2 — Huddle row undo overwrites anyone else's change to the same field.**
`src/components/salesAnalytics/DailyHuddle.js` `act()` / `undo()` PATCH the previous values back blindly.
- Scenario: Jack marks Done (status → contacted); within the 5 s window Cyrus sets the same prospect to Booked;
  Jack hits Undo → status goes back to `new`, Cyrus's Booked is gone (the trigger logs both, so it's recoverable
  from history, but nobody is told).
- Fix: undo sends the value it expects to find; `PATCH /prospects/:id` accepts an `expect` object and refuses (409)
  when a field no longer matches. Same applies to the flag undo's owner restore (`unflag … restore_owner`).

**M3 — The same prospect can be flagged twice; it already happened.**
`api/sales/huddleFlags.js` `flagProspectRoute` has no check for an existing open flag.
- Real data: Mike Apple (Worldwide Equipment) was flagged to Jack at 22:22:18 and to Cyrus at 22:22:34 — two open
  to-dos, two "flagged" events. Double-clicks or two people flagging produce the same.
- Fix (needs Jack's call): either refuse with 409 "already flagged to Jack — reassign instead?" when an open flag
  exists, or allow it deliberately and show "also flagged to …" on both. Recommend refuse + reassign.

**M4 — Any Member can delete any flag, any time.**
`DELETE /api/sales/:id/flags/:goalId` (`unflagRoute`) exists for the 5-second undo but has no flagger/time limit;
it hard-deletes the to-do and its ticked steps.
- Scenario: a Member (or a stale tab) deletes Cyrus's half-done flag; the to-do and its progress vanish from Goals.
- Fix: allow delete only by the flagger within 2 minutes (same window as partner undo) or by Owner/Admin;
  otherwise use status `dropped` (keeps history and the weekly report honest).

**M5 — Two owner-identity systems meet in five places.**
Huddle owners are the `jack / cyrus / unassigned` enum, set from the sending mailbox's local part
(`api/sales/activitySync.js:35` `ownerForSender`). Goals and partners use member user ids, and Goals maps
mailboxes through `sales_mailbox_owners`. Bridges by first name: `api/sales/huddleFlags.js:23` (flag claims an
unassigned prospect), `huddleView.js:175` (default flag assignee), `DailyHuddle.js:258` (owner colors),
`DailyHuddle.js:471` / `HuddlePrintSheet.js:14` (agenda columns), `GoalsTab.js:33` (`?owner=` slug).
- Today they agree: only two mailboxes on `homelover.ai` send, and both appear in
  `sales_mailbox_owners` with the right user ids (checked).
- Risk: a new sender (e.g. a third `homelover.ai` mailbox) or a renamed mailbox → Huddle says Unassigned while Goals says the right
  person; a second member named Jack/Cyrus collides on colors and flag ownership; other workspaces can't use the Huddle.
- Fix: follow-on spec (roadmap item 5 in sales-huddle-v2) — store `owner_user_id` on `sales_prospect_state`,
  set it via `sales_mailbox_owners`, retire the enum. Not a quick FIX.

**M6 — `/goals/scorecard` takes 2.9 s.**
Median of 3 on real data (member, local server → hosted DB). Others: `/huddle` 0.73 s, `/goals/kpi` 0.93 s,
`/goals/report` 0.54 s, `/huddle/feed` 0.38 s, `/goals/land` 0.25 s, `/goals/companies` 0.25 s, `/huddle/flags` 0.22 s.
- Cause: `buildScorecard` (`api/sales/goalsReportRoutes.js` ≈ 128) awaits `weekScorecard` once per week in a loop,
  each doing several queries.
- Fix: run the weeks in `Promise.all` (or fetch the month's rows once and split by week).

### Low

**L1 — "Mark contacted" is two separate calls.** `DailyHuddle.js` `completeFlag` PATCHes the to-do to done, then
the prospect to contacted. If the second fails, the to-do is done (it leaves the lane) but the prospect isn't
marked. Fix: one server route `POST /flags/:id/complete` doing both.

**L2 — Partner owner can still change without a history row.** `PATCH /goals/land/:id` accepts `owner_user_id`
(`api/sales/goalsRoutes.js` LAND_FIELDS); the UI uses 👤 Assign (logged), but the API path remains. Fix: drop
`owner_user_id` from PATCH for `goal_type = partnership`.

**L3 — Two unpaged pipeline reads.** `api/sales/pipelineRoutes.js:50` (list) and `:263–268` (movement:
opportunities + events). 1 row each today; would cut off at 1,000. Fix: `selectAllPages`.

**L4 — Hard-coded HomeLover / Seif text.** `SalesAnalyticsTab.js:276, 366`, `DailyHuddle.js:347`,
`GoalsTab.js:239` ("HomeLover · Command Center"); `ReportView.js:253, 269, 281` and `KpiTable.js:21`
("Seif & Jack weekly meeting", "Finalize & send to Seif", "What we committed to Seif", "Scorecard for Seif").
Shows wrongly the moment another workspace turns on Goals & Sales. Fix: business name from the workspace;
report audience as a workspace setting (goals-surface-v1 may cover this — check before fixing).

**L5 — Hidden legacy screens still do work on every load.** `App.js:650` reads `team_users`-era roster
(`getTeamUsers`) + `frontier`; `App.js:673` reads `bdr_assignments`; `App.js:1180–1192` runs `generatePRSummaries`
(Anthropic, `MODELS.FAST`, once a day) whenever a browser still holds legacy `prospector_compliance` data;
`App.js:1178` SFDC sync (guarded — no-op without a token). No errors seen, but it's wasted reads and possible
AI spend on a hidden feature. Fix: remove these effects with the hidden screens (needs Jack's decision: he chose
"hide, keep code" for the screens).

**L6 — `sales_messages_reply_seen()` has no `SET search_path`.** Not SECURITY DEFINER and only touches `NEW`, so it
can't be abused; tidy-up only (add `SET search_path = public` next migration).

**L7 — Real data to tidy (not code).** An open test flag "TEST TEST TEST" (Terrez Smith → Cyrus) and the duplicate
Mike Apple flag (see M3) are in HomeLover's Goals → This week. Jack to drop them in the app; the audit didn't touch them.

## Integrity hand-checks (all match)

| Check | App | Raw rows |
|---|---|---|
| Partners in pilot/live (week of Oct 5) | 1 | 1 (`sales_goals` status proposal_pilot/live) |
| Tier 1 touched | 0 of 22 | 0 of 22, 0 partner events |
| Weekly report §4 real opens / clicks / replies (Oct 5 week) | 12 / 0 / 0 | 12 / 0 / 0 (activity rows, bot rule applied by hand) — from the Stage 4 run |
| Carry-over with a flag | idempotent, flag fields + steps copied, only newest copy listed | temp-workspace test 8/8 (Stage 3) |
| Flag completion | closes the newest copy's to-do | `f.id` from `/huddle/flags` (carried originals excluded) |
| Event double-counting | undone clicks excluded; first-touched counts distinct partners | unit 14/14 (Stage 4) |

## Proposed FIXes (for Jack's approval)

| # | Item | Size |
|---|---|---|
| FIX-1 | H1 — migration dropping `s5_write` on the 10 Goals tables (API-only writes) | small; Jack runs migration |
| FIX-2 | M1 — conditional updates in `partnerSignals.js` (409 on concurrent change) | small |
| FIX-3 | M2 — undo with expected values (`PATCH /prospects` `expect`, flag undo too) | small |
| FIX-4 | M3 — one open flag per prospect (409 + "reassign instead") — **needs Jack's choice** | small |
| FIX-5 | M4 — flag delete limited to flagger ≤ 2 min or Owner/Admin; else "drop" | small |
| FIX-6 | M6 — scorecard weeks in parallel | small |
| FIX-7 | L1 + L2 + L3 — atomic flag completion route, partner PATCH owner removed, page the 2 pipeline reads | small |
| (spec) | M5 owner identity → follow-on spec; L4 text → check goals-surface-v1 first; L5 → Jack's decision | — |

Screenshots (38 screens + timings run): `/private/tmp/claude-501/-Users-jackcarlson-Projects-prospector/8d8c6bae-d078-4d67-8275-a5dfbd51e955/scratchpad/shots/audit6/`
