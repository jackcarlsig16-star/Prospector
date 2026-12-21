import { selectAllPages } from '../lib/selectAllPages.js';
import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { touchIndex } from './touches.js';
import { isSigned } from './accountFunnel.js';
import { laDateString } from './laDate.js';
import { loadMembers } from './teamEmails/send.js';
import { laClock } from './teamEmails/scheduler.js';
import { weeklyReads, weekBody, firstMeetings, buildGauges, toDateReads, pendingError, targetRows, actualRows } from './weeklyTargets.js';
import { loadTopVisiting } from './topVisiting.js';
import { mondayCategories } from './categoryScorecard.js';
import { SCORECARD_SETTING_KEYS, scorecardSettings, mondayOf, closedWeekStart, addDays, inWeek } from '../../src/utils/weeklyTargets.js';
import { hasTargetSet, bottleneckOf, redRuns, engineRows, engineKeyOf, writerGapLine } from '../../src/utils/mondayReport.js';
import { yearToDate } from '../../src/utils/yearToDate.js';
import { tierMoves, loadRuns } from './visitorTracks.js';
import { trackSummary } from '../../src/utils/visitorTracks.js';

// scorecard-2027-v1 Stage 3 (S5) - the Monday report: one body for the email and the Home › Overview panel.
//   GET goals/weekly-targets/monday?week=YYYY-MM-DD (Viewer)   default: the week that closed last Sunday
// this_week = the running week to date (the gauges route's body for it), so Home › Overview's strip and panel are one read.
// The six gauges and the nine measures are the gauges route's own (weekBody: a closed week as written). Meetings by
// engine are read now: a company whose first dated meeting falls in the week counts once, under that meeting's typed
// source, else the company's engine; sent / replied are the companies of each engine. Red runs are over closed weeks
// only. For Home › Overview (the route only): top_visiting = the running week's visiting companies (topVisiting.js)
// and to_date = the "2027 to date" row (yearToDate.js) - which is why every target and actual row is read, not the
// report's few weeks.
// qualification-score-v2 Stage 3: tracks = the companies and lives on each track as stored now, and the track moves
// from the report week's Monday to the day it is read (the tier history; nothing until it reaches back to that Monday).
// 0 Apollo, 0 Claude, no write.
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const reply = (status, body) => ({ status, body });
const la = iso => (iso ? laDateString(new Date(iso)) : null);
const day = v => String(v || '').slice(0, 10);

// typed = Map 'table:id' -> a typed meeting source.
export function meetingsByEngine(inputs, weekStart, typed = new Map()) {
  const here = d => inWeek(d, weekStart), tallies = {};
  const slot = key => (tallies[key] ||= { meetings: 0, sent: 0, replied: 0, companies: [] });
  for (const f of firstMeetings(inputs, weekStart).firsts) {
    const s = slot(engineKeyOf(typed.get(`${f.ref.table}:${f.ref.id}`) || f.company.engine || null));
    s.meetings += 1; s.companies.push(f.company.name);
  }
  const touches = touchIndex(inputs.rows);
  for (const c of inputs.companies || []) {
    const sent = (c.aliases || [c.key]).reduce((n, a) => n + (touches.get(a)?.ours || []).filter(t => t.kind === 'email' && t.what === 'Apollo' && here(la(t.at))).length, 0);
    const replied = c.replied && here(c.evidence?.replied?.day) ? 1 : 0;
    if (!sent && !replied) continue;
    const s = slot(engineKeyOf(c.engine || null));
    s.sent += sent; s.replied += replied;
  }
  return tallies;
}

export async function loadTracks(supabase, businessId, { qualItems = [], weekStart, today }) {
  const m = tierMoves(await loadRuns(supabase, businessId, { fromDay: weekStart, lookback: 1 }), { fromDay: weekStart, toDay: today });
  const name = new Map(qualItems.map(i => [i.key, i.name]));
  return {
    ...trackSummary(qualItems), as_of: day(qualItems.map(i => i.computed_at).filter(Boolean).sort().pop()) || null,
    has_history: m.has_history, history_starts: m.starts, moves_from: weekStart, moves_to: today,
    moves: m.moves.map(x => ({ company: name.get(x.company_key) || x.company_key, from: x.from, to: x.to })).sort((a, b) => a.company.localeCompare(b.company)),
  };
}

export async function loadMondayReport(supabase, businessId, { week = null, now = Date.now(), home = false } = {}) {
  const today = laDateString(new Date(now)), current = mondayOf(today), closed = closedWeekStart(today), weekStart = week || closed;
  if (typeof weekStart !== 'string' || mondayOf(weekStart) !== weekStart) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  if (weekStart > current) return reply(400, { error: `The week of ${weekStart} has not started` });
  const inputs = await weeklyReads.inputs(supabase, businessId);
  const n = inputs.settings.red_weeks, newest = weekStart < closed ? weekStart : closed;
  const redWeeks = Array.from({ length: n }, (_, i) => addDays(newest, -7 * i));
  const [targets, actuals, sources, members, events] = await Promise.all([
    targetRows(supabase, businessId),
    actualRows(supabase, businessId),
    selectAllPages(() => supabase.from('sales_meeting_sources').select('id, meeting_table, meeting_id, source').eq('business_id', businessId).order('id')),
    loadMembers(supabase, businessId),
    supabase.from('sales_weekly_events').select('id, week_start, undone_at, at').eq('business_id', businessId).eq('kind', 'decision').order('at', { ascending: false }).limit(1).then(must),
  ]);
  const body = w => weekBody({ inputs, targets, actuals, week: w, today, now });
  const report = body(weekStart), thisWeek = body(current), row = targets.find(t => day(t.week_start) === weekStart) || null;
  const typed = new Map(sources.filter(s => s.source).map(s => [`${s.meeting_table}:${s.meeting_id}`, s.source]));
  const engines = engineRows(meetingsByEngine(inputs, weekStart, typed), inputs.settings);
  const set = hasTargetSet(report.gauges), last = events[0] || null;
  // Home's list rides this read (the email does not ask for it); its own failure never takes the report down.
  const tracks = await loadTracks(supabase, businessId, { qualItems: inputs.qualItems, weekStart, today }).catch(e => ({ error: e.message }));
  // category-scorecard-v1 D10: the same week by category, off the same read set; its own failure is said in its place.
  const categories = await mondayCategories(supabase, businessId, { inputs, week: weekStart, today }).catch(e => ({ error: e.message }));
  const top = home ? await loadTopVisiting(supabase, businessId, { inputs, weekStart: current }).catch(e => ({ error: e.message })) : null;
  return reply(200, {
    ...report, today, has_target: set, settings: inputs.settings, this_week: thisWeek,
    engines, meetings: engines.reduce((t, e) => t + e.meetings, 0),
    bottleneck: set ? bottleneckOf(report.gauges) : null,
    decision: {
      text: row?.decision_text || null, by: row?.decision_by ? members.find(m => m.userId === row.decision_by)?.firstName || 'a former member' : null, at: row?.decision_at || null, has_row: !!row,
      undo_event: last && !last.undone_at && day(last.week_start) === weekStart ? last.id : null,
    },
    red: redRuns(redWeeks.map(body), n), red_weeks: n, red_through: newest, tracks, categories,
    ...(home ? { top_visiting: top, to_date: yearToDate({ targets, actuals, thisWeek, current, settings: inputs.settings }) } : {}),
  });
}

// The Needs-attention read: the gauges red in each of the last n closed weeks, from stored rows only (a closed week
// reads as written) plus the two to-date counts - five small reads, never the funnel's read set. No target set in
// those weeks = nothing to say, and nothing more is read.
export async function redGaugeItems(supabase, businessId, { now = Date.now() } = {}) {
  const settings = scorecardSettings(must(await supabase.from('sales_settings').select(SCORECARD_SETTING_KEYS.join(', ')).eq('business_id', businessId).maybeSingle()));
  const today = laDateString(new Date(now)), newest = closedWeekStart(today), n = settings.red_weeks;
  const weeks = Array.from({ length: n }, (_, i) => addDays(newest, -7 * i));
  const targets = must(await supabase.from('sales_weekly_targets').select('*').eq('business_id', businessId).in('week_start', weeks));
  if (targets.length < n) return [];
  const [actuals, clients, partners] = await Promise.all([
    supabase.from('sales_weekly_actuals').select('*').eq('business_id', businessId).in('week_start', weeks).then(must),
    selectAllPages(() => supabase.from('sales_opportunities').select('id, client_status, signed_date, employees, archived_at').eq('business_id', businessId).not('client_status', 'is', null).order('id')),
    selectAllPages(() => supabase.from('sales_goals').select('id, pipeline_status, strategic, strategic_lives').eq('business_id', businessId).eq('goal_type', 'partnership').eq('strategic', true).order('id')),
  ]);
  const lite = { rows: { opportunities: clients.filter(o => isSigned(o.client_status)) }, strategicPartners: partners };
  return redRuns(weeks.map(w => ({
    week_start: w,
    gauges: buildGauges({ weekStart: w, target: targets.find(t => day(t.week_start) === w) || null, measures: {}, toDate: toDateReads(lite, w), stored: actuals.filter(a => day(a.week_start) === w), settings, closed: true }),
  })), n);
}

// The writer's gap (rulings Dec 11 4:00 PM, 7): the newest closed week holds no row the Monday writer wrote - one
// small read. On the Monday itself nothing is said until the 06:30 slot has had its half hour.
const WRITER_DUE_MIN = 7 * 60;
export async function writerGapItem(supabase, businessId, { now = Date.now() } = {}) {
  const clock = laClock(now), week = closedWeekStart(clock.date);
  if (clock.date === mondayOf(clock.date) && clock.minutes < WRITER_DUE_MIN) return null;
  const written = must(await supabase.from('sales_weekly_actuals').select('measure').eq('business_id', businessId).eq('week_start', week).eq('source', 'read').limit(1));
  return written.length ? null : { week_start: week, line: writerGapLine(week) };
}

export async function mondayRoute(req, res) {
  const businessId = req.params.businessId;
  try {
    const r = await loadMondayReport(getSupabase(), businessId, { week: req.query.week ? String(req.query.week) : null, home: true });
    res.status(r.status).json(r.status === 200 ? { ...r.body, can_decide: hasRole(req, businessId, 'owner') } : r.body);
  } catch (e) { res.status(e.status || 500).json({ error: pendingError(e) }); }
}
