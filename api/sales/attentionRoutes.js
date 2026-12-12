import { getSupabase, addDays } from './goalsShared.js';
import { recentAccountFunnel } from './accountFunnelRoutes.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { hasRole } from '../lib/requireAuth.js';
import { laDateString } from './laDate.js';
import { monthSpend, MONTHLY_CREDIT_CAP } from './visitPull.js';
import { STUCK_RUN_MINUTES } from './syncRunStatus.js';
import { TIDY_STALE_MS } from './tidyRoutes.js';
import { STALE_RUNNING_MS as RESEARCH_STALE_MS } from './partnerResearch.js';
import { dryRun as apolloDryRun } from './partnerApolloTouches.js';
import { dryRun as outlookDryRun } from './partnerOutlookTouches.js';
import { campaignActionRows } from './outreachRoutes.js';
import { openTodosFor } from './openTodos.js';
import { laClock } from './teamEmails/scheduler.js';
import { EMAIL_CATCHUP_MIN, VISITOR_EMAIL_JOB } from './teamEmails/jobs.js';
import { redGaugeItems, writerGapItem } from './mondayReport.js';

// actions-home-attention-v1 D3/D4 - GET goals/attention: one read for the
// "Needs attention" drawer and Settings › Connections. Each feed is { id, label, status, last_at,
// error, verb } with status ok | stale | failed | running | not_connected, computed
// when read from the run rows the jobs leave. Stale rules are REVISABLE (workflow-context E):
//   apollo    no success (or partial) in 24 h; the latest run errored or stuck = failed
//   outlook   the caller's own mailbox: no run in 24 h on a weekday; no grant = not_connected
//   visitors  no ok pull for today's LA date after 10 AM PT; an error row today = failed
//   tidy      same as visitors
//   research  failed only when the latest run errored (or died running)
// Plus the caller's counts: overdue to-dos (theirs), overdue waiting-on, held
// Apollo / Outlook partner moves, campaign sends due (theirs) and unanswered
// campaign replies (theirs). Reads only, service key, never an address.
// The two held-moves counts scan every stored Outlook message, so they are
// kept per workspace for HELD_CACHE_MS; ?fresh=1 (sent by the Sync buttons, never by opening the drawer) reads anew.
// facade-v1 N1 / N10: one name per feed on both surfaces; n = the caller's own items + 1 per stale or failed feed they
// can act on (Fix the list is shown, never counted).
// scorecard-2027-v1 S5: scorecard_red = one named item per gauge red in each of the last scorecard_red_weeks closed
// weeks ("G3 red two weeks: name a fix"); a team item, shown under Needs you, not in n. A Viewer gets none.
// writer_gap = the one line when the newest closed week has no row the Monday writer wrote; a team item, not in n.

export const SOURCES = [['apollo', 'Apollo sync'], ['outlook', 'Outlook sync'], ['visitors', 'Site visitors'], ['visitor_people', 'Visitor people'], ['headcount', 'Headcounts'], ['tidy', 'Tidy'], ['research', 'Research'], ['visitor_email', 'Visitor email'], ['call_notes', 'Call notes']];
const EMAIL_AT_MIN = 7 * 60;
export const DAY_MS = 864e5;
export const MORNING_HOUR = 10; // LA hour after which today's pull / Tidy should have run (REVISABLE)
export const OUTLOOK_DEAD_MS = 30 * 60e3;
export const VISITS_DEAD_MS = 10 * 60e3;
export const HELD_CACHE_MS = 15 * 60e3;
const heldCache = new Map(); // businessId -> { at, apollo, outlook }
const must = r => { if (r.error) throw Object.assign(new Error(r.error.message), { status: 500 }); return r.data; };
const laHour = now => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(now));
const laWeekday = now => new Date(`${laDateString(now)}T12:00:00Z`).getUTCDay();
const ERR_MAX = 300;
const line = (id, status, last_at = null, error = null, extra = {}) => ({ id, label: Object.fromEntries(SOURCES)[id], status, last_at, error: error ? String(error).slice(0, ERR_MAX) : null, ...extra });

// Apollo: the latest real run decides failed / running; otherwise the latest success decides ok / stale.
export function apolloLine(runs, now) {
  const latest = runs[0];
  const success = runs.find(r => ['success', 'partial'].includes(r.status));
  const lastOk = success ? success.finished_at || success.started_at : null;
  if (latest?.status === 'running') {
    return now - Date.parse(latest.started_at) > STUCK_RUN_MINUTES * 60e3
      ? line('apollo', 'failed', latest.started_at, `stuck - no finish after ${STUCK_RUN_MINUTES} min`) : line('apollo', 'running', latest.started_at);
  }
  if (latest?.status === 'error') return line('apollo', 'failed', latest.finished_at || latest.started_at, latest.error_text || 'the last sync failed', { last_ok_at: lastOk });
  if (!lastOk) return line('apollo', 'stale', null, null);
  // FIX people-apollo-visibility-v1 F3c: messages the last good run couldn't reach ("n messages left - Sync again").
  return line('apollo', now - Date.parse(lastOk) > DAY_MS ? 'stale' : 'ok', lastOk, null, { left: success.counts?.activity?.backlog_after_run || 0 });
}

// Outlook: the caller's own grant and runs (one run = up to 3 folder rows started together).
export function outlookLine(grant, runs, now) {
  if (!grant) return line('outlook', 'not_connected');
  if (grant.error) return line('outlook', 'failed', null, `${grant.error} - reconnect in Connections`, { grant_broken: true });
  const latest = runs[0];
  if (!latest) return line('outlook', 'stale');
  const batch = runs.filter(r => Date.parse(latest.started_at) - Date.parse(r.started_at) < 5 * 60e3);
  const open = batch.find(r => !r.finished_at);
  if (open) return now - Date.parse(open.started_at) > OUTLOOK_DEAD_MS ? line('outlook', 'failed', open.started_at, 'the last sync never finished') : line('outlook', 'running', open.started_at);
  const failed = batch.find(r => r.error);
  if (failed) return line('outlook', 'failed', failed.started_at, `${failed.folder}: ${failed.error}`);
  const weekday = [1, 2, 3, 4, 5].includes(laWeekday(now));
  return line('outlook', weekday && now - Date.parse(latest.started_at) > DAY_MS ? 'stale' : 'ok', latest.finished_at || latest.started_at);
}

// Visitors and Tidy share one daily rule: today's ok run = ok; an error today = failed; a fresh running row = running
// (a dead one = failed); none yet = ok before MORNING_HOUR (yesterday's stands), stale after.
export function dailyLine(id, runs, { now, dateOf, startedOf, deadMs, errorOf }) {
  const today = laDateString(now);
  const mine = runs.filter(r => dateOf(r) === today);
  const ok = mine.find(r => r.status === 'ok');
  const lastAny = runs[0] ? startedOf(runs[0]) : null;
  if (ok) return line(id, 'ok', startedOf(ok));
  const running = mine.find(r => r.status === 'running');
  if (running) return now - Date.parse(startedOf(running)) > deadMs ? line(id, 'failed', startedOf(running), 'the run never finished') : line(id, 'running', startedOf(running));
  const failed = mine.find(r => r.status === 'error');
  if (failed) return line(id, 'failed', startedOf(failed), errorOf(failed) || 'the run failed');
  return line(id, laHour(now) >= MORNING_HOUR ? 'stale' : 'ok', lastAny);
}

// FIX visit-window-v1 W6: what the last ok visitor pull covered, and whether a day is missing in front of it.
// companies = rows that run upserted (same pulled_on). gap = no ok run, or its window_end is older than yesterday.
export function visitWindow(runs, companies, now) {
  const today = laDateString(now);
  const ok = runs.filter(r => r.status === 'ok' && r.window_end).sort((a, b) => b.window_end.localeCompare(a.window_end) || b.la_date.localeCompare(a.la_date))[0] || null;
  return {
    window_start: ok?.window_start || null, window_end: ok?.window_end || null, lookback_days: ok?.lookback_days ?? null, kind: ok?.kind || null,
    companies: ok ? companies : 0, last_ok_at: ok ? ok.updated_at || ok.created_at : null, gap: !ok || ok.window_end < addDays(today, -1),
  };
}

// FIX visitor-email-top10-v1 V3b - the team visitor email: today's sales_job_slots row decides (sent = ok; a failed send
// or a 'missed' row = failed, with the reason and Send now); no row after the catch-up window = missed; otherwise ok with
// when it is due. Off in Settings = ok, said in words. slots = the job's rows, newest first.
export function visitorEmailLine(settings, slots, now) {
  const c = laClock(now);
  const dayWord = new Date(now).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Los_Angeles' });
  if (!settings) return line('visitor_email', 'ok', null, null, { line: 'Not set up' });
  if (!settings.visitor_on) return line('visitor_email', 'ok', null, null, { line: 'Off in Settings › Team emails' });
  const sent = s => s.status === 'ok' && s.detail?.status === 'sent';
  const lastOk = slots.find(sent);
  const today = slots.find(s => s.slot === `${c.date} 07:00`);
  if (today) {
    const m = today.detail?.manual;
    if (m?.status === 'sent') return line('visitor_email', 'ok', m.at, null, { line: `Sent ${dayWord} ${new Date(m.at).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' })} (manual, ${m.name || 'a teammate'}) to ${m.recipients} recipient${m.recipients === 1 ? '' : 's'}` });
    if (sent(today)) return line('visitor_email', 'ok', today.finished_at, null, { line: `Sent ${dayWord} to ${today.detail.recipients} recipient${today.detail.recipients === 1 ? '' : 's'}` });
    if (today.status === 'running') return line('visitor_email', 'running', today.claimed_at);
    const why = today.detail?.missed ? `missed ${dayWord} — ${today.detail.reason}` : `${today.detail?.status || 'failed'} ${dayWord}${today.detail?.error ? ` — ${today.detail.error}` : ''}`;
    return line('visitor_email', 'failed', today.finished_at || today.claimed_at, `Visitor email: ${why}`, { send_now: true });
  }
  const weekday = [1, 2, 3, 4, 5].includes(c.dow);
  if (weekday && c.minutes >= EMAIL_AT_MIN + EMAIL_CATCHUP_MIN) return line('visitor_email', 'failed', lastOk?.finished_at || null, `Visitor email: missed ${dayWord} — no scheduler slot by 12:00`, { send_now: true });
  const due = !weekday ? 'Next on a weekday at 7:00 AM' : c.minutes < EMAIL_AT_MIN ? 'Due at 7:00 AM' : 'Due — the scheduler catches up until noon';
  return line('visitor_email', 'ok', lastOk?.finished_at || null, null, { line: due });
}

export function researchLine(runs, now) {
  const latest = runs[0];
  if (!latest) return line('research', 'ok');
  if (latest.status === 'error') return line('research', 'failed', latest.created_at, latest.error || 'the last research run failed');
  if (['queued', 'running'].includes(latest.status)) {
    return now - Date.parse(latest.created_at) > RESEARCH_STALE_MS ? line('research', 'failed', latest.created_at, 'the run never finished') : line('research', 'running', latest.created_at);
  }
  return line('research', 'ok', latest.created_at);
}

// visitor-to-record-v1 V2a - the visitor PEOPLE pull's state (sales_settings.visitor_filters.visitor_people): what the
// Needs attention visitors line reads under the window. Counts and the list name only.
export function peoplePullLine(settings, peopleRuns = [], noRecord = 0) {
  const s = settings?.visitor_filters?.visitor_people || {};
  const latest = [...peopleRuns].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0] || null;
  const status = latest ? latest.status : s.last_pull_on ? 'ok' : null;
  return { last_on: s.last_pull_on || latest?.la_date || null, last_at: s.last_at || latest?.updated_at || null, status, counts: s.last_counts || null, list: s.list_name || null, list_count: s.list_count ?? null, error: latest?.status === 'error' ? latest.error : s.last_error || null, no_record: noRecord };
}

// FIX headcount-auto-v1 REV2 H5 / H6 - the Headcounts line: the last fill's result line, month-to-date Apollo spend from
// the shared ledger, failed only when Apollo started charging (paused) or the last run errored.
// dashboard-v3 Stage 4: missing_headcount = sequenced companies with no headcount (every week) - the old Sequenced view's
// "Missing headcount (n)" chip now lives here as a line.
export function headcountLine(settings, monthSpent = 0, cap = 500, missingHeadcount = null) {
  const h = settings?.visitor_filters?.headcount || {};
  const status = h.charged ? 'failed' : h.last_error_at && (!h.last_at || h.last_error_at > h.last_at) ? 'failed' : 'ok';
  return { id: 'headcount', label: 'Headcounts', status, last_at: h.last_at || null, error: h.charged ? h.charged.message : status === 'failed' ? h.last_error : null, line: h.last_line || null, missing_headcount: missingHeadcount, counts: h.last_counts || null, filled: h.last_filled || [], spend: { month: monthSpent, cap, daily_cap: settings?.headcount_daily_credits ?? 25, today: h.today?.day === laDateString(new Date()) ? h.today : null } };
}

const DRY_RUNS = { apollo: apolloDryRun, outlook: outlookDryRun };
export async function heldCounts(supabase, businessId, { fresh = false, now = Date.now(), dry = DRY_RUNS } = {}) {
  const hit = heldCache.get(businessId);
  if (!fresh && hit && now - hit.at < HELD_CACHE_MS) return hit;
  const [a, o] = await Promise.all([dry.apollo(supabase, businessId), dry.outlook(supabase, businessId, new Date(now))]);
  const out = { at: now, apollo: a.held.length, outlook: o.held.length };
  heldCache.set(businessId, out);
  return out;
}

// The one verb a feed has for a role (role: viewer | member | admin). A viewer has none; the drawer shows a verb only on
// a broken line, Connections on every line. Research and Call notes have no control (N11).
export function feedVerb(s, role) {
  if (role === 'viewer') return null;
  const admin = role === 'admin';
  if (s.id === 'outlook') return s.status === 'not_connected' || s.grant_broken ? 'Connect' : 'Sync Outlook';
  return { apollo: 'Sync now', visitors: 'Pull now', visitor_people: 'Pull people', tidy: 'Tidy now', headcount: admin ? 'Fill headcounts' : null, visitor_email: admin && s.send_now ? 'Send now' : null }[s.id] || null;
}
const broken = s => s.status === 'stale' || s.status === 'failed';
export const MINE = ['overdue_todos', 'campaign_sends', 'campaign_replies'];
// N1 - a viewer is counted the feeds a member could act on, so the button and the drawer still agree with what it shows.
export function attentionCount({ sources, counts, role = 'member' }) {
  const mine = MINE.reduce((t, k) => t + (counts[k] || 0), 0);
  const feeds = sources.filter(s => broken(s) && feedVerb(s, role === 'viewer' ? 'member' : role)).length;
  return { n: mine + feeds, mine, feeds };
}

// N6 / N13 - "Sync all stale": the broken feeds it will run and the ones it skips, with why. Never Send now; Outlook only
// on the presser's own healthy grant; headcounts are the Admin's opt-in, outside this plan.
const RUNS = ['apollo', 'outlook', 'visitors', 'visitor_people', 'tidy'];
const SKIP_WHY = { research: 'no control', visitor_email: 'Send now is its own button', headcount: 'Fill headcounts is its own button' };
export function syncPlan(sources) {
  const run = [], skip = [];
  for (const s of sources.filter(broken)) {
    if (s.id === 'outlook' && s.grant_broken) skip.push({ id: s.id, label: s.label, why: 'only yours, and the grant is broken' });
    else if (RUNS.includes(s.id)) run.push({ id: s.id, label: s.label });
    else if (SKIP_WHY[s.id]) skip.push({ id: s.id, label: s.label, why: SKIP_WHY[s.id] });
  }
  return { run, skip };
}

// canAccept: an owner or admin - the context proposals are theirs to accept, so only they are shown the count.
export async function attention(supabase, { businessId, userId, role = 'member', canAccept = false, fresh = false, now = Date.now(), dry = DRY_RUNS }) {
  const at = new Date(now);
  const today = laDateString(at);
  const since = new Date(now - 7 * DAY_MS).toISOString();
  const [scorecardRed, writerGap, syncRuns, grant, msRuns, allVisitRuns, tidyRuns, researchRuns, overdue, waiting, held, campaign, settings, noRecordPeople, monthSpent, missingHeadcount, emailSettings, emailSlots, funnelGapCount, contextProposals, notes, recipients] = await Promise.all([
    role === 'viewer' ? [] : redGaugeItems(supabase, businessId, { now }).catch(() => []),
    role === 'viewer' ? null : writerGapItem(supabase, businessId, { now }).catch(() => null),
    supabase.from('sales_sync_runs').select('status, started_at, finished_at, error_text, counts').eq('business_id', businessId).neq('trigger', 'test').order('started_at', { ascending: false }).limit(20).then(must),
    supabase.from('microsoft_grants').select('user_id, error').eq('user_id', userId).maybeSingle().then(must),
    supabase.from('microsoft_sync_runs').select('folder, started_at, finished_at, error').eq('user_id', userId).eq('dry_run', false).order('started_at', { ascending: false }).limit(6).then(must),
    supabase.from('visit_pull_runs').select('la_date, kind, window_start, window_end, lookback_days, status, error, created_at, updated_at').eq('business_id', businessId).gte('la_date', addDays(today, -7)).order('la_date', { ascending: false }).limit(20).then(must),
    supabase.from('sales_tidy_runs').select('status, started_at, finished_at, counts').eq('business_id', businessId).gte('started_at', since).order('started_at', { ascending: false }).limit(20).then(must),
    supabase.from('research_runs').select('status, error, created_at').eq('business_id', businessId).order('created_at', { ascending: false }).limit(1).then(must),
    openTodosFor(supabase, businessId, userId, { cols: 'id, status, due_date, created_at' }).then(t => t.rows.filter(r => r.due_date && r.due_date < today)),
    selectAllPages(() => supabase.from('sales_week_goals').select('id').eq('business_id', businessId).eq('kind', 'waiting').eq('status', 'open').lt('due_date', today).order('id')),
    heldCounts(supabase, businessId, { fresh, now, dry }),
    campaignActionRows(supabase, businessId, today),
    supabase.from('sales_settings').select('visitor_filters, headcount_daily_credits').eq('business_id', businessId).maybeSingle().then(must),
    supabase.from('sales_people').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('company_type', 'parked').is('archived_at', null).then(r => (r.error ? 0 : r.count || 0)),
    monthSpend(supabase, today.slice(0, 7)).catch(() => 0),
    selectAllPages(() => supabase.from('sales_sequenced_accounts').select('account_id').eq('business_id', businessId).is('employees', null).order('account_id')).then(rows => new Set(rows.map(r => r.account_id)).size).catch(() => null),
    supabase.from('sales_team_email_settings').select('visitor_on').eq('business_id', businessId).maybeSingle().then(must),
    supabase.from('sales_job_slots').select('slot, status, detail, claimed_at, finished_at').eq('job', VISITOR_EMAIL_JOB).eq('scope', businessId).order('slot', { ascending: false }).limit(10).then(must),
    // audience-funnel-v1 T9: the account funnel's own missing inputs, from the funnel's short-lived memo.
    recentAccountFunnel(supabase, businessId, { now }).then(f => f.gaps.total).catch(() => 0),
    // company-context-v1 X5: rows an import, a call note or a member proposed, not yet accepted or declined.
    canAccept ? supabase.from('sales_company_context').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'proposed').then(r => (r.error ? 0 : r.count || 0)) : 0,
    supabase.from('sales_call_notes').select('call_date', { count: 'exact' }).eq('business_id', businessId).order('call_date', { ascending: false }).limit(1).then(r => { if (r.error) throw Object.assign(new Error(r.error.message), { status: 500 }); return { last: r.data[0]?.call_date || null, stored: r.count || 0 }; }),
    supabase.from('sales_team_email_recipients').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('visitor_email', true).is('archived_at', null).then(r => (r.error ? null : r.count || 0)),
  ]);
  const peopleRuns = allVisitRuns.filter(r => r.kind === 'people');
  const visitRuns = allVisitRuns.filter(r => r.kind !== 'people');
  const lastOkPull = visitRuns.filter(r => r.status === 'ok' && r.window_end).sort((a, b) => b.window_end.localeCompare(a.window_end))[0];
  const pulled = lastOkPull ? await supabase.from('web_visits').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('pulled_on', lastOkPull.la_date).then(r => { if (r.error) throw Object.assign(new Error(r.error.message), { status: 500 }); return r.count || 0; }) : 0;
  const sources = [
    apolloLine(syncRuns, now),
    outlookLine(grant, msRuns, now),
    { ...dailyLine('visitors', visitRuns, { now, dateOf: r => r.la_date, startedOf: r => r.updated_at || r.created_at, deadMs: VISITS_DEAD_MS, errorOf: r => r.error }), window: visitWindow(visitRuns, pulled, now) },
    { ...dailyLine('visitor_people', peopleRuns, { now, dateOf: r => r.la_date, startedOf: r => r.updated_at || r.created_at, deadMs: VISITS_DEAD_MS, errorOf: r => r.error }), people_pull: peoplePullLine(settings, peopleRuns, noRecordPeople) },
    headcountLine(settings, monthSpent, MONTHLY_CREDIT_CAP, missingHeadcount),
    dailyLine('tidy', tidyRuns, { now, dateOf: r => laDateString(new Date(r.started_at)), startedOf: r => r.started_at, deadMs: TIDY_STALE_MS, errorOf: r => r.counts?.error }),
    researchLine(researchRuns, now),
    { ...visitorEmailLine(emailSettings, emailSlots, now), recipients },
    line('call_notes', 'ok', notes.last, null, { stored: notes.stored }),
  ].map(s => ({ ...s, verb: feedVerb(s, role) }));
  const counts = {
    overdue_todos: overdue.length, overdue_waiting: waiting.length, held_apollo: held.apollo, held_outlook: held.outlook,
    campaign_sends: campaign.sends.filter(r => r.owner_user_id === userId).length,
    campaign_replies: campaign.replies.filter(r => r.owner_user_id === userId).length,
    funnel_gaps: funnelGapCount,
    context_proposals: contextProposals,
  };
  const { n, mine, feeds } = attentionCount({ sources, counts, role });
  return { today, role, sources, counts, scorecard_red: scorecardRed, writer_gap: writerGap, held_at: new Date(held.at).toISOString(), n, mine, feeds_counted: feeds, sync_all: role === 'viewer' ? null : syncPlan(sources) };
}

export const roleOf = (req, businessId) => (hasRole(req, businessId, 'admin') ? 'admin' : hasRole(req, businessId, 'member') ? 'member' : 'viewer');
const yes = v => ['1', 'true'].includes(String(v || ''));
// GET /goals/attention[?fresh=1][&fixes=1] -> { today, role, sources, counts, held_at, n, mine, feeds_counted, sync_all, fixes? }
// fixes=1 (the drawer open) adds Fix the list from the same request; attention() still runs once (spec P4 (6)).
export async function attentionRoute(req, res) {
  const businessId = req.params.businessId, role = roleOf(req, businessId);
  try {
    const supabase = getSupabase();
    const [att, fx] = await Promise.all([
      attention(supabase, { businessId, userId: req.auth.user.id, role, canAccept: role === 'admin', fresh: yes(req.query.fresh) }),
      yes(req.query.fixes) ? import('./todayRoutes.js').then(m => m.fixes(supabase, { businessId, userId: req.auth.user.id, reviews: role !== 'viewer' })) : null,
    ]);
    res.json(fx ? { ...att, fixes: fx } : att);
  }
  catch (e) {
    console.error('[goals/attention]', e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
}
