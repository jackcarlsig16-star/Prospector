import { toDate, yearGoal, weeksLeft, paceOf, outlook, yearRow, yearFigures, rollup, monthOfWeek, monthWord, quarterOfWeek, quarterNo, rampWord, phaseOf } from './goalViews';
import { yearToDate } from './yearToDate';
import { SCORECARD_DEFAULTS, addDays } from './weeklyTargets';

// goals-loop-v1 Stage 4 - the §7 math on a plan that starts on Monday 4 January 2027 and whose week 52 begins on
// 27 December and ends in 2028.
const week = (week_start, phase, quarter, target, actual = null) => ({ week_start, phase, quarter, target, actual });
const SERIES = [
  week('2026-12-07', 'history', 'History', null, 5),
  week('2026-12-14', 'ramp', 'Dec 2026', 2, 1),
  week('2026-12-21', 'ramp', 'Dec 2026', 2, null),
  week('2026-12-28', 'ramp', 'Dec 2026', 2, 3),
  week('2027-01-04', 'plan', 'Q1 2027', 4, 6),
  week('2027-01-11', 'plan', 'Q1 2027', 5, null),
  week('2027-01-18', 'plan', 'Q1 2027', 6, 2),
  week('2027-01-25', 'plan', 'Q1 2027', 7, 1),
  week('2027-04-05', 'plan', 'Q2 2027', 10, null),
  week('2027-12-27', 'plan', 'Q4 2027', 12, null),
];
const NOW = '2027-01-25';

test('to date: the weeks that carry a target up to the running one, ramp weeks left out; a week with no actual adds nothing and is counted', () => {
  expect(toDate(SERIES, NOW)).toEqual({ target: 22, actual: 9, weeks: 4, missing: 1 });
  expect(toDate(SERIES, '2026-12-28')).toEqual({ target: null, actual: null, weeks: 0, missing: 0 });
  expect(yearGoal(SERIES)).toBe(44);
  expect(yearGoal(SERIES.slice(0, 4))).toBeNull();
});

test('pace: the mean of the last n closed weeks WITH a figure - a gap is skipped, never a zero; the running week is not read', () => {
  expect(paceOf(SERIES, 8, NOW)).toEqual({ value: (5 + 1 + 3 + 6 + 2) / 5, weeks: 5 });
  expect(paceOf(SERIES, 2, NOW)).toEqual({ value: 4, weeks: 2 });
  expect(paceOf(SERIES, 3, '2027-01-18')).toEqual({ value: (1 + 3 + 6) / 3, weeks: 3 });
  expect(paceOf(SERIES, 8, '2026-12-07')).toEqual({ value: null, weeks: 0 });
  expect(paceOf(SERIES, 0, NOW)).toEqual({ value: null, weeks: 0 });
});

test('weeks left: the plan rows after the running week, counted across the year end', () => {
  expect(weeksLeft(SERIES, NOW)).toBe(2);
  expect(weeksLeft(SERIES, '2027-12-20')).toBe(1);
  expect(weeksLeft(SERIES, '2027-12-27')).toBe(0);
  expect(weeksLeft(SERIES, '2026-12-14')).toBe(6);
  const full = Array.from({ length: 52 }, (_, i) => week(addDays('2027-01-04', 7 * i), 'plan', 'Q1 2027', 1));
  expect(full[51].week_start).toBe('2027-12-27');
  expect(weeksLeft(full, '2027-12-13')).toBe(2);
});

test('outlook: projected = actual + pace × weeks left; gap against the goal; needed per week never under 0 and nothing at 0 weeks left', () => {
  expect(outlook({ goal: 100, actual: 40, pace: 5, left: 10 })).toEqual({ projected: 90, gap: -10, needed: 6 });
  expect(outlook({ goal: 30, actual: 40, pace: 5, left: 10 })).toEqual({ projected: 90, gap: 60, needed: 0 });
  expect(outlook({ goal: 100, actual: 40, pace: 5, left: 0 })).toEqual({ projected: 40, gap: -60, needed: null });
  expect(outlook({ goal: 100, actual: 40, pace: null, left: 10 })).toEqual({ projected: null, gap: null, needed: 6 });
  expect(outlook({ goal: null, actual: 40, pace: 5, left: 10 })).toEqual({ projected: 90, gap: null, needed: null });
  expect(outlook({ goal: 100, actual: null, pace: 5, left: 10 })).toEqual({ projected: null, gap: null, needed: null });
});

test('a year row puts the pieces together; a typed annual goal stands over the sum of the weeks', () => {
  const row = yearRow(SERIES, { asOf: NOW, window: 8, left: weeksLeft(SERIES, NOW) });
  expect(row).toEqual({ goal: 44, goal_to_date: 22, actual_to_date: 9, delta: -13, pace: 3.4, pace_weeks: 5, missing: 1, projected: 15.8, gap: -28.2, needed: 17.5 });
  expect(yearRow(SERIES, { asOf: NOW, window: 8, left: 2, goal: 100 }).needed).toBe(45.5);
  const before = yearRow(SERIES, { asOf: '2026-12-28', window: 8, left: 6 });
  expect([before.goal_to_date, before.actual_to_date, before.delta, before.pace, before.projected, before.needed]).toEqual([null, null, null, 3, 18, 7.3]);
  expect(yearFigures({ goal: 10, goalToDate: 4, actual: null, left: 5 })).toEqual({ goal: 10, goal_to_date: 4, actual_to_date: null, delta: null, pace: null, pace_weeks: 0, missing: 0, projected: null, gap: null, needed: null });
});

test('rollups: a week sits in the month and quarter of its Thursday; ramp weeks are in their month, labelled, and in no quarter', () => {
  expect([monthOfWeek('2026-12-28'), monthOfWeek('2027-01-04'), monthOfWeek('2027-03-29')]).toEqual(['2026-12', '2027-01', '2027-04']);
  expect(monthWord('2026-12')).toBe('Dec 2026');
  const months = rollup(SERIES, p => monthOfWeek(p.week_start));
  expect(months.map(m => [m.key, m.weeks, m.ramp_weeks, m.target, m.actual, m.delta])).toEqual([
    ['2026-12', 4, 3, 6, 9, 3], ['2027-01', 4, 0, 22, 9, -13], ['2027-04', 1, 0, 10, null, null], ['2027-12', 1, 0, 12, null, null],
  ]);
  expect(months.map(rampWord)).toEqual(['ramp · 3 of 4 weeks', null, null, null]);
  expect(rampWord({ weeks: 3, ramp_weeks: 3 })).toBe('ramp');
  const quarters = rollup(SERIES, quarterOfWeek);
  expect(quarters.map(q => [q.key, q.target, q.actual])).toEqual([['Q1 2027', 22, 9], ['Q2 2027', 10, null], ['Q4 2027', 12, null]]);
  expect([quarterNo('Q3 2027'), quarterNo('Dec 2026')]).toEqual([3, null]);
  expect([phaseOf({ label: 'Actual' }), phaseOf({ label: 'Ramp' }), phaseOf({ label: 'W4' }), phaseOf({ label: 'W4', phase: 'ramp' })]).toEqual(['history', 'ramp', 'plan', 'ramp']);
});

test('to date agrees with Home › Overview’s "to date" row on the same weeks', () => {
  const target = (w, label, emails) => ({ week_start: w, label, quarter: 'Q1 2027', emails_delivered: emails });
  const targets = [target('2026-12-28', 'Ramp', 300), target('2027-01-04', 'W1', 300), target('2027-01-11', 'W2', 320), target('2027-01-18', 'W3', 340)];
  const actuals = [{ week_start: '2026-12-28', measure: 'emails_delivered', value: 250 }, { week_start: '2027-01-04', measure: 'emails_delivered', value: 310 }];
  const current = '2027-01-18', live = 90;
  const scorecard = yearToDate({ targets, actuals, thisWeek: { measures: [{ measure: 'emails_delivered', value: live }], gauges: [] }, current, settings: SCORECARD_DEFAULTS }).gauges.find(g => g.key === 'Y6');
  const stored = new Map(actuals.map(a => [a.week_start, a.value]));
  const series = targets.map(t => ({ week_start: t.week_start, phase: phaseOf(t), quarter: t.quarter, target: t.emails_delivered, actual: t.week_start === current ? live : stored.get(t.week_start) ?? null }));
  const mine = toDate(series, current);
  expect([mine.actual, mine.target, mine.missing]).toEqual([scorecard.actual, scorecard.target, scorecard.missing]);
  expect([mine.actual, mine.target]).toEqual([400, 960]);
});
