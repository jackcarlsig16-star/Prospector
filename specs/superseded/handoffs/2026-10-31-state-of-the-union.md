# State of the union - Sat 2026-10-31, 7:41 PM Chicago - HEAD 55e5b91 = origin/main (verified checks only)

## 1. Confirmed live
- Prod bundle main.79bf009b.js contains c29cb7e's client text "sheet said drafted:". c29cb7e is the last commit with src/
  changes; 607ee23 / 5a5e524 / 55e5b91 are server-only. The bundle hash differs from a local build, which comes from the
  build env, not from code.
- Server: prod index.html last-modified Sat 4:14 PM Chicago, after the 55e5b91 push (2:13 PM) - Render rebuilt after the
  last commit. Server code has no version endpoint; this is the strongest signal available, not a code-level proof.
- 607ee23 is running on prod: 19 cron gmail-sync-all rows carry cron_slot, 0 duplicate slots, one per hour.
- Real API body: /api/hk/<id>/jobs/today unauthenticated -> 401 application/json {"error":"Sign in required"}. An unknown
  /api/hk route is also 401 JSON (not the HTML catch-all).
- c29cb7e / 5a5e524 / 55e5b91 server behaviour (draft counting, importer, DM planner) is not provable from a read-only
  body: they need writes or data that doesn't exist yet. Stage 2 live check was 12/12 on Fri.

## 2. Uncommitted: none. 0 tracked changes, 71 untracked (audits/, specs/, Claude outputs/ - pre-existing, never staged).
## 3. Committed not pushed: none. Local 55e5b91 = ls-remote 55e5b91.

## 4. Audits / migrations (on disk: all present)
- audits/hk-imported-drafts-apply-2026-10-30T21-50-21-177Z.json · audits/hk-sponsor-finance-report.txt
- supabase/migrations/20261030_hk_touches_state_imported.sql - LIVE (indirect): 101 hk_touches rows are in state
  'imported', which the old CHECK would reject. The constraint text itself can't be read without SQL. (drafted 0 · sent 192
  · discarded 2 · imported 101; live brands at 'drafted' 0)
- supabase/migrations/20261030_hk_cron_single_run.sql - LIVE: hk_job_runs.cron_slot is selectable and populated (19 rows).

## 5. Landmines (CLAUDE.md list unchanged: db.js subscribeTo*, zoom getZoomAccountUser, server.js esHandler string paths)
- 'imported' hk_touches are never drafts or badges. The sheet import writes 'imported' and maps "Email drafted" -> claimed
  (owner) / candidate, never 'drafted'.
- CORRECTION to the paste: the 104 DMs are NOT due unheld. 55e5b91 (Jack's ruling, Sat): fresh DMs only after a cold Grow
  sent (has a Gmail id); sheet-imported sends -> catch-up of max 10 per owner per Chicago day, freshest first, skip a sheet
  DM status. Prod projection Mon Nov 2: 10 DMs (all Peter, sends Oct 21-23), 99 held. DMs written so far: 0. A manual run
  today writes 0 DMs (quiet weekend). Running the check by hand is still not advised.
- Imported DM texts don't block a fresh DM for a Grow-sent cold (choice 3), but they do block the catch-up.
- Cron jobs claim hk_job_runs.cron_slot before any Gmail/Claude call; a lost slot logs "skipped (another process has this slot)".
- "Last daily check Oct 30 (pageload)" - EXPLAINED: the first cron row ever is Fri 4 PM Chicago, so Fri 7:30 AM had no
  scheduler. The daily check runs weekdays only. First cron daily check: Mon 7:30 AM.
- NEW, UNEXPLAINED: Sat 6:30 AM research sweep left no row (only 1 sweep row ever, Oct 29 manual). None of the pre-claim
  skips apply, and the pre-claim steps run fine read-only (733 queued). Either it never fired or it threw - Render logs only.
- todo/held/2026-10-01-2215-reorder-auth-then-email-trend.txt is parked on purpose (present on disk); not an inbox item.
- Delete an inbox file only when its item is done (bar 5).

## 6. Next - Jack's decisions
a. bar 5 hk-drafts-noise (Today empty = expected).
b. bar 5 hk-cron-single-run: blocked on the missing 6:30 sweep. Need the Render logs around 6:30 AM Chicago
   ("[CRON] HumanKind research-sweep" or "failed:"), the instance count, and the "[CRON] ... scheduled (pid ...)" lines.
c. 104 DMs: decided and built (hold + 10/day catch-up, 55e5b91). Open: Peter's list of brands he DM'd by hand.
d. Next build: company-progress-bar-v1 (inbox/2026-10-30-1530) vs grow-sponsor-deals-v1 (inbox/2026-10-30-1335). The
   planner's last order was sponsor-deals' re-import, then grow-today-workflow-v1.
e. Answered Sat: 304 warnings = 296 missing_domain (noise-ish; 65 sponsors worth filling) + 8 future_last_touch (Aug 2027
   sheet typos - need fixing). "pellucid" = word of the day (src/hk/wordOfDay.js, no AI). Pageload: see section 5.
   Open: should the warnings badge count only action-needed kinds (planner call).
