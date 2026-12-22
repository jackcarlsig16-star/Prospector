// node --test api/sales/goalViews.test.mjs  (react-scripts' Jest only runs src/)
// goals-loop-v1 Stage 4: the Year rows against Home › Overview's "to date" row (the same figures, to the unit), the
// year's channel table, the Quarter sums with the typed milestones and the one company-plan line, the Month sums with
// ramp labelled, Me = the member's channels only, and who may ask for whose rows. Pure: no database, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { viewsBody, companyPlanLine, ownerAsked, YEAR_INPUT_KEYS } from './goalViews.js';
import { yearToDate } from '../../src/utils/yearToDate.js';
import { SCORECARD_DEFAULTS, toCsv } from '../../src/utils/weeklyTargets.js';
import { channelTable } from '../../src/utils/categoryScorecard.js';
import { YEAR_EXPORT_HEADER, YEAR_FIELDS } from '../../src/utils/goalViews.js';

const JACK = '11111111-1111-4111-8111-111111111111', CYRUS = '22222222-2222-4222-8222-222222222222';
const TODAY = '2027-01-20', CURRENT = '2027-01-18';
const SET = { ...SCORECARD_DEFAULTS, g2_basis: 'prospector', rate_weeks: 2 };
const row = (week_start, label, quarter, over = {}) => ({ week_start, label, quarter, phase: label === 'Actual' ? 'history' : label === 'Ramp' ? 'ramp' : 'plan', emails_delivered: null, replies_target: null, first_meetings: null, high_intent_lives: null, lives_signed_total: null, lives_to_date: null, fortune500_reached: null, fortune500_to_date: null, strategic_partners_to_date: null, ...over });
const TARGETS = [
  row('2026-12-14', 'Actual', 'History'),
  row('2026-12-21', 'Ramp', 'Dec 2026', { emails_delivered: 300, first_meetings: 2, lives_to_date: 0, fortune500_to_date: 80 }),
  row('2026-12-28', 'Ramp', 'Dec 2026', { emails_delivered: 300, first_meetings: 2, lives_to_date: 0, fortune500_to_date: 100 }),
  row('2027-01-04', 'W1', 'Q1 2027', { emails_delivered: 300, first_meetings: 4, lives_signed_total: 1000, lives_to_date: 1000, fortune500_to_date: 150, strategic_partners_to_date: 0 }),
  row('2027-01-11', 'W2', 'Q1 2027', { emails_delivered: 320, first_meetings: 5, lives_signed_total: 2000, lives_to_date: 3000, fortune500_to_date: 180, strategic_partners_to_date: 1 }),
  row('2027-01-18', 'W3', 'Q1 2027', { emails_delivered: 340, first_meetings: 6, lives_signed_total: 3000, lives_to_date: 6000, fortune500_to_date: 210, strategic_partners_to_date: 1 }),
  row('2027-04-05', 'W14', 'Q2 2027', { emails_delivered: 600, first_meetings: 10, lives_signed_total: 9000, lives_to_date: 15000, fortune500_to_date: 300, strategic_partners_to_date: 3 }),
  row('2027-12-27', 'W52', 'Q4 2027', { emails_delivered: 600, first_meetings: 14, lives_signed_total: 9000, lives_to_date: 24000, fortune500_to_date: 500, strategic_partners_to_date: 10 }),
];
const a = (week_start, measure, value) => ({ week_start, measure, value, source: 'read' });
const ACTUALS = [
  a('2026-12-14', 'emails_delivered', 100), a('2026-12-21', 'emails_delivered', 250), a('2026-12-28', 'emails_delivered', 280), a('2026-12-28', 'first_meetings', 1),
  a('2027-01-04', 'emails_delivered', 310), a('2027-01-04', 'first_meetings', 3), a('2027-01-04', 'lives_signed', 900),
  a('2027-01-11', 'emails_delivered', 290), a('2027-01-11', 'lives_signed', 1500),
];
const THIS = { measures: [{ measure: 'emails_delivered', value: 90 }, { measure: 'first_meetings', value: 2 }, { measure: 'lives_signed', value: 400 }, { measure: 'high_intent_lives', value: null }], plan_measures: [], gauges: [{ key: 'G4', actual: 4, to_date: 120, text: null }, { key: 'G5', actual: 1 }] };
const GOAL = { goal_lives: { value: 30000, basis: 'the plan' }, goal_floor: { value: 21000, basis: null }, lives_per_signed_employer: { value: 8000, basis: 'derived' }, quarter_milestone_q1: { value: 'Two marketplaces signed', basis: null } };
const body = (window, over = {}) => viewsBody({ window, today: TODAY, targets: TARGETS, actuals: ACTUALS, thisWeek: THIS, settings: SET, goal: GOAL, ...over });
const by = (b, m) => b.rows.find(r => r.measure === m);

test('year: goal to date and actual to date are Home › Overview’s "to date" figures, to the unit', () => {
  const y = body('year'), s = yearToDate({ targets: TARGETS, actuals: ACTUALS, thisWeek: THIS, current: CURRENT, settings: SET });
  const g = key => s.gauges.find(x => x.key === key);
  for (const [measure, key] of [['lives_signed', 'Y1'], ['first_meetings', 'Y2'], ['fortune500_reached', 'Y3'], ['strategic_partners', 'Y4'], ['emails_delivered', 'Y6']]) {
    assert.deepEqual([measure, by(y, measure).actual_to_date, by(y, measure).goal_to_date], [measure, g(key).actual, g(key).target]);
  }
  assert.deepEqual([by(y, 'emails_delivered').actual_to_date, by(y, 'emails_delivered').goal_to_date, by(y, 'lives_signed').actual_to_date, by(y, 'lives_signed').goal_to_date], [690, 960, 2800, 6000]);
  assert.equal(by(y, 'first_meetings').missing, 1);
});

test('year: annual goal, pace over the weeks with data, projection, gap and needed per week; the typed year goal stands for covered lives', () => {
  const y = body('year'), emails = by(y, 'emails_delivered'), lives = by(y, 'lives_signed'), meetings = by(y, 'first_meetings');
  assert.deepEqual([y.weeks_left, y.pace_window, y.plan_weeks], [2, 2, 5]);
  assert.deepEqual([emails.goal, emails.delta, emails.pace, emails.pace_weeks, emails.projected, emails.gap, emails.needed], [2160, -270, 300, 2, 1290, -870, 735]);
  // First meetings has no figure for the week of Jan 11: the pace reads Dec 28 and Jan 4, never a zero for the gap.
  assert.deepEqual([meetings.pace, meetings.pace_weeks], [2, 2]);
  assert.deepEqual([lives.goal, lives.goal_from, lives.floor, lives.pace, lives.projected, lives.gap, lives.needed], [30000, 'typed', 21000, 1200, 5200, -24800, 13600]);
  assert.deepEqual(by(body('year', { goal: {} }), 'lives_signed').goal, 24000);
  assert.deepEqual(y.fields.map(f => f.key), YEAR_FIELDS.map(f => f[0]));
  assert.deepEqual(y.inputs.map(i => [i.key, i.word, i.amber]), [['goal_lives', '30,000 lives', false], ['goal_floor', '21,000 lives', false], ['meetings_partner_discount', 'not set', false], ['lives_per_signed_employer', '8,000 lives', true]]);
  assert.deepEqual(y.inputs.map(i => i.key), YEAR_INPUT_KEYS);
  assert.ok(!y.measures.some(m => m.key === 'linkedin_tasks'), 'a measure with no target and no actual has no row');
  assert.equal(toCsv([YEAR_EXPORT_HEADER]).trim().split(',').length, 2 + YEAR_FIELDS.length + 1);
});

test('year, the last week: nothing is left, so nothing is needed per week and the projection is what stands', () => {
  const end = viewsBody({ window: 'year', today: '2027-12-29', targets: TARGETS, actuals: ACTUALS, thisWeek: THIS, settings: SET, goal: {} });
  assert.deepEqual([end.weeks_left, by(end, 'emails_delivered').needed, by(end, 'emails_delivered').projected], [0, null, by(end, 'emails_delivered').actual_to_date]);
});

test('month: targets, actuals and delta by month; a ramp month says so; a month not begun has no actual', () => {
  const m = body('month'), of = key => m.periods.find(p => p.key === key);
  assert.deepEqual(m.periods.map(p => [p.key, p.label, p.ramp]), [['2026-12', 'Dec 2026', 'ramp · 2 of 3 weeks'], ['2027-01', 'Jan 2027', null], ['2027-04', 'Apr 2027', null], ['2027-12', 'Dec 2027', null]]);
  assert.deepEqual(of('2026-12').cells.emails_delivered, { target: 600, actual: 630, delta: 30 });
  assert.deepEqual(of('2027-01').cells.emails_delivered, { target: 960, actual: 690, delta: -270 });
  assert.deepEqual(of('2027-04').cells.emails_delivered, { target: 600, actual: null, delta: null });
});

test('quarter: the grid’s quarter sums, the owner’s milestone on its quarter, the company plan as ONE line; ramp weeks are in no quarter', () => {
  const plan = [['2027-01-01', 8], ['2027-04-01', 8], ['2027-07-01', 8], ['2027-10-01', 7]].map(([period_start, target]) => ({ year: 2027, level: 'quarter', name: 'Meetings', vertical: null, measure_kind: 'funnel', measure_key: 'meeting', target, period_start }));
  const q = body('quarter', { planGoals: [...plan, { ...plan[0], vertical: 'hospitality', target: 3 }, { ...plan[0], year: 2028, target: 99 }, { ...plan[0], level: 'company', target: 31 }] });
  assert.deepEqual(q.periods.map(p => [p.key, p.milestone, p.cells.emails_delivered.target, p.cells.emails_delivered.actual]), [['Q1 2027', 'Two marketplaces signed', 960, 690], ['Q2 2027', null, 600, null], ['Q4 2027', null, 600, null]]);
  assert.equal(q.company_plan, 'company plan: meetings 8 · 8 · 8 · 7');
  assert.equal(companyPlanLine([], 2027), null);
});

// A reader over two channels: Jack owns Brokers, Cyrus owns Direct; lives are signed in the weeks named.
const CHANNELS = channelTable([
  { key: 'ch_brokers', name: 'Brokers', kind: 'partner', sort: 0, owner_user_id: JACK, lives_target: 9000, parent_key: null },
  { key: 'ch_direct', name: 'Direct employers', kind: 'employer', sort: 1, owner_user_id: CYRUS, lives_target: 20000, parent_key: null },
  { key: 'ch_old', name: 'Old', kind: 'partner', sort: 2, owner_user_id: JACK, lives_target: 1, parent_key: null, archived: true },
]);
const LIVES = { 'ch_brokers|2027-01-04': 300, 'ch_brokers|2027-01-18': 600, 'ch_direct|2026-12-28': 50, 'ch_direct|2027-01-11': 1200 };
const reader = {
  target: (k, m, w) => (m === 'lives' && k === 'ch_brokers' && w >= '2027-01-04' ? 500 : null),
  actual: (k, m, w) => ({ value: m === 'lives' ? LIVES[`${k}|${w}`] || 0 : k === 'ch_direct' && m === 'replied' ? 1 : 0 }),
};
const category = { channels: CHANNELS, reader };

test('year, the channel table: lives target · signed in the plan weeks · projected, every live channel for the team', () => {
  const y = body('year', { category });
  assert.deepEqual(y.channels.map(c => [c.label, c.lives_target, c.signed, c.pace, c.projected, c.gap, c.modelled]), [['Brokers', 9000, 900, 150, 1200, -7800, true], ['Direct employers', 20000, 1200, 600, 2400, -17600, false]]);
  assert.equal(y.scope.owner, null);
});

test('Me: the member’s channels only - their six measures summed, their channels in the table, none of the business rows', () => {
  const mine = body('year', { category, owner: JACK }), theirs = body('month', { category, owner: CYRUS }), nobody = body('year', { category, owner: '33333333-3333-4333-8333-333333333333' });
  assert.deepEqual([mine.scope, mine.channels.map(c => c.label), mine.inputs], [{ owner: JACK, channels: ['Brokers'] }, ['Brokers'], []]);
  assert.deepEqual(mine.measures.map(m => m.key), ['started', 'contacted', 'replied', 'first_meeting', 'signed', 'lives']);
  assert.deepEqual([by(mine, 'lives').goal, by(mine, 'lives').goal_to_date, by(mine, 'lives').actual_to_date, by(mine, 'emails_delivered')], [2500, 1500, 900, undefined]);
  assert.deepEqual(theirs.periods.find(p => p.key === '2027-01').cells.lives, { target: null, actual: 1200, delta: null });
  assert.deepEqual(theirs.periods.find(p => p.key === '2027-01').cells.replied.actual, 3);
  assert.deepEqual([nobody.scope.channels, nobody.channels, by(nobody, 'lives').actual_to_date], [[], [], null]);
});

test('who may ask: a member their own rows, the workspace owner anyone’s', () => {
  const req = (owner, role, user = JACK) => ({ query: owner ? { owner } : {}, params: { businessId: 'b1' }, auth: { user: { id: user }, isPlatformOwner: false, roles: new Map([['b1', role]]) } });
  assert.deepEqual(ownerAsked(req(null, 'viewer')), { owner: null });
  assert.deepEqual(ownerAsked(req(JACK, 'member')), { owner: JACK });
  assert.deepEqual(ownerAsked(req(CYRUS, 'owner')), { owner: CYRUS });
  assert.equal(ownerAsked(req(CYRUS, 'member')).refusal.status, 403);
  assert.equal(ownerAsked(req(CYRUS, 'admin')).refusal.status, 403);
  assert.equal(ownerAsked(req('me', 'owner')).refusal.status, 400);
});
