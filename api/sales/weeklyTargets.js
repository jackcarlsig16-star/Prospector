import { selectAllPages } from '../lib/selectAllPages.js';
import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { loadAccountFunnelRows } from './accountFunnelRoutes.js';
import { accountFunnel, isSigned } from './accountFunnel.js';
import { touchIndex } from './touches.js';
import { liveStageEvents } from './stageEvents.js';
import { compareStages } from './pipelineStages.js';
import { loadQualItems } from './qualificationRun.js';
import { laDateString } from './laDate.js';
import { replyAt } from './replyTime.js';
import { AUTO_REPLY_CLASSES } from './weekStripRoutes.js';
import { HEAT } from './heatScore.js';
import { loadMembers } from './teamEmails/send.js';
import { SETTINGS_KEY, mergeSettings, notCountedReason, pullPageViews } from '../../src/utils/visitorMetrics.js';
import {
  TARGET_KEYS, MEASURES, MEASURE_WORD, MEASURE_DEFINITION, NOT_TYPED, NO_LIST, NO_TARGET, SCORECARD_SETTING_KEYS,
  readTargetsCsv, diffTargets, diffCounts, diffLine, exportTargetsCsv, scorecardSettings, gaugeColour, gaugePct, emailCapacity,
  mondayOf, weekEnd, closedWeekStart, isClosedWeek, inWeek,
} from '../../src/utils/weeklyTargets.js';

// scorecard-2027-v1 Stage 1 - the ONE module behind the 2027 targets: the week's eight measures and the six gauges
// (one definition each, rulings Dec 10 3:35 PM), the CSV import with its diff, the Monday writer, the export and the
// Undo of the latest import. Every surface imports the reads from here; nothing in a view computes a target.
//   sales_weekly_targets  one row per week, by import only (phase is typed elsewhere, never by the import)
//   sales_weekly_actuals  one row per week x measure: 'read' (the writer), 'typed' (a member; the writer never
//                         replaces it), 'imported' (the file's history, only where no row was there)
//   sales_weekly_events   one row per import, per writer run, per undo
// The writer writes a CLOSED week only, never a linkedin_tasks row (typed only) and no fortune500_reached row while
// no Fortune 500 list is imported. 0 Apollo, 0 Claude.
export const WEEKLY_PENDING_ERROR = 'Run supabase/migrations/20261214_scorecard_2027_v1_stage1.sql first (the weekly targets tables are not set up)';
export const WEEKLY_ACTUALS_JOB = 'weekly-actuals';
export const WRITER_NEVER = ['linkedin_tasks'];
// A partner has no "signed" stage of its own: Live is the stage a signed partner sits in.
export const PARTNER_SIGNED_STATUSES = ['live'];
const F500_KINDS = ['email', 'call', 'meeting'];
const CSV_MAX = 1e6;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const reply = (status, body) => ({ status, body });
const la = iso => (iso ? laDateString(new Date(iso)) : null);
const day = v => String(v || '').slice(0, 10);
const sum = (list, f) => list.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const missing = e => /sales_weekly_(targets|actuals|events)|fortune_500|strategic|scorecard_/.test(e.message || '') && /does not exist|schema cache|PGRST205|42703/.test(e.message || '');

export async function loadWeekInputs(supabase, businessId) {
  const all = (table, cols, build = q => q, order = 'id') => selectAllPages(() => build(supabase.from(table).select(cols).eq('business_id', businessId)).order(order));
  const [rows, stageLog, qualItems, settingsRow, daily, f500Employers, f500Targets, partners] = await Promise.all([
    loadAccountFunnelRows(supabase, businessId),
    all('sales_opportunity_events', 'id, opportunity_id, event_type, from_stage, to_stage, changed_at', q => q, 'changed_at'),
    loadQualItems(supabase, businessId),
    supabase.from('sales_settings').select(`visitor_filters, ${SCORECARD_SETTING_KEYS.join(', ')}`).eq('business_id', businessId).maybeSingle().then(must),
    all('sales_email_daily_counts', 'day, mailbox, sequence_id, step, hard_bounced, spam_blocked', q => q, 'day'),
    all('sales_opportunities', 'id', q => q.eq('fortune_500', true)),
    all('sales_targets', 'id, employer_id', q => q.eq('fortune_500', true)),
    all('sales_goals', 'id, name, pipeline_status, strategic, strategic_lives', q => q.eq('goal_type', 'partnership').eq('strategic', true)),
  ]);
  return {
    rows, companies: accountFunnel(rows), stageLog, qualItems, daily, strategicPartners: partners,
    visitorSettings: mergeSettings(settingsRow?.visitor_filters?.[SETTINGS_KEY]), settings: scorecardSettings(settingsRow),
    fortune500: { employers: new Set(f500Employers.map(o => o.id)), targets: new Set(f500Targets.map(t => t.id)) },
  };
}
export const weeklyReads = { inputs: loadWeekInputs };

// The companies on the Fortune 500 list reached (email delivered, call or meeting) on a day `test` accepts.
function fortune500Reached(inputs, test) {
  const { rows, fortune500 } = inputs;
  const employerOfTarget = new Map((rows.targets || []).map(t => [t.id, t.employer_id || null]));
  const flagged = key => {
    const cut = key.indexOf(':'), type = key.slice(0, cut), id = key.slice(cut + 1);
    if (type === 'employer') return fortune500.employers.has(id) ? `employer:${id}` : null;
    if (type !== 'target') return null;
    const employer = employerOfTarget.get(id);
    return employer && fortune500.employers.has(employer) ? `employer:${employer}` : fortune500.targets.has(id) ? key : null;
  };
  const reached = new Set();
  for (const [key, entry] of touchIndex(rows)) {
    const company = flagged(key);
    if (company && entry.ours.some(t => F500_KINDS.includes(t.kind) && test(la(t.at)))) reached.add(company);
  }
  for (const c of inputs.companies) {
    const company = (c.aliases || [c.key]).map(flagged).find(Boolean);
    if (company && (c.meeting_refs || []).some(ref => ref.day && test(ref.day))) reached.add(company);
  }
  return reached.size;
}

// One week's measures from the read set, pure: { key: { value, detail } }. fortune500_reached is absent while no list
// is imported; linkedin_tasks is never here (typed only).
export function weekMeasures(inputs, weekStart, { now = Date.now() } = {}) {
  const { rows, companies = [], stageLog = [], qualItems = [], daily = [], visitorSettings, fortune500 = { employers: new Set(), targets: new Set() } } = inputs;
  const here = d => inWeek(d, weekStart);
  const out = {};

  const stageDay = new Map();
  for (const e of liveStageEvents(stageLog)) {
    if (e.event_type !== 'stage_change' || !['same', 'forward'].includes(compareStages('meeting', e.to_stage))) continue;
    if (!stageDay.has(e.opportunity_id)) stageDay.set(e.opportunity_id, la(e.changed_at));
  }
  const firsts = [], calendarMatched = new Set(); let takenOut = 0;
  for (const c of companies) {
    const days = (c.meeting_refs || []).map(ref => { const d = ref.day || (ref.kind === 'stage' ? stageDay.get(ref.id) || null : null); if (ref.kind === 'calendar' && here(d)) calendarMatched.add(ref.id); return d; }).filter(Boolean).sort();
    if (!days.length || !here(days[0])) continue;
    if (c.meeting === false) takenOut += 1; else firsts.push(c.name);
  }
  const held = new Set((rows.calEvents || []).filter(e => !e.is_cancelled && (e.external_domains || []).length && here(la(e.start_at)) && Date.parse(e.start_at) <= now).map(e => e.ical_uid || e.graph_id || e.id));
  out.first_meetings = { value: firsts.length, detail: { companies: firsts.sort(), taken_out_by_a_check: takenOut, calendar_held: held.size, calendar_unmatched: Math.max(0, held.size - calendarMatched.size) } };

  const signed = (rows.opportunities || []).filter(o => isSigned(o.client_status) && here(day(o.signed_date)));
  out.lives_signed = { value: sum(signed, o => o.employees), detail: { clients: signed.length, headcount_unknown: signed.filter(o => !Number(o.employees)).length } };

  const delivered = (rows.delivered || []).filter(d => here(day(d.delivered_day || la(d.delivered_at))));
  const counts = daily.filter(r => here(day(r.day)));
  out.emails_delivered = { value: delivered.length, detail: { hard_bounced: sum(counts, r => r.hard_bounced), spam_blocked: sum(counts, r => r.spam_blocked) } };
  out.accounts_touched = { value: new Set(delivered.map(d => d.account_id).filter(Boolean)).size, detail: { contacts: new Set(delivered.map(d => d.contact_id).filter(Boolean)).size, emails_with_no_account: delivered.filter(d => !d.account_id).length } };

  const replies = (rows.messages || []).filter(m => m.replied && here(la(replyAt(m))));
  const counted = replies.filter(m => !AUTO_REPLY_CLASSES.includes(m.reply_class) && !HEAT.excludedReplyClasses.includes(m.reply_class));
  out.replies = { value: counted.length, detail: { any_class: replies.length } };

  const qual = new Map(qualItems.map(i => [i.key, i]));
  const byKey = new Map();
  for (const r of rows.visits || []) { if (!byKey.has(r.company_key)) byKey.set(r.company_key, []); byKey.get(r.company_key).push(r); }
  const visiting = [];
  for (const [key, list] of byKey) {
    if (notCountedReason(qual.get(key)?.reason || null, { company_key: key, domain: list.find(r => r.domain)?.domain || null }, visitorSettings)) continue;
    if (!pullPageViews(list).some(p => here(p.row.pulled_on) && p.span !== 'week' && p.views > 0)) continue;
    visiting.push({ tier: qual.get(key)?.tier || null, employees: Number(qual.get(key)?.employees) || 0 });
  }
  const ab = visiting.filter(v => v.tier === 'A' || v.tier === 'B'), abc = visiting.filter(v => ['A', 'B', 'C'].includes(v.tier));
  out.high_intent_lives = { value: sum(ab, v => v.employees), detail: {
    companies: ab.length, headcount_unknown: ab.filter(v => !v.employees).length, visiting_companies: visiting.length,
    qualified_lives_visiting: sum(abc, v => v.employees), qualified_companies: abc.length, qualified_headcount_unknown: abc.filter(v => !v.employees).length,
    tiers_as_of: day(qualItems.map(i => i.computed_at).filter(Boolean).sort().pop()) || null,
  } };

  if (fortune500.employers.size + fortune500.targets.size > 0) {
    out.fortune500_reached = { value: fortune500Reached(inputs, here), detail: { to_date: fortune500Reached(inputs, d => !!d && d <= weekEnd(weekStart)), on_list: fortune500.employers.size + fortune500.targets.size } };
  }
  return out;
}

// G5 / G6, to date at the end of the week: strategic partners signed, and covered lives under contract.
export function toDateReads(inputs, weekStart) {
  const end = weekEnd(weekStart);
  const signedPartners = (inputs.strategicPartners || []).filter(p => p.strategic && PARTNER_SIGNED_STATUSES.includes(p.pipeline_status));
  const clients = (inputs.rows.opportunities || []).filter(o => isSigned(o.client_status) && !o.archived_at && (!o.signed_date || day(o.signed_date) <= end));
  const direct = sum(clients, o => o.employees), strategic = sum(signedPartners, p => p.strategic_lives);
  return {
    strategic_partners: { value: signedPartners.length, detail: { flagged: (inputs.strategicPartners || []).length, lives_not_typed: signedPartners.filter(p => p.strategic_lives == null).length } },
    covered_lives: { value: direct + strategic, detail: { direct, strategic, clients: clients.length, headcount_unknown: clients.filter(o => !Number(o.employees)).length } },
  };
}

// The six gauges for a week: actual against THAT week's target row. stored = the week's sales_weekly_actuals rows - a
// typed row wins over a live read; LinkedIn is not a gauge.
export function buildGauges({ weekStart, target = null, measures, toDate, stored = [], settings }) {
  const typed = new Map(stored.filter(r => r.source === 'typed').map(r => [r.measure, r]));
  const actual = m => (typed.has(m) ? Number(typed.get(m).value) : measures[m]?.value ?? null);
  const g = (key, label, value, targetKey, extra = {}) => {
    const t = target ? target[targetKey] ?? null : null;
    return { key, label, actual: value, target: t == null ? null : Number(t), pct: gaugePct(value, t), colour: target ? gaugeColour(value, t, settings) : 'none', text: target ? null : NO_TARGET, ...extra };
  };
  const cap = emailCapacity(weekStart, settings), f500 = measures.fortune500_reached, hi = measures.high_intent_lives?.detail || {};
  return [
    g('G1', 'First meetings a week', actual('first_meetings'), 'first_meetings', { measure: 'first_meetings', source: MEASURE_DEFINITION.first_meetings, detail: { ...measures.first_meetings?.detail, apollo_deals: 'Apollo deals not read' } }),
    g('G2', 'High-intent lives a week', actual('high_intent_lives'), 'high_intent_lives', { measure: 'high_intent_lives', source: MEASURE_DEFINITION.high_intent_lives, detail: hi, under: { label: 'Qualified lives visiting', value: hi.qualified_lives_visiting ?? null, companies: hi.qualified_companies ?? null } }),
    g('G3', 'Emails delivered this week', actual('emails_delivered'), 'emails_delivered', { measure: 'emails_delivered', source: MEASURE_DEFINITION.emails_delivered, detail: measures.emails_delivered?.detail, cap, above_cap: !!target && Number(target.emails_delivered) > cap }),
    g('G4', 'Fortune 500 reached this week', f500 ? f500.value : null, 'fortune500_reached', { measure: 'fortune500_reached', source: MEASURE_DEFINITION.fortune500_reached, detail: f500?.detail || null, to_date: f500?.detail.to_date ?? null, to_date_target: target?.fortune500_to_date ?? null, ...(f500 ? {} : { text: NO_LIST, colour: 'none' }) }),
    g('G5', 'Strategic partners signed', toDate.strategic_partners.value, 'strategic_partners_to_date', { source: 'Partners flagged strategic and at Live, to date.', detail: toDate.strategic_partners.detail }),
    g('G6', 'Covered lives under contract', toDate.covered_lives.value, 'lives_to_date', { source: 'Employees of signed clients plus the typed lives of signed strategic partners, to date.', detail: toDate.covered_lives.detail }),
  ];
}

const targetRows = (supabase, businessId) => selectAllPages(() => supabase.from('sales_weekly_targets').select('*').eq('business_id', businessId).order('week_start'));
const actualRows = (supabase, businessId) => selectAllPages(() => supabase.from('sales_weekly_actuals').select('*').eq('business_id', businessId).order('week_start').order('measure'));
const weekActuals = async (supabase, businessId, weekStart) => must(await supabase.from('sales_weekly_actuals').select('*').eq('business_id', businessId).eq('week_start', weekStart));

// GET goals/weekly-targets/gauges?week=YYYY-MM-DD (Viewer): the six gauges + the eight measures for that week (default:
// this week, to date).
export async function loadGauges(supabase, businessId, { week = null, now = Date.now() } = {}) {
  const today = laDateString(new Date(now)), weekStart = week || mondayOf(today);
  if (mondayOf(weekStart) !== weekStart) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  const [inputs, target, stored] = await Promise.all([
    weeklyReads.inputs(supabase, businessId),
    supabase.from('sales_weekly_targets').select('*').eq('business_id', businessId).eq('week_start', weekStart).maybeSingle().then(must),
    weekActuals(supabase, businessId, weekStart),
  ]);
  const measures = weekMeasures(inputs, weekStart, { now });
  const linkedin = stored.find(r => r.measure === 'linkedin_tasks');
  return reply(200, {
    week_start: weekStart, closed: isClosedWeek(weekStart, today), target: target ? { label: target.label, quarter: target.quarter, phase: target.phase } : null,
    gauges: buildGauges({ weekStart, target, measures, toDate: toDateReads(inputs, weekStart), stored, settings: inputs.settings }),
    measures: MEASURES.map(m => ({ measure: m, label: MEASURE_WORD[m], definition: MEASURE_DEFINITION[m], value: measures[m]?.value ?? null, detail: measures[m]?.detail ?? null,
      ...(m === 'linkedin_tasks' ? { value: linkedin ? Number(linkedin.value) : null, text: linkedin ? null : NOT_TYPED } : {}), ...(m === 'fortune500_reached' && !measures[m] ? { text: NO_LIST } : {}) })),
    settings: inputs.settings,
  });
}

const logEvent = async (supabase, row) => must(await supabase.from('sales_weekly_events').insert(row).select('*').single());

// POST goals/weekly-targets/import { csv, filename, apply } (Owner). Without apply: the diff, nothing written. With
// apply: the new and changed weeks, the file's "Actual:" cells as 'imported' rows (closed weeks with no row only), and
// ONE event. A file whose columns differ is refused naming the column; the TOTAL row is skipped.
export async function importTargets(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const { csv, filename = null, apply = false } = body;
  if (typeof csv !== 'string' || !csv.trim()) return reply(400, { error: 'Send the file as csv' });
  if (csv.length > CSV_MAX) return reply(400, { error: 'The file is over 1 MB' });
  const read = readTargetsCsv(csv);
  if (read.error) return reply(400, { error: read.error, column: read.column || null });
  const [stored, actuals] = await Promise.all([targetRows(supabase, businessId), actualRows(supabase, businessId)]);
  const diff = diffTargets(read.weeks, { stored, actuals, today: laDateString(new Date(now)) });
  const counts = { ...diffCounts(diff), total_skipped: read.total_skipped };
  const answer = { diff: counts, line: diffLine(counts), new: diff.new, changed: diff.changed };
  if (!apply) return reply(200, { ...answer, applied: false });
  const write = [...diff.new, ...diff.changed];
  if (!write.length && !diff.actuals.imported.length) return reply(200, { ...answer, applied: false, nothing: 'The file matches what is stored; nothing was written' });
  const at = new Date(now).toISOString(), byWeek = new Map(read.weeks.map(w => [w.week_start, w]));
  const before = stored.filter(r => diff.changed.includes(day(r.week_start))).map(r => ({ ...r }));
  if (write.length) must(await supabase.from('sales_weekly_targets').upsert(write.map(w => ({ business_id: businessId, week_start: w, label: byWeek.get(w).label, quarter: byWeek.get(w).quarter, ...byWeek.get(w).targets, updated_by: userId, updated_at: at })), { onConflict: 'business_id,week_start' }).select('id'));
  if (diff.actuals.imported.length) must(await supabase.from('sales_weekly_actuals').insert(diff.actuals.imported.map(a => ({ business_id: businessId, ...a, source: 'imported', read_at: at, detail: { file: filename }, updated_at: at }))).select('id'));
  const event = await logEvent(supabase, {
    business_id: businessId, kind: 'import_targets', before: { targets: before },
    after: { new: diff.new, changed: diff.changed, actuals: diff.actuals.imported.map(a => ({ week_start: a.week_start, measure: a.measure })) },
    detail: { file: filename, ...counts }, by_user: userId, origin: 'manual', at,
  });
  return reply(200, { ...answer, applied: true, event });
}

// POST goals/weekly-targets/events/:id/undo (Owner): the latest import only. New weeks go, changed weeks get their
// earlier values back, and the 'imported' actuals it added go (a row since read or typed over is left alone).
export async function undoImport(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(eventId || '')) return reply(400, { error: 'send the event id' });
  const latest = must(await supabase.from('sales_weekly_events').select('*').eq('business_id', businessId).eq('kind', 'import_targets').order('at', { ascending: false }).limit(1))[0];
  if (!latest || latest.id !== eventId) return reply(409, { error: 'Only the latest import can be undone' });
  if (latest.undone_at) return reply(409, { error: 'That import is already undone' });
  const at = new Date(now).toISOString(), after = latest.after || {};
  if ((after.new || []).length) must(await supabase.from('sales_weekly_targets').delete().eq('business_id', businessId).in('week_start', after.new).select('id'));
  const earlier = (latest.before?.targets || []).map(r => Object.fromEntries(['business_id', 'week_start', 'label', 'quarter', ...TARGET_KEYS, 'updated_by', 'updated_at'].map(k => [k, r[k] ?? null])));
  if (earlier.length) must(await supabase.from('sales_weekly_targets').upsert(earlier, { onConflict: 'business_id,week_start' }).select('id'));
  let removed = 0;
  for (const a of after.actuals || []) removed += must(await supabase.from('sales_weekly_actuals').delete().eq('business_id', businessId).eq('week_start', a.week_start).eq('measure', a.measure).eq('source', 'imported').select('id')).length;
  must(await supabase.from('sales_weekly_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', latest.id).select('id'));
  const event = await logEvent(supabase, { business_id: businessId, kind: 'undo', undo_of: latest.id, detail: { weeks_removed: (after.new || []).length, weeks_restored: earlier.length, actuals_removed: removed, actuals_left: (after.actuals || []).length - removed }, by_user: userId, origin: 'manual', at });
  return reply(200, { undone: latest.id, event });
}

// The Monday writer (and "Write now"): the eight actuals of a CLOSED week from Prospector's own reads. A 'read' or
// 'imported' row is replaced, a 'typed' row never; no linkedin_tasks row, and no fortune500_reached row while no list
// is imported. By hand, a week that already has rows asks first (409 code confirm). Idempotent; one event per run.
export async function writeWeekActuals(supabase, { businessId, weekStart = null, userId = null, origin = 'system', confirm = false, now = Date.now() }) {
  const today = laDateString(new Date(now)), week = weekStart || closedWeekStart(today);
  if (mondayOf(week) !== week) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  if (!isClosedWeek(week, today)) return reply(400, { error: `The week of ${week} is still open; actuals are written once it has ended` });
  const existing = await weekActuals(supabase, businessId, week);
  const typed = existing.filter(r => r.source === 'typed').map(r => r.measure);
  if (origin === 'manual' && existing.length && !confirm) return reply(409, { code: 'confirm', error: `Replace the week of ${week}? Typed values are kept.`, week_start: week, rows: existing.length, typed: typed.length });
  const measures = weekMeasures(await weeklyReads.inputs(supabase, businessId), week, { now });
  const at = new Date(now).toISOString();
  const write = MEASURES.filter(m => measures[m] && !WRITER_NEVER.includes(m) && !typed.includes(m));
  const rows = write.map(m => ({ business_id: businessId, week_start: week, measure: m, value: measures[m].value, source: 'read', read_at: at, typed_by: null, typed_at: null, detail: measures[m].detail, updated_at: at }));
  const pick = r => ({ measure: r.measure, value: r.value == null ? null : Number(r.value), source: r.source });
  const before = existing.map(pick);
  if (rows.length) must(await supabase.from('sales_weekly_actuals').upsert(rows, { onConflict: 'business_id,week_start,measure' }).select('id'));
  const event = await logEvent(supabase, {
    business_id: businessId, kind: 'write_actuals', week_start: week, before: { rows: before }, after: { rows: rows.map(pick) },
    detail: { written: write, kept_typed: typed, not_written: { linkedin_tasks: 'typed only', ...(measures.fortune500_reached ? {} : { fortune500_reached: 'no Fortune 500 list imported' }) } },
    by_user: userId, origin, at,
  });
  return reply(200, { week_start: week, written: rows.map(r => ({ measure: r.measure, label: MEASURE_WORD[r.measure], value: r.value, detail: r.detail })), kept_typed: typed, not_written: event.detail.not_written, event });
}

// GET goals/weekly-targets (Viewer): what the three Plan-targets rows say before their buttons.
export async function weeklyState(supabase, businessId, { now = Date.now() } = {}) {
  const today = laDateString(new Date(now)), closed = closedWeekStart(today);
  const [targets, actuals, events, members] = await Promise.all([
    targetRows(supabase, businessId), actualRows(supabase, businessId),
    supabase.from('sales_weekly_events').select('id, kind, week_start, detail, by_user, origin, at, undone_at').eq('business_id', businessId).order('at', { ascending: false }).limit(50).then(must),
    loadMembers(supabase, businessId),
  ]);
  const name = id => members.find(m => m.userId === id)?.firstName || null;
  const show = e => (e ? { id: e.id, at: e.at, by: e.origin === 'system' ? 'the scheduler' : name(e.by_user) || 'a member', week_start: e.week_start, detail: e.detail, undone: !!e.undone_at } : null);
  const lastImport = events.find(e => e.kind === 'import_targets') || null;
  return reply(200, {
    weeks: targets.length, weeks_with_actuals: new Set(actuals.map(a => day(a.week_start))).size, first_week: targets[0] ? day(targets[0].week_start) : null, last_week: targets.length ? day(targets[targets.length - 1].week_start) : null,
    last_import: show(lastImport), can_undo_import: !!lastImport && !lastImport.undone_at, last_write: show(events.find(e => e.kind === 'write_actuals')),
    closed_week: closed, closed_week_rows: actuals.filter(a => day(a.week_start) === closed).length,
  });
}

// GET goals/weekly-targets/export.csv (Viewer): the file's shape back out, targets + every actual on file. No event.
export async function exportCsv(supabase, businessId) {
  const [targets, actuals] = await Promise.all([targetRows(supabase, businessId), actualRows(supabase, businessId)]);
  return exportTargetsCsv(targets, actuals);
}

const send = (res, r) => res.status(r.status).json(r.body);
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: missing(e) ? WEEKLY_PENDING_ERROR : e.message }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const ownerOnly = fn => req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: 'The workspace owner imports the weekly targets' }));

export const weeklyStateRoute = guard(req => weeklyState(getSupabase(), req.params.businessId));
export const gaugesRoute = guard(req => loadGauges(getSupabase(), req.params.businessId, { week: req.query.week || null }));
export const importTargetsRoute = guard(ownerOnly(req => importTargets(getSupabase(), who(req))));
export const undoImportRoute = guard(ownerOnly(req => undoImport(getSupabase(), { ...who(req), eventId: req.params.id })));
export const writeNowRoute = guard(req => writeWeekActuals(getSupabase(), { ...who(req), weekStart: req.body?.week || null, confirm: req.body?.confirm === true, origin: 'manual' }));
export async function exportCsvRoute(req, res) {
  try {
    const csv = await exportCsv(getSupabase(), req.params.businessId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="weekly_targets_${laDateString()}.csv"`);
    res.send(csv);
  } catch (e) { res.status(500).json({ error: missing(e) ? WEEKLY_PENDING_ERROR : e.message }); }
}
