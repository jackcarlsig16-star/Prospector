import { addDays } from './weeklyTargets.js';

// goals-loop-v1 Stage 4 (D6, the framework's §7) - the Year / Quarter / Month views of the plan grid, pure. The server
// module api/sales/goalViews.js and Home › Goals import this; nothing here reads a table and no figure is stored: every
// rollup is a sum of weekly cells.
//   a series   one measure by week, oldest first: [{ week_start, phase, quarter, target, actual }]. actual = the stored
//              figure of a closed week, the live count of the running week, null for a week not yet begun or never
//              written.
//   to date    the weeks up to the running one that carry a target and are not ramp weeks (the rule of Home ›
//              Overview's "to date" row, yearToDate.js: a ramp week shows its target and stays out of the year).
export const VIEW_WINDOWS = ['week', 'month', 'quarter', 'year'];
export const VIEW_WORD = { week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year' };
export const YEAR_FIELDS = [['goal', 'Annual goal'], ['goal_to_date', 'Goal to date'], ['actual_to_date', 'Actual to date'], ['delta', 'Delta'], ['pace', 'Pace'], ['projected', 'Projected year end'], ['gap', 'Gap'], ['needed', 'Needed per week']];
export const YEAR_EXPORT_HEADER = ['row', 'name', ...YEAR_FIELDS.map(f => f[0]), 'weeks_left'];
export const RAMP_WORD = 'ramp';
export const COMPANY_PLAN_WORD = 'company plan';
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const QUARTER = /^Q([1-4]) \d{4}$/;
const r1 = x => Math.round(x * 10) / 10;
const add = (sum, v) => (v == null ? sum : (sum || 0) + Number(v));

export const phaseOf = row => row.phase || (row.label === 'Actual' ? 'history' : row.label === 'Ramp' ? 'ramp' : 'plan');
const counts = p => p.target != null && p.phase !== 'ramp';

// Goal to date and actual to date. A counted week with no actual adds nothing and is said in `missing`.
export function toDate(series, asOf) {
  let target = null, actual = 0, weeks = 0, missing = 0;
  for (const p of series) {
    if (p.week_start > asOf || !counts(p)) continue;
    target = add(target, p.target); weeks += 1;
    if (p.actual == null) missing += 1; else actual += Number(p.actual);
  }
  return { target, actual: weeks ? actual : null, weeks, missing };
}
// The year's figure: every counted week, begun or not.
export const yearGoal = series => series.filter(counts).reduce((s, p) => add(s, p.target), null);
// Plan weeks after the running one. They are counted by their rows, so a plan whose week 52 falls past 31 December
// keeps its last weeks.
export const weeksLeft = (weeks, asOf) => weeks.filter(w => w.phase === 'plan' && w.week_start > asOf).length;
// Pace now: the mean of the last `window` closed weeks that carry a figure. A week with none is skipped, never read
// as a zero. -> { value, weeks } (value null when no week has a figure).
export function paceOf(series, window, asOf) {
  const known = window > 0 ? series.filter(p => p.week_start < asOf && p.actual != null).slice(-window) : [];
  return { value: known.length ? known.reduce((s, p) => s + Number(p.actual), 0) / known.length : null, weeks: known.length };
}
// Projected year end = actual to date + pace × weeks left; gap = projected − goal; needed per week = what is left of
// the goal over the weeks left, never under 0, and nothing once no week is left.
export function outlook({ goal, actual, pace, left }) {
  const projected = actual == null || pace == null ? null : r1(actual + pace * left);
  return {
    projected, gap: projected == null || goal == null ? null : r1(projected - goal),
    needed: goal == null || actual == null || left <= 0 ? null : r1(Math.max(0, (goal - actual) / left)),
  };
}
// One line of the Year view. actual = the figure printed; from = what the projection starts on (a year not yet begun
// starts on 0, a figure nobody can count starts on nothing).
export function yearFigures({ goal = null, goalToDate = null, actual = null, from = actual, pace = { value: null, weeks: 0 }, left, missing = 0 }) {
  return {
    goal, goal_to_date: goalToDate, actual_to_date: actual, delta: goalToDate == null || actual == null ? null : r1(actual - goalToDate),
    pace: pace.value == null ? null : r1(pace.value), pace_weeks: pace.weeks, missing, ...outlook({ goal, actual: from, pace: pace.value, left }),
  };
}
export function yearRow(series, { asOf, window, left, goal = yearGoal(series) }) {
  const t = toDate(series, asOf);
  return yearFigures({ goal, goalToDate: t.target, actual: t.actual, from: t.weeks ? t.actual : 0, pace: paceOf(series, window, asOf), left, missing: t.missing });
}

// A week belongs to the month and the quarter its Thursday falls in.
export const monthOfWeek = w => addDays(w, 3).slice(0, 7);
export const monthWord = key => `${MONTH[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
export const quarterOfWeek = p => (p.phase === 'plan' && QUARTER.test(p.quarter || '') ? p.quarter : null);
export const quarterNo = key => Number(QUARTER.exec(key || '')?.[1]) || null;
// The weeks of a series by period, in order: [{ key, weeks, ramp_weeks, target, actual, delta }]. A ramp week's
// figures are in its month (labelled), never in a quarter.
export function rollup(series, keyOf) {
  const out = new Map();
  for (const p of series) {
    const key = keyOf(p);
    if (!key) continue;
    if (!out.has(key)) out.set(key, { key, weeks: 0, ramp_weeks: 0, target: null, actual: null });
    const o = out.get(key);
    o.weeks += 1; if (p.phase === 'ramp') o.ramp_weeks += 1;
    o.target = add(o.target, p.target); o.actual = add(o.actual, p.actual);
  }
  return [...out.values()].map(o => ({ ...o, delta: o.target == null || o.actual == null ? null : r1(o.actual - o.target) }));
}
export const rampWord = p => (!p.ramp_weeks ? null : p.ramp_weeks === p.weeks ? RAMP_WORD : `${RAMP_WORD} · ${p.ramp_weeks} of ${p.weeks} weeks`);
