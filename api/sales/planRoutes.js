import { getSupabase, isDate, laMonday, addDays } from './goalsShared.js';
import { liveStageEvents } from './stageEvents.js';
import { hasRole } from '../lib/requireAuth.js';
import { writeSettings } from './settingsEvents.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { laDateString } from './laDate.js';
import { hasPii } from './scrubText.js';
import { loadMembers } from './teamEmails/send.js';
import { accountFunnel } from './accountFunnel.js';
import { loadAccountFunnelRows, forgetFunnel } from './accountFunnelRoutes.js';
import { loadWeekly } from './weeklyRoutes.js';
import { weekEnded, YEAR_WEEKS } from './weeklyMetrics.js';
import { saveTarget, targetsFor } from './goalsReportRoutes.js';
import { logFlow } from './flowEvents.js';
import { buildPlanEmail, PLAN_VERSIONS } from './teamEmails/planEmail.js';
import { RECORD_TABLE, ownerPerson } from './companyFields.js';
import { UNCLASSIFIED_WORD } from '../../src/constants/verticals.js';
import { loadVerticals } from './verticals.js';
import { loadLeads } from './owners.js';
import { buildPlan, verticalCard, funnelToDate, outcomeToDate, measureOf, measureList, childPeriods, splitEven, yearPeriod, todosForGoal, classifyRecords, leadOf, attachesTo,
  LEVELS, CHILD_LEVEL, MEASURE_KINDS, OUTCOME_KEY, DEFAULT_TOLERANCE_PCT, TOLERANCE_MAX_PCT, STATUS_WORD, STATUS_GLYPH, WEEK_FUNNEL_NOTE, NOT_FORECAST } from './planMath.js';

// company-plan-v1 Stage 1 (C1, C2, C5; rulings 1, 4, 6) - the plan's routes, all under /api/sales/:businessId/goals/plan
// (salesGate: a Viewer reads, a Member writes; the rules below narrow that):
//   GET    plan?year=                 the lines in tree order with their to-date, pace and status · the owners × verticals card
//   POST   plan                       add a line (a vertical's line whose measure matches a company-wide goal is put
//                                     under it; `split` splits the new line's quarters in the same call)
//   PATCH  plan/:id                   edit a line (parent_id moves a vertical's line under a matching goal, or out)
//   POST   plan/:id/archive|restore   archive, never delete (the lines under it go with it and come back with it)
//   POST   plan/:id/split             its quarters, months or weeks; a Scorecard measure's weeks WRITE the Scorecard's
//                                     weekly goals through saveTarget, once per week; a funnel measure stops at the month
//   POST   plan/:id/confirm           "+1 confirmed" on a count-you-confirm outcome    POST plan/:id/done   yes / no by a date
//   POST   plan/events/:id/undo       take a confirmation back
//   GET    plan/:id/events            the line's notes      GET  plan/:id/todos       the to-dos on Today that move it (Q6)
//   PUT    plan/settings              the On-pace tolerance (owner)
//   PATCH  plan/vertical              a record's typed vertical (the override of the derived one)
// WHO WRITES (ruling 6): the workspace owner edits every line; a member edits only the lines they own and may add
// lines under those - never a line's owner, never a line that is not theirs; a Viewer writes nothing. Every change is
// one sales_plan_goal_events row. "To date" has no input anywhere: it is read (planMath.js). Nothing is seeded.
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NAME_MAX = 200, OBSTACLE_MAX = 140, NOTE_MAX = 300;
// C4: what Prospector does for a line - the owner picks per line; the chips open the feature.
export const HOW_FEATURES = [
  { id: 'today_verbs', label: 'Today verbs' }, { id: 'visitor_auto_add', label: 'Visitor auto-add' }, { id: 'fathom_intake', label: 'Fathom intake' },
  { id: 'friday_email', label: 'Friday email' }, { id: 'weekly_funnel_email', label: 'Weekly funnel email' }, { id: 'scout', label: 'Scout' },
];
export const TOLERANCE_PENDING_ERROR = 'Run supabase/migrations/20261205_company_plan_v1_stage1b.sql first (the plan tolerance and the vertical change log are not set up)';
// The reads the plan imports (tests swap them): the account funnel's companies, the three record tables, the registry.
export const planReads = {
  companies: async (supabase, businessId) => accountFunnel(await loadAccountFunnelRows(supabase, businessId)), records: loadAccountFunnelRows, weekly: loadWeekly,
  today: async (...a) => (await import('./todayRoutes.js')).loadToday(...a),
};
const roleOf = (req, businessId) => (hasRole(req, businessId, 'owner') ? 'owner' : hasRole(req, businessId, 'member') ? 'member' : 'viewer');
const canEdit = (role, userId, goal) => role === 'owner' || (role === 'member' && !!goal.owner_user_id && goal.owner_user_id === userId);
const NOT_YOURS = 'Only the workspace owner or the member who owns this line can change it';

// The tolerance lives on sales_settings.plan_tolerance_pct; empty = the shipped default. Before its migration has run
// the read is the default and says pending.
const missing = e => ['42703', 'PGRST204'].includes(e?.code) || /plan_tolerance_pct/.test(String(e?.message || ''));
export async function loadTolerance(supabase, businessId) {
  const r = await supabase.from('sales_settings').select('plan_tolerance_pct').eq('business_id', businessId).maybeSingle();
  if (r.error && missing(r.error)) return { pct: DEFAULT_TOLERANCE_PCT, set: false, pending: true };
  const v = must(r)?.plan_tolerance_pct;
  return { pct: v == null ? DEFAULT_TOLERANCE_PCT : Number(v), set: v != null };
}

const liveGoals = (supabase, businessId, year) => selectAllPages(() => { const q = supabase.from('sales_plan_goals').select('*').eq('business_id', businessId).is('archived_at', null); return (year ? q.eq('year', year) : q).order('created_at').order('id'); });
const goalEvents = async (supabase, businessId, ids) => {
  const by = new Map();
  for (let i = 0; i < ids.length; i += 100) for (const e of await selectAllPages(() => supabase.from('sales_plan_goal_events').select('id, goal_id, kind, note, by_user, at, undone_at').eq('business_id', businessId).in('goal_id', ids.slice(i, i + 100)).order('at').order('id'))) {
    if (!by.has(e.goal_id)) by.set(e.goal_id, []);
    by.get(e.goal_id).push(e);
  }
  return by;
};
const weekOfYear = today => Math.floor((Date.parse(`${laMonday(today)}T00:00:00Z`) - Date.parse(`${laMonday(`${today.slice(0, 4)}-01-04`)}T00:00:00Z`)) / (7 * 864e5)) + 1;

// Everything the lines read from, loaded once: the account funnel's companies, the registry's weekly series back to the
// first Scorecard line that has opened (never more than a year of weeks), and the Scorecard's goals for the week rows.
async function planContext(supabase, businessId, goals, { now, tolerancePct, names, funnel = true }) {
  const today = laDateString(new Date(now));
  const scored = goals.filter(g => g.measure_kind === 'scorecard');
  const opened = scored.map(g => g.period_start).filter(d => d <= today).sort()[0];
  const span = opened ? Math.min(YEAR_WEEKS, Math.round((Date.parse(laMonday(today)) - Date.parse(laMonday(opened))) / (7 * 864e5)) + 1) : 0;
  const weekStarts = [...new Set(scored.filter(g => g.level === 'week').map(g => g.period_start))];
  const [verticals, leads, companies, weekly, weekGoals, events] = await Promise.all([
    loadVerticals(supabase, businessId), loadLeads(supabase, businessId), funnel ? planReads.companies(supabase, businessId) : [],
    span ? planReads.weekly(supabase, businessId, { span, now }) : null,
    targetsFor(supabase, businessId, 'week', weekStarts),
    goalEvents(supabase, businessId, goals.map(g => g.id)),
  ]);
  if (weekly && weekly.status !== 200) throw new Error(weekly.body.error);
  return { today, tolerancePct, companies, weekly: new Map((weekly?.body.metrics || []).map(m => [m.key, m])), weekGoals, events, names, verticals, leads };
}

export async function loadPlan(supabase, businessId, { year = null, now = Date.now(), role = 'viewer', userId = null } = {}) {
  const today = laDateString(new Date(now));
  const y = year == null || year === '' ? Number(today.slice(0, 4)) : Number(year);
  if (!Number.isInteger(y) || y < 2026 || y > 2100) return reply(400, { error: 'year must be a year from 2026' });
  const [goals, tolerance, members] = await Promise.all([liveGoals(supabase, businessId, y), loadTolerance(supabase, businessId), loadMembers(supabase, businessId)]);
  const names = new Map(members.map(m => [m.userId, m.firstName || 'A member']));
  const ctx = await planContext(supabase, businessId, goals, { now, tolerancePct: tolerance.pct, names });
  const byId = new Map(goals.map(g => [g.id, g]));
  const rows = buildPlan(goals, ctx).map(r => ({ ...r, can_edit: canEdit(role, userId, byId.get(r.id)) }));
  const vision = rows.find(r => r.vision) || null;
  return reply(200, {
    year: y, today, week_of_year: weekOfYear(today), tolerance: { ...tolerance, max: TOLERANCE_MAX_PCT, label: 'tolerance' },
    vision: vision ? { id: vision.id, text: vision.name, can_edit: vision.can_edit, updated_at: vision.updated_at } : null,
    goals: rows.filter(r => !r.vision), verticals: verticalCard(rows, ctx.companies, { year: y, today, verticals: ctx.verticals, leads: ctx.leads, names }),
    members: members.filter(m => m.role !== 'viewer').map(m => ({ user_id: m.userId, name: m.firstName || 'A member', role: m.role })),
    measures: measureList(), how_features: HOW_FEATURES, vertical_words: { ...ctx.verticals.VERTICAL_WORD, ...UNCLASSIFIED_WORD }, vertical_options: ctx.verticals.VERTICALS, status_words: STATUS_WORD, status_glyphs: STATUS_GLYPH,
    can: { add_goal: role === 'owner', set_tolerance: role === 'owner', set_vertical: role !== 'viewer' },
    wording: { to_date: "Every 'to date' is read from the Scorecard or the Funnel, never typed.", week_funnel: WEEK_FUNNEL_NOTE, not_forecast: NOT_FORECAST },
  });
}

// GET plan/lines (Viewer+): the measured company lines of this year and next, names only - what "Counts toward" on a
// to-do picks from. Nothing is computed.
export async function planLines(supabase, businessId, { now = Date.now() } = {}) {
  const year = Number(laDateString(new Date(now)).slice(0, 4));
  const goals = (await liveGoals(supabase, businessId, null)).filter(g => [year, year + 1].includes(g.year) && g.level === 'company' && g.measure_kind), { VERTICAL_WORD } = await loadVerticals(supabase, businessId);
  return reply(200, { lines: goals.sort((a, b) => a.year - b.year || String(a.created_at).localeCompare(String(b.created_at))).map(g => ({ id: g.id, year: g.year, name: g.name, vertical_word: g.vertical ? VERTICAL_WORD[g.vertical] : null })) });
}

// GET plan/pulse (Viewer+), C7 / P35: the current week's row of this year's lead goal (leadOf: the company-wide goal
// first) - its current month, quarter or the goal itself when no narrower row exists - read exactly as the page reads
// it. null when there is no goal, so Home keeps today's tiles.
export async function planPulse(supabase, businessId, { now = Date.now() } = {}) {
  const today = laDateString(new Date(now));
  const goals = await liveGoals(supabase, businessId, Number(today.slice(0, 4)));
  const first = leadOf(goals.filter(g => g.level === 'company' && !g.parent_id && g.measure_kind));
  if (!first) return reply(200, { pulse: null });
  const chain = [first];
  for (let i = 0; i < chain.length; i++) chain.push(...goals.filter(g => g.parent_id === chain[i].id && g.level !== 'company'));
  const [tolerance, members] = await Promise.all([loadTolerance(supabase, businessId), loadMembers(supabase, businessId)]);
  const rows = buildPlan(chain, await planContext(supabase, businessId, chain, { now, tolerancePct: tolerance.pct, names: new Map(members.map(m => [m.userId, m.firstName || 'A member'])), funnel: chain[0].measure_kind === 'funnel' }));
  const current = rows.filter(r => r.current);
  const row = ['week', 'month', 'quarter', 'company'].map(level => current.find(r => r.level === level)).find(Boolean) || rows[0];
  return reply(200, { pulse: { goal: { id: first.id, name: first.name }, row, year: first.year, today } });
}

// C5: what the monthly snapshot keeps of the plan - every year that has a line, as the page reads it that day. null
// when there is no plan. A failure here never costs the funnel its snapshot.
export async function planSnapshot(supabase, businessId, { now = Date.now() } = {}) {
  try {
    const years = [...new Set((await liveGoals(supabase, businessId, null)).map(g => g.year))].sort();
    const out = [];
    for (const year of years) { const r = await loadPlan(supabase, businessId, { year, now }); if (r.status === 200) out.push({ year, today: r.body.today, week_of_year: r.body.week_of_year, vision: r.body.vision?.text || null, tolerance_pct: r.body.tolerance.pct, goals: r.body.goals, verticals: r.body.verticals }); }
    return out.length ? { years: out } : null;
  } catch (e) { console.error('[plan] snapshot:', e.message); return null; }
}

// The year the monthly email is about, as the snapshot keeps it: this year when it has a line, else the next year that
// has one (before the plan year opens), else the latest. null when there is no plan.
export async function planForEmail(supabase, businessId, { now = Date.now() } = {}) {
  const years = (await planSnapshot(supabase, businessId, { now }))?.years.filter(y => y.goals.length) || [];
  const thisYear = Number(laDateString(new Date(now)).slice(0, 4));
  return years.find(y => y.year === thisYear) || years.find(y => y.year > thisYear) || years[years.length - 1] || null;
}
// GET goals/plan/email?version=internal|investor (Member+): the email as it would be sent - subject, HTML, text. Reads only.
export async function planEmailPreview(supabase, businessId, { version = 'internal', now = Date.now() } = {}) {
  if (!PLAN_VERSIONS.includes(version)) return reply(400, { error: `version must be ${PLAN_VERSIONS.join(' or ')}` });
  const plan = await planForEmail(supabase, businessId, { now });
  if (!plan) return reply(404, { error: 'The plan has no line yet' });
  return reply(200, buildPlanEmail(plan, { version }));
}

// ── Writes ──────────────────────────────────────────────────────────────────
const text = (v, max, what) => {
  if (v == null || v === '') return { value: null };
  if (typeof v !== 'string') return { error: `${what} must be text` };
  const t = v.trim().replace(/\s+/g, ' ');
  if (t.length > max) return { error: `${what} must be at most ${max} characters` };
  if (hasPii(t)) return { error: `${what} can't hold an email address or phone number` };
  return { value: t || null };
};
const numberOrNull = v => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
const logEvent = async (supabase, { businessId, goalId, kind, before = {}, after = {}, note = null, userId, now, undoOf = null }) => must(await supabase.from('sales_plan_goal_events')
  .insert({ business_id: businessId, goal_id: goalId, kind, before, after, note, by_user: userId, at: new Date(now).toISOString(), ...(undoOf ? { undo_of: undoOf } : {}) }).select('id, kind, at').single());
const findGoal = async (supabase, businessId, id, { archived = false } = {}) => {
  if (!UUID.test(String(id || ''))) return null;
  const g = must(await supabase.from('sales_plan_goals').select('*').eq('business_id', businessId).eq('id', id).maybeSingle());
  return g && (archived || !g.archived_at) ? g : null;
};
const checkHow = how => (Array.isArray(how) && how.every(h => HOW_FEATURES.some(f => f.id === h)) && new Set(how).size === how.length ? null : `how must be a list of ${HOW_FEATURES.map(f => f.id).join(', ')}`);
// A week row never holds a target: a Scorecard measure's lives in the Scorecard (split writes it), a funnel measure has none.
const weekTargetRefusal = (level, measureKind) => (level !== 'week' ? null : measureKind === 'scorecard' ? "A Scorecard measure's week goal lives in the Scorecard - split the month to write it" : measureKind === 'funnel' ? WEEK_FUNNEL_NOTE : null);

// A top-level vertical line and the company-wide goal it shares a measure with find each other: the line goes under the
// goal, one 'edit' event each. wide: the goals to attach to (a new company goal takes only its own matches; the one-time
// pass hands in none and every live company-wide goal is tried, the earliest typed first).
export async function attachVerticalLines(supabase, { businessId, year, userId, wide = null, now = Date.now() }) {
  const goals = await liveGoals(supabase, businessId, year), at = new Date(now).toISOString();
  const moved = [];
  for (const line of goals.filter(g => g.level === 'company' && !g.parent_id && g.vertical)) {
    const up = (wide || goals).find(w => attachesTo(line, w));
    if (!up) continue;
    must(await supabase.from('sales_plan_goals').update({ parent_id: up.id, updated_at: at }).eq('business_id', businessId).eq('id', line.id).select('id'));
    await logEvent(supabase, { businessId, goalId: line.id, kind: 'edit', before: { parent_id: null }, after: { parent_id: up.id }, note: `Now under “${up.name}” (same measure)`.slice(0, NOTE_MAX), userId, now });
    moved.push({ id: line.id, name: line.name, under: { id: up.id, name: up.name } });
  }
  return moved;
}

// POST plan { year, name, parent_id?, level?, measure_kind?, measure_key?, vertical?, owner_user_id?, period_start?,
// period_end?, target?, how?, obstacle?, note?, split? }. No parent + no measure = the vision line (one a year, the
// owner's). split { mode, values? } splits the new company line's quarters in the same call (splitGoal's own rules).
export async function createGoal(supabase, { businessId, userId, role, body = {}, now = Date.now() }) {
  const allowed = ['year', 'name', 'parent_id', 'level', 'measure_kind', 'measure_key', 'vertical', 'owner_user_id', 'period_start', 'period_end', 'target', 'how', 'obstacle', 'note', 'split'];
  const unknown = Object.keys(body).find(k => !allowed.includes(k));
  if (unknown) return reply(400, { error: `unknown field: ${unknown}` });
  if (role === 'viewer') return reply(403, { error: NOT_YOURS });
  const name = text(body.name, NAME_MAX, 'name'), obstacle = text(body.obstacle, OBSTACLE_MAX, 'obstacle'), note = text(body.note, NOTE_MAX, 'note');
  for (const t of [name, obstacle, note]) if (t.error) return reply(400, { error: t.error });
  if (!name.value) return reply(400, { error: 'name is required' });
  const parent = body.parent_id ? await findGoal(supabase, businessId, body.parent_id) : null;
  if (body.parent_id && !parent) return reply(404, { error: 'The line above is gone - reload' });
  if (parent && !parent.measure_kind) return reply(400, { error: 'The vision line has no lines under it' });
  if (role !== 'owner' && !(parent && canEdit(role, userId, parent))) return reply(403, { error: 'A member adds lines under the lines they own; the workspace owner adds the rest' });
  const year = parent ? parent.year : Number(body.year);
  if (!Number.isInteger(year) || year < 2026 || year > 2100) return reply(400, { error: 'year must be a year from 2026' });
  const kind = parent ? parent.measure_kind : body.measure_kind ?? null;
  const key = parent ? parent.measure_key : kind && OUTCOME_KEY[kind] ? OUTCOME_KEY[kind] : body.measure_key ?? null;
  if (parent && ((body.measure_kind && body.measure_kind !== kind) || (body.measure_key && body.measure_key !== key))) return reply(400, { error: 'A line under another is measured the same way as the line above it' });
  if (kind && (!MEASURE_KINDS.includes(kind) || !measureOf({ measure_kind: kind, measure_key: key }))) return reply(400, { error: 'measure_kind and measure_key must name a measure from the list' });
  const vertical = body.vertical ?? (parent ? parent.vertical : null), { VERTICALS } = await loadVerticals(supabase, businessId);
  if (vertical != null && !VERTICALS.includes(vertical)) return reply(400, { error: `vertical must be one of ${VERTICALS.join(', ')}` });
  const level = body.level || (parent ? CHILD_LEVEL[parent.level] : 'company');
  if (!LEVELS.includes(level)) return reply(400, { error: `level must be one of ${LEVELS.join(', ')}` });
  let period;
  if (!parent) {
    if (level !== 'company') return reply(400, { error: 'A quarter, a month or a week sits under a line - send parent_id' });
    period = { start: body.period_start || yearPeriod(year).start, end: body.period_end || yearPeriod(year).end };
    if (!kind) {
      if (vertical || body.target != null) return reply(400, { error: 'The vision line is a sentence - no measure, no target, no vertical' });
      const has = must(await supabase.from('sales_plan_goals').select('id').eq('business_id', businessId).eq('year', year).is('parent_id', null).is('measure_kind', null).is('archived_at', null));
      if (has.length) return reply(409, { error: `${year} already has its vision line - edit it` });
    }
  } else if (level === 'company') {
    // Q2: a vertical owner's line is a child of the matching company line - same measure, its own vertical.
    if (parent.level !== 'company' || parent.parent_id) return reply(400, { error: "A vertical's line sits under a company line" });
    if (!body.vertical || parent.vertical) return reply(400, { error: "A vertical's line names its vertical" });
    period = { start: parent.period_start, end: parent.period_end };
  } else {
    if (level !== CHILD_LEVEL[parent.level]) return reply(400, { error: `Under a ${parent.level} line comes a ${CHILD_LEVEL[parent.level] || 'nothing'}` });
    if (body.vertical && body.vertical !== parent.vertical) return reply(400, { error: 'A period line keeps the vertical of the line above it' });
    const p = childPeriods(parent).find(x => x.start === body.period_start);
    if (!p) return reply(400, { error: `period_start must open one of: ${childPeriods(parent).map(x => x.start).join(', ')}` });
    period = { start: p.start, end: p.end };
  }
  if (!isDate(period.start) || !isDate(period.end) || period.start > period.end || Number(period.start.slice(0, 4)) !== year) return reply(400, { error: `period_start and period_end must be days of ${year}, in order` });
  const target = body.target ?? null;
  if (!numberOrNull(target)) return reply(400, { error: 'target must be a number >= 0 or empty' });
  if (target != null && weekTargetRefusal(level, kind)) return reply(400, { error: weekTargetRefusal(level, kind) });
  if (target != null && kind === 'outcome_date') return reply(400, { error: 'A yes / no line has a date, not a target' });
  const how = body.how ?? [];
  if (checkHow(how)) return reply(400, { error: checkHow(how) });
  const split = body.split ?? null;
  if (split) {
    if (level !== 'company' || !kind || kind === 'outcome_date') return reply(400, { error: 'Only a new goal line with a count or a rate is split across quarters here' });
    if (!['even', 'typed'].includes(split.mode)) return reply(400, { error: 'split.mode must be even or typed' });
    if (split.mode === 'even' && target == null) return reply(400, { error: 'Type a target to split it evenly' });
    if (split.mode === 'typed' && !(Array.isArray(split.values) && split.values.length === 4 && split.values.every(numberOrNull))) return reply(400, { error: 'split.values must be 4 numbers (or empty), one per quarter' });
  }
  let owner = role === 'owner' ? body.owner_user_id ?? (parent ? parent.owner_user_id : null) : userId;
  if (role !== 'owner' && body.owner_user_id && body.owner_user_id !== userId) return reply(403, { error: "A member can't name another owner" });
  if (owner && !(await ownerPerson(supabase, businessId, owner))) return reply(400, { error: 'owner_user_id must be a Member of this workspace' });
  owner = owner || null;
  // A vertical's line typed at the top level goes under the company-wide goal with its measure, when there is one.
  const under = parent || (kind && vertical ? (await liveGoals(supabase, businessId, year)).find(w => attachesTo({ level, year, vertical, measure_kind: kind, measure_key: key, period_start: period.start, period_end: period.end }, w)) : null) || null;
  const at = new Date(now).toISOString();
  const row = must(await supabase.from('sales_plan_goals').insert({
    business_id: businessId, year, parent_id: under?.id || null, level, name: name.value, measure_kind: kind, measure_key: key, vertical, owner_user_id: owner,
    period_start: period.start, period_end: period.end, target, how, obstacle: obstacle.value, created_by: userId, created_at: at, updated_at: at,
  }).select('*').single());
  await logEvent(supabase, { businessId, goalId: row.id, kind: 'create', after: { name: row.name, target: row.target, owner_user_id: row.owner_user_id, ...(under ? { parent_id: under.id } : {}) }, note: note.value, userId, now });
  // ...and a new company-wide goal takes the top-level vertical lines already typed on its measure.
  const lines = !under && kind && !vertical && level === 'company' ? await attachVerticalLines(supabase, { businessId, year, userId, wide: [row], now }) : [];
  const out = { goal: row, attached_under: under && !parent ? { id: under.id, name: under.name } : null, attached_lines: lines };
  if (!split) return reply(201, out);
  // The line is saved either way; a split that fails says so beside it.
  const s = await splitGoal(supabase, { businessId, userId, role, id: row.id, body: split, now });
  return reply(201, s.status === 200 ? { ...out, split: { mode: s.body.mode, level: s.body.level, children: s.body.children } } : { ...out, split: null, split_error: s.body.error });
}

// PATCH plan/:id { name?, target?, owner_user_id?, how?, obstacle?, note?, parent_id?, expect_updated_at? }. A line's
// measure, vertical and period are fixed once it exists (archive it and add another). Its place is not: the workspace
// owner moves a vertical's line under a company-wide goal with the same measure and period, or out to stand alone.
export async function updateGoal(supabase, { businessId, userId, role, id, body = {}, now = Date.now() }) {
  const allowed = ['name', 'target', 'owner_user_id', 'how', 'obstacle', 'note', 'parent_id', 'expect_updated_at'];
  const unknown = Object.keys(body).find(k => !allowed.includes(k));
  if (unknown) return reply(400, { error: `unknown field: ${unknown}` });
  const goal = await findGoal(supabase, businessId, id);
  if (!goal) return reply(404, { error: 'That line is gone - reload' });
  if (!canEdit(role, userId, goal)) return reply(403, { error: NOT_YOURS });
  if (body.expect_updated_at && body.expect_updated_at !== goal.updated_at) return reply(409, { error: 'This line changed since you opened it - reload', goal });
  const patch = {};
  if ('name' in body) { const t = text(body.name, NAME_MAX, 'name'); if (t.error || !t.value) return reply(400, { error: t.error || 'name is required' }); patch.name = t.value; }
  if ('obstacle' in body) { const t = text(body.obstacle, OBSTACLE_MAX, 'obstacle'); if (t.error) return reply(400, { error: t.error }); patch.obstacle = t.value; }
  const note = text(body.note, NOTE_MAX, 'note');
  if (note.error) return reply(400, { error: note.error });
  if ('target' in body) {
    if (!goal.measure_kind) return reply(400, { error: 'The vision line has no target' });
    if (!numberOrNull(body.target)) return reply(400, { error: 'target must be a number >= 0 or empty' });
    if (body.target != null && weekTargetRefusal(goal.level, goal.measure_kind)) return reply(400, { error: weekTargetRefusal(goal.level, goal.measure_kind) });
    if (body.target != null && goal.measure_kind === 'outcome_date') return reply(400, { error: 'A yes / no line has a date, not a target' });
    patch.target = body.target;
  }
  if ('how' in body) { if (checkHow(body.how)) return reply(400, { error: checkHow(body.how) }); patch.how = body.how; }
  if ('owner_user_id' in body && (body.owner_user_id ?? null) !== (goal.owner_user_id ?? null)) {
    if (role !== 'owner') return reply(403, { error: "Only the workspace owner changes a line's owner" });
    if (body.owner_user_id && !(await ownerPerson(supabase, businessId, body.owner_user_id))) return reply(400, { error: 'owner_user_id must be a Member of this workspace' });
    patch.owner_user_id = body.owner_user_id || null;
  }
  let moveNote = null;
  if ('parent_id' in body && (body.parent_id ?? null) !== (goal.parent_id ?? null)) {
    if (role !== 'owner') return reply(403, { error: 'Only the workspace owner moves a line under another goal' });
    if (goal.level !== 'company' || !goal.vertical) return reply(400, { error: "Only a vertical's line moves; a quarter, a month or a week stays under its line" });
    const up = body.parent_id ? await findGoal(supabase, businessId, body.parent_id) : null;
    if (body.parent_id && !up) return reply(404, { error: 'The line above is gone - reload' });
    if (up && !attachesTo(goal, up)) return reply(400, { error: "A vertical's line sits under a company-wide goal with the same measure and period" });
    patch.parent_id = up?.id || null;
    moveNote = up ? `Now under “${up.name}”` : 'Now its own line';
  }
  const changed = Object.keys(patch).filter(k => JSON.stringify(patch[k]) !== JSON.stringify(goal[k] ?? null) && !(k === 'target' && patch[k] != null && goal[k] != null && Number(patch[k]) === Number(goal[k])));
  if (!changed.length && !note.value) return reply(200, { goal, unchanged: true });
  const set = Object.fromEntries(changed.map(k => [k, patch[k]]));
  const row = changed.length ? must(await supabase.from('sales_plan_goals').update({ ...set, updated_at: new Date(now).toISOString() }).eq('business_id', businessId).eq('id', goal.id).select('*').single()) : goal;
  const kind = changed.includes('target') ? 'target' : changed.includes('owner_user_id') ? 'assign' : 'edit';
  const event = await logEvent(supabase, { businessId, goalId: goal.id, kind, before: Object.fromEntries(changed.map(k => [k, goal[k] ?? null])), after: set, note: note.value || (changed.includes('parent_id') ? moveNote.slice(0, NOTE_MAX) : null), userId, now });
  return reply(200, { goal: row, event });
}

// POST plan/:id/archive | restore. The lines under it carry the same stamp, so a restore brings back exactly those.
export async function archiveGoal(supabase, { businessId, userId, role, id, restore = false, now = Date.now() }) {
  const goal = await findGoal(supabase, businessId, id, { archived: true });
  if (!goal) return reply(404, { error: 'That line is gone - reload' });
  if (!canEdit(role, userId, goal)) return reply(403, { error: NOT_YOURS });
  if (restore ? !goal.archived_at : !!goal.archived_at) return reply(409, { error: restore ? 'That line is not archived' : 'That line is already archived' });
  const all = must(await supabase.from('sales_plan_goals').select('id, parent_id, archived_at').eq('business_id', businessId).eq('year', goal.year));
  const under = [goal.id];
  for (let i = 0; i < under.length; i++) under.push(...all.filter(g => g.parent_id === under[i] && (restore ? g.archived_at === goal.archived_at : !g.archived_at)).map(g => g.id));
  const at = new Date(now).toISOString();
  must(await supabase.from('sales_plan_goals').update({ archived_at: restore ? null : at, updated_at: at }).eq('business_id', businessId).in('id', under).select('id'));
  const event = await logEvent(supabase, { businessId, goalId: goal.id, kind: restore ? 'restore' : 'archive', before: { archived_at: goal.archived_at }, after: { archived_at: restore ? null : at, lines: under.length }, userId, now });
  return reply(200, { id: goal.id, archived: !restore, lines: under.length, event });
}

// POST plan/:id/split { mode: 'even' | 'typed', values?: [number | null, ...], note? } - the line's quarters, months or
// weeks. Nothing is forced: a typed value may be empty (a gap row). Weeks always split evenly from the month (P26).
// A week of a Scorecard measure stores no number here - its goal is written to the Scorecard through saveTarget, once;
// a week that has ended is left as it was. A week of a funnel measure has no goal at all (ruling 1).
export async function splitGoal(supabase, { businessId, userId, role, id, body = {}, now = Date.now() }) {
  const goal = await findGoal(supabase, businessId, id);
  if (!goal) return reply(404, { error: 'That line is gone - reload' });
  if (!canEdit(role, userId, goal)) return reply(403, { error: NOT_YOURS });
  const measure = measureOf(goal), level = CHILD_LEVEL[goal.level];
  if (!measure || !level || measure.kind === 'outcome_date') return reply(400, { error: 'This line has nothing to split' });
  const periods = childPeriods(goal), mode = body.mode;
  if (!['even', 'typed'].includes(mode)) return reply(400, { error: 'mode must be even or typed' });
  if (level === 'week' && mode !== 'even') return reply(400, { error: 'Weeks are always split evenly from the month' });
  const note = text(body.note, NOTE_MAX, 'note');
  if (note.error) return reply(400, { error: note.error });
  const weekFunnel = level === 'week' && measure.kind === 'funnel', weekScore = level === 'week' && measure.kind === 'scorecard';
  let values;
  if (mode === 'typed') {
    if (!Array.isArray(body.values) || body.values.length !== periods.length || !body.values.every(numberOrNull)) return reply(400, { error: `values must be ${periods.length} numbers (or empty), one per ${level}` });
    values = body.values;
  } else {
    if (goal.target == null && !weekFunnel) return reply(400, { error: 'Type a target on this line before splitting it evenly' });
    values = splitEven(goal.target == null ? null : Number(goal.target), periods.length, measure.adds);
  }
  const today = laDateString(new Date(now)), at = new Date(now).toISOString();
  const existing = must(await supabase.from('sales_plan_goals').select('*').eq('business_id', businessId).eq('parent_id', goal.id).eq('level', level).is('archived_at', null));
  const children = [], written = [], skipped = [];
  for (const [i, p] of periods.entries()) {
    const stored = weekFunnel || weekScore ? null : values[i];
    if (weekScore) {
      if (weekEnded(p.start, today)) skipped.push(p.start);
      else {
        const r = await saveTarget(supabase, { businessId, userId, body: { period: 'week', period_start: p.start, metric_key: measure.goal_key, goal: values[i] }, today });
        if (r.status !== 200) return reply(r.status, { error: `${p.name}: ${r.body.error}`, written });
        written.push({ week_start: p.start, goal: values[i] });
      }
    }
    const have = existing.find(c => c.period_start === p.start);
    children.push(have
      ? (Number(have.target ?? NaN) === Number(stored ?? NaN) || (have.target == null && stored == null) ? have : must(await supabase.from('sales_plan_goals').update({ target: stored, updated_at: at }).eq('business_id', businessId).eq('id', have.id).select('*').single()))
      : must(await supabase.from('sales_plan_goals').insert({ business_id: businessId, year: goal.year, parent_id: goal.id, level, name: p.name, measure_kind: goal.measure_kind, measure_key: goal.measure_key, vertical: goal.vertical,
        owner_user_id: goal.owner_user_id, period_start: p.start, period_end: p.end, target: stored, how: [], created_by: userId, created_at: at, updated_at: at }).select('*').single()));
  }
  must(await supabase.from('sales_plan_goals').update({ split: mode, updated_at: at }).eq('business_id', businessId).eq('id', goal.id).select('id'));
  const event = await logEvent(supabase, { businessId, goalId: goal.id, kind: 'split', before: { split: goal.split }, after: { split: mode, level, values: weekFunnel ? [] : values, weekly_goals_written: written.length, weeks_ended: skipped.length }, note: note.value, userId, now });
  return reply(200, { children, level, mode, weekly_goals: weekScore ? { written, skipped_ended: skipped } : null, note: weekFunnel ? WEEK_FUNNEL_NOTE : null, event });
}

// POST plan/:id/confirm { note? } - "+1 confirmed" (P27), an event on the line the count belongs to (its company line).
// POST plan/:id/done { done } - a yes / no line is done, or not.
const sourceLine = async (supabase, businessId, goal) => { let g = goal; while (g.level !== 'company' && g.parent_id) { const up = await findGoal(supabase, businessId, g.parent_id); if (!up) break; g = up; } return g; };
export async function confirmGoal(supabase, { businessId, userId, role, id, body = {}, now = Date.now() }) {
  const goal = await findGoal(supabase, businessId, id);
  if (!goal) return reply(404, { error: 'That line is gone - reload' });
  if (goal.measure_kind !== 'outcome_confirm') return reply(400, { error: 'Only a count you confirm takes a confirmation - every other number is read' });
  const line = await sourceLine(supabase, businessId, goal);
  if (!canEdit(role, userId, line) && !canEdit(role, userId, goal)) return reply(403, { error: NOT_YOURS });
  const note = text(body.note, NOTE_MAX, 'note');
  if (note.error) return reply(400, { error: note.error });
  return reply(201, { event: await logEvent(supabase, { businessId, goalId: line.id, kind: 'confirm', after: { confirmed: 1 }, note: note.value, userId, now }), goal_id: line.id });
}
export async function markDone(supabase, { businessId, userId, role, id, body = {}, now = Date.now() }) {
  const goal = await findGoal(supabase, businessId, id);
  if (!goal) return reply(404, { error: 'That line is gone - reload' });
  if (goal.measure_kind !== 'outcome_date') return reply(400, { error: 'Only a yes / no line is marked done - every other status is read' });
  if (!canEdit(role, userId, goal)) return reply(403, { error: NOT_YOURS });
  if (typeof body.done !== 'boolean') return reply(400, { error: 'done must be true or false' });
  const set = { status_override: body.done ? 'done' : null };
  if (set.status_override === (goal.status_override ?? null)) return reply(200, { goal, unchanged: true });
  const row = must(await supabase.from('sales_plan_goals').update({ ...set, updated_at: new Date(now).toISOString() }).eq('business_id', businessId).eq('id', goal.id).select('*').single());
  return reply(200, { goal: row, event: await logEvent(supabase, { businessId, goalId: goal.id, kind: 'done', before: { status_override: goal.status_override ?? null }, after: set, userId, now }) });
}
export async function undoEvent(supabase, { businessId, userId, role, eventId, now = Date.now() }) {
  if (!UUID.test(String(eventId || ''))) return reply(404, { error: 'event not found' });
  const ev = must(await supabase.from('sales_plan_goal_events').select('*').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev) return reply(404, { error: 'event not found' });
  if (ev.kind !== 'confirm') return reply(409, { error: 'Only a confirmation is taken back here - edit the line to change anything else' });
  if (ev.undone_at) return reply(409, { error: 'already undone' });
  const goal = await findGoal(supabase, businessId, ev.goal_id, { archived: true });
  if (!goal || !(canEdit(role, userId, goal) || ev.by_user === userId)) return reply(403, { error: NOT_YOURS });
  must(await supabase.from('sales_plan_goal_events').update({ undone_at: new Date(now).toISOString(), undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  return reply(200, { undone: ev.id, event: await logEvent(supabase, { businessId, goalId: ev.goal_id, kind: 'undo', before: { confirmed: 1 }, after: { confirmed: 0 }, userId, now, undoOf: ev.id }) });
}

export async function listEvents(supabase, { businessId, id }) {
  const goal = await findGoal(supabase, businessId, id, { archived: true });
  if (!goal) return reply(404, { error: 'That line is gone - reload' });
  const [events, members] = await Promise.all([selectAllPages(() => supabase.from('sales_plan_goal_events').select('id, kind, before, after, note, by_user, at, undone_at').eq('business_id', businessId).eq('goal_id', goal.id).order('at', { ascending: false }).order('id')), loadMembers(supabase, businessId)]);
  const names = new Map(members.map(m => [m.userId, m.firstName || 'A member']));
  return reply(200, { events: events.map(({ by_user, ...e }) => ({ ...e, by: names.get(by_user) || 'A former member' })) });
}

// GET plan/:id/todos (Q6): the to-dos on Today that move this line - the ones linked to it first, then by rule.
export async function goalTodos(supabase, { businessId, id, now = Date.now() }) {
  const goal = await findGoal(supabase, businessId, id);
  if (!goal) return reply(404, { error: 'That line is gone - reload' });
  const [verticals, today, rows, stageMoves] = await Promise.all([loadVerticals(supabase, businessId), planReads.today(supabase, businessId, { now }), planReads.records(supabase, businessId),
    selectAllPages(() => supabase.from('sales_opportunity_events').select('id, opportunity_id, event_type, from_stage, to_stage, changed_at').eq('business_id', businessId).eq('event_type', 'stage_change').order('changed_at').order('id')).then(liveStageEvents)]);
  const shown = today.view.groups.flatMap(g => g.rows);
  const list = todosForGoal(goal, shown, { links: new Map(today.todos.map(t => [t.id, { link_type: t.link_type, link_id: t.link_id }])), records: classifyRecords({ ...rows, stageMoves, verticals }), verticals });
  // P33: the line's own number on each weekday of its current week (a week row: that week) - the same readers over one
  // day. A Scorecard measure has no daily series, so its tiles read empty rather than a second computation.
  const day0 = laDateString(new Date(now)), monday = goal.level === 'week' ? goal.period_start : laMonday(day0);
  const measure = measureOf(goal);
  const companies = measure?.kind === 'funnel' ? await planReads.companies(supabase, businessId) : [];
  const confirms = measure?.kind === 'outcome_confirm' ? (await goalEvents(supabase, businessId, [(await sourceLine(supabase, businessId, goal)).id])).values().next().value || [] : [];
  const days = [0, 1, 2, 3, 4].map(i => { const d = addDays(monday, i), one = { ...goal, period_start: d, period_end: d };
    return { day: d, today: d === day0, value: d > day0 ? null : measure?.kind === 'funnel' ? funnelToDate(companies, one, day0).value : measure?.kind === 'outcome_confirm' ? outcomeToDate(confirms, one).value : null }; });
  return reply(200, { goal_id: goal.id, days, n: list.length, linked: list.filter(t => t.counts === 'linked').length, todos: list.map(t => ({ key: t.key, id: t.id, text: t.text, verb: t.verb || null, company: t.company ? { type: t.company.type, id: t.company.id, name: t.company.name } : null, owner_user_id: t.owner_user_id || null, due: t.due || null, counts: t.counts, why: t.why })) });
}

// PUT plan/settings { tolerance_pct } (Owner; empty = back to the shipped default).
export async function saveSettings(supabase, { businessId, userId = null, body = {} }) {
  const v = body.tolerance_pct;
  if (Object.keys(body).some(k => k !== 'tolerance_pct') || !(v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= TOLERANCE_MAX_PCT))) return reply(400, { error: `tolerance_pct is a number from 0 to ${TOLERANCE_MAX_PCT}, or empty` });
  if ((await loadTolerance(supabase, businessId)).pending) return reply(503, { error: TOLERANCE_PENDING_ERROR, migration_pending: true });
  await writeSettings(supabase, { businessId, userId, set: { plan_tolerance_pct: v } });
  return reply(200, { tolerance: await loadTolerance(supabase, businessId) });
}

// PATCH plan/vertical { type, id, vertical | null, expect? } (Member): the typed override of a record's derived vertical
// (Q3) - it wins over the category and the industry; null gives the record back to the derivation. One flow event, so
// the record's Activity shows it and its Undo takes it back.
export async function setVertical(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const { type, id } = body, vertical = body.vertical ?? null, { VERTICALS, VERTICAL_WORD } = await loadVerticals(supabase, businessId);
  if (!RECORD_TABLE[type] || !UUID.test(String(id || ''))) return reply(400, { error: 'type and id must name a record' });
  if (vertical != null && !VERTICALS.includes(vertical)) return reply(400, { error: `vertical must be one of ${VERTICALS.join(', ')}, or empty` });
  const table = RECORD_TABLE[type];
  const rec = must(await supabase.from(table).select('id, vertical, vertical_via').eq('business_id', businessId).eq('id', id).maybeSingle());
  if (!rec) return reply(404, { error: 'That record is not in this workspace' });
  // A vertical a fill wrote (it carries a via) is not a typed one: typing over it drops the via, Undo puts both back.
  const before = rec.vertical ?? null, was = { vertical: before, vertical_via: rec.vertical_via ?? null };
  if ('expect' in body && (body.expect ?? null) !== before) return reply(409, { error: 'The vertical changed since you opened this - reload', vertical: before });
  if (before === vertical && !was.vertical_via) return reply(200, { type, id, vertical, unchanged: true });
  must(await supabase.from(table).update({ vertical, vertical_via: null }).eq('business_id', businessId).eq('id', id).select('id'));
  try {
    const event = await logFlow(supabase, { businessId, recordType: type, recordId: id, kind: 'vertical_set', text: `Vertical: ${before ? VERTICAL_WORD[before] : 'derived'} → ${vertical ? VERTICAL_WORD[vertical] : 'derived'}`, prev: was, set: { vertical, vertical_via: null }, byUser: userId, now: new Date(now) });
    forgetFunnel(businessId);
    return reply(200, { type, id, vertical, event: { id: event.id, at: event.at } });
  } catch (e) {
    must(await supabase.from(table).update(was).eq('business_id', businessId).eq('id', id).select('id'));
    if (/sales_flow_events_kind_check|violates check constraint/.test(e.message)) return reply(503, { error: TOLERANCE_PENDING_ERROR, migration_pending: true });
    return reply(e.status || 500, { error: e.message });
  }
}

const route = (fn, args) => async (req, res) => {
  try { const r = await fn(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, role: roleOf(req, req.params.businessId), body: req.body || {}, ...args(req) }); res.status(r.status).json(r.body); }
  catch (e) { res.status(500).json({ error: e.message }); }
};
export async function planRoute(req, res) {
  try { const r = await loadPlan(getSupabase(), req.params.businessId, { year: req.query.year, role: roleOf(req, req.params.businessId), userId: req.auth.user.id }); res.status(r.status).json(r.body); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
export const createGoalRoute = route(createGoal, () => ({}));
export const updateGoalRoute = route(updateGoal, req => ({ id: req.params.id }));
export const archiveGoalRoute = route(archiveGoal, req => ({ id: req.params.id }));
export const restoreGoalRoute = route(archiveGoal, req => ({ id: req.params.id, restore: true }));
export const splitGoalRoute = route(splitGoal, req => ({ id: req.params.id }));
export const confirmGoalRoute = route(confirmGoal, req => ({ id: req.params.id }));
export const markDoneRoute = route(markDone, req => ({ id: req.params.id }));
export const undoEventRoute = route(undoEvent, req => ({ eventId: req.params.id }));
export const listEventsRoute = route(listEvents, req => ({ id: req.params.id }));
export const goalTodosRoute = route(goalTodos, req => ({ id: req.params.id }));
const read = fn => async (req, res) => { try { const r = await fn(getSupabase(), req.params.businessId); res.status(r.status).json(r.body); } catch (e) { res.status(500).json({ error: e.message }); } };
export const planLinesRoute = read(planLines);
export async function planEmailPreviewRoute(req, res) {
  if (!hasRole(req, req.params.businessId, 'member')) return res.status(403).json({ error: 'Members only' });
  try { const r = await planEmailPreview(getSupabase(), req.params.businessId, { version: req.query.version ? String(req.query.version) : 'internal' }); res.status(r.status).json(r.body); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
export const planPulseRoute = read(planPulse);
export const setVerticalRoute = route(setVertical, () => ({}));
export async function saveSettingsRoute(req, res) {
  if (!hasRole(req, req.params.businessId, 'owner')) return res.status(403).json({ error: 'Only the workspace owner sets the tolerance' });
  try { const r = await saveSettings(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} }); res.status(r.status).json(r.body); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
