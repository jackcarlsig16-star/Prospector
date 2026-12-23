import { yearToDate, quarterEnd } from './yearToDate';
import { SCORECARD_DEFAULTS } from './weeklyTargets';

// dashboard-rev-v1 D2 - the "2027 to date" row on a fixture of closed weeks: a summed measure counts only the weeks
// whose row carries a target for it (history rows carry none), a closed week as written plus the running week's live
// count; the to-date columns are the file's own figure for the running week; the year end and the quarter line are
// file values.
const row = (week, label, quarter, over = {}) => ({ week_start: week, label, quarter, first_meetings: null, high_intent_lives: null, emails_delivered: null, fortune500_to_date: null, strategic_partners_to_date: null, lives_to_date: null, ...over });
const TARGETS = [
  row('2026-11-30', 'Actual', 'History'),
  row('2026-12-07', 'Actual', 'History'),
  row('2026-12-14', 'Ramp', 'Dec 2026', { first_meetings: 2, high_intent_lives: 0, emails_delivered: 300, fortune500_to_date: 78, strategic_partners_to_date: 0, lives_to_date: 0 }),
  row('2026-12-21', 'Ramp', 'Dec 2026', { first_meetings: 2, high_intent_lives: 0, emails_delivered: 300, fortune500_to_date: 103, strategic_partners_to_date: 0, lives_to_date: 0 }),
  row('2027-01-04', 'W1', 'Q1 2027', { first_meetings: 4, high_intent_lives: 143220, emails_delivered: 300, fortune500_to_date: 158, strategic_partners_to_date: 0, lives_to_date: 13731 }),
  row('2027-01-11', 'W2', 'Q1 2027', { first_meetings: 4.8, high_intent_lives: 143220, emails_delivered: 300, fortune500_to_date: 188, strategic_partners_to_date: 1, lives_to_date: 28442 }),
  row('2027-03-29', 'W13', 'Q1 2027', { first_meetings: 13, high_intent_lives: 143220, emails_delivered: 600, fortune500_to_date: 500, strategic_partners_to_date: 2, lives_to_date: 255000 }),
  row('2027-12-27', 'W52', 'Q4 2027', { first_meetings: 14.5, high_intent_lives: 143220, emails_delivered: 600, fortune500_to_date: 500, strategic_partners_to_date: 10, lives_to_date: 2400000 }),
];
const actual = (week, measure, value, source = 'read') => ({ week_start: week, measure, value, source });
const ACTUALS = [
  actual('2026-11-30', 'emails_delivered', 110), actual('2026-11-30', 'first_meetings', 5),
  actual('2026-12-14', 'emails_delivered', 250), actual('2026-12-14', 'first_meetings', 1), actual('2026-12-14', 'lives_signed', 0), actual('2026-12-14', 'high_intent_lives', 300000),
  actual('2026-12-21', 'emails_delivered', 280), actual('2026-12-21', 'first_meetings', 2), actual('2026-12-21', 'lives_signed', 1200), actual('2026-12-21', 'high_intent_lives', 250000),
  actual('2027-01-04', 'emails_delivered', 310, 'typed'), actual('2027-01-04', 'lives_signed', 9000), actual('2027-01-04', 'high_intent_lives', 150000),
];
const thisWeek = (over = {}) => ({
  measures: [{ measure: 'emails_delivered', value: 90 }, { measure: 'first_meetings', value: 3 }, { measure: 'lives_signed', value: 800 }, { measure: 'high_intent_lives', value: 100000 }],
  gauges: [{ key: 'G4', actual: 4, to_date: 120, text: null }, { key: 'G5', actual: 1 }],
  ...over,
});
const SET = { ...SCORECARD_DEFAULTS, g2_basis: 'prospector' };
const by = (out, key) => out.gauges.find(g => g.key === key);
const run = (over = {}) => yearToDate({ targets: TARGETS, actuals: ACTUALS, thisWeek: thisWeek(), current: '2027-01-11', settings: SET, ...over });

test('a summed measure: the PLAN weeks with a target, closed weeks as written plus this week live; history and ramp weeks add nothing (goals-loop-v1 L10)', () => {
  const out = run(), emails = by(out, 'Y6'), meetings = by(out, 'Y2');
  expect([emails.actual, emails.target, emails.weeks, emails.missing, emails.from]).toEqual([310 + 90, 600, 2, 0, '2027-01-04']);
  expect([emails.pct, emails.colour]).toEqual([67, 'amber']);
  expect([meetings.actual, meetings.target, meetings.missing]).toEqual([3, 8.8, 1]);
  expect(meetings.colour).toBe('red');
  expect(out.gauges.map(g => g.key)).toEqual(['Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6']);
  expect(out.week_start).toBe('2027-01-11');
});

test('covered lives: the clients signed in the plan\'s weeks against the file\'s to-date figure for this week', () => {
  const lives = by(run(), 'Y1');
  expect([lives.actual, lives.target, lives.pct, lives.colour]).toEqual([9000 + 800, 28442, 34, 'red']);
  expect([lives.label, lives.short, lives.basis]).toEqual(['Covered lives under contract', 'Covered lives', 'sum']);
});

test('the to-date columns are the file\'s figure for the running week, never a sum; "No list yet" stays a state', () => {
  const out = run();
  expect([by(out, 'Y3').actual, by(out, 'Y3').target, by(out, 'Y3').pct, by(out, 'Y3').basis]).toEqual([120, 188, 64, 'to_date']);
  expect([by(out, 'Y4').actual, by(out, 'Y4').target, by(out, 'Y4').colour]).toEqual([1, 1, 'green']);
  const none = by(run({ thisWeek: thisWeek({ gauges: [{ key: 'G4', actual: null, to_date: null, text: 'No list yet' }, { key: 'G5', actual: 0 }] }) }), 'Y3');
  expect([none.actual, none.text, none.colour]).toEqual([null, 'No list yet', 'none']);
});

test('high-intent lives: summed, and read against nothing while the basis is not settled', () => {
  const typed = by(run(), 'Y5');
  expect([typed.actual, typed.target, typed.colour]).toEqual([150000 + 100000, 286440, 'amber']);
  const open = by(run({ settings: SCORECARD_DEFAULTS }), 'Y5');
  expect([open.actual, open.target, open.pct, open.colour, open.basis_unmatched]).toEqual([250000, 286440, null, 'none', true]);
});

test('a week before the plan starts: nothing to sum and no target, never a 0 of 0', () => {
  const out = run({ current: '2026-12-07' });
  expect(out.gauges.map(g => [g.actual, g.target, g.colour])).toEqual([[null, null, 'none'], [null, null, 'none'], [120, null, 'none'], [1, null, 'none'], [null, null, 'none'], [null, null, 'none']]);
  expect(by(out, 'Y6').text).toBe('no target set');
  expect(by(out, 'Y2').weeks).toBe(0);
});

test('a ramp week: its targets stay out of the year, so nothing is summed; a to-date target of 0 is "not started"', () => {
  const out = run({ current: '2026-12-14', thisWeek: thisWeek({ gauges: [{ key: 'G4', actual: 0, to_date: 0 }, { key: 'G5', actual: 0 }] }) });
  expect([by(out, 'Y1').target, by(out, 'Y1').colour, by(out, 'Y4').colour, by(out, 'Y5').colour]).toEqual([0, 'grey', 'grey', 'none']);
  expect([by(out, 'Y6').actual, by(out, 'Y6').target, by(out, 'Y6').weeks]).toEqual([null, null, 0]);
  const phased = run({ targets: TARGETS.map(t => (t.label === 'W1' ? { ...t, phase: 'ramp' } : t)) });
  expect([by(phased, 'Y6').weeks, by(phased, 'Y6').from]).toEqual([1, '2027-01-11']);
});

test('the year end and the quarter line are the file\'s rows: the last quarter row, and the running (else the next) quarter\'s last row', () => {
  expect(quarterEnd('Q1 2027')).toBe('2027-03-31');
  expect(quarterEnd('Q4 2027')).toBe('2027-12-31');
  expect([quarterEnd('History'), quarterEnd('Dec 2026'), quarterEnd(null)]).toEqual([null, null, null]);
  const out = run();
  expect(out.year_end).toEqual({ quarter: 'Q4 2027', ends: '2027-12-31', lives_to_date: 2400000 });
  expect(out.quarter).toEqual({ quarter: 'Q1 2027', ends: '2027-03-31', lives_to_date: 255000 });
  expect(run({ current: '2026-12-07' }).quarter).toEqual({ quarter: 'Q1 2027', ends: '2027-03-31', lives_to_date: 255000 });
  expect(run({ current: '2027-04-05' }).quarter).toEqual({ quarter: 'Q4 2027', ends: '2027-12-31', lives_to_date: 2400000 });
  const bare = yearToDate({ targets: [], actuals: [], thisWeek: thisWeek(), current: '2027-01-11', settings: SET });
  expect([bare.year_end, bare.quarter]).toEqual([null, null]);
});

test('plan: the first week whose row says plan and the ramp weeks before it, from the rows; nothing without a plan row', () => {
  expect(run().plan).toEqual({ starts: '2027-01-04', ramp_weeks: 2 });
  expect(run({ current: '2026-12-21' }).plan).toEqual({ starts: '2027-01-04', ramp_weeks: 2 });
  expect(run({ targets: TARGETS.map(t => (t.label === 'W1' ? { ...t, phase: 'ramp' } : t)) }).plan).toEqual({ starts: '2027-01-11', ramp_weeks: 3 });
  expect(run({ targets: TARGETS.filter(t => !/^W/.test(t.label)) }).plan).toEqual({ starts: null, ramp_weeks: 0 });
});
