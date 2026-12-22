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
import { tierMoves, loadRuns } from './visitorTracks.js';
import { SETTINGS_KEY, mergeSettings, notCountedReason, pageViewsInWeek } from '../../src/utils/visitorMetrics.js';
import {
  TARGET_KEYS, MEASURES, ALL_MEASURES, PLAN_MEASURES, MEASURE_WORD, MEASURE_DEFINITION, NOT_TYPED, NO_LIST, NO_TARGET, SCORECARD_SETTING_KEYS,
  readTargetsCsv, diffTargets, diffCounts, diffLine, exportTargetsCsv, scorecardSettings, gaugeColour, gaugePct, emailCapacity,
  mondayOf, weekEnd, closedWeekStart, isClosedWeek, inWeek, addDays, readFortune500Csv, matchFortune500, basisUnmatched,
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
// Stage 2: the gauges read answers this week to date AND the week before it in one body (the strip, both emails, the
// snapshot and Scout read that body and nothing else); the owner types the two measures Prospector cannot count; the
// Fortune 500 list sets fortune_500 on employers and targets (domain, then the exact name).
export const WEEKLY_PENDING_ERROR = 'Run supabase/migrations/20261214_scorecard_2027_v1_stage1.sql first (the weekly targets tables are not set up)';
export const G2_BASIS_PENDING_ERROR = 'Run supabase/migrations/20261218_scorecard_g2_basis.sql first (the scorecard_g2_basis settings column is not set up)';
export const WEEKLY_ACTUALS_JOB = 'weekly-actuals';
export const WRITER_NEVER = ['linkedin_tasks'];
const WRITTEN = [...ALL_MEASURES, ...PLAN_MEASURES].filter(m => !WRITER_NEVER.includes(m));
export const TYPED_MEASURES = ['linkedin_tasks', 'fortune500_reached'];
const UNMATCHED_KEPT = 200, FLAG_CHUNK = 200;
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
const missing = e => /sales_weekly_(targets|actuals|events)|fortune_500|strategic|scorecard_|decision_/.test(e.message || '') && /does not exist|schema cache|PGRST205|42703/.test(e.message || '');
// What a read answers when a migration has not run: the file to run, by the column the database names.
export const pendingError = e => (missing(e) ? (/scorecard_g2_basis/.test(e.message) ? G2_BASIS_PENDING_ERROR : WEEKLY_PENDING_ERROR) : e.message);

// The tier history the two open weeks need: from the Monday before this one (and the week before that, for "before").
const TIER_RUN_WEEKS = 1;
export async function loadWeekInputs(supabase, businessId, { now = Date.now() } = {}) {
  const all = (table, cols, build = q => q, order = 'id') => selectAllPages(() => build(supabase.from(table).select(cols).eq('business_id', businessId)).order(order));
  const [rows, stageLog, qualItems, settingsRow, daily, f500Employers, f500Targets, partners, f500List, tierRuns] = await Promise.all([
    loadAccountFunnelRows(supabase, businessId),
    all('sales_opportunity_events', 'id, opportunity_id, event_type, from_stage, to_stage, changed_at', q => q, 'changed_at'),
    loadQualItems(supabase, businessId),
    supabase.from('sales_settings').select(`visitor_filters, ${SCORECARD_SETTING_KEYS.join(', ')}`).eq('business_id', businessId).maybeSingle().then(must),
    all('sales_email_daily_counts', 'day, mailbox, sequence_id, step, hard_bounced, spam_blocked', q => q, 'day'),
    all('sales_opportunities', 'id', q => q.eq('fortune_500', true)),
    all('sales_targets', 'id, employer_id', q => q.eq('fortune_500', true)),
    all('sales_goals', 'id, name, pipeline_status, strategic, strategic_lives', q => q.eq('goal_type', 'partnership').eq('strategic', true)),
    supabase.from('sales_weekly_events').select('id, detail, at').eq('business_id', businessId).eq('kind', 'import_fortune500').is('undone_at', null).order('at', { ascending: false }).limit(1).then(must),
    loadRuns(supabase, businessId, { fromDay: addDays(mondayOf(laDateString(new Date(now))), -7 * TIER_RUN_WEEKS) }).catch(() => null),
  ]);
  return {
    rows, companies: accountFunnel(rows), stageLog, qualItems, daily, strategicPartners: partners, tierRuns,
    visitorSettings: mergeSettings(settingsRow?.visitor_filters?.[SETTINGS_KEY]), settings: scorecardSettings(settingsRow),
    fortune500: { employers: new Set(f500Employers.map(o => o.id)), targets: new Set(f500Targets.map(t => t.id)), list: f500List[0]?.detail?.rows ?? null },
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

// The companies whose FIRST dated meeting (calendar, logged, or the day the stage reached Meeting) falls in the week, each
// with that meeting's ref. A member's "not a meeting" check takes a company out (counted, not listed). here = the same
// rule over another span of days (Home › Funnel's window).
export function firstMeetings(inputs, weekStart, here = d => inWeek(d, weekStart)) {
  const { companies = [], stageLog = [] } = inputs;
  const stageDay = new Map();
  for (const e of liveStageEvents(stageLog)) {
    if (e.event_type !== 'stage_change' || !['same', 'forward'].includes(compareStages('meeting', e.to_stage))) continue;
    if (!stageDay.has(e.opportunity_id)) stageDay.set(e.opportunity_id, la(e.changed_at));
  }
  const firsts = [], calendarMatched = new Set(); let takenOut = 0;
  for (const c of companies) {
    const dated = (c.meeting_refs || []).map(ref => { const d = ref.day || (ref.kind === 'stage' ? stageDay.get(ref.id) || null : null); if (ref.kind === 'calendar' && here(d)) calendarMatched.add(ref.id); return { ref, day: d }; }).filter(x => x.day).sort((a, b) => a.day.localeCompare(b.day));
    if (!dated.length || !here(dated[0].day)) continue;
    if (c.meeting === false) takenOut += 1; else firsts.push({ company: c, ref: dated[0].ref, day: dated[0].day });
  }
  return { firsts, takenOut, calendarMatched };
}

// The companies that BECAME tier A or B in the week (on A or B at its end, on neither the morning it began), from the
// tier history - the daily email's "new A / new B" rule over a week. null until the history reaches back to the Monday.
const QUALIFIED = ['A', 'B'];
export function newQualified(inputs, weekStart) {
  if (!inputs.tierRuns) return null;
  const m = tierMoves(inputs.tierRuns, { fromDay: weekStart, toDay: weekEnd(weekStart) });
  if (!m.has_history) return null;
  const name = new Map((inputs.qualItems || []).map(i => [i.key, i.name]));
  return m.moves.filter(x => QUALIFIED.includes(x.to) && !QUALIFIED.includes(x.from)).map(x => ({ key: x.company_key, name: name.get(x.company_key) || x.company_key, track: x.to, at: x.at })).sort((a, b) => a.name.localeCompare(b.name));
}

// One week's measures from the read set, pure: { key: { value, detail } }. fortune500_reached is absent while no list
// is imported; qualified_employers while the tier history does not reach the week; linkedin_tasks is never here (typed only).
export function weekMeasures(inputs, weekStart, { now = Date.now() } = {}) {
  const { rows, companies = [], qualItems = [], daily = [], visitorSettings, fortune500 = { employers: new Set(), targets: new Set() } } = inputs;
  const here = d => inWeek(d, weekStart);
  const out = {};

  const met = firstMeetings(inputs, weekStart);
  const held = new Set((rows.calEvents || []).filter(e => !e.is_cancelled && (e.external_domains || []).length && here(la(e.start_at)) && Date.parse(e.start_at) <= now).map(e => e.ical_uid || e.graph_id || e.id));
  out.first_meetings = { value: met.firsts.length, detail: { companies: met.firsts.map(f => f.company.name).sort(), taken_out_by_a_check: met.takenOut, calendar_held: held.size, calendar_unmatched: Math.max(0, held.size - met.calendarMatched.size) } };

  const signed = (rows.opportunities || []).filter(o => isSigned(o.client_status) && here(day(o.signed_date)));
  out.lives_signed = { value: sum(signed, o => o.employees), detail: { clients: signed.length, headcount_unknown: signed.filter(o => !Number(o.employees)).length } };
  out.signed_employers = { value: signed.length, detail: { companies: signed.map(o => o.organization).filter(Boolean).sort() } };

  const delivered = (rows.delivered || []).filter(d => here(day(d.delivered_day || la(d.delivered_at))));
  const counts = daily.filter(r => here(day(r.day)));
  out.emails_delivered = { value: delivered.length, detail: { hard_bounced: sum(counts, r => r.hard_bounced), spam_blocked: sum(counts, r => r.spam_blocked) } };
  out.accounts_touched = { value: new Set(delivered.map(d => d.account_id).filter(Boolean)).size, detail: { contacts: new Set(delivered.map(d => d.contact_id).filter(Boolean)).size, emails_with_no_account: delivered.filter(d => !d.account_id).length } };

  const fresh = companies.filter(c => here(c.first_touch) && c.type !== 'partner');
  out.new_employers_reached = { value: fresh.length, detail: { staff_500_plus: fresh.filter(c => (c.employees || 0) >= 500).length, headcount_unknown: fresh.filter(c => !c.employees).length, partners_left_out: companies.filter(c => here(c.first_touch) && c.type === 'partner').length } };

  const replies = (rows.messages || []).filter(m => m.replied && here(la(replyAt(m))));
  const counted = replies.filter(m => !AUTO_REPLY_CLASSES.includes(m.reply_class) && !HEAT.excludedReplyClasses.includes(m.reply_class));
  // FIX linkedin-log-v1 L3: Replies = Apollo + LinkedIn (a pasted reply, by the day it was sent; "not interested" left out as it is for Apollo).
  const linkedin = (rows.linkedinReplies || []).filter(r => here(la(r.replied_at)));
  const linkedinCounted = linkedin.filter(r => r.class !== 'not_interested');
  out.replies = { value: counted.length + linkedinCounted.length, detail: { apollo: counted.length, linkedin: linkedinCounted.length, any_class: replies.length + linkedin.length } };

  const qual = new Map(qualItems.map(i => [i.key, i]));
  const byKey = new Map();
  for (const r of rows.visits || []) { if (!byKey.has(r.company_key)) byKey.set(r.company_key, []); byKey.get(r.company_key).push(r); }
  const visiting = [];
  for (const [key, list] of byKey) {
    if (notCountedReason(qual.get(key)?.reason || null, { company_key: key, domain: list.find(r => r.domain)?.domain || null }, visitorSettings)) continue;
    if (!pageViewsInWeek(list, here)) continue;
    visiting.push({ tier: qual.get(key)?.tier || null, employees: Number(qual.get(key)?.employees) || 0 });
  }
  const ab = visiting.filter(v => v.tier === 'A' || v.tier === 'B'), abc = visiting.filter(v => ['A', 'B', 'C'].includes(v.tier));
  out.high_intent_lives = { value: sum(ab, v => v.employees), detail: {
    companies: ab.length, headcount_unknown: ab.filter(v => !v.employees).length, visiting_companies: visiting.length,
    qualified_lives_visiting: sum(abc, v => v.employees), qualified_companies: abc.length, qualified_headcount_unknown: abc.filter(v => !v.employees).length,
    tiers_as_of: day(qualItems.map(i => i.computed_at).filter(Boolean).sort().pop()) || null,
  } };

  const became = newQualified(inputs, weekStart);
  if (became) out.qualified_employers = { value: became.length, detail: { new_a: became.filter(f => f.track === 'A').length, new_b: became.filter(f => f.track === 'B').length, companies: became.map(f => f.name) } };

  const flagged = fortune500.employers.size + fortune500.targets.size;
  if (fortune500.list != null || flagged > 0) {
    out.fortune500_reached = { value: fortune500Reached(inputs, here), detail: { to_date: fortune500Reached(inputs, d => !!d && d <= weekEnd(weekStart)), on_list: fortune500.list ?? flagged, flagged } };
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

// The stored row that stands for a measure: a typed row always; any row for a measure Prospector never reads; and once
// the week has closed, whatever the writer (or the file) left - the closed week reads as written, on every surface.
export function storedPick(stored = [], closed = false) {
  const by = new Map(stored.map(r => [r.measure, r]));
  return m => { const r = by.get(m); return r && (r.source === 'typed' || closed || WRITER_NEVER.includes(m)) ? r : null; };
}

// The six gauges for a week: actual against THAT week's target row. stored = the week's sales_weekly_actuals rows
// (storedPick says which stand); LinkedIn is not a gauge.
export function buildGauges({ weekStart, target = null, measures, toDate, stored = [], settings, closed = false }) {
  const kept = storedPick(stored, closed);
  const actual = m => (kept(m) ? Number(kept(m).value) : measures[m]?.value ?? null);
  const from = m => kept(m)?.source || 'live';
  const detail = m => (kept(m) ? (kept(m).source === 'read' ? kept(m).detail : null) : measures[m]?.detail) || {};
  const g = (key, label, value, targetKey, extra = {}) => {
    const t = target ? target[targetKey] ?? null : null;
    // A target cut on a basis Prospector does not measure is printed and read against nothing: no share, no colour.
    if (Number(t) > 0 && basisUnmatched(extra.measure, settings)) return { key, label, actual: value, target: Number(t), pct: null, colour: 'none', text: null, basis_unmatched: true, ...extra };
    return { key, label, actual: value, target: t == null ? null : Number(t), pct: gaugePct(value, t), colour: target ? gaugeColour(value, t, settings) : 'none', text: target ? null : NO_TARGET, ...extra };
  };
  const of = (m, extra = {}) => ({ measure: m, source: MEASURE_DEFINITION[m], from: from(m), detail: detail(m), ...extra });
  const cap = emailCapacity(weekStart, settings), hi = detail('high_intent_lives'), f500 = actual('fortune500_reached'), f500Detail = detail('fortune500_reached');
  return [
    g('G1', 'First meetings a week', actual('first_meetings'), 'first_meetings', of('first_meetings', { detail: { ...detail('first_meetings'), apollo_deals: 'Apollo deals not read' } })),
    g('G2', 'High-intent lives a week', actual('high_intent_lives'), 'high_intent_lives', of('high_intent_lives', { under: { label: 'Qualified lives visiting', value: hi.qualified_lives_visiting ?? null, companies: hi.qualified_companies ?? null } })),
    g('G3', 'Emails delivered this week', actual('emails_delivered'), 'emails_delivered', of('emails_delivered', { cap, above_cap: !!target && Number(target.emails_delivered) > cap })),
    g('G4', 'Fortune 500 reached this week', f500, 'fortune500_reached', of('fortune500_reached', { to_date: f500Detail.to_date ?? null, to_date_target: target?.fortune500_to_date ?? null, ...(f500 == null ? { text: NO_LIST, colour: 'none' } : {}) })),
    g('G5', 'Strategic partners signed', toDate.strategic_partners.value, 'strategic_partners_to_date', { source: 'Partners flagged strategic and at Live, to date.', from: 'live', detail: toDate.strategic_partners.detail }),
    g('G6', 'Covered lives under contract', toDate.covered_lives.value, 'lives_to_date', { source: 'Employees of signed clients plus the typed lives of signed strategic partners, to date.', from: 'live', detail: toDate.covered_lives.detail }),
  ];
}

export const targetRows = (supabase, businessId) => selectAllPages(() => supabase.from('sales_weekly_targets').select('*').eq('business_id', businessId).order('week_start'));
export const actualRows = (supabase, businessId) => selectAllPages(() => supabase.from('sales_weekly_actuals').select('*').eq('business_id', businessId).order('week_start').order('measure'));
const weekActuals = async (supabase, businessId, weekStart) => must(await supabase.from('sales_weekly_actuals').select('*').eq('business_id', businessId).eq('week_start', weekStart));

// One week as every surface reads it: its target row's words, the six gauges and the nine measures. targets / actuals
// = stored rows (any weeks; this picks its own).
export function weekBody({ inputs, targets = [], actuals = [], week: w, today, now = Date.now() }) {
  const target = targets.find(t => day(t.week_start) === w) || null, stored = actuals.filter(a => day(a.week_start) === w), closed = isClosedWeek(w, today);
  const measures = weekMeasures(inputs, w, { now }), kept = storedPick(stored, closed);
  const line = m => {
    const row = kept(m), value = row ? Number(row.value) : measures[m]?.value ?? null;
    return { measure: m, label: MEASURE_WORD[m], definition: MEASURE_DEFINITION[m], value, from: row?.source || 'live', detail: (row ? (row.source === 'read' ? row.detail : null) : measures[m]?.detail) ?? null,
      ...(value == null && m === 'linkedin_tasks' ? { text: NOT_TYPED } : {}), ...(value == null && m === 'fortune500_reached' ? { text: NO_LIST } : {}) };
  };
  return {
    week_start: w, closed, target: target ? { label: target.label, quarter: target.quarter, phase: target.phase, new_employers_reached: target.new_employers_reached == null ? null : Number(target.new_employers_reached) } : null,
    gauges: buildGauges({ weekStart: w, target, measures, toDate: toDateReads(inputs, w), stored, settings: inputs.settings, closed }),
    measures: ALL_MEASURES.map(line),
    plan_measures: PLAN_MEASURES.map(line),
  };
}

// GET goals/weekly-targets/gauges?week=YYYY-MM-DD (Viewer): the six gauges + the nine measures for that week (default:
// this week, to date) and, under `last`, the same for the week before it - one read set, one body.
export async function loadGauges(supabase, businessId, { week = null, now = Date.now() } = {}) {
  const today = laDateString(new Date(now)), weekStart = week || mondayOf(today);
  if (mondayOf(weekStart) !== weekStart) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  const weeks = [weekStart, addDays(weekStart, -7)];
  const [inputs, targets, actuals] = await Promise.all([
    weeklyReads.inputs(supabase, businessId),
    supabase.from('sales_weekly_targets').select('*').eq('business_id', businessId).in('week_start', weeks).then(must),
    supabase.from('sales_weekly_actuals').select('*').eq('business_id', businessId).in('week_start', weeks).then(must),
  ]);
  const one = w => weekBody({ inputs, targets, actuals, week: w, today, now });
  return reply(200, { ...one(weeks[0]), today, last: one(weeks[1]), settings: inputs.settings });
}
// The gauges for an email or the snapshot: the same body, or null when the read fails - a scorecard that cannot be
// read never stops the email it rides in.
export const gaugesForEmail = async (supabase, businessId, { now = Date.now() } = {}) => {
  try { const r = await loadGauges(supabase, businessId, { now }); return r.status === 200 ? r.body : null; } catch { return null; }
};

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

// The Monday writer (and "Write now"): the actuals of a CLOSED week from Prospector's own reads. A 'read' or
// 'imported' row is replaced, a 'typed' row never; no linkedin_tasks row, and no fortune500_reached row while no list
// is imported. By hand, a week that already has rows asks first (409 code confirm). Idempotent; one event per run.
// only = the measures to write, the rest of the week left exactly as stored (a measure added after a week was written).
// inputs = a read set already loaded (the Monday job loads one for this pass and the category pass).
export async function writeWeekActuals(supabase, { businessId, weekStart = null, userId = null, origin = 'system', confirm = false, only = null, inputs = null, now = Date.now() }) {
  if (only != null && !(Array.isArray(only) && only.length && only.every(m => WRITTEN.includes(m)))) return reply(400, { error: `only must list measures the writer reads: ${WRITTEN.join(', ')}` });
  const today = laDateString(new Date(now)), week = weekStart || closedWeekStart(today);
  if (mondayOf(week) !== week) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  if (!isClosedWeek(week, today)) return reply(400, { error: `The week of ${week} is still open; actuals are written once it has ended` });
  const existing = await weekActuals(supabase, businessId, week);
  const typed = existing.filter(r => r.source === 'typed').map(r => r.measure);
  if (origin === 'manual' && existing.length && !confirm) return reply(409, { code: 'confirm', error: `Replace the week of ${week}? Typed values are kept.`, week_start: week, rows: existing.length, typed: typed.length });
  const measures = weekMeasures(inputs || await weeklyReads.inputs(supabase, businessId), week, { now });
  const at = new Date(now).toISOString();
  const write = (only || WRITTEN).filter(m => measures[m] && !typed.includes(m));
  const rows = write.map(m => ({ business_id: businessId, week_start: week, measure: m, value: measures[m].value, source: 'read', read_at: at, typed_by: null, typed_at: null, detail: measures[m].detail, updated_at: at }));
  const pick = r => ({ measure: r.measure, value: r.value == null ? null : Number(r.value), source: r.source });
  const before = existing.filter(r => !only || only.includes(r.measure)).map(pick);
  const replaced = Object.fromEntries(existing.filter(r => r.source === 'imported' && write.includes(r.measure)).map(r => [r.measure, { source: 'imported', value: r.value == null ? null : Number(r.value) }]));
  if (rows.length) must(await supabase.from('sales_weekly_actuals').upsert(rows, { onConflict: 'business_id,week_start,measure' }).select('id'));
  const event = await logEvent(supabase, {
    business_id: businessId, kind: 'write_actuals', week_start: week, before: { rows: before }, after: { rows: rows.map(pick) },
    detail: { written: write, kept_typed: typed, not_written: { linkedin_tasks: 'typed only', ...(measures.fortune500_reached ? {} : { fortune500_reached: 'no Fortune 500 list imported' }), ...(measures.qualified_employers ? {} : { qualified_employers: 'the tier history does not reach the week' }) }, ...(Object.keys(replaced).length ? { replaced } : {}), ...(only ? { only } : {}) },
    by_user: userId, origin, at,
  });
  return reply(200, { week_start: week, written: rows.map(r => ({ measure: r.measure, label: MEASURE_WORD[r.measure], value: r.value, detail: r.detail })), kept_typed: typed, not_written: event.detail.not_written, event });
}

// POST goals/weekly-targets/typed { week, values: { linkedin_tasks, fortune500_reached } } (Owner): the two measures
// Prospector has no count of. A blank value is left as it is. Each becomes a 'typed' row the writer never replaces;
// ONE event a save, carrying what stood before.
export async function typeActuals(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const today = laDateString(new Date(now)), week = body.week || mondayOf(today);
  if (typeof week !== 'string' || mondayOf(week) !== week) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  if (week > mondayOf(today)) return reply(400, { error: `The week of ${week} has not started` });
  const values = body.values || {}, asked = TYPED_MEASURES.filter(m => values[m] != null && values[m] !== '');
  const other = Object.keys(values).find(k => !TYPED_MEASURES.includes(k));
  if (other) return reply(400, { error: `Only ${TYPED_MEASURES.map(m => MEASURE_WORD[m]).join(' and ')} are typed` });
  if (!asked.length) return reply(400, { error: 'Type at least one value' });
  const bad = asked.find(m => !(Number.isInteger(Number(values[m])) && Number(values[m]) >= 0 && Number(values[m]) <= 1e6));
  if (bad) return reply(400, { error: `${MEASURE_WORD[bad]} must be a whole number of 0 or more` });
  const existing = (await weekActuals(supabase, businessId, week)).filter(r => asked.includes(r.measure));
  const was = m => existing.find(r => r.measure === m) || null;
  const write = asked.filter(m => !(was(m)?.source === 'typed' && Number(was(m).value) === Number(values[m])));
  if (!write.length) return reply(200, { week_start: week, applied: false, typed: [], nothing: 'Those values are already typed; nothing was written' });
  const at = new Date(now).toISOString();
  const rows = write.map(m => ({ business_id: businessId, week_start: week, measure: m, value: Number(values[m]), source: 'typed', read_at: null, typed_by: userId, typed_at: at, detail: null, updated_at: at }));
  const keep = r => Object.fromEntries(['measure', 'value', 'source', 'read_at', 'typed_by', 'typed_at', 'detail'].map(k => [k, k === 'value' && r[k] != null ? Number(r[k]) : r[k] ?? null]));
  const replaced = Object.fromEntries(write.filter(m => was(m)).map(m => [m, { source: was(m).source, value: was(m).value == null ? null : Number(was(m).value) }]));
  const before = write.filter(m => was(m)).map(m => keep(was(m)));
  must(await supabase.from('sales_weekly_actuals').upsert(rows, { onConflict: 'business_id,week_start,measure' }).select('id'));
  const event = await logEvent(supabase, {
    business_id: businessId, kind: 'type_actual', week_start: week, measure: write.length === 1 ? write[0] : null,
    before: { rows: before }, after: { rows: rows.map(r => ({ measure: r.measure, value: r.value, source: 'typed' })) },
    detail: { measures: write, ...(Object.keys(replaced).length ? { replaced } : {}) }, by_user: userId, origin: 'manual', at,
  });
  return reply(200, { week_start: week, applied: true, typed: rows.map(r => ({ measure: r.measure, label: MEASURE_WORD[r.measure], value: r.value })), event });
}

// POST goals/weekly-targets/decision { week, text } (Owner): the Monday report's one decision line for that week's
// target row. An empty text clears it. ONE event a save, carrying what stood before.
export const DECISION_MAX = 500;
const decisionOf = r => ({ decision_text: r?.decision_text ?? null, decision_by: r?.decision_by ?? null, decision_at: r?.decision_at ?? null });
const sameInstant = (a, b) => (a == null || b == null ? a == null && b == null : Date.parse(a) === Date.parse(b));
const weekRow = async (supabase, businessId, week) => must(await supabase.from('sales_weekly_targets').select('id, week_start, decision_text, decision_by, decision_at').eq('business_id', businessId).eq('week_start', week).maybeSingle());
export async function setDecision(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const week = body.week;
  if (typeof week !== 'string' || mondayOf(week) !== week) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  if (typeof body.text !== 'string') return reply(400, { error: 'Send the decision as text' });
  const text = body.text.replace(/\s+/g, ' ').trim();
  if (text.length > DECISION_MAX) return reply(400, { error: `The decision is at most ${DECISION_MAX} characters` });
  const row = await weekRow(supabase, businessId, week);
  if (!row) return reply(409, { error: `The week of ${week} has no target row to hold a decision; import the weekly targets first` });
  if ((row.decision_text ?? '') === text) return reply(200, { week_start: week, applied: false, decision: decisionOf(row), nothing: 'That is the decision on file; nothing was written' });
  const at = new Date(now).toISOString();
  const after = text ? { decision_text: text, decision_by: userId, decision_at: at } : { decision_text: null, decision_by: null, decision_at: null };
  must(await supabase.from('sales_weekly_targets').update(after).eq('business_id', businessId).eq('id', row.id).select('id'));
  const event = await logEvent(supabase, { business_id: businessId, kind: 'decision', week_start: week, before: decisionOf(row), after, by_user: userId, origin: 'manual', at });
  return reply(200, { week_start: week, applied: true, decision: after, event });
}

// goals-loop-v1 D4 / R2 - one week's target cells TYPED in place (the Monday card's "Set this week", an inline cell on
// Home › Goals): the columns become 'typed' in the row's `sources` (a typed cell stands over the formula and the file),
// the chosen lever is stored on the row, and ONE 'week_set' event carries what stood before. expect = the values the screen
// showed; a cell that moved since refuses the whole write. lever undefined = left as it is.
export const WEEK_CELLS = ['emails_delivered', 'replies_target', 'first_meetings', 'high_intent_lives', 'lives_signed_total', 'signed_employers_target', 'qualified_employers_target', 'new_employers_reached', 'fortune500_reached', 'linkedin_tasks'];
const LEVER_KEY = /^[a-z][a-z0-9_]{1,39}$/;
const sameTarget = (a, b) => (a == null ? null : Number(a)) === (b == null ? null : Number(b));
const cellRow = async (supabase, businessId, week) => must(await supabase.from('sales_weekly_targets').select(`id, label, phase, sources, basis, lever, ${WEEK_CELLS.join(', ')}`).eq('business_id', businessId).eq('week_start', week).maybeSingle());
export async function setWeekCells(supabase, { businessId, userId, week, set = {}, expect = {}, lever, detail = null, now = Date.now() }) {
  const keys = Object.keys(set);
  if (typeof week !== 'string' || mondayOf(week) !== week) return reply(400, { error: 'week must be a Monday as YYYY-MM-DD' });
  const odd = keys.find(k => !WEEK_CELLS.includes(k));
  if (odd) return reply(400, { error: `${odd} is not a weekly target` });
  const bad = keys.find(k => !(typeof set[k] === 'number' && Number.isFinite(set[k]) && set[k] >= 0 && set[k] <= 1e9));
  if (bad) return reply(400, { error: 'A target is a number of 0 or more' });
  if (lever !== undefined && lever !== null && !LEVER_KEY.test(String(lever))) return reply(400, { error: 'That is not a lever' });
  const row = await cellRow(supabase, businessId, week);
  if (!row) return reply(409, { error: `The week of ${week} has no target row yet: set the plan’s start on Settings › Plan, or import the weekly targets` });
  const moved = keys.find(k => !sameTarget(row[k], expect[k]));
  if (moved) return reply(409, { error: `The target for the week of ${week} changed since you looked - reload`, measure: moved });
  const sources = { ...(row.sources || {}) };
  const changed = keys.filter(k => !sameTarget(row[k], set[k]) || sources[k] !== 'typed');
  const leverMoves = lever !== undefined && (lever ?? null) !== (row.lever ?? null);
  if (!changed.length && !leverMoves) return reply(200, { week_start: week, applied: false, nothing: 'Those are the targets on file; nothing was written' });
  const before = { values: Object.fromEntries(changed.map(k => [k, row[k] == null ? null : Number(row[k])])), sources: Object.fromEntries(changed.map(k => [k, sources[k] ?? null])), ...(leverMoves ? { lever: row.lever ?? null } : {}) };
  for (const k of changed) sources[k] = 'typed';
  const after = { values: Object.fromEntries(changed.map(k => [k, set[k]])), ...(leverMoves ? { lever: lever ?? null } : {}) };
  const at = new Date(now).toISOString();
  must(await supabase.from('sales_weekly_targets').update({ ...after.values, sources, ...(leverMoves ? { lever: lever ?? null } : {}), updated_by: userId, updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('id'));
  try {
    const event = await logEvent(supabase, { business_id: businessId, kind: 'week_set', week_start: week, measure: changed.length === 1 ? changed[0] : null, before, after, detail, by_user: userId, origin: 'manual', at });
    return reply(200, { week_start: week, applied: true, before, after, event });
  } catch (e) {
    must(await supabase.from('sales_weekly_targets').update({ ...before.values, sources: row.sources || {}, ...(leverMoves ? { lever: row.lever ?? null } : {}) }).eq('business_id', businessId).eq('id', row.id).select('id'));
    throw e;
  }
}

const f500Records = async (supabase, businessId) => {
  const [employers, targets] = await Promise.all([
    selectAllPages(() => supabase.from('sales_opportunities').select('id, organization, domain, fortune_500').eq('business_id', businessId).is('archived_at', null).order('id')),
    selectAllPages(() => supabase.from('sales_targets').select('id, name, domain, fortune_500').eq('business_id', businessId).order('id')),
  ]);
  return { employers, targets };
};
const setFlag = async (supabase, businessId, table, ids, value) => {
  for (let i = 0; i < ids.length; i += FLAG_CHUNK) must(await supabase.from(table).update({ fortune_500: value }).eq('business_id', businessId).in('id', ids.slice(i, i + FLAG_CHUNK)).select('id'));
};
const latestOf = async (supabase, businessId, kind) => must(await supabase.from('sales_weekly_events').select('*').eq('business_id', businessId).eq('kind', kind).order('at', { ascending: false }).limit(1))[0] || null;
export const f500Line = c => `${c.rows} companies · ${c.matched} in Prospector · ${c.unmatched} not found`;

// POST goals/weekly-targets/fortune-500/import { csv, filename, apply } (Owner). Without apply: the diff, nothing
// written. With apply: fortune_500 set on the employers and targets the list names (a row's domain first, then its
// exact name) and cleared on the ones it no longer names, and ONE event. The list is the whole list every time.
export async function importFortune500(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const { csv, filename = null, apply = false } = body;
  if (typeof csv !== 'string' || !csv.trim()) return reply(400, { error: 'Send the file as csv' });
  if (csv.length > CSV_MAX) return reply(400, { error: 'The file is over 1 MB' });
  const read = readFortune500Csv(csv);
  if (read.error) return reply(400, { error: read.error, column: read.column || null });
  const records = await f500Records(supabase, businessId), match = matchFortune500(read.rows, records);
  const flaggedNow = { employers: records.employers.filter(r => r.fortune_500).map(r => r.id), targets: records.targets.filter(r => r.fortune_500).map(r => r.id) };
  const split = (want, have) => ({ add: [...want].filter(id => !have.includes(id)), remove: have.filter(id => !want.has(id)), kept: have.filter(id => want.has(id)).length });
  const E = split(match.employers, flaggedNow.employers), T = split(match.targets, flaggedNow.targets);
  const counts = {
    rows: read.rows.length, repeated: read.repeated, matched: read.rows.length - match.unmatched.length, by_domain: match.by_domain, by_name: match.by_name, unmatched: match.unmatched.length,
    employers: match.employers.size, targets: match.targets.size, flag_new: E.add.length + T.add.length, flag_kept: E.kept + T.kept, flag_removed: E.remove.length + T.remove.length,
  };
  const answer = { diff: counts, line: f500Line(counts), unmatched: match.unmatched.slice(0, UNMATCHED_KEPT) };
  if (!apply) return reply(200, { ...answer, applied: false });
  const listed = await latestOf(supabase, businessId, 'import_fortune500');
  if (!counts.flag_new && !counts.flag_removed && listed && !listed.undone_at && listed.detail?.rows === counts.rows) return reply(200, { ...answer, applied: false, nothing: 'The list matches what is stored; nothing was written' });
  const at = new Date(now).toISOString();
  await setFlag(supabase, businessId, 'sales_opportunities', E.add, true); await setFlag(supabase, businessId, 'sales_opportunities', E.remove, false);
  await setFlag(supabase, businessId, 'sales_targets', T.add, true); await setFlag(supabase, businessId, 'sales_targets', T.remove, false);
  const event = await logEvent(supabase, {
    business_id: businessId, kind: 'import_fortune500', before: flaggedNow, after: { employers: [...match.employers], targets: [...match.targets] },
    detail: { file: filename, ...counts, unmatched_names: answer.unmatched }, by_user: userId, origin: 'manual', at,
  });
  return reply(200, { ...answer, applied: true, event });
}

// POST goals/weekly-targets/events/:id/undo (Owner): the latest import of the targets, the latest Fortune 500 list,
// the latest typed save, the latest decision line or the latest set week - each puts back exactly what its event says stood before. A typed
// value, a decision or a target changed since is left alone and the undo refused.
const UNDO_WORD = { import_targets: 'import', import_fortune500: 'Fortune 500 list', type_actual: 'typed save', decision: 'decision', week_set: 'set week' };
export async function undoEvent(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(eventId || '')) return reply(400, { error: 'send the event id' });
  const ev = must(await supabase.from('sales_weekly_events').select('id, kind').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev || !UNDO_WORD[ev.kind]) return reply(404, { error: 'No such import, typed save, decision or set week' });
  if (ev.kind === 'import_targets') return undoImport(supabase, { businessId, userId, eventId, now });
  const latest = await latestOf(supabase, businessId, ev.kind);
  if (latest.id !== eventId) return reply(409, { error: `Only the latest ${UNDO_WORD[ev.kind]} can be undone` });
  if (latest.undone_at) return reply(409, { error: `That ${UNDO_WORD[ev.kind]} is already undone` });
  const at = new Date(now).toISOString();
  let detail;
  if (ev.kind === 'import_fortune500') {
    const before = latest.before || {}, after = latest.after || {};
    const back = (table, was = [], now_ = []) => Promise.all([setFlag(supabase, businessId, table, now_.filter(id => !was.includes(id)), false), setFlag(supabase, businessId, table, was.filter(id => !now_.includes(id)), true)]);
    await back('sales_opportunities', before.employers, after.employers); await back('sales_targets', before.targets, after.targets);
    detail = { flags_cleared: (after.employers || []).filter(id => !(before.employers || []).includes(id)).length + (after.targets || []).filter(id => !(before.targets || []).includes(id)).length };
  } else if (ev.kind === 'week_set') {
    const week = day(latest.week_start), wrote = latest.after || {}, was = latest.before || {}, row = await cellRow(supabase, businessId, week);
    const moved = !row || Object.entries(wrote.values || {}).some(([k, v]) => !sameTarget(row[k], v) || (row.sources || {})[k] !== 'typed') || ('lever' in wrote && (row.lever ?? null) !== (wrote.lever ?? null));
    if (moved) return reply(409, { error: `The targets for the week of ${week} have changed since; nothing was undone` });
    const sources = { ...(row.sources || {}) };
    for (const [k, src] of Object.entries(was.sources || {})) { if (src) sources[k] = src; else delete sources[k]; }
    must(await supabase.from('sales_weekly_targets').update({ ...(was.values || {}), sources, ...('lever' in was ? { lever: was.lever } : {}), updated_by: userId, updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('id'));
    detail = { week_start: week, restored: Object.keys(wrote.values || {}).length };
  } else if (ev.kind === 'decision') {
    const week = day(latest.week_start), row = await weekRow(supabase, businessId, week), wrote = latest.after || {};
    if (!row || (row.decision_text ?? null) !== (wrote.decision_text ?? null) || !sameInstant(row.decision_at, wrote.decision_at)) return reply(409, { error: `The decision for the week of ${week} has changed since; nothing was undone` });
    must(await supabase.from('sales_weekly_targets').update(decisionOf(latest.before)).eq('business_id', businessId).eq('id', row.id).select('id'));
    detail = { week_start: week, restored: decisionOf(latest.before).decision_text != null };
  } else {
    const week = day(latest.week_start), wrote = latest.after?.rows || [], current = await weekActuals(supabase, businessId, week);
    const moved = wrote.find(w => { const r = current.find(c => c.measure === w.measure); return !r || r.source !== 'typed' || Number(r.value) !== Number(w.value); });
    if (moved) return reply(409, { error: `${MEASURE_WORD[moved.measure]} for the week of ${week} has changed since; nothing was undone` });
    const earlier = latest.before?.rows || [];
    for (const w of wrote) {
      const was = earlier.find(r => r.measure === w.measure);
      if (was) must(await supabase.from('sales_weekly_actuals').upsert({ business_id: businessId, week_start: week, ...was, updated_at: at }, { onConflict: 'business_id,week_start,measure' }).select('id'));
      else must(await supabase.from('sales_weekly_actuals').delete().eq('business_id', businessId).eq('week_start', week).eq('measure', w.measure).select('id'));
    }
    detail = { week_start: week, restored: earlier.length, removed: wrote.length - earlier.length };
  }
  must(await supabase.from('sales_weekly_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', latest.id).select('id'));
  const event = await logEvent(supabase, { business_id: businessId, kind: 'undo', undo_of: latest.id, week_start: latest.week_start || null, detail, by_user: userId, origin: 'manual', at });
  return reply(200, { undone: latest.id, kind: ev.kind, event });
}

// GET goals/weekly-targets (Viewer): what the Plan-targets rows say before their buttons.
export async function weeklyState(supabase, businessId, { now = Date.now() } = {}) {
  const today = laDateString(new Date(now)), closed = closedWeekStart(today), open = mondayOf(today);
  const [targets, actuals, events, members, flaggedEmployers, flaggedTargets] = await Promise.all([
    targetRows(supabase, businessId), actualRows(supabase, businessId),
    supabase.from('sales_weekly_events').select('id, kind, week_start, detail, by_user, origin, at, undone_at').eq('business_id', businessId).order('at', { ascending: false }).limit(50).then(must),
    loadMembers(supabase, businessId),
    selectAllPages(() => supabase.from('sales_opportunities').select('id').eq('business_id', businessId).eq('fortune_500', true).order('id')),
    selectAllPages(() => supabase.from('sales_targets').select('id').eq('business_id', businessId).eq('fortune_500', true).order('id')),
  ]);
  const name = id => members.find(m => m.userId === id)?.firstName || null;
  const show = e => (e ? { id: e.id, at: e.at, by: e.origin === 'system' ? 'the scheduler' : name(e.by_user) || 'a member', week_start: e.week_start, detail: e.detail, undone: !!e.undone_at } : null);
  const lastImport = events.find(e => e.kind === 'import_targets') || null, lastList = events.find(e => e.kind === 'import_fortune500') || null, lastTyped = events.find(e => e.kind === 'type_actual') || null;
  const list = events.find(e => e.kind === 'import_fortune500' && !e.undone_at) || null;
  const onFile = week => Object.fromEntries(TYPED_MEASURES.map(m => { const r = actuals.find(a => day(a.week_start) === week && a.measure === m); return [m, r ? { value: r.value == null ? null : Number(r.value), source: r.source } : null]; }));
  return reply(200, {
    weeks: targets.length, weeks_with_actuals: new Set(actuals.map(a => day(a.week_start))).size, first_week: targets[0] ? day(targets[0].week_start) : null, last_week: targets.length ? day(targets[targets.length - 1].week_start) : null,
    last_import: show(lastImport), can_undo_import: !!lastImport && !lastImport.undone_at, last_write: show(events.find(e => e.kind === 'write_actuals')),
    closed_week: closed, closed_week_rows: actuals.filter(a => day(a.week_start) === closed).length,
    fortune500: { list: list ? list.detail?.rows ?? 0 : null, unmatched: list ? list.detail?.unmatched ?? 0 : null, flagged: flaggedEmployers.length + flaggedTargets.length, last_import: show(list), can_undo: !!lastList && !lastList.undone_at },
    typed: { weeks: [{ week_start: open, word: 'This week', values: onFile(open) }, { week_start: closed, word: 'Last week', values: onFile(closed) }], measures: TYPED_MEASURES.map(m => ({ measure: m, label: MEASURE_WORD[m] })), last: show(lastTyped), can_undo: !!lastTyped && !lastTyped.undone_at },
  });
}

// GET goals/weekly-targets/export.csv (Viewer): the file's shape back out, targets + every actual on file. No event.
export async function exportCsv(supabase, businessId) {
  const [targets, actuals] = await Promise.all([targetRows(supabase, businessId), actualRows(supabase, businessId)]);
  return exportTargetsCsv(targets, actuals);
}

const send = (res, r) => res.status(r.status).json(r.body);
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: pendingError(e) }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const ownerOnly = (fn, refusal = 'The workspace owner imports the weekly targets') => req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: refusal }));

export const weeklyStateRoute = guard(req => weeklyState(getSupabase(), req.params.businessId));
export const gaugesRoute = guard(req => loadGauges(getSupabase(), req.params.businessId, { week: req.query.week || null }));
export const importTargetsRoute = guard(ownerOnly(req => importTargets(getSupabase(), who(req))));
// The undo of a set week moves a figure a formula built on: the plan regenerates behind it (goalsEngine imports this module).
export const undoImportRoute = guard(ownerOnly(async req => {
  const r = await undoEvent(getSupabase(), { ...who(req), eventId: req.params.id });
  if (r.status === 200 && r.body.kind === 'week_set') (await import('./goalsEngine.js')).regenerateSoon(req.params.businessId, { userId: req.auth.user.id, trigger: 'week undo' });
  return r;
}));
export const typeActualsRoute = guard(ownerOnly(req => typeActuals(getSupabase(), who(req)), 'The workspace owner types the actuals'));
export const importFortune500Route = guard(ownerOnly(req => importFortune500(getSupabase(), who(req)), 'The workspace owner imports the Fortune 500 list'));
export const writeNowRoute = guard(req => writeWeekActuals(getSupabase(), { ...who(req), weekStart: req.body?.week || null, confirm: req.body?.confirm === true, only: req.body?.only ?? null, origin: 'manual' }));
export const decisionRoute = guard(ownerOnly(req => setDecision(getSupabase(), who(req)), 'The workspace owner types the decision'));
export async function exportCsvRoute(req, res) {
  try {
    const csv = await exportCsv(getSupabase(), req.params.businessId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="weekly_targets_${laDateString()}.csv"`);
    res.send(csv);
  } catch (e) { res.status(500).json({ error: pendingError(e) }); }
}
