import { WEEKDAYS, EVERY_DAY, laClock } from './scheduler.js';
import { getGrant } from '../../lib/microsoftGrants.js';
import { sendTeamEmail, loadSettings, loadMembers, senderOf, WEEKLY_PENDING_ERROR, FUNNEL_PENDING_ERROR, PLAN_PENDING_ERROR, MONDAY_PENDING_ERROR } from './send.js';
import { loadVisitorData, loadRankedBook, loadCumulative, buildVisitorEmail, dayWindowFor } from './visitorEmail.js';
import { dueAlerts, sendClientAlert } from './clientAlert.js';
import { visitorsTrend } from '../visitTrend.js';
import { loadVisitorMetrics } from '../visitorMetrics.js';
import { loadTierNews } from './tierNews.js';
import { loadFunnel } from '../funnelRoutes.js';
import { FUNNEL_WINDOWS } from './visitorEmail.js';
import { loadWeekly } from '../weeklyRoutes.js';
import { buildWeeklyEmail } from './weeklyEmail.js';
import { campaignsThisWeek } from '../campaignRoutes.js';
import { writeFunnelSnapshot, loadAccountFunnel } from '../accountFunnelRoutes.js';
import { buildFunnelEmail } from './funnelEmail.js';
import { planForEmail } from '../planRoutes.js';
import { buildPlanEmail } from './planEmail.js';
import { writeWeekActuals, weeklyReads, gaugesForEmail, WEEKLY_ACTUALS_JOB } from '../weeklyTargets.js';
import { writeCategoryActuals } from '../categoryScorecard.js';
import { regenerateIfDue } from '../goalsEngine.js';
import { loadMondayReport } from '../mondayReport.js';
import { loadMondayCard } from '../mondayCard.js';
import { buildMondayEmail } from './mondayEmail.js';
import { memoryLog } from '../../lib/memory.js';

// homelover-team-emails-v1 T3 - HomeLover's jobs. Times are LA wall clock (REVISABLE). apollo-sync is the 06:00 Apollo
// sync moved off node-cron (its next-run drifted by an hour when the process stayed up across a DST change).
export const PULL_TIMEOUT_MS = 5 * 60e3;
export const EMAIL_CATCHUP_MIN = 300; // 07:00 -> 12:00 LA (REVISABLE, FIX visitor-email-top10-v1 V3a)
export const VISITOR_EMAIL_JOB = 'team-visitor-email';
export const WEEKLY_EMAIL_JOB = 'team-weekly-email';
export const FUNNEL_EMAIL_JOB = 'team-funnel-email';
export const PLAN_EMAIL_JOB = 'team-plan-email';
export const MONDAY_EMAIL_JOB = 'team-monday-email';
export const FRIDAY = [5];
export const MONDAY = [1];
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const timeLabel = iso => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const raced = async (work, timeoutMs, error) => {
  let timer;
  const stop = new Promise(resolve => { timer = setTimeout(() => resolve({ status: 504, body: { error } }), timeoutMs); });
  try { return await Promise.race([work, stop]); } finally { clearTimeout(timer); }
};

// The scheduler's visit pull: the page-load pull's code with trigger cron and a hard 5-minute stop. The per-LA-day
// guard is runVisitPull's own (a pull already done today answers ran:false), so two pulls never run in one day.
// Rulings Nov 4 (4): then the visitor people step (since qualification-score-v2 Stage 1 the identified-visitor history
// pull, visitorPeopleHistory.js: people_pull_pages Apollo calls, 0 credits),
// awaited, because on a cron day the page load finds the pull done; its own once-per-LA-day guard makes a second
// call (07:00, or a page load) a no-op. It runs even when the visit pull failed - the list doesn't depend on it.
export async function cronPull(supabase, businessId, { pull, people = null, now = Date.now(), timeoutMs = PULL_TIMEOUT_MS }) {
  const members = await loadMembers(supabase, businessId);
  const owner = senderOf(await loadSettings(supabase, businessId), members);
  if (!owner) return { ok: false, error: 'no owner' };
  const memory = memoryLog();
  const r = await raced(pull(supabase, { businessId, userId: owner.userId, trigger: 'cron', now, deadline: now + timeoutMs }), timeoutMs, 'Visitor pull timed out after 5 min');
  memory.mark('pull');
  const b = r.body || {};
  const out = { ok: r.status === 200 && !b.paused, ran: !!b.ran, calls: b.run?.calls ?? b.calls ?? 0, credits: b.credits ?? 0, ...(r.status !== 200 || b.paused ? { error: b.error || b.reason || 'paused' } : {}) };
  if (people) {
    const p = await raced(people(supabase, { businessId, userId: owner.userId, now }), timeoutMs, 'Visitor people pull timed out after 5 min');
    memory.mark('people_history');
    const pb = p.body || {};
    out.people = { ran: !!pb.ran, calls: pb.calls ?? 0, credits: pb.credits ?? 0, added: pb.counts?.added ?? 0, ...(p.status !== 200 ? { error: pb.error || `HTTP ${p.status}` } : {}) };
  }
  out.memory = memory.done();
  return out;
}

// visitor-trend-v1 T4 (rulings R4): the days a workspace's visitor pull + email run - EVERY_DAY while its weekend switch is
// on, Mon-Fri otherwise. Read by the scheduler per scope on each tick; turning the switch changes nothing but this answer.
export async function weekendDaysFor(supabase, businessId) {
  const settings = await loadSettings(supabase, businessId);
  return settings?.weekend_on ? EVERY_DAY : WEEKDAYS;
}
// The measured cost of this LA month's pull runs (daily + backfill, status ok) - the Settings copy quotes it (R4).
export async function pullRunsThisMonth(supabase, businessId, now = Date.now()) {
  const month = laClock(now).date.slice(0, 7);
  const rows = must(await supabase.from('visit_pull_runs').select('la_date, kind, status, calls, credits').eq('business_id', businessId).eq('status', 'ok').in('kind', ['daily', 'backfill']).gte('la_date', `${month}-01`));
  const calls = rows.map(r => r.calls || 0);
  return { month, runs: rows.length, credits: rows.reduce((n, r) => n + (r.credits || 0), 0), calls_min: calls.length ? Math.min(...calls) : 0, calls_max: calls.length ? Math.max(...calls) : 0 };
}

const lastGoodPull = async (supabase, businessId) =>
  must(await supabase.from('visit_pull_runs').select('updated_at').eq('business_id', businessId).eq('status', 'ok').order('updated_at', { ascending: false }).limit(1))[0]?.updated_at || null;

// The 07:00 email: pull (a no-op when 06:30's ran), scores, build, send. A failed or stuck pull never blocks it.
// pull = null (Send a test) reads what is already stored.
export async function visitorEmailJob(supabase, businessId, { now = Date.now(), pull, people = null, recompute, deps, test = false } = {}) {
  const settings = await loadSettings(supabase, businessId);
  if (!settings) return { status: 'skipped', reason: 'no team email settings' };
  if (!settings.visitor_on && !test) return { status: 'skipped', reason: 'visitor email is off' };
  const p = pull ? await cronPull(supabase, businessId, { pull, people, now }) : { ok: true, ran: false, calls: 0, credits: 0 };
  let pullNote = null;
  if (!p.ok) {
    const last = await lastGoodPull(supabase, businessId);
    pullNote = `Visitor pull failed at ${timeLabel(new Date(now).toISOString())} — numbers are from ${last ? timeLabel(last) : 'no earlier pull'}`;
  } else if (recompute) await recompute(supabase, businessId);
  // FIX visitor-email-period-v1 P1 / P2: list A = the previous LA calendar day(s) (Monday: Fri + Sat + Sun); list B = the
  // ranked book right now; CUMULATIVE = every company identified since the first pull.
  const date = laClock(now).date, window = dayWindowFor(date, { weekendOn: !!settings.weekend_on });
  const members = await loadMembers(supabase, businessId);
  // visitor-trend-v1 T3: the 7-window strip reads the trend route's series (the same bars the Web visitors page draws).
  // email-funnel-v1 F4: the three tables read the funnel route for the send window + 7 d / 30 d / this and last week -
  // only when the owner's switch is on (FIX email-simplify-v1 E2: off by default, and then the funnel is not read).
  const metrics = await loadVisitorMetrics(supabase, businessId);
  // scorecard-2027-v1 S3b: the one row under the header reads the gauges body (null when it cannot be read).
  // qualification-score-v2 Stage 3: the tier news reads the tier history; its own failure never takes the email down.
  const [companies, overall, cumulative, trend, funnel, scorecard, tierNews] = await Promise.all([loadVisitorData(supabase, businessId, { window, members, metrics }), loadRankedBook(supabase, businessId, { now, members }), loadCumulative(supabase, businessId), visitorsTrend(supabase, businessId, { now }).then(r => r.body), settings.funnel_tables ? loadFunnel(supabase, businessId, { windows: FUNNEL_WINDOWS, custom: { from: window.days[0], to: window.days[window.days.length - 1] }, now }).then(r => r.body) : null, gaugesForEmail(supabase, businessId, { now }), loadTierNews(supabase, businessId, { window, metrics }).catch(e => { console.error('[team-emails] tier news', e.message); return null; })]);
  const mail = buildVisitorEmail(companies, { date, window, pullNote, overall, cumulative, trend, funnel, funnelTablesOn: !!settings.funnel_tables, businessId, scorecard, tierNews, metrics: { footnote: metrics.footnote(), settings: metrics.settings } });
  const sent = await sendTeamEmail(supabase, businessId, { kind: 'visitor', subject: mail.subject, html: mail.html, text: mail.text, slot: date, test }, deps);
  return { ...sent, rows: mail.rows, new_rows: mail.new_rows, visited: mail.visited, not_counted: mail.not_counted, more: mail.more, overall: mail.overall, strip: mail.strip, funnel: mail.funnel, scorecard: mail.scorecard, subject: mail.subject, pull: p };
}

// weekly-funnel-v1 W7 - the Friday 07:00 weekly funnel email: the registry route's body (loadWeekly - stored rows only,
// 0 Apollo, 0 Claude), built and sent through the one send path to the visitor email's list. OFF until the owner turns
// its switch on (a test goes to the sender whatever the switch says); the weekend switch plays no part.
export async function weeklyEmailJob(supabase, businessId, { now = Date.now(), deps, test = false } = {}) {
  const settings = await loadSettings(supabase, businessId);
  if (!settings) return { status: 'skipped', reason: 'no team email settings' };
  if (settings.weekly_pending) return { status: 'skipped', reason: WEEKLY_PENDING_ERROR };
  if (!settings.weekly_on && !test) return { status: 'skipped', reason: 'weekly funnel email is off' };
  const weekly = (await loadWeekly(supabase, businessId, { now, member: 'all' })).body;
  const mail = buildWeeklyEmail(weekly, { campaigns: await campaignsThisWeek(supabase, businessId, { now }), scorecard: await gaugesForEmail(supabase, businessId, { now }) });
  const sent = await sendTeamEmail(supabase, businessId, { kind: 'weekly', subject: mail.subject, html: mail.html, text: mail.text, slot: laClock(now).date, test }, deps);
  return { ...sent, rows: mail.rows, member_rows: mail.member_rows, campaign_rows: mail.campaign_rows, strips: mail.strips, goals: mail.goals, entered: mail.entered, scorecard: mail.scorecard, subject: mail.subject };
}
// The days the weekly email runs for a workspace: Friday while its switch is on, never otherwise (so an OFF switch
// claims no slot and is never "missed").
export async function weeklyDaysFor(supabase, businessId) {
  const settings = await loadSettings(supabase, businessId);
  return settings?.weekly_on && !settings.weekly_pending ? FRIDAY : [];
}

// audience-funnel-v1 T6 - the account funnel's monthly snapshot: due on the clock every day, run only on the first of
// the LA month (REVISABLE: 06:45, after the 06:00 sync and the 06:30 pull, so the month opens on fresh rows).
export const FUNNEL_SNAPSHOT_JOB = 'funnel-snapshot';
export const firstOfMonthDays = async (supabase, businessId, now = Date.now()) => (laClock(now).date.endsWith('-01') ? EVERY_DAY : []);

// audience-funnel-v1 T5 - the monthly account funnel email: the funnel route's body for every approached company, built
// and sent through the one send path to the visitor email's list. OFF until the owner turns its switch on; a test goes
// to the sender whatever the switch says, in the version asked for. The scheduled send is the internal version.
export async function funnelEmailJob(supabase, businessId, { now = Date.now(), deps, test = false, version = 'internal' } = {}) {
  const settings = await loadSettings(supabase, businessId);
  if (!settings) return { status: 'skipped', reason: 'no team email settings' };
  if (settings.funnel_pending) return { status: 'skipped', reason: FUNNEL_PENDING_ERROR };
  if (!settings.funnel_on && !test) return { status: 'skipped', reason: 'account funnel email is off' };
  const r = await loadAccountFunnel(supabase, businessId, { cohort: 'all', now });
  if (r.status !== 200) return { status: 'skipped', reason: r.body.error };
  const mail = buildFunnelEmail(r.body, { version });
  // The body is counts and company names; a table row of counts reads as a phone shape, so the check is the '@' alone.
  if (/@/.test(mail.text) || /@/.test(mail.subject)) return { status: 'skipped', reason: 'refused: the email holds an address' };
  const sent = await sendTeamEmail(supabase, businessId, { kind: 'funnel', subject: mail.subject, html: mail.html, text: mail.text, slot: laClock(now).date, test }, deps);
  return { ...sent, version, approached: r.body.rollup.approached, top: mail.top, tiers: mail.tiers, subject: mail.subject };
}
export async function funnelEmailDaysFor(supabase, businessId, now = Date.now()) {
  const settings = await loadSettings(supabase, businessId);
  return settings?.funnel_on && !settings.funnel_pending && laClock(now).date.endsWith('-01') ? EVERY_DAY : [];
}

// company-plan-v1 C5 - the monthly plan email: the plan year as the monthly snapshot keeps it (planForEmail is the
// snapshot's own read), built and sent through the one send path to the visitor email's list. OFF until the owner turns
// its switch on; a test goes to the sender whatever the switch says, in the version asked for. The scheduled send is
// the internal version; the investor version only ever leaves as a test to the sender, to be forwarded by hand.
export async function planEmailJob(supabase, businessId, { now = Date.now(), deps, test = false, version = 'internal' } = {}) {
  const settings = await loadSettings(supabase, businessId);
  if (!settings) return { status: 'skipped', reason: 'no team email settings' };
  if (settings.plan_pending) return { status: 'skipped', reason: PLAN_PENDING_ERROR };
  if (!settings.plan_on && !test) return { status: 'skipped', reason: 'plan email is off' };
  const plan = await planForEmail(supabase, businessId, { now });
  if (!plan) return { status: 'skipped', reason: 'the plan has no line yet' };
  const mail = buildPlanEmail(plan, { version, scorecard: await gaugesForEmail(supabase, businessId, { now }) });
  if (/@/.test(mail.text) || /@/.test(mail.subject)) return { status: 'skipped', reason: 'refused: the email holds an address' };
  const sent = await sendTeamEmail(supabase, businessId, { kind: 'plan', subject: mail.subject, html: mail.html, text: mail.text, slot: laClock(now).date, test }, deps);
  return { ...sent, version, year: plan.year, goals: mail.goals, scorecard: mail.scorecard, subject: mail.subject };
}
export async function planEmailDaysFor(supabase, businessId, now = Date.now()) {
  const settings = await loadSettings(supabase, businessId);
  return settings?.plan_on && !settings.plan_pending && laClock(now).date.endsWith('-01') ? EVERY_DAY : [];
}

// scorecard-2027-v1 S5 - the Monday report: the week that closed the day before, as the 06:30 writer left it, built from
// the report route's own body and sent through the one send path to the visitor email's list. OFF until the owner turns
// its switch on; a test goes to the sender whatever the switch says, for the week asked for (default: the closed week).
export async function mondayEmailJob(supabase, businessId, { now = Date.now(), deps, test = false, week = null } = {}) {
  const settings = await loadSettings(supabase, businessId);
  if (!settings) return { status: 'skipped', reason: 'no team email settings' };
  if (settings.monday_pending) return { status: 'skipped', reason: MONDAY_PENDING_ERROR };
  if (!settings.monday_on && !test) return { status: 'skipped', reason: 'Monday report is off' };
  const r = await loadMondayReport(supabase, businessId, { week, now });
  if (r.status !== 200) return { status: 'skipped', reason: r.body.error };
  // The card is this week's: a report asked for another week goes out without it. Its failure never stops the report.
  const card = week ? null : await (deps?.mondayCard || loadMondayCard)(supabase, businessId, { now }).then(c => (c.status === 200 ? c.body : null), () => null);
  const mail = buildMondayEmail(r.body, card);
  if (/@/.test(mail.text) || /@/.test(mail.subject)) return { status: 'skipped', reason: 'refused: the email holds an address' };
  const sent = await sendTeamEmail(supabase, businessId, { kind: 'monday', subject: mail.subject, html: mail.html, text: mail.text, slot: laClock(now).date, test }, deps);
  return { ...sent, week_start: r.body.week_start, gauges: mail.gauges, engines: mail.engines, red: mail.red, subject: mail.subject };
}
export async function mondayEmailDaysFor(supabase, businessId) {
  const settings = await loadSettings(supabase, businessId);
  return settings?.monday_on && !settings.monday_pending ? MONDAY : [];
}

export async function clientAlertsJob(supabase, businessId, { now = Date.now(), deps } = {}) {
  const settings = await loadSettings(supabase, businessId);
  if (!settings?.client_on) return [];
  const sender = senderOf(settings, await loadMembers(supabase, businessId));
  const grantAt = sender ? (await (deps?.getGrant || getGrant)(sender.userId))?.connected_at ?? null : null;
  const out = [];
  for (const due of await dueAlerts(supabase, businessId, settings, now, grantAt)) {
    const r = await sendClientAlert(supabase, businessId, due, deps, { grantAt });
    if (r) out.push({ id: due.row.id, status: r.status, recipients: r.recipients });
  }
  return out;
}

// The workspaces that get team emails: allowlisted and holding a settings row.
export async function teamScopes(supabase, allowlisted) {
  const ids = allowlisted();
  if (!ids.length) return [];
  return must(await supabase.from('sales_team_email_settings').select('business_id').in('business_id', ids)).map(r => r.business_id);
}

// d = { pull, people, recompute, runApolloSync, deps } - injected so tests run every job with 0 Apollo / 0 Graph calls.
export function hlJobs(d) {
  return [
    { name: 'apollo-sync', at: '06:00', days: EVERY_DAY, scope: 'all', run: () => d.runApolloSync() },
    // visitor-trend-v1 T4: due every day on the clock; each workspace's weekend_on says whether Sat / Sun run (days_for).
    { name: 'visitor-pull', at: '06:30', days: EVERY_DAY, days_for: weekendDaysFor, scope: 'team', run: ({ supabase, scope, now }) => cronPull(supabase, scope, { pull: d.pull, people: d.people, now }) },
    // FIX visitor-email-top10-v1 V3a: the email's catch-up runs until 12:00 LA (EMAIL_CATCHUP_MIN); past that the tick
    // writes a 'missed' slot instead, so a late email never lands at 6 PM.
    { name: 'team-visitor-email', at: '07:00', days: EVERY_DAY, days_for: weekendDaysFor, scope: 'team', catchup_min: EMAIL_CATCHUP_MIN, run: async ({ supabase, scope, now }) => {
      const r = await visitorEmailJob(supabase, scope, { now, pull: d.pull, people: d.people, recompute: d.recompute, deps: d.deps });
      return { status: r.status, recipients: r.recipients ?? 0, rows: r.rows ?? 0, overall: r.overall ?? 0, pull_calls: r.pull?.calls ?? 0, pull_credits: r.pull?.credits ?? 0, people_credits: r.pull?.people?.credits ?? 0 };
    } },
    { name: WEEKLY_EMAIL_JOB, at: '07:00', days: FRIDAY, days_for: weeklyDaysFor, scope: 'team', catchup_min: EMAIL_CATCHUP_MIN, run: async ({ supabase, scope, now }) => {
      const r = await weeklyEmailJob(supabase, scope, { now, deps: d.deps });
      return { status: r.status, recipients: r.recipients ?? 0, rows: r.rows ?? 0, goals: r.goals ?? 0 };
    } },
    { name: FUNNEL_SNAPSHOT_JOB, at: '06:45', days: EVERY_DAY, days_for: firstOfMonthDays, days_label: '1st of the month', scope: 'team', run: ({ supabase, scope, now }) => (d.snapshot || writeFunnelSnapshot)(supabase, scope, { now }) },
    { name: FUNNEL_EMAIL_JOB, at: '07:15', days: EVERY_DAY, days_for: funnelEmailDaysFor, days_label: '1st of the month (by its switch)', scope: 'team', catchup_min: EMAIL_CATCHUP_MIN, run: async ({ supabase, scope, now }) => {
      const r = await funnelEmailJob(supabase, scope, { now, deps: d.deps });
      return { status: r.status, recipients: r.recipients ?? 0, approached: r.approached ?? 0 };
    } },
    { name: PLAN_EMAIL_JOB, at: '07:20', days: EVERY_DAY, days_for: planEmailDaysFor, days_label: '1st of the month (by its switch)', scope: 'team', catchup_min: EMAIL_CATCHUP_MIN, run: async ({ supabase, scope, now }) => {
      const r = await planEmailJob(supabase, scope, { now, deps: d.deps });
      return { status: r.status, recipients: r.recipients ?? 0, goals: r.goals ?? 0 };
    } },
    // scorecard-2027-v1 S4 (rulings Dec 10, 8): Monday 06:30, after the 06:00 sync and before the 07:00 email - the week
    // that closed the day before. A missed run is the "Write now" button; nothing else depends on this slot.
    { name: WEEKLY_ACTUALS_JOB, at: '06:30', days: MONDAY, days_label: 'Mon', scope: 'team', run: async ({ supabase, scope, now }) => {
      const memory = memoryLog();
      const inputs = await (d.weekInputs || weeklyReads.inputs)(supabase, scope);
      memory.mark('inputs');
      const r = await (d.writeActuals || writeWeekActuals)(supabase, { businessId: scope, origin: 'system', inputs, now });
      if (r.status !== 200) throw new Error(r.body.error);
      memory.mark('actuals');
      // category-scorecard-v1 D9: the second pass, the same closed week by category, off the same read set. A failure
      // here is said on the run's line and never undoes the first pass.
      const c = await (d.writeCategoryActuals || writeCategoryActuals)(supabase, { businessId: scope, origin: 'system', inputs, now }).then(x => (x.status === 200 ? { category_rows: x.body.written } : { category_error: x.body.error }), e => ({ category_error: String(e.message || e).slice(0, 200) }));
      memory.mark('category');
      // goals-loop-v1 D8: then the targets, regenerated when a setting changed since the last run. Its failure is said
      // on the run's line too; "Regenerate targets" on Settings › Plan is the same act by hand.
      const g = await (d.regenerate || regenerateIfDue)(supabase, { businessId: scope, now }).catch(e => ({ regenerate_error: String(e.message || e).slice(0, 200) }));
      memory.mark('regenerate');
      return { week_start: r.body.week_start, written: r.body.written.length, kept_typed: r.body.kept_typed.length, ...c, ...g, memory: memory.done() };
    } },
    // scorecard-2027-v1 S5: Monday 07:10, after the 06:30 writer and the 07:00 visitor email.
    { name: MONDAY_EMAIL_JOB, at: '07:10', days: MONDAY, days_for: mondayEmailDaysFor, days_label: 'Mon (by its switch)', scope: 'team', catchup_min: EMAIL_CATCHUP_MIN, run: async ({ supabase, scope, now }) => {
      const memory = memoryLog();
      const r = await mondayEmailJob(supabase, scope, { now, deps: d.deps });
      return { status: r.status, recipients: r.recipients ?? 0, week_start: r.week_start ?? null, red: r.red ?? 0, memory: memory.done() };
    } },
    { name: 'client-alerts', scope: 'team', run: ({ supabase, scope, now }) => clientAlertsJob(supabase, scope, { now, deps: d.deps }) },
  ];
}

const DAYS_LABEL = (days, perScope) => (days.join() === '5' ? 'Fri (by its switch)' : perScope ? 'Mon-Fri (+ Sat-Sun by the weekend switch)' : days.length === 7 ? 'daily' : days.join() === '1,2,3,4,5' ? 'Mon-Fri' : days.join(','));
// The one startup line Render's log shows: "HomeLover scheduler on: apollo-sync 06:00 daily, ... (America/Los_Angeles)".
export const schedulerLine = jobs => `${jobs.map(j => (j.at ? `${j.name} ${j.at} ${j.days_label || DAYS_LABEL(j.days, !!j.days_for)}` : `${j.name} each minute`)).join(', ')} (America/Los_Angeles)`;
