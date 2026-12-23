import { createClient } from '@supabase/supabase-js';
import { laDateString } from './laDate.js';
import { CallCapError } from './apolloClient.js';
import { resolveSenders } from './senderLookup.js';
import { syncCampaigns } from './campaignRoutes.js';
import * as sequences from './adapters/sequences.js';
import * as accounts from './adapters/accounts.js';
import * as prospects from './adapters/prospects.js';
import * as mailboxes from './adapters/mailboxes.js';
import { syncActivity, ACTIVITY_MAX_CALLS } from './activitySync.js';
import { scheduleRecompute } from './intentScoreRun.js';
import { refreshRecentWeeks, EMAIL_COUNTS_MAX_CALLS } from './emailCounts.js';
import { isDeadRun, finalStatus } from './syncRunStatus.js';
import { syncPartnerContacts, ranToday, PARTNER_CONTACTS_MAX_CALLS } from './partnerContactsSync.js';
import { writePersonActivity } from './personActivity.js';
import { writeFunnelDays } from './funnelRoutes.js';
import { runDailyApolloMoves, movesRanToday } from './partnerApolloTouches.js';
import { runListRead, listsRanToday } from './apolloLists.js';
import { memoryLog } from '../lib/memory.js';

// PROPOSED values (SPEC) - sized from real counts in the audit (21
// sequences, 314 accounts, 9 active sequences, 2 mailboxes), confirmed at
// Stage 0 to come to ~7 real calls per run at the real max per_page of 100.
export const MAX_APOLLO_CALLS_PER_RUN = 50;
const STALE_LOCK_MINUTES = 15;
const MANUAL_COOLDOWN_MINUTES = 10;
const MANUAL_MAX_PER_DAY = 6;
const RETENTION_DAYS = 180;

function chunkRows(rows, size) {
  const chunks = [];
  for (let i = 0; i < rows.length; i += size) chunks.push(rows.slice(i, i + size));
  return chunks;
}

// Order matters: sequences must run first. accounts.js and prospects.js
// both read ctx.sequenceCohortById / ctx.activeSequenceIds, which this
// file derives from the sequences adapter's own output right after it
// returns - not true adapter independence, documented here since it's the
// one real exception to "the array is the only place adapters are listed".
const ADAPTERS = [sequences, accounts, prospects, mailboxes];

function getSupabase() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
}

// Guardrail 5 - refuse to start if a 'running' row is younger than 15
// minutes; mark an older one 'error'/'stale lock' and proceed. Runs before
// the manual cooldown/day-cap check so a genuinely stuck run always wins
// the refusal message.
async function checkConcurrencyLock(supabase, businessId) {
  const { data: runningRows } = await supabase
    .from('sales_sync_runs')
    .select('id, started_at')
    .eq('business_id', businessId)
    .eq('status', 'running');

  for (const row of runningRows || []) {
    const ageMinutes = (Date.now() - new Date(row.started_at).getTime()) / 60000;
    if (ageMinutes < STALE_LOCK_MINUTES) {
      return { locked: true, reason: 'a sync is already running for this business' };
    }
    const { error: staleErr } = await supabase
      .from('sales_sync_runs')
      .update({ status: 'error', error_text: 'stale lock', finished_at: new Date().toISOString() })
      .eq('id', row.id);
    if (staleErr) return { locked: true, reason: `could not clear a stale sync lock: ${staleErr.message}` };
  }
  return { locked: false };
}

// Guardrail 6 - 10-minute cooldown + 6/LA-day max, enforced server-side
// only, manual trigger only. A 36h lookback window is used instead of
// computing an exact LA-midnight UTC boundary (no date library - avoids
// DST-offset arithmetic entirely); the actual day match is a plain string
// compare via laDateString() on each row.
async function checkManualLimits(supabase, businessId) {
  const lookbackIso = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
  const { data } = await supabase
    .from('sales_sync_runs')
    .select('id, started_at, status, error_text')
    .eq('business_id', businessId)
    .eq('trigger', 'manual')
    .gte('started_at', lookbackIso)
    .order('started_at', { ascending: false });

  const rows = (data || []).filter(r => !isDeadRun(r));
  const mostRecent = rows[0];
  if (mostRecent) {
    const minutesSince = (Date.now() - new Date(mostRecent.started_at).getTime()) / 60000;
    if (minutesSince < MANUAL_COOLDOWN_MINUTES) {
      return { refused: true, reason: `manual sync cooldown active - try again in ${Math.ceil(MANUAL_COOLDOWN_MINUTES - minutesSince)} min` };
    }
  }

  const today = laDateString();
  const todaysCount = rows.filter(r => laDateString(new Date(r.started_at)) === today).length;
  if (todaysCount >= MANUAL_MAX_PER_DAY) {
    return { refused: true, reason: `manual sync daily max reached (${MANUAL_MAX_PER_DAY}/day)` };
  }
  return { refused: false };
}

// FIX people-apollo-visibility-v1 F3b - the daily first-load sync (trigger 'pageload'): a Member's first Sales &
// Marketing load of the LA day starts one, a backstop for the scheduler's 06:00 apollo-sync slot (Render only, server.js).
// Never counted in the manual 6;
// skipped when a page-load run already ran today (a failed one may retry), when the last good sync is under
// 20 h old (REVISABLE) or when any run started in the last 10 min. runs = non-test runs, newest first.
export const PAGELOAD_FRESH_HOURS = 20;
export function pageloadSkip(runs, now = Date.now()) {
  const live = runs.filter(r => !isDeadRun(r, now));
  const today = laDateString(new Date(now));
  if (live.some(r => r.trigger === 'pageload' && r.status !== 'error' && laDateString(new Date(r.started_at)) === today)) return 'already ran today';
  const ok = live.find(r => ['success', 'partial'].includes(r.status));
  if (ok && now - Date.parse(ok.finished_at || ok.started_at) < PAGELOAD_FRESH_HOURS * 3600e3) return `synced under ${PAGELOAD_FRESH_HOURS} h ago`;
  if (live.some(r => now - Date.parse(r.started_at) < MANUAL_COOLDOWN_MINUTES * 60e3)) return 'another sync started in the last 10 min';
  return null;
}

export async function runPageloadSync({ businessId, now = Date.now() }) {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('sales_sync_runs').select('trigger, status, started_at, finished_at, error_text')
    .eq('business_id', businessId).neq('trigger', 'test').gte('started_at', new Date(now - 36 * 3600e3).toISOString()).order('started_at', { ascending: false });
  if (error) return { refused: false, error: error.message };
  const skip = pageloadSkip(data || [], now);
  if (skip) return { skipped: skip };
  return runSync({ businessId, trigger: 'pageload' });
}

// trigger is 'cron' (the scheduled job), 'manual' (the Sync now button,
// via routes.js - subject to the cooldown/daily cap below), 'pageload' (runPageloadSync above), or 'test' (a
// real verification run, called directly the same way this function is
// always called - never through the HTTP route). 'test' is intentionally
// exempt from checkManualLimits() below since it isn't 'manual', and
// routes.js's runsRoute excludes it from what the UI shows as "last
// synced". A run's trigger is never rewritten after insert - if a run was
// mislabeled, it's disclosed and left as-is, not silently corrected.
//
// maxCalls is test-only - every real caller (routes.js and the cron job)
// omits it and gets the real MAX_APOLLO_CALLS_PER_RUN. Exists so the
// call-cap guardrail can be exercised for real without touching the real
// default (Stage 2 verification: "MAX set to 2 stops the run at exactly 2
// calls").
// partnerPeople: 'force' runs the partner-people step even if it already ran
// today (the "Refresh partner people" button); omitted = once per LA day.
export async function runSync({ businessId, trigger, maxCalls, partnerPeople }) {
  const supabase = getSupabase();

  const lock = await checkConcurrencyLock(supabase, businessId);
  if (lock.locked) return { refused: true, reason: lock.reason };

  if (trigger === 'manual') {
    const limits = await checkManualLimits(supabase, businessId);
    if (limits.refused) return { refused: true, reason: limits.reason };
  }

  const { data: run, error: insertErr } = await supabase
    .from('sales_sync_runs')
    .insert({ business_id: businessId, trigger })
    .select()
    .single();
  if (insertErr) return { refused: false, error: insertErr.message };

  const memory = memoryLog();
  const ctx = { callCounter: { count: 0, max: maxCalls || MAX_APOLLO_CALLS_PER_RUN }, endpointCounts: {} };
  const metricDate = laDateString();
  const missingAll = [];
  const adapterErrors = {};
  let stoppedForCap = false;
  let apolloMs = 0;
  let supabaseMs = 0;
  let senderLookupCount = 0;
  let accountNames = null;
  let accountRecords = null;

  for (const adapter of ADAPTERS) {
    try {
      const apolloStart = Date.now();
      const records = await adapter.fetchRecords(ctx);
      apolloMs += Date.now() - apolloStart;

      if (adapter.name === 'sequences') {
        ctx.sequenceCohortById = {};
        ctx.activeSequenceIds = [];
        for (const r of records) {
          ctx.sequenceCohortById[r.id] = r.cohort;
          if (r.active && !r.archived) ctx.activeSequenceIds.push(r.id);
        }
        if (ctx.sequenceRead?.archived_error) missingAll.push(`sequences: the archived read failed, nothing archived or restored this run: ${ctx.sequenceRead.archived_error}`);

        // dashboard-v2 - sender lookup runs right after sequences, inside
        // the same try block, so a CallCapError from it is handled by the
        // same catch below exactly like every other Apollo call in this
        // loop (stops the whole run, not just this step).
        const senderResult = await resolveSenders({
          ctx, businessId, activeSequenceIds: ctx.activeSequenceIds, supabase,
        });
        senderLookupCount += senderResult.lookupCalls;
        if (senderResult.unresolved.length) {
          missingAll.push(...senderResult.unresolved.map(id => `sender lookup: ${id} unresolved`));
        }
      }

      if (adapter.name === 'accounts') { accountNames = new Map(records.map(r => [r.id, r.name])); accountRecords = records; }

      const { rows, missing } = adapter.toMetrics(records, metricDate, ctx);
      missingAll.push(...(missing || []));

      const supabaseStart = Date.now();

      // Raw snapshot - guardrail 10: only the fields each adapter's own
      // fetchRecords already trimmed down to, never a full Apollo payload.
      await supabase.from('sales_raw_snapshots').insert({
        business_id: businessId,
        run_id: run.id,
        entity: adapter.name,
        payload: records,
      });

      // Idempotent per-LA-date upsert, batched: one request per chunk of
      // <=500 rows (real root cause of a 112s run that made only 2 Apollo
      // calls - a per-row upsert loop meant ~300 sequential round trips for
      // sequences alone). The migration's UNIQUE constraint is what makes
      // each chunk's upsert safe to re-run on the same day.
      const upsertRows = rows.map(row => ({
        business_id: businessId,
        metric_date: metricDate,
        metric_key: row.metric_key,
        dim_type: row.dim_type,
        dim_value: row.dim_value,
        value: row.value,
        source: 'apollo',
        updated_at: new Date().toISOString(),
      }));
      for (const chunk of chunkRows(upsertRows, 500)) {
        const { error: upsertErr } = await supabase
          .from('sales_metrics_daily')
          .upsert(chunk, { onConflict: 'business_id,metric_date,metric_key,dim_type,dim_value' });
        if (upsertErr) adapterErrors[adapter.name] = `upsert failed: ${upsertErr.message}`;
      }

      supabaseMs += Date.now() - supabaseStart;
    } catch (err) {
      if (err instanceof CallCapError) {
        stoppedForCap = true;
        break;
      }
      adapterErrors[adapter.name] = err.message;
    }
    memory.mark(adapter.name);
  }

  // sales-hot-prospects-v1 - its own call counter, so the per-message
  // activities budget can't eat into the metrics adapters' cap or vice versa.
  const activityCtx = { callCounter: { count: 0, max: ACTIVITY_MAX_CALLS }, endpointCounts: {} };
  let activityCounts = null;
  let activityMs = 0;
  let personActivity = null;
  try {
    const activityStart = Date.now();
    const result = await syncActivity({ ctx: activityCtx, supabase, businessId });
    activityMs = Date.now() - activityStart;
    missingAll.push(...result.missing);
    activityCounts = result.counts;
    scheduleRecompute(supabase, businessId, 'heat');
    // people-v2 Stage 1: the per-person email summary behind Pipeline › People, rewritten from what this run stored.
    try { personActivity = await writePersonActivity(supabase, businessId); } catch (err) { adapterErrors.person_activity = String(err.message || err).slice(0, 300); }
    // homelover-flow-v1 F7: an Apollo reply at an employer at Contacted moves it to Responded (never a partner).
    try { const { runEmployerReplyRules } = await import('./replyRules.js'); activityCounts.reply_rules = (await runEmployerReplyRules(supabase, businessId)).counts; }
    catch (err) { adapterErrors.reply_rules = String(err.message || err).slice(0, 300); }
  } catch (err) {
    adapterErrors.activity = err instanceof CallCapError ? 'call_cap' : err.message;
  }
  memory.mark('activity');

  // sales-email-trend-v1 REV2 - per-day email counts for the current and
  // previous week, on their own call counter like the activity step.
  const countsCtx = { callCounter: { count: 0, max: EMAIL_COUNTS_MAX_CALLS }, endpointCounts: {} };
  let emailCountWeeks = null;
  let emailCountsMs = 0;
  try {
    const countsStart = Date.now();
    emailCountWeeks = await refreshRecentWeeks({ ctx: countsCtx, supabase, businessId, accountNames });
    emailCountsMs = Date.now() - countsStart;
    for (const w of emailCountWeeks) {
      if (w.complete === false) missingAll.push(`email counts: week ${w.weekStart} hit the page cap on ${w.truncated.join(', ')}`);
    }
  } catch (err) {
    adapterErrors.email_counts = err instanceof CallCapError ? 'call_cap' : err.message;
  }
  memory.mark('email_counts');
  // email-funnel-v1 F3: the funnel's day rows, rewritten from what this run stored (delivered, opens, clicks, replies).
  let funnelDays = null;
  try { funnelDays = await writeFunnelDays(supabase, businessId); } catch (err) { adapterErrors.funnel_days = String(err.message || err).slice(0, 300); }
  memory.mark('funnel_days');
  // campaign-tracking-v1 K1: every sequence this run (or an earlier one) stored a send for is filed as a campaign - from
  // the stored rows and the sequences snapshot written above, 0 Apollo calls.
  let campaigns = null;
  try { const c = await syncCampaigns(supabase, { businessId, memory }); campaigns = { created: c.created.length, updated: c.updated.length, unchanged: c.unchanged, not_ours: c.not_ours, archived: c.archived.length, restored: c.restored.length }; } catch (err) { adapterErrors.campaigns = String(err.message || err).slice(0, 300); }
  memory.mark('campaigns');

  // partner-360-v1 Stage 3 - the people Apollo knows at confirmed-domain
  // partners, on its own counter, once per LA day unless forced.
  const peopleCtx = { callCounter: { count: 0, max: PARTNER_CONTACTS_MAX_CALLS }, endpointCounts: {} };
  let partnerContacts = null;
  let partnerContactsMs = 0;
  try {
    if (partnerPeople === 'force' || !(await ranToday(supabase, businessId))) {
      const peopleStart = Date.now();
      const result = await syncPartnerContacts({ ctx: peopleCtx, supabase, businessId, accounts: accountRecords });
      partnerContactsMs = Date.now() - peopleStart;
      missingAll.push(...result.missing);
      partnerContacts = result.counts;
      // people-v2 Stage 1: partner contacts carry Apollo contact ids too - refresh their summary rows after their sync.
      try { personActivity = await writePersonActivity(supabase, businessId); } catch (err) { adapterErrors.person_activity = String(err.message || err).slice(0, 300); }
    }
  } catch (err) {
    adapterErrors.partner_contacts = err instanceof CallCapError ? 'call_cap' : err.message;
  }
  memory.mark('partner_contacts');

  // partner-360-v1 Stage 4 - stage moves from stored Apollo data, once per
  // LA day, right after partner people so the sequence columns are fresh.
  // 0 Apollo calls: it reads only what this run and earlier ones stored.
  let apolloMoves = null;
  try {
    if (!(await movesRanToday(supabase, businessId))) apolloMoves = await runDailyApolloMoves(supabase, businessId);
  } catch (err) {
    adapterErrors.apollo_moves = err.message;
  }
  memory.mark('moves');

  // category-scorecard-v1 Stage 2 (L13) - the Apollo account lists, read off the accounts this run pulled, once per LA
  // day. Its one call (GET /labels) counts on the main counter.
  let apolloLists = null;
  try {
    if (accountRecords && !(await listsRanToday(supabase, businessId))) apolloLists = (await runListRead(supabase, { businessId, accounts: accountRecords, ctx, pull: ctx.accountsPull })).ledger;
  } catch (err) {
    adapterErrors.apollo_lists = err instanceof CallCapError ? 'call_cap' : err.message;
  }
  memory.mark('lists');

  const hasErrors = Object.keys(adapterErrors).length > 0;
  const status = finalStatus({ adapterErrors, stoppedForCap, adapterNames: ADAPTERS.map(a => a.name) });

  const counts = {
    apollo_calls: ctx.callCounter.count + activityCtx.callCounter.count + countsCtx.callCounter.count + peopleCtx.callCounter.count,
    per_endpoint: {
      ...ctx.endpointCounts,
      ...activityCtx.endpointCounts,
      '/contacts/search': (ctx.endpointCounts['/contacts/search'] || 0) + peopleCtx.callCounter.count,
      '/emailer_messages/search': (activityCtx.endpointCounts['/emailer_messages/search'] || 0) + (countsCtx.endpointCounts['/emailer_messages/search'] || 0),
      sender_lookup: senderLookupCount,
      partner_people: peopleCtx.callCounter.count,
    },
    activity: activityCounts,
    email_counts: emailCountWeeks,
    sequences: ctx.sequenceRead || null,
    campaigns,
    partner_contacts: partnerContacts,
    person_activity: personActivity,
    funnel_days: funnelDays,
    apollo_moves: apolloMoves,
    apollo_lists: apolloLists,
    missing: missingAll,
    adapter_errors: adapterErrors,
    timing_ms: { apollo: apolloMs, supabase: supabaseMs, activity: activityMs, email_counts: emailCountsMs, partner_contacts: partnerContactsMs },
    memory: memory.done(),
  };
  if (stoppedForCap) counts.stopped_reason = 'call_cap';

  const errorText = stoppedForCap
    ? 'call_cap'
    : (hasErrors ? Object.entries(adapterErrors).map(([a, e]) => `${a}: ${e}`).join('; ') : null);

  const { data: finalRun, error: finalErr } = await supabase
    .from('sales_sync_runs')
    .update({ status, finished_at: new Date().toISOString(), counts, error_text: errorText })
    .eq('id', run.id)
    .select()
    .single();
  if (finalErr) { console.error('[sync] could not close the run row', run.id, finalErr.message); return { refused: false, error: `run row not closed: ${finalErr.message}` }; }

  return { refused: false, run: finalRun };
}

// Guardrail 10 - retention cleanup, called by the cron job after every
// business's sync completes.
export async function cleanupOldSnapshots() {
  const supabase = getSupabase();
  const cutoffIso = new Date(Date.now() - RETENTION_DAYS * 24 * 3600 * 1000).toISOString();
  const { error, count } = await supabase
    .from('sales_raw_snapshots')
    .delete({ count: 'exact' })
    .lt('captured_at', cutoffIso);
  if (error) console.error('[sales/cleanup] failed:', error.message);
  return { deleted: count || 0, error: error ? error.message : null };
}
