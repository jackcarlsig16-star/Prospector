import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { loadMembers } from './teamEmails/send.js';
import { weeklyReads, weekBody, targetRows, actualRows, setWeekCells, pendingError, WEEK_CELLS } from './weeklyTargets.js';
import { buildSuggestion } from './targetsSuggest.js';
import { mondayCategories } from './categoryScorecard.js';
import { loadGoalValues, formulaCells, regenerateSoon } from './goalsEngine.js';
import { buildLevers, leverFor, LEVERS, LEVER_KEYS, LEVER_WORD } from './levers.js';
import { mondayOf, closedWeekStart, gaugeColour, gaugePct, basisUnmatched, COLOUR_WORD, MEASURE_WORD } from '../../src/utils/weeklyTargets.js';
import { hasTargetSet, bottleneckOf } from '../../src/utils/mondayReport.js';

// goals-loop-v1 D4 - the Monday card: ONE body for Home › Goals and the Monday email (which prints it read-only with
// one link; the email never writes).
//   last     the week that closed: per measure target · actual · delta · colour word, the channels (folded on the
//            page), the bottleneck line
//   this     the running week: per measure the target that stands and where it came from (typed · formula ·
//            imported), what a typed cell's formula would be, and what today's rates imply (targets-suggest's column)
//   levers   close the gap: each lever's count, the one the bottleneck picks, the one stored when the week was set
//   GET  goals/monday-card         (Viewer)
//   POST goals/monday-card/plan    (Owner)  { values: { column: n }, lever } -> what WOULD change. Nothing is written.
//   POST goals/monday-card/act     (Owner)  the plan's `confirm` -> the typed cells, the lever on the week row and ONE
//                                           'week_set' event; the plan regenerates behind it (a formula builds on a
//                                           typed figure). Undo = POST goals/weekly-targets/events/:id/undo.
// Business targets only (Stage 0 ruling 11): a channel's targets are typed on its own row of the Goals table.
// 0 Apollo, 0 Claude.
export const CARD_ROWS = [
  ['emails_delivered', 'emails_delivered'], ['replies', 'replies_target'], ['first_meetings', 'first_meetings'], ['high_intent_lives', 'high_intent_lives'],
  ['qualified_employers', 'qualified_employers_target'], ['signed_employers', 'signed_employers_target'], ['lives_signed', 'lives_signed_total'],
  ['new_employers_reached', 'new_employers_reached'], ['fortune500_reached', 'fortune500_reached'], ['linkedin_tasks', 'linkedin_tasks'],
];
const IMPLIED = { emails_delivered: 'emails_delivered', replies_target: 'replies', first_meetings: 'first_meetings', high_intent_lives: 'high_intent_lives', lives_signed_total: 'lives_signed_total' };
export const UNDO_SECONDS = 8;
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const day = v => String(v || '').slice(0, 10);
const num = v => (v == null ? null : Number(v));
const fmt = v => (Math.round(Number(v) * 10) / 10).toLocaleString('en-US');
const r1 = x => Math.round(x * 10) / 10;

// One week's rows, pure: the week's body (weekBody) against its target row.
export function cardRows(body, target, settings) {
  const actual = new Map([...body.measures, ...(body.plan_measures || [])].map(m => [m.measure, m]));
  return CARD_ROWS.map(([measure, column]) => {
    const a = actual.get(measure) || {}, t = num(target?.[column]), source = t == null ? null : (target.sources || {})[column] || 'imported';
    const read = t != null && !basisUnmatched(measure, settings), colour = read ? gaugeColour(a.value, t, settings) : 'none';
    return { measure, column, label: MEASURE_WORD[measure], target: t, actual: a.value ?? null, text: a.text || null, delta: t == null || a.value == null ? null : r1(a.value - t), pct: read ? gaugePct(a.value, t) : null, colour, word: colour === 'none' ? null : COLOUR_WORD[colour], source, basis: t == null ? null : (target.basis || {})[column] || null };
  });
}

// The lever the week runs on: the one stored when the week was set, else the one last week's bottleneck picks.
export function chosenLever({ thisTarget, lastBody, lastTarget, settings }) {
  if (thisTarget?.lever && LEVER_KEYS.includes(thisTarget.lever)) return { key: thisTarget.lever, word: LEVER_WORD[thisTarget.lever], source: 'stored' };
  const key = leverFor({ bottleneck: hasTargetSet(lastBody.gauges) ? bottleneckOf(lastBody.gauges) : null, rows: cardRows(lastBody, lastTarget, settings) });
  return key ? { key, word: LEVER_WORD[key], source: 'computed' } : null;
}

// Today's read (todayRoutes): the week's lever and its companies, off one read set.
export async function leverToday(supabase, businessId, { now = Date.now() } = {}) {
  const today = laDateString(new Date(now)), week = mondayOf(today), last = closedWeekStart(today);
  const [inputs, goal, targets, actuals] = await Promise.all([
    weeklyReads.inputs(supabase, businessId, { now }), loadGoalValues(supabase, businessId),
    supabase.from('sales_weekly_targets').select('*').eq('business_id', businessId).in('week_start', [week, last]).then(must),
    supabase.from('sales_weekly_actuals').select('*').eq('business_id', businessId).eq('week_start', last).then(must),
  ]);
  const row = w => targets.find(t => day(t.week_start) === w) || null;
  const lever = chosenLever({ thisTarget: row(week), lastBody: weekBody({ inputs, targets, actuals, week: last, today, now }), lastTarget: row(last), settings: inputs.settings });
  if (!lever) return null;
  const list = buildLevers({ inputs, goal: goal.values, today })[lever.key];
  return { ...lever, week_start: week, says: list.says, unset: list.unset, setting: list.setting, count: list.count, rows: list.rows };
}

export async function loadMondayCard(supabase, businessId, { now = Date.now() } = {}) {
  const today = laDateString(new Date(now)), week = mondayOf(today), last = closedWeekStart(today);
  const [inputs, targets, actuals, goal, members, events] = await Promise.all([
    weeklyReads.inputs(supabase, businessId, { now }), targetRows(supabase, businessId), actualRows(supabase, businessId), loadGoalValues(supabase, businessId), loadMembers(supabase, businessId),
    supabase.from('sales_weekly_events').select('id, kind, week_start, by_user, at, undone_at').eq('business_id', businessId).in('kind', ['week_set', 'decision']).order('at', { ascending: false }).limit(20).then(must),
  ]);
  const row = w => targets.find(t => day(t.week_start) === w) || null, body = w => weekBody({ inputs, targets, actuals, week: w, today, now });
  const lastBody = body(last), thisBody = body(week), lastTarget = row(last), thisTarget = row(week), settings = inputs.settings;
  const lastRows = cardRows(lastBody, lastTarget, settings), set = hasTargetSet(lastBody.gauges), bottleneck = set ? bottleneckOf(lastBody.gauges) : null;
  const typed = thisTarget && Object.values(thisTarget.sources || {}).includes('typed');
  const [categories, formula] = await Promise.all([
    mondayCategories(supabase, businessId, { inputs, week: last, today }).catch(e => ({ error: e.message })),
    typed ? formulaCells(supabase, businessId).catch(() => null) : null,
  ]);
  const implied = buildSuggestion({ inputs, targets, actuals, weekStart: week, today, now });
  const would = formula?.weeks.get(week) || {};
  const lever = chosenLever({ thisTarget, lastBody, lastTarget, settings }), lists = buildLevers({ inputs, goal: goal.values, today });
  const name = id => members.find(m => m.userId === id)?.firstName || 'a former member';
  const lastSet = events.find(e => e.kind === 'week_set' && !e.undone_at && day(e.week_start) === week) || null;
  const lastDecision = events.find(e => e.kind === 'decision') || null;
  return reply(200, {
    today, settings: { green_pct: settings.green_pct, amber_pct: settings.amber_pct, rate_weeks: settings.rate_weeks },
    last: {
      week_start: last, label: lastTarget?.label || null, phase: lastTarget?.phase || null, has_target: set,
      rows: lastRows.filter(r => r.target != null || r.actual != null), bottleneck: bottleneck ? { key: bottleneck.key, line: bottleneck.line } : null,
      channels: categories.error ? { error: categories.error } : { measures: categories.measures, rows: categories.rows },
    },
    this: {
      week_start: week, label: thisTarget?.label || null, phase: thisTarget?.phase || null, has_row: !!thisTarget,
      rows: cardRows(thisBody, thisTarget, settings).map(r => {
        const m = IMPLIED[r.column] ? implied.measures[IMPLIED[r.column]] : null, f = would[r.column];
        return { ...r, editable: WEEK_CELLS.includes(r.column), formula: r.source === 'typed' && f ? f.value : null, implied: m && m.today.value != null ? { value: m.today.value, tag: m.today.tag || null, arithmetic: m.today.arithmetic } : null };
      }),
      set: lastSet ? { at: lastSet.at, by: name(lastSet.by_user), event: lastSet.id } : null,
    },
    implied: { words: implied.words.today, rate_weeks: implied.rate_weeks, window: implied.window, gap: implied.gap?.text || null },
    lever,
    levers: LEVERS.map(l => ({ key: l.key, word: l.word, says: l.says, setting: l.setting, days: lists[l.key].days, unset: lists[l.key].unset, count: lists[l.key].count, chosen: lever?.key === l.key, names: lists[l.key].rows.slice(0, 3).map(r => r.name) })),
    decision: {
      week_start: last, text: lastTarget?.decision_text || null, by: lastTarget?.decision_by ? name(lastTarget.decision_by) : null, at: lastTarget?.decision_at || null, has_row: !!lastTarget,
      undo_event: lastDecision && !lastDecision.undone_at && day(lastDecision.week_start) === last ? lastDecision.id : null,
    },
  });
}

// What was sent, read: { values: { column: number }, lever: key | null | undefined }.
function asked(body) {
  const values = body?.values && typeof body.values === 'object' && !Array.isArray(body.values) ? body.values : {};
  const keys = Object.keys(values);
  if (keys.some(k => !WEEK_CELLS.includes(k))) return { error: `values are keyed by: ${WEEK_CELLS.join(', ')}` };
  if (keys.some(k => !(typeof values[k] === 'number' && Number.isFinite(values[k]) && values[k] >= 0 && values[k] <= 1e9))) return { error: 'A target is a number of 0 or more' };
  const lever = 'lever' in (body || {}) ? body.lever : undefined;
  if (lever != null && !LEVER_KEYS.includes(lever)) return { error: `lever is one of ${LEVER_KEYS.join(', ')}, or empty` };
  if (!keys.length && lever === undefined) return { error: 'Send values, a lever, or both' };
  return { values, lever };
}
const COLUMN_WORD = Object.fromEntries(CARD_ROWS.map(([m, c]) => [c, MEASURE_WORD[m]]));
const weekRow = async (supabase, businessId, week) => must(await supabase.from('sales_weekly_targets').select(`id, sources, lever, ${WEEK_CELLS.join(', ')}`).eq('business_id', businessId).eq('week_start', week).maybeSingle());

export async function planSetWeek(supabase, { businessId, body = {}, now = Date.now() }) {
  const a = asked(body);
  if (a.error) return reply(400, { error: a.error });
  const week = mondayOf(laDateString(new Date(now))), row = await weekRow(supabase, businessId, week);
  if (!row) return reply(409, { error: `The week of ${week} has no target row yet: set the plan’s start on Settings › Plan, or import the weekly targets` });
  const changed = Object.keys(a.values).filter(k => num(row[k]) !== a.values[k] || (row.sources || {})[k] !== 'typed');
  const leverMoves = a.lever !== undefined && (a.lever ?? null) !== (row.lever ?? null);
  const rows = [
    ...changed.map(k => ({ key: k, title: COLUMN_WORD[k], kind: 'typed', from: row[k] == null ? 'not set' : `${fmt(row[k])} · ${(row.sources || {})[k] || 'imported'}`, to: `${fmt(a.values[k])} · typed` })),
    ...(leverMoves ? [{ key: 'lever', title: 'Lever', kind: 'stored', from: row.lever ? LEVER_WORD[row.lever] || row.lever : 'none', to: a.lever ? LEVER_WORD[a.lever] : 'none' }] : []),
  ];
  if (!rows.length) return reply(200, { week_start: week, unchanged: true, rows: [], title: 'Nothing to change: these are the targets and the lever on file.' });
  return reply(200, {
    week_start: week, unchanged: false, rows,
    title: `Set this week: ${changed.length} target${changed.length === 1 ? '' : 's'} typed${leverMoves ? `, lever ${a.lever ? LEVER_WORD[a.lever] : 'none'}` : ''}. A typed target stands over the formula. Undo for ${UNDO_SECONDS} s.`,
    confirm: { week, values: Object.fromEntries(changed.map(k => [k, a.values[k]])), expect: Object.fromEntries(changed.map(k => [k, num(row[k])])), ...(leverMoves ? { lever: a.lever ?? null } : {}) },
  });
}

export async function actSetWeek(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const a = asked(body);
  if (a.error) return reply(400, { error: a.error });
  if (!body.expect || typeof body.expect !== 'object') return reply(400, { error: 'send expect: what monday-card/plan returned' });
  const week = mondayOf(laDateString(new Date(now)));
  if (body.week !== week) return reply(409, { error: 'The week turned over since you looked - reload' });
  return setWeekCells(supabase, { businessId, userId, week, set: a.values, expect: body.expect, lever: a.lever, detail: { card: true }, now });
}

const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(e.status || 500).json({ error: pendingError(e) }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const ownerOnly = fn => req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: 'The workspace owner sets the week’s targets' }));
export const mondayCardRoute = guard(async req => { const r = await loadMondayCard(getSupabase(), req.params.businessId); return r.status === 200 ? reply(200, { ...r.body, can_set: hasRole(req, req.params.businessId, 'owner') }) : r; });
export const planSetWeekRoute = guard(ownerOnly(req => planSetWeek(getSupabase(), who(req))));
export const actSetWeekRoute = guard(ownerOnly(async req => {
  const r = await actSetWeek(getSupabase(), who(req));
  if (r.status === 200 && r.body.applied) regenerateSoon(req.params.businessId, { userId: req.auth.user.id, trigger: `week ${r.body.week_start}` });
  return r;
}));
