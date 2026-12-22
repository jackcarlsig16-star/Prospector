import { hasRole } from '../lib/requireAuth.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { getSupabase } from './goalsShared.js';
import { laDateString } from './laDate.js';
import { weeklyReads, weekBody, targetRows, actualRows, pendingError } from './weeklyTargets.js';
import { categoryReads, categoryReader, categoryStored } from './categoryScorecard.js';
import { CARD_ROWS } from './mondayCard.js';
import { FUNNEL_MEASURES } from './planMath.js';
import { mondayOf, addDays, toCsv, MEASURE_WORD } from '../../src/utils/weeklyTargets.js';
import { CATEGORY_MEASURES, CATEGORY_MEASURE_WORD, channelTable } from '../../src/utils/categoryScorecard.js';
import { goalRow, goalWord, isAssumption } from '../../src/utils/goalSettings.js';
import {
  VIEW_WINDOWS, YEAR_FIELDS, YEAR_EXPORT_HEADER, COMPANY_PLAN_WORD, phaseOf, toDate, weeksLeft, paceOf, yearRow, yearFigures, rollup, rampWord,
  monthOfWeek, monthWord, quarterOfWeek, quarterNo,
} from '../../src/utils/goalViews.js';

// goals-loop-v1 Stage 4 (D6, D7) - the Year, Quarter and Month windows of Home › Goals: reads of the plan grid, nothing
// stored, nothing written.
//   GET goals/views?window=month|quarter|year&owner=<user id>   (Viewer; another member's rows: the workspace owner)
//   Team  the business rows: the Monday card's measures by week (sales_weekly_targets against sales_weekly_actuals,
//         the running week live), summed by period. To date follows Home › Overview's "to date" row to the unit: the
//         same weeks, and for covered lives, Fortune 500 and strategic partners the same to-date columns.
//   Me    the channels a member owns (sales_channels.owner_user_id): their six measures summed, by the same weeks.
//   year     one row per measure - annual goal · goal to date · actual to date · delta · pace · projected year end ·
//            gap · needed per week - and the channel table (lives target · signed · projected)
//   quarter  the quarter sums, each quarter's milestone as the owner typed it (quarter_milestone_q1 … q4) and ONE
//            line for the company plan's quarter rows (Stage 0 ruling 12)
//   month    targets · actuals · delta by month, ramp months labelled
// 0 Apollo, 0 Claude.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const YEAR_INPUT_KEYS = ['goal_lives', 'goal_floor', 'meetings_partner_discount', 'lives_per_signed_employer'];
export const PARTNERS_ROW = { key: 'strategic_partners', label: 'Strategic partners signed', column: 'strategic_partners_to_date' };
// The two measures whose week row also keeps a to-date column: the Year view reads the goal to date from it.
const TO_DATE_COLUMN = { lives_signed: 'lives_to_date', fortune500_reached: 'fortune500_to_date' };
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const day = v => String(v || '').slice(0, 10);
const num = v => (v == null ? null : Number(v));
const sumOf = list => list.reduce((s, v) => (v == null ? s : (s || 0) + Number(v)), null);

// The company plan's quarter rows as one line: "company plan: meetings 8 · 8 · 8 · 7".
export function companyPlanLine(planGoals = [], year) {
  const groups = new Map();
  for (const g of planGoals) {
    if (g.level !== 'quarter' || g.target == null || g.vertical || Number(g.year) !== Number(year)) continue;
    const k = `${g.measure_kind}:${g.measure_key}`;
    if (!groups.has(k)) groups.set(k, { word: (FUNNEL_MEASURES[g.measure_key] || g.name || '').toLowerCase(), rows: [] });
    groups.get(k).rows.push(g);
  }
  const said = [...groups.values()].map(g => `${g.word} ${g.rows.sort((a, b) => day(a.period_start).localeCompare(day(b.period_start))).map(r => Number(r.target).toLocaleString('en-US')).join(' · ')}`);
  return said.length ? `${COMPANY_PLAN_WORD}: ${said.join('; ')}` : null;
}

// The body, pure. targets / actuals = every stored weekly row; thisWeek = weekBody() of the running week; goal =
// { key: { value, basis } }; category = { reader, channels } once the channel rows are read (the year's channel table
// and every Me view need them); owner = the member whose channels stand for the rows, or null for the business.
export function viewsBody({ window, today, targets = [], actuals = [], thisWeek, settings, goal = {}, category = null, owner = null, planGoals = [] }) {
  const current = mondayOf(today), rows = [...targets].sort((a, b) => day(a.week_start).localeCompare(day(b.week_start)));
  const weeks = rows.map(r => ({ week_start: day(r.week_start), phase: phaseOf(r), quarter: r.quarter ?? null, row: r }));
  const stored = new Map(actuals.map(a => [`${day(a.week_start)}|${a.measure}`, num(a.value)]));
  const live = new Map([...(thisWeek?.measures || []), ...(thisWeek?.plan_measures || [])].map(m => [m.measure, m.value ?? null]));
  const businessActual = (w, m) => (w > current ? null : w === current ? live.get(m) ?? null : stored.get(`${w}|${m}`) ?? null);
  const businessSeries = (measure, column) => weeks.map(w => ({ week_start: w.week_start, phase: w.phase, quarter: w.quarter, target: num(w.row[column]), actual: businessActual(w.week_start, measure) }));

  const C = category?.channels || channelTable([]), R = category?.reader || null;
  const owned = owner ? C.live.filter(ch => ch.owner_user_id === owner) : [];
  const channelSeries = (keys, m) => weeks.map(w => ({
    week_start: w.week_start, phase: w.phase, quarter: w.quarter, target: sumOf(keys.map(k => R.target(k, m, w.week_start))),
    actual: w.week_start > current ? null : keys.reduce((s, k) => s + (R.actual(k, m, w.week_start).value || 0), 0),
  }));
  const lines = owner
    ? CATEGORY_MEASURES.map(m => ({ key: m, label: CATEGORY_MEASURE_WORD[m], series: channelSeries(owned.map(ch => ch.key), m) }))
    : CARD_ROWS.map(([m, column]) => ({ key: m, label: MEASURE_WORD[m], column, series: businessSeries(m, column) }));
  const carries = column => rows.some(r => r[column] != null);
  const shown = lines.filter(l => owner || l.series.some(p => p.target != null || p.actual != null) || (window === 'year' && carries(TO_DATE_COLUMN[l.key])));
  const left = weeksLeft(weeks, current), paceWindow = Number(settings?.rate_weeks) || 0;
  const head = { window, today, week_start: current, scope: { owner, channels: owner ? owned.map(ch => ch.name) : null }, weeks: weeks.length, measures: shown.map(l => ({ key: l.key, label: l.label })) };

  if (window !== 'year') {
    const keyOf = window === 'month' ? p => monthOfWeek(p.week_start) : quarterOfWeek;
    const rolled = shown.map(l => [l.key, new Map(rollup(l.series, keyOf).map(p => [p.key, p]))]);
    const order = rollup(weeks.map(w => ({ week_start: w.week_start, phase: w.phase, quarter: w.quarter, target: null, actual: null })), keyOf);
    const periods = order.map(p => {
      const no = window === 'quarter' ? quarterNo(p.key) : null;
      return {
        key: p.key, label: window === 'month' ? monthWord(p.key) : p.key, weeks: p.weeks, ramp: rampWord(p),
        cells: Object.fromEntries(rolled.map(([k, by]) => { const c = by.get(p.key); return [k, { target: c.target, actual: c.actual, delta: c.delta }]; })),
        ...(no ? { milestone: goal[`quarter_milestone_q${no}`]?.value || null } : {}),
      };
    }).filter(p => window === 'quarter' || Object.values(p.cells).some(c => c.target != null || c.actual != null));
    const planYear = weeks.find(w => w.phase === 'plan') ? addDays(weeks.find(w => w.phase === 'plan').week_start, 3).slice(0, 4) : today.slice(0, 4);
    return { ...head, periods, ...(window === 'quarter' ? { company_plan: companyPlanLine(planGoals, planYear) } : {}) };
  }

  const ctx = { asOf: current, window: paceWindow, left };
  const row = weeks.find(w => w.week_start === current)?.row || null, counted = weeks.filter(w => w.phase !== 'ramp').map(w => w.row);
  const lastOf = column => num(counted.filter(r => r[column] != null).pop()?.[column]);
  const gauge = key => thisWeek?.gauges?.find(g => g.key === key) || {};
  const yearRows = shown.map(l => {
    const base = { measure: l.key, label: l.label };
    // Covered lives and Fortune 500 keep a to-date column on the week row: the goal to date is that column's figure
    // for the running week, as on Home › Overview, never a sum of it.
    if (!owner && l.key === 'lives_signed' && carries('lives_to_date')) {
      const t = toDate(businessSeries('lives_signed', 'lives_to_date'), current), typed = num(goal.goal_lives?.value);
      return { ...base, ...yearFigures({ goal: typed ?? lastOf('lives_to_date'), goalToDate: num(row?.lives_to_date), actual: t.actual, from: t.weeks ? t.actual : 0, pace: paceOf(l.series, paceWindow, current), left, missing: t.missing }), goal_from: typed != null ? 'typed' : 'plan', floor: num(goal.goal_floor?.value) };
    }
    if (!owner && l.key === 'fortune500_reached' && carries('fortune500_to_date')) {
      const typed = num(goal.fortune500_year_end?.value);
      return { ...base, ...yearFigures({ goal: typed ?? lastOf('fortune500_to_date'), goalToDate: num(row?.fortune500_to_date), actual: gauge('G4').to_date ?? null, pace: paceOf(l.series, paceWindow, current), left }), goal_from: typed != null ? 'typed' : 'plan' };
    }
    if (!owner && l.key === 'lives_signed' && goal.goal_lives?.value != null) return { ...base, ...yearRow(l.series, { ...ctx, goal: num(goal.goal_lives.value) }), goal_from: 'typed', floor: num(goal.goal_floor?.value) };
    return { ...base, ...yearRow(l.series, ctx), goal_from: 'plan' };
  });
  if (!owner && carries(PARTNERS_ROW.column)) yearRows.push({ measure: PARTNERS_ROW.key, label: PARTNERS_ROW.label, ...yearFigures({ goal: lastOf(PARTNERS_ROW.column), goalToDate: num(row?.[PARTNERS_ROW.column]), actual: gauge('G5').actual ?? null, left }), goal_from: 'plan' });

  const listed = !R ? [] : owner ? owned : C.live;
  const channels = listed.map(ch => {
    const series = channelSeries([ch.key], 'lives'), signed = series.filter(p => p.phase === 'plan' && p.week_start <= current).reduce((s, p) => s + (p.actual || 0), 0);
    const f = yearFigures({ goal: ch.lives_target, actual: signed, pace: paceOf(series, paceWindow, current), left });
    return { channel_key: ch.key, label: ch.name, parent_key: ch.parent_key && listed.some(p => p.key === ch.parent_key) ? ch.parent_key : null, owner_user_id: ch.owner_user_id, modelled: ch.kind === 'partner', lives_target: ch.lives_target, signed, pace: f.pace, projected: f.projected, gap: f.gap };
  });
  const inputs = owner ? [] : YEAR_INPUT_KEYS.map(k => { const r = goalRow(k), v = goal[k]?.value ?? null; return { key: k, name: r.name, word: goalWord(r, v), set: v != null, amber: v != null && isAssumption(r, goal[k]?.basis) }; });
  return { ...head, weeks_left: left, pace_window: paceWindow, plan_weeks: weeks.filter(w => w.phase === 'plan').length, fields: YEAR_FIELDS.map(([key, label]) => ({ key, label })), rows: yearRows, channels, inputs };
}

const goalSettings = async (supabase, businessId) => Object.fromEntries(must(await supabase.from('sales_goal_settings').select('key, value, basis').eq('business_id', businessId)).filter(r => r.value != null).map(r => [r.key, { value: r.value, basis: r.basis || null }]));
const quarterGoals = (supabase, businessId) => selectAllPages(() => supabase.from('sales_plan_goals').select('id, year, level, name, vertical, measure_kind, measure_key, target, period_start').eq('business_id', businessId).eq('level', 'quarter').is('archived_at', null).order('id'));

export async function loadGoalViews(supabase, businessId, { window = 'year', owner = null, now = Date.now() } = {}) {
  if (window === 'week' || !VIEW_WINDOWS.includes(window)) return reply(400, { error: `window must be one of ${VIEW_WINDOWS.filter(w => w !== 'week').join(', ')}` });
  const today = laDateString(new Date(now)), needsChannels = !!owner || window === 'year';
  const [inputs, targets, actuals, goal, planGoals] = await Promise.all([
    weeklyReads.inputs(supabase, businessId, { now }), targetRows(supabase, businessId), actualRows(supabase, businessId), goalSettings(supabase, businessId),
    window === 'quarter' ? quarterGoals(supabase, businessId).catch(() => []) : [],
  ]);
  let category = null;
  if (needsChannels) {
    const [read, channelTargets, channelActuals] = await Promise.all([categoryReads.inputs(supabase, businessId, inputs), categoryStored.targets(supabase, businessId), categoryStored.actuals(supabase, businessId)]);
    category = { channels: read.channels, reader: categoryReader({ inputs: read, targets: channelTargets, actuals: channelActuals, today }) };
  }
  const thisWeek = weekBody({ inputs, targets, actuals, week: mondayOf(today), today, now });
  return reply(200, viewsBody({ window, today, targets, actuals, thisWeek, settings: inputs.settings, goal, category, owner, planGoals }));
}

// The year rows as the Goals export carries them, under the weekly lines: one line a measure, then one a channel.
export async function yearExportCsv(supabase, businessId, { now = Date.now() } = {}) {
  const r = await loadGoalViews(supabase, businessId, { window: 'year', now });
  const b = r.body, pick = (o, k) => o[k] ?? '';
  return toCsv([
    YEAR_EXPORT_HEADER,
    ...b.rows.map(x => ['measure', x.label, ...YEAR_FIELDS.map(([k]) => pick(x, k)), b.weeks_left]),
    ...b.channels.map(c => ['channel', c.label, pick(c, 'lives_target'), '', c.signed, '', pick(c, 'pace'), pick(c, 'projected'), pick(c, 'gap'), '', b.weeks_left]),
  ]);
}

// Who may ask for whose rows: a member their own, the workspace owner anyone's.
export function ownerAsked(req) {
  const owner = req.query.owner ? String(req.query.owner) : null;
  if (!owner) return { owner: null };
  if (!UUID.test(owner)) return { refusal: reply(400, { error: 'owner is a member id' }) };
  if (owner !== req.auth.user.id && !hasRole(req, req.params.businessId, 'owner')) return { refusal: reply(403, { error: 'The workspace owner picks another member' }) };
  return { owner };
}
export async function goalViewsRoute(req, res) {
  try {
    const asked = ownerAsked(req);
    const r = asked.refusal || await loadGoalViews(getSupabase(), req.params.businessId, { window: req.query.window ? String(req.query.window) : 'year', owner: asked.owner });
    res.status(r.status).json(r.body);
  } catch (e) { res.status(e.status || 500).json({ error: pendingError(e) }); }
}
