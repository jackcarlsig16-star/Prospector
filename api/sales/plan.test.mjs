// node --test api/sales/plan.test.mjs
// company-plan-v1 Stage 1: a line's "to date" is read from its source and never from the lines under it; the
// children-add-to line; the On-pace tolerance at its edges; a month's split writes each Scorecard week goal once and a
// funnel measure stops at the month; who may write (ruling 6); the investor strip; nothing seeded; no address in any
// output; the to-do rule; the plan_goal link; the typed vertical; the snapshot join; Scout's intent. Invented rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { childPeriods, splitEven, statusOf, paceOf, allocation, buildPlan, funnelToDate, scorecardToDate, outcomeToDate, investorPlan, todosForGoal, classifyRecords, verticalCard, measureOf, DEFAULT_TOLERANCE_PCT, WEEK_FUNNEL_NOTE } from './planMath.js';
import { loadPlan, createGoal, updateGoal, archiveGoal, splitGoal, confirmGoal, markDone, undoEvent, listEvents, goalTodos, saveSettings, setVertical, planSnapshot, loadTolerance, planReads, TOLERANCE_PENDING_ERROR } from './planRoutes.js';
import { checkLink, LINK_TYPES } from './goalsRoutes.js';
import { salesIntents, planAsk } from './scoutIntents.js';
import { salesVerbs } from './scoutVerbs.js';
import { FLOW_KINDS } from './flowEvents.js';

const B = '00000000-0000-4000-8000-0000000000b1';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const JACK = id(901), CY = id(902), VIC = id(903), CLAIRE = id(904);
const NOV30 = Date.parse('2026-11-30T20:00:00Z'), FEB19 = Date.parse('2027-02-19T20:00:00Z');
const addr = n => [n, 'hl.test'].join('@');

// One approached company as accountFunnel returns it - only what the roll-up reads.
const co = (name, first_touch, over = {}) => ({ key: `employer:${name}`, type: 'employer', kind: 'employer', name, vertical: null, constituency: 'Employer · unclassified', first_touch, cohort_month: first_touch.slice(0, 7), people_emailed: 1, employees: 100, partner_reach: null,
  visited_after_touch: false, returned: false, people_identified: 0, replied: false, replied_found: false, replied_any: false, meeting: false, meeting_found: false, meeting_sources: [], client: false, verbal_yes: false, checks: {},
  distinct_visitors: null, inconsistent: false, inbound_before: false, touch_by_id: true, partial_history: false, folded: 0, ...over });
const COMPANIES = [
  co('Hotel A', '2027-01-05', { vertical: 'hospitality', meeting: true, meeting_found: true, employees: 4000 }),
  co('Hotel B', '2027-02-10', { vertical: 'hospitality', client: true, employees: null }),
  co('Realty C', '2027-01-20', { vertical: 'real_estate', verbal_yes: true }),
  co('Plain D', '2027-02-01'), co('Plain E', '2027-03-15'), co('Old F', '2026-11-02', { vertical: 'hospitality' }),
];
const members = () => ({
  business_members: [
    { business_id: B, user_id: JACK, role: 'owner', name: 'Jack Zz', email: addr('jack'), created_at: '2026-09-01T00:00:00Z' }, { business_id: B, user_id: CY, role: 'member', name: 'Cyrus Yy', email: addr('cyrus'), created_at: '2026-09-02T00:00:00Z' },
    { business_id: B, user_id: CLAIRE, role: 'member', name: 'Claire Xx', email: addr('claire'), created_at: '2026-09-03T00:00:00Z' }, { business_id: B, user_id: VIC, role: 'viewer', name: 'Vic Ww', email: addr('vic'), created_at: '2026-09-04T00:00:00Z' },
  ],
  profiles: [{ id: JACK, display_name: 'Jack Zz', email: addr('jack') }, { id: CY, display_name: 'Cyrus Yy', email: addr('cyrus') }, { id: CLAIRE, display_name: 'Claire Xx', email: addr('claire') }, { id: VIC, display_name: 'Vic Ww', email: addr('vic') }],
});
const db = (extra = {}) => fakeSupabase({ ...members(), sales_plan_goals: [], sales_plan_goal_events: [], sales_metric_targets: [], sales_week_report: [], sales_settings: [{ business_id: B, plan_tolerance_pct: null }], sales_flow_events: [], sales_opportunities: [], sales_targets: [], sales_goals: [], ...extra },
  { unique: { sales_metric_targets: r => `${r.business_id}|${r.period}|${r.period_start}|${r.metric_key}` } });
const as = (sb, userId, role, now = NOV30) => ({ businessId: B, userId, role, now });
const stubReads = (companies = COMPANIES, weekly = null) => { planReads.companies = async () => companies; planReads.weekly = async () => weekly || { status: 200, body: { metrics: [] } }; };
const g = (n, over) => ({ id: id(n), business_id: B, year: 2027, parent_id: null, level: 'company', name: `Goal ${n}`, measure_kind: 'funnel', measure_key: 'approached', vertical: null, owner_user_id: JACK, period_start: '2027-01-01', period_end: '2027-12-31', target: null, split: null, how: [], obstacle: null, status_override: null, archived_at: null, created_at: `2026-11-30T0${n % 10}:00:00Z`, updated_at: '2026-11-30T00:00:00Z', ...over });

test('periods: a year is four quarters, a quarter three months, a month the weeks whose Monday falls in it; an even split keeps whole numbers whole and never divides a rate', () => {
  const year = { level: 'company', period_start: '2027-01-01', period_end: '2027-12-31' };
  assert.deepEqual(childPeriods(year).map(p => [p.name, p.start, p.end]), [['Q1', '2027-01-01', '2027-03-31'], ['Q2', '2027-04-01', '2027-06-30'], ['Q3', '2027-07-01', '2027-09-30'], ['Q4', '2027-10-01', '2027-12-31']]);
  assert.deepEqual(childPeriods({ level: 'quarter', period_start: '2027-01-01', period_end: '2027-03-31' }).map(p => [p.name, p.end]), [['January', '2027-01-31'], ['February', '2027-02-28'], ['March', '2027-03-31']]);
  assert.deepEqual(childPeriods({ level: 'month', period_start: '2027-01-01', period_end: '2027-01-31' }).map(p => p.start), ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  assert.deepEqual(childPeriods({ level: 'month', period_start: '2027-03-01', period_end: '2027-03-31' }).map(p => p.start), ['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29']);
  assert.deepEqual(childPeriods({ level: 'week', period_start: '2027-01-04', period_end: '2027-01-10' }), []);
  assert.deepEqual([splitEven(10, 4), splitEven(1300, 3), splitEven(0.35, 4, false), splitEven(null, 4), splitEven(2.5, 2)], [[3, 3, 2, 2], [434, 433, 433], [0.35, 0.35, 0.35, 0.35], [null, null, null, null], [1.25, 1.25]]);
  assert.equal(splitEven(10, 4).reduce((a, b) => a + b, 0), 10);
});

test('to date is never summed from children: a parent reads the whole workspace from the funnel, a vertical child its vertical, a period child its period - whatever the children say', () => {
  const goals = [
    g(1, { target: 100 }),
    g(2, { parent_id: id(1), vertical: 'hospitality', owner_user_id: CY, target: 30 }), g(3, { parent_id: id(1), vertical: 'real_estate', owner_user_id: null, target: 50 }),
    g(4, { parent_id: id(1), level: 'quarter', name: 'Q1', period_start: '2027-01-01', period_end: '2027-03-31', target: 25 }),
    g(5, { parent_id: id(4), level: 'month', name: 'January', period_start: '2027-01-01', period_end: '2027-01-31', target: 9 }),
    g(6, { parent_id: id(5), level: 'week', name: 'Week of Jan 4', period_start: '2027-01-04', period_end: '2027-01-10' }),
  ];
  const ctx = { today: '2027-02-19', companies: COMPANIES, names: new Map([[JACK, 'Jack'], [CY, 'Cyrus']]) };
  const by = Object.fromEntries(buildPlan(goals, ctx).map(r => [r.name, r]));
  assert.deepEqual([by['Goal 1'].to_date, by['Goal 2'].to_date, by['Goal 3'].to_date, by.Q1.to_date, by.January.to_date, by['Week of Jan 4'].to_date], [4, 2, 1, 4, 2, 1], 'five first touches in 2027, four of them by Feb 19; the 2026 one is not this plan year');
  assert.notEqual(by['Goal 1'].to_date, by['Goal 2'].to_date + by['Goal 3'].to_date, 'the verticals do not add up to the parent, and nothing makes them');
  // the same parent with no children, and with children that claim more: its to-date does not move
  assert.equal(buildPlan([goals[0]], ctx)[0].to_date, 4);
  assert.equal(buildPlan([goals[0], g(7, { parent_id: id(1), vertical: 'government', target: 9999 })], ctx)[0].to_date, 4);
  assert.deepEqual([by['Goal 1'].to_date_source, by['Goal 1'].measure.tag, by['Goal 2'].vertical_word, by['Goal 2'].owner.name, by['Goal 3'].gaps], ['Read from the Funnel', 'Funnel · approached', 'Hospitality', 'Cyrus', ['no_owner']]);
  // ruling 1: a funnel measure's week row has a to-date and no goal
  assert.deepEqual([by['Week of Jan 4'].target, by['Week of Jan 4'].target_note, by['Week of Jan 4'].gaps, by['Week of Jan 4'].status], [null, WEEK_FUNNEL_NOTE, [], 'no_pace']);
  // ruling 2: clients = signed; the verbal yes rides beside it
  const clients = buildPlan([g(8, { measure_key: 'client' }), g(9, { measure_key: 'audience' })], ctx);
  assert.deepEqual([clients[0].to_date, clients[0].beside, clients[1].to_date, clients[1].beside], [1, '+ 1 verbal yes', 4200, '1 of unknown size']);
  // before the year opens every line is Not started
  assert.ok(buildPlan(goals, { ...ctx, today: '2026-11-30' }).every(r => r.status === 'not_started' && r.to_date === 0));
  // an outcome's count is its own confirmations, by the day they were made
  const ev = (at, over) => ({ kind: 'confirm', at, undone_at: null, ...over });
  const log = [ev('2027-01-12T20:00:00Z'), ev('2027-02-03T20:00:00Z'), ev('2027-02-04T20:00:00Z', { undone_at: '2027-02-04T21:00:00Z' }), { kind: 'edit', at: '2027-01-13T20:00:00Z' }];
  assert.deepEqual([outcomeToDate(log, goals[0]).value, outcomeToDate(log, goals[4]).value], [2, 1]);
  const out = buildPlan([g(10, { measure_kind: 'outcome_confirm', measure_key: 'confirm', target: 10 }), g(11, { parent_id: id(10), level: 'quarter', name: 'Q1 decks', measure_kind: 'outcome_confirm', measure_key: 'confirm', period_start: '2027-01-01', period_end: '2027-03-31', target: 99 })], { ...ctx, events: new Map([[id(10), log]]) });
  assert.deepEqual(out.map(r => r.to_date), [2, 2], 'the quarter reads the company line’s confirmations inside its own days');
});

test('the children-add-to line: unallocated, over-allocated, or silent when the children add to the plan; neither number is changed', () => {
  assert.deepEqual(allocation(100, [30, 50]), { sum: 80, of: 100, state: 'unallocated', diff: 20, line: 'children add to 80 of 100 · unallocated 20' });
  assert.equal(allocation(100, [70, 50, null]).line, 'children add to 120 of 100 · over-allocated by 20');
  assert.deepEqual([allocation(100, [60, 40]).state, allocation(100, [60, 40]).line], ['even', 'children add to 100 of 100']);
  assert.deepEqual([allocation(null, [1]), allocation(100, [null, null]), allocation(100, [])], [null, null, null]);
  const goals = [g(1, { target: 100 }), g(2, { parent_id: id(1), vertical: 'hospitality', target: 30 }), g(3, { parent_id: id(1), vertical: 'real_estate', target: 50 }),
    ...[['Q1', '01-01', '03-31', 40], ['Q2', '04-01', '06-30', 40], ['Q3', '07-01', '09-30', 40], ['Q4', '10-01', '12-31', null]].map(([name, a, z, target], i) => g(4 + i, { parent_id: id(1), level: 'quarter', name, period_start: `2027-${a}`, period_end: `2027-${z}`, target }))];
  const top = buildPlan(goals, { today: '2027-02-19', companies: COMPANIES })[0];
  assert.deepEqual(top.allocations.map(a => [a.level, a.line]), [['company', 'children add to 80 of 100 · unallocated 20'], ['quarter', 'children add to 120 of 100 · over-allocated by 20']]);
  assert.equal(top.target, 100, 'the plan stays the plan');
  assert.deepEqual(buildPlan(goals, { today: '2027-02-19', companies: COMPANIES }).find(r => r.name === 'Q4').gaps, ['no_target'], 'a quarter may stand with no target - a gap row');
  // a rate does not add up, so it has no such line
  const rate = buildPlan([g(1, { measure_kind: 'scorecard', measure_key: 'deliverability', target: 0.95 }), g(2, { parent_id: id(1), level: 'quarter', name: 'Q1', measure_kind: 'scorecard', measure_key: 'deliverability', period_start: '2027-01-01', period_end: '2027-03-31', target: 0.9 })], { today: '2027-02-19' });
  assert.deepEqual(rate[0].allocations, []);
});

test('pace and status: On pace is the tolerance band around the pace line with its edges in; Ahead above, Behind below, Done at the goal, Not started before the period; a rate or a level is never paced', () => {
  // 100 days, Jan 1 - Apr 10; Feb 19 is day 50, so the pace line of a goal of 100 stands at 50 and 10 % of it is 5.
  const span = { target: 100, start: '2027-01-01', end: '2027-04-10', today: '2027-02-19', paced: true };
  assert.deepEqual(paceOf({ ...span, toDate: 40 }), { share: 0.5, expected: 50, projected: 80 });
  const at = (toDate, tolerancePct = 10) => statusOf({ ...span, toDate, tolerancePct });
  assert.deepEqual([at(56), at(55), at(50), at(45), at(44)], ['ahead', 'on_pace', 'on_pace', 'on_pace', 'behind']);
  assert.deepEqual([at(51, 0), at(50, 0), at(49, 0)], ['ahead', 'on_pace', 'behind'], 'a tolerance of zero leaves the line itself');
  assert.deepEqual([at(60, 25), at(62.5, 25), at(63, 25), at(37.5, 25), at(37, 25)], ['on_pace', 'on_pace', 'ahead', 'on_pace', 'behind']);
  assert.equal(statusOf({ ...span, toDate: 55 }), at(55, DEFAULT_TOLERANCE_PCT), 'no tolerance handed in = the shipped default');
  assert.deepEqual([at(100), at(140), statusOf({ ...span, toDate: 0, done: true })], ['done', 'done', 'done']);
  assert.deepEqual([statusOf({ ...span, toDate: 0, today: '2026-12-31' }), statusOf({ ...span, target: null, toDate: 9 }), statusOf({ ...span, toDate: 99, today: '2027-04-11' }), statusOf({ ...span, toDate: null })], ['not_started', 'no_target', 'behind', 'behind']);
  const rate = { ...span, paced: false, target: 0.9 };
  assert.deepEqual([statusOf({ ...rate, toDate: 0.2 }), statusOf({ ...rate, toDate: 0.95 }), statusOf({ ...rate, toDate: 0.95, today: '2027-04-11' }), paceOf({ ...rate, toDate: 0.2 }).projected], ['no_pace', 'no_pace', 'done', null], 'never Behind, never projected');
  assert.deepEqual([measureOf({ measure_kind: 'scorecard', measure_key: 'deliverability' }).paced, measureOf({ measure_kind: 'scorecard', measure_key: 'total_in_sequence' }).paced, measureOf({ measure_kind: 'scorecard', measure_key: 'linkedin_posts' }).paced, measureOf({ measure_kind: 'scorecard', measure_key: 'delivered' }).paced], [false, false, false, true]);
  assert.equal(measureOf({ measure_kind: 'scorecard', measure_key: 'made_up' }), null);
});

test('ruling 4: a month or a quarter of a rate is Σ numerator ÷ Σ denominator over its weeks; a count adds up; a level is its latest week', () => {
  const month = { period_start: '2027-01-01', period_end: '2027-01-31' };
  const wk = (week_start, value, numerator, denominator) => ({ week_start, value, numerator, denominator, goal: null });
  const rate = { series: [wk('2026-12-28', 0.5, 5, 10), wk('2027-01-04', 0.9, 90, 100), wk('2027-01-11', 0.5, 5, 10), wk('2027-01-18', null, null, null), wk('2027-02-01', 1, 9, 9)] };
  const r = scorecardToDate(rate, month, measureOf({ measure_kind: 'scorecard', measure_key: 'deliverability' }));
  assert.deepEqual([r.numerator, r.denominator, r.weeks], [95, 110, 3]);
  assert.ok(Math.abs(r.value - 95 / 110) < 1e-12 && Math.abs(r.value - (0.9 + 0.5) / 2) > 0.1, 'not the mean of the weekly rates');
  assert.equal(scorecardToDate({ series: [wk('2027-01-04', 12), wk('2027-01-11', 30), wk('2027-01-18', null)] }, month, measureOf({ measure_kind: 'scorecard', measure_key: 'delivered' })).value, 42);
  assert.equal(scorecardToDate({ series: [wk('2027-01-04', 12), wk('2027-01-11', 30), wk('2027-01-18', null)] }, month, measureOf({ measure_kind: 'scorecard', measure_key: 'total_in_sequence' })).value, 30);
  assert.equal(scorecardToDate({ series: [] }, month, measureOf({ measure_kind: 'scorecard', measure_key: 'delivered' })).value, null);
  assert.equal(funnelToDate(COMPANIES, { period_start: '2027-01-01', period_end: '2027-01-31', vertical: 'hospitality', measure_key: 'meeting' }, '2027-02-19').value, 1);
});

test('ruling 6: the owner edits every line; a member only the lines they own and may add lines under those - never an owner, never another line; a Viewer writes nothing; one vision line a year', async () => {
  stubReads();
  const sb = db();
  const owner = as(sb, JACK, 'owner'), cy = as(sb, CY, 'member'), vic = as(sb, VIC, 'viewer');
  assert.equal((await createGoal(sb, { ...cy, body: { year: 2027, name: 'Mine', measure_kind: 'funnel', measure_key: 'approached' } })).status, 403, 'a member does not add a company line');
  assert.equal((await createGoal(sb, { ...vic, body: { year: 2027, name: 'x', measure_kind: 'funnel', measure_key: 'approached' } })).status, 403);
  const vision = await createGoal(sb, { ...owner, body: { year: 2027, name: 'Every hourly worker can own a home' } });
  assert.deepEqual([vision.status, vision.body.goal.measure_kind, vision.body.goal.level], [201, null, 'company']);
  assert.equal((await createGoal(sb, { ...owner, body: { year: 2027, name: 'A second sentence' } })).status, 409);
  assert.equal((await createGoal(sb, { ...owner, body: { year: 2027, name: 'x', target: 5 } })).status, 400, 'the vision line takes no target');
  const top = (await createGoal(sb, { ...owner, body: { year: 2027, name: 'Approach employers', measure_kind: 'funnel', measure_key: 'approached', target: 100, how: ['scout', 'today_verbs'], obstacle: 'List quality', note: 'From the doc' } })).body.goal;
  assert.deepEqual([top.owner_user_id, top.period_start, top.period_end, top.created_by], [null, '2027-01-01', '2027-12-31', JACK]);
  const hosp = (await createGoal(sb, { ...owner, body: { parent_id: top.id, level: 'company', name: 'Hospitality', vertical: 'hospitality', owner_user_id: CY, target: 30 } })).body.goal;
  assert.deepEqual([hosp.measure_key, hosp.vertical, hosp.owner_user_id, hosp.parent_id], ['approached', 'hospitality', CY, top.id]);
  for (const [body, why] of [[{ name: 'x', measure_kind: 'funnel', measure_key: 'approached', year: 2027, owner_user_id: VIC }, 'a Viewer owns nothing'], [{ name: 'x', year: 2027, measure_kind: 'funnel', measure_key: 'nope' }, 'an unknown measure'], [{ name: 'x', year: 2027, measure_kind: 'scorecard', measure_key: 'delivered', vertical: 'crypto' }, 'an unknown vertical'],
    [{ name: addr('seif'), year: 2027, measure_kind: 'funnel', measure_key: 'approached' }, 'an address in a name'], [{ parent_id: top.id, name: 'x', measure_kind: 'scorecard', measure_key: 'delivered', period_start: '2027-01-01' }, 'a child measured another way'],
    [{ parent_id: top.id, name: 'x', period_start: '2027-02-01' }, 'a quarter that does not open a quarter'], [{ parent_id: top.id, name: 'x', level: 'month', period_start: '2027-01-01' }, 'a month straight under a year'], [{ name: 'x', year: 2027, measure_kind: 'funnel', measure_key: 'approached', how: ['telepathy'] }, 'an unknown feature'],
    [{ name: 'x', year: 2027, measure_kind: 'funnel', measure_key: 'approached', obstacle: 'o'.repeat(141) }, 'a long obstacle'], [{ name: 'x', year: 2027, measure_kind: 'funnel', measure_key: 'approached', to_date: 5 }, 'a typed to-date']]) assert.equal((await createGoal(sb, { ...owner, body })).status, 400, why);
  // the member: their own line, and lines under it
  assert.equal((await updateGoal(sb, { ...cy, id: top.id, body: { target: 1 } })).status, 403, "not the member's line");
  assert.equal((await updateGoal(sb, { ...cy, id: hosp.id, body: { owner_user_id: CLAIRE } })).status, 403, 'a member never changes an owner');
  const mine = await updateGoal(sb, { ...cy, id: hosp.id, body: { target: 35, obstacle: 'Two GMs changed', note: 'Raised after the Q4 review' } });
  assert.deepEqual([mine.status, mine.body.goal.target, mine.body.event.kind], [200, 35, 'target']);
  const q1 = await createGoal(sb, { ...cy, body: { parent_id: hosp.id, name: 'Q1', period_start: '2027-01-01', target: 9, owner_user_id: CY } });
  assert.deepEqual([q1.status, q1.body.goal.level, q1.body.goal.owner_user_id, q1.body.goal.vertical, q1.body.goal.period_end], [201, 'quarter', CY, 'hospitality', '2027-03-31']);
  assert.equal((await createGoal(sb, { ...cy, body: { parent_id: hosp.id, name: 'Q2', period_start: '2027-04-01', owner_user_id: CLAIRE } })).status, 403);
  assert.equal((await createGoal(sb, { ...as(sb, CLAIRE, 'member'), body: { parent_id: hosp.id, name: 'Q2', period_start: '2027-04-01' } })).status, 403, 'another member adds nothing under it');
  for (const [fn, body] of [[updateGoal, { target: 1 }], [archiveGoal, {}], [splitGoal, { mode: 'even' }]]) assert.equal((await fn(sb, { ...vic, id: hosp.id, body })).status, 403);
  assert.equal((await updateGoal(sb, { ...owner, id: hosp.id, body: { owner_user_id: CLAIRE } })).body.event.kind, 'assign');
  assert.equal((await updateGoal(sb, { ...cy, id: hosp.id, body: { target: 1 } })).status, 403, 'no longer theirs');
  assert.equal((await updateGoal(sb, { ...owner, id: top.id, body: { target: 100 } })).body.unchanged, true);
  assert.equal((await updateGoal(sb, { ...owner, id: top.id, body: { name: 'New', expect_updated_at: '2020-01-01T00:00:00Z' } })).status, 409);
  assert.equal((await updateGoal(sb, { ...owner, id: top.id, body: { measure_key: 'client' } })).status, 400, 'a measure is fixed once the line exists');
  // the read: who can edit what, and the notes
  const read = async (userId, role) => (await loadPlan(sb, B, { year: 2027, now: NOV30, role, userId })).body;
  const [o, c, v] = [await read(JACK, 'owner'), await read(CLAIRE, 'member'), await read(VIC, 'viewer')];
  assert.deepEqual([o.vision.text, o.goals.map(r => r.name), o.goals.map(r => r.depth)], ['Every hourly worker can own a home', ['Approach employers', 'Hospitality', 'Q1'], [0, 1, 2]]);
  assert.deepEqual([o.goals.map(r => r.can_edit), c.goals.map(r => r.can_edit), v.goals.map(r => r.can_edit), o.can.add_goal, c.can.add_goal, v.can.set_vertical], [[true, true, true], [false, true, false], [false, false, false], true, false, false]);
  assert.deepEqual([o.goals[0].gaps, o.goals[0].how, o.goals[0].status, o.goals[1].owner.name, o.verticals.rows.map(r => [r.word, r.lines, r.owner?.name || null]).slice(0, 3), o.verticals.unowned], [['no_owner'], ['scout', 'today_verbs'], 'not_started', 'Claire', [['Go-to-market overall', 1, null], ['Hospitality', 1, 'Claire'], ['Real estate', 0, null]], 14]);
  assert.deepEqual([o.verticals.of, o.verticals.rows.length, o.verticals.rows.some(r => r.vertical === 'general'), o.verticals.rows.slice(-2).map(r => r.word)], [15, 16, false, ['Education', 'Rental rewards']], 'campaign-tracking 2b K1: the plan lists every vertical but General, which shows only once a line is typed to it');
  const notes = (await listEvents(sb, { businessId: B, id: hosp.id })).body.events;
  assert.deepEqual(notes.map(e => [e.kind, e.by, e.note]).sort((x, y) => x[0].localeCompare(y[0])), [['assign', 'Jack', null], ['create', 'Jack', null], ['target', 'Cyrus', 'Raised after the Q4 review']], 'who · what changed, one line per save (this test pins one clock, so the order is by kind)');
  // archive takes the lines under it and restore brings back exactly those; nothing is deleted
  const gone = await archiveGoal(sb, { ...owner, id: hosp.id });
  assert.deepEqual([gone.body.lines, (await read(JACK, 'owner')).goals.map(r => r.name), sb.db.sales_plan_goals.length], [2, ['Approach employers'], 4]);
  assert.equal((await archiveGoal(sb, { ...owner, id: hosp.id })).status, 409);
  assert.deepEqual([(await archiveGoal(sb, { ...owner, id: hosp.id, restore: true })).body.lines, (await read(JACK, 'owner')).goals.length], [2, 3]);
});

test('the split: quarters and months hold typed numbers; a Scorecard month writes each remaining week goal to the Scorecard once and stores none itself; a funnel measure stops at the month', async () => {
  stubReads();
  const sb = db();
  const writes = [];
  const counting = { ...sb, from(t) { const q = sb.from(t); if (t === 'sales_metric_targets') { const up = q.upsert; q.upsert = (row, o) => { writes.push(`${row.period_start}|${row.metric_key}|${row.goal}`); return up.call(q, row, o); }; } return q; } };
  const owner = as(counting, JACK, 'owner');
  const top = (await createGoal(counting, { ...owner, body: { year: 2027, name: 'Emails delivered', measure_kind: 'scorecard', measure_key: 'delivered', target: 5200, owner_user_id: JACK } })).body.goal;
  assert.equal((await splitGoal(counting, { ...owner, id: top.id, body: { mode: 'fair' } })).status, 400);
  const quarters = await splitGoal(counting, { ...owner, id: top.id, body: { mode: 'even' } });
  assert.deepEqual([quarters.body.level, quarters.body.children.map(c => [c.name, Number(c.target), c.owner_user_id === JACK]), quarters.body.weekly_goals], ['quarter', [['Q1', 1300, true], ['Q2', 1300, true], ['Q3', 1300, true], ['Q4', 1300, true]], null]);
  const typed = await splitGoal(counting, { ...owner, id: top.id, body: { mode: 'typed', values: [1000, 1500, null, 2000] } });
  assert.deepEqual([typed.body.children.map(c => c.target), sb.db.sales_plan_goals.filter(x => x.level === 'quarter').length], [[1000, 1500, null, 2000], 4], 'a re-split updates the four rows, it does not add four more; a quarter may be empty');
  assert.equal((await splitGoal(counting, { ...owner, id: top.id, body: { mode: 'typed', values: [1, 2, 3] } })).status, 400);
  const q1 = typed.body.children[0];
  const months = await splitGoal(counting, { ...owner, id: q1.id, body: { mode: 'even' } });
  assert.deepEqual(months.body.children.map(c => [c.name, c.target]), [['January', 334], ['February', 333], ['March', 333]]);
  assert.equal(writes.length, 0, 'quarters and months write nothing to the Scorecard');
  const jan = months.body.children[0];
  assert.equal((await splitGoal(counting, { ...owner, id: jan.id, body: { mode: 'typed', values: [1, 2, 3, 4] } })).status, 400, 'weeks are always even');
  const weeks = await splitGoal(counting, { ...owner, id: jan.id, body: { mode: 'even' } });
  assert.deepEqual(writes, ['2027-01-04|delivered|84', '2027-01-11|delivered|84', '2027-01-18|delivered|83', '2027-01-25|delivered|83'], 'one write per week, 334 shared over four');
  assert.deepEqual([weeks.body.children.map(c => c.target), weeks.body.weekly_goals.written.length, weeks.body.weekly_goals.skipped_ended], [[null, null, null, null], 4, []], 'the plan keeps no second number for a week');
  assert.deepEqual(sb.db.sales_metric_targets.map(r => [r.period, r.period_start, r.metric_key, r.goal, r.updated_by === JACK]), [['week', '2027-01-04', 'delivered', 84, true], ['week', '2027-01-11', 'delivered', 84, true], ['week', '2027-01-18', 'delivered', 83, true], ['week', '2027-01-25', 'delivered', 83, true]]);
  // the week rows read their goal back from the Scorecard's store
  const rows = (await loadPlan(counting, B, { year: 2027, now: NOV30, role: 'owner', userId: JACK })).body.goals;
  assert.deepEqual(rows.filter(r => r.level === 'week').map(r => r.target), [84, 84, 83, 83]);
  assert.deepEqual(rows.find(r => r.name === 'January').allocations, [], 'week goals are the Scorecard’s, not a second allocation');
  // again, mid-January: the week that has ended keeps its goal; the others are written once more, still one row each
  writes.length = 0;
  await updateGoal(counting, { ...owner, id: jan.id, body: { target: 400 } });
  const again = await splitGoal(counting, { ...as(counting, JACK, 'owner', Date.parse('2027-01-13T20:00:00Z')), id: jan.id, body: { mode: 'even' } });
  assert.deepEqual([writes, again.body.weekly_goals.skipped_ended, sb.db.sales_metric_targets.length, sb.db.sales_metric_targets.map(r => r.goal), sb.db.sales_plan_goals.filter(x => x.level === 'week').length],
    [['2027-01-11|delivered|100', '2027-01-18|delivered|100', '2027-01-25|delivered|100'], ['2027-01-04'], 4, [84, 100, 100, 100], 4]);
  assert.equal((await updateGoal(counting, { ...owner, id: weeks.body.children[1].id, body: { target: 5 } })).status, 400, 'a Scorecard week takes no target on the plan');
  // people first-touched writes the Scorecard's own goal key
  const ft = (await createGoal(counting, { ...owner, body: { year: 2027, name: 'First touches', measure_kind: 'scorecard', measure_key: 'people_first_touched', target: 1200 } })).body.goal;
  const ftq = (await splitGoal(counting, { ...owner, id: ft.id, body: { mode: 'even' } })).body.children[0];
  const ftm = (await splitGoal(counting, { ...owner, id: ftq.id, body: { mode: 'even' } })).body.children[0];
  writes.length = 0;
  await splitGoal(counting, { ...owner, id: ftm.id, body: { mode: 'even' } });
  assert.deepEqual(writes, ['2027-01-04|partners_first_touched|25', '2027-01-11|partners_first_touched|25', '2027-01-18|partners_first_touched|25', '2027-01-25|partners_first_touched|25']);
  // ruling 1: a funnel measure stops at the month
  writes.length = 0;
  const f = (await createGoal(counting, { ...owner, body: { year: 2027, name: 'Approach', measure_kind: 'funnel', measure_key: 'approached', target: 120 } })).body.goal;
  const fq = (await splitGoal(counting, { ...owner, id: f.id, body: { mode: 'even' } })).body.children[0];
  const fm = (await splitGoal(counting, { ...owner, id: fq.id, body: { mode: 'even' } })).body.children[0];
  const fw = await splitGoal(counting, { ...owner, id: fm.id, body: { mode: 'even' } });
  assert.deepEqual([fm.target, fw.body.children.map(c => c.target), fw.body.weekly_goals, fw.body.note, writes], [10, [null, null, null, null], null, WEEK_FUNNEL_NOTE, []]);
  assert.equal((await updateGoal(counting, { ...owner, id: fw.body.children[0].id, body: { target: 3 } })).status, 400);
  assert.equal((await createGoal(counting, { ...owner, body: { parent_id: fm.id, name: 'x', period_start: '2027-01-04', target: 3 } })).status, 400);
  assert.equal((await splitGoal(counting, { ...owner, id: fw.body.children[0].id, body: { mode: 'even' } })).status, 400, 'a week has nothing under it');
  assert.equal((await splitGoal(counting, { ...owner, id: (await createGoal(counting, { ...owner, body: { year: 2027, name: 'No number', measure_kind: 'funnel', measure_key: 'client' } })).body.goal.id, body: { mode: 'even' } })).status, 400, 'nothing to share out');
});

test('outcomes: "+1 confirmed" is an event on the company line with its own undo; a yes / no line is marked done; no other number has an input', async () => {
  stubReads();
  const sb = db();
  const owner = as(sb, JACK, 'owner', FEB19), cy = as(sb, CY, 'member', FEB19);
  const top = (await createGoal(sb, { ...owner, body: { year: 2027, name: 'Decks sent to brokers', measure_kind: 'outcome_confirm', target: 10, owner_user_id: CY } })).body.goal;
  assert.equal(top.measure_key, 'confirm');
  const q1 = (await splitGoal(sb, { ...owner, id: top.id, body: { mode: 'even' } })).body.children[0];
  const one = await confirmGoal(sb, { ...cy, id: q1.id, body: { note: 'Marsh, sent Feb 19' } });
  assert.deepEqual([one.status, one.body.goal_id], [201, top.id]);
  await confirmGoal(sb, { ...cy, id: top.id, body: {} });
  assert.equal((await confirmGoal(sb, { ...as(sb, CLAIRE, 'member', FEB19), id: top.id, body: {} })).status, 403);
  const read = async () => (await loadPlan(sb, B, { year: 2027, now: FEB19, role: 'owner', userId: JACK })).body.goals;
  assert.deepEqual((await read()).slice(0, 2).map(r => [r.name, r.to_date, r.target, r.measure.tag]), [['Decks sent to brokers', 2, 10, 'Outcome'], ['Q1', 2, 3, 'Outcome']]);
  assert.equal((await undoEvent(sb, { ...cy, eventId: one.body.event.id })).status, 200);
  assert.equal((await undoEvent(sb, { ...cy, eventId: one.body.event.id })).status, 409);
  assert.equal((await read())[0].to_date, 1);
  const f = (await createGoal(sb, { ...owner, body: { year: 2027, name: 'Approach', measure_kind: 'funnel', measure_key: 'approached', target: 5 } })).body.goal;
  assert.equal((await confirmGoal(sb, { ...owner, id: f.id, body: {} })).status, 400, 'a funnel number is read, never confirmed');
  assert.equal((await markDone(sb, { ...owner, id: f.id, body: { done: true } })).status, 400);
  const yes = (await createGoal(sb, { ...owner, body: { year: 2027, name: 'Hire a real-estate owner', measure_kind: 'outcome_date', period_end: '2027-03-31' } })).body.goal;
  assert.equal((await createGoal(sb, { ...owner, body: { year: 2027, name: 'x', measure_kind: 'outcome_date', target: 1 } })).status, 400);
  assert.equal((await read()).find(r => r.id === yes.id).status, 'on_pace');
  await markDone(sb, { ...owner, id: yes.id, body: { done: true } });
  assert.deepEqual([(await read()).find(r => r.id === yes.id).status, sb.db.sales_plan_goals.find(x => x.id === yes.id).status_override], ['done', 'done']);
});

test('settings: the tolerance is the owner’s, empty is the shipped default, and before its migration the read says pending and the write is refused; nothing is seeded', async () => {
  const sb = db();
  assert.deepEqual(await loadTolerance(sb, B), { pct: DEFAULT_TOLERANCE_PCT, set: false });
  for (const bad of [{ tolerance_pct: -1 }, { tolerance_pct: 51 }, { tolerance_pct: '10' }, { tolerance_pct: 10, target: 5 }, {}]) assert.equal((await saveSettings(sb, { businessId: B, body: bad })).status, 400);
  assert.deepEqual((await saveSettings(sb, { businessId: B, body: { tolerance_pct: 25 } })).body.tolerance, { pct: 25, set: true });
  assert.deepEqual((await saveSettings(sb, { businessId: B, body: { tolerance_pct: null } })).body.tolerance, { pct: DEFAULT_TOLERANCE_PCT, set: false });
  const pending = { from: t => (t === 'sales_settings' ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '42703', message: 'column sales_settings.plan_tolerance_pct does not exist' } }) }) }) } : sb.from(t)) };
  assert.deepEqual(await loadTolerance(pending, B), { pct: DEFAULT_TOLERANCE_PCT, set: false, pending: true });
  assert.deepEqual((await saveSettings(pending, { businessId: B, body: { tolerance_pct: 20 } })).body, { error: TOLERANCE_PENDING_ERROR, migration_pending: true });
  // the tolerance the owner set is the one the lines are read with
  stubReads();
  const live = db({ sales_plan_goals: [g(1, { target: 8, period_start: '2027-01-01', period_end: '2027-04-10' })] });
  const status = async () => (await loadPlan(live, B, { year: 2027, now: FEB19 })).body.goals[0].status;
  assert.equal(await status(), 'on_pace', '4 against a pace line of 4');
  live.db.sales_plan_goals[0].target = 10;
  assert.equal(await status(), 'behind', '4 against 5 is outside 10 %');
  await saveSettings(live, { businessId: B, body: { tolerance_pct: 20 } });
  assert.equal(await status(), 'on_pace', 'and inside 20 %');
  // nothing seeded: no migration writes a goal, a target, a tolerance or a vertical; no number is typed into the code
  const sql = ['supabase/migrations/20261204_company_plan_v1_stage1.sql', 'supabase/migrations/20261205_company_plan_v1_stage1b.sql'].map(f => fs.readFileSync(f, 'utf8')).join('\n').replace(/^\s*--.*$/gm, '');
  assert.ok(!/INSERT\s+INTO|UPDATE\s+public\.|DEFAULT\s+\d/i.test(sql), 'the migrations add shape only');
  for (const f of ['api/sales/planMath.js', 'api/sales/planRoutes.js', 'src/constants/verticals.js']) {
    const code = fs.readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/\b(?:target|goal|likelihood(?:_pct)?|forecast|tolerance(?:_pct)?)\s*[:=]\s*\d/i.test(code), `${f}: a typed number`);
    assert.ok(!/homelover|humankind|bc69beab/i.test(code), `${f}: names a workspace`);
    assert.ok(!/@/.test(code), `${f}: an address`);
  }
  assert.equal([...fs.readFileSync('api/sales/planMath.js', 'utf8').matchAll(/^export const \w+_PCT = (\d+);/gm)].map(m => m[0]).join(' '), `export const DEFAULT_TOLERANCE_PCT = ${DEFAULT_TOLERANCE_PCT}; export const TOLERANCE_MAX_PCT = 50;`, 'the tolerance default and its ceiling are the only constants');
});

test('the investor strip, by rule: no owner, no obstacle, no note, no score - and no address or member name anywhere in either version', async () => {
  stubReads();
  const sb = db();
  const owner = as(sb, JACK, 'owner');
  const top = (await createGoal(sb, { ...owner, body: { year: 2027, name: 'Approach employers', measure_kind: 'funnel', measure_key: 'approached', target: 100, owner_user_id: JACK, obstacle: 'Zzobstacle text', note: 'Zznote text' } })).body.goal;
  await createGoal(sb, { ...owner, body: { parent_id: top.id, level: 'company', name: 'Hotels', vertical: 'hospitality', owner_user_id: CY, target: 30 } });
  await createGoal(sb, { ...owner, body: { year: 2027, name: 'A sentence about where we are going' } });
  const body = (await loadPlan(sb, B, { year: 2027, now: FEB19, role: 'owner', userId: JACK })).body;
  const internal = JSON.stringify(body);
  assert.ok(/Zzobstacle/.test(internal) && /"Cyrus"/.test(internal) && /Zznote/.test(internal), 'the team sees its own plan');
  assert.ok(!/@/.test(internal), 'no address leaves the route');
  const inv = investorPlan({ vision: body.vision, goals: body.goals, verticals: body.verticals, score: 9, nested: [{ owner: { name: 'Jack' }, tier: 'A', keep: 1 }] });
  const text = JSON.stringify(inv);
  for (const word of ['Jack', 'Cyrus', 'Claire', 'Zzobstacle', 'Zznote', 'owner', 'obstacle', 'last_change', '"notes"', 'score', 'tier', '@', JACK, CY]) assert.ok(!text.includes(word), `the investor version holds ${word}`);
  assert.deepEqual(inv.nested, [{ keep: 1 }]);
  assert.deepEqual([inv.goals.map(r => [r.name, r.to_date, r.target, r.status_word]), inv.vision.text], [[['Approach employers', 4, 100, 'Behind'], ['Hotels', 2, 30, 'Behind']], 'A sentence about where we are going']);
  assert.deepEqual(inv.verticals.rows.map(r => [r.word, r.staffing, r.approached]).slice(0, 3), [['Go-to-market overall', 'Staffed', 4], ['Hospitality', 'Staffed', 2], ['Real estate', 'Not yet staffed', 1]]);
  assert.deepEqual(verticalCard(body.goals, COMPANIES, { year: 2027, today: '2027-02-19' }).rows[1], { vertical: 'hospitality', word: 'Hospitality', owner: { id: CY, name: 'Cyrus' }, lead: null, lines: 1, approached: 2, audience: 4000, returned: 0, meeting: 1, client: 1, status: 'behind', status_word: 'Behind' });
});

test('Q6: the to-dos that move a line - the linked ones first, then by rule (the vertical and the step), each saying why; a to-do links to a live goal line only', async () => {
  const records = classifyRecords({
    opportunities: [{ id: id(1), stage: 'meeting', cohort: 'Hotel', vertical: null }, { id: id(2), stage: 'contacted', cohort: null, vertical: null, apollo_firmographics: { industry: 'Restaurants' } }, { id: id(3), stage: 'proposal_pilot', cohort: null, vertical: 'real_estate' }],
    targets: [{ id: id(4), kind: 'employer', vertical: null }], partners: [{ id: id(5), category: '7. PEOs', vertical: null }],
  });
  assert.deepEqual([...records].map(([k, v]) => [k.split(':')[0], v.kind, v.vertical, v.via]), [['employer', 'employer', 'hospitality', 'cohort'], ['employer', 'employer', 'hospitality', 'industry'], ['employer', 'employer', 'real_estate', 'typed'], ['target', 'employer', null, null], ['partner', 'partner', 'peo_platforms', 'category']]);
  const row = (n, verb, type, rid, text = `To-do ${n}`) => ({ key: `todo:${id(50 + n)}`, kind: 'todo', id: id(50 + n), text, verb, company: type ? { type, id: rid, name: 'Co' } : null });
  const rows = [row(1, 'draft_email', 'employer', id(2)), row(2, 'draft_email', 'target', id(4)), row(3, 'prep_call', 'employer', id(1)), row(4, 'next_steps', 'employer', id(3), 'Book a meeting with the CFO'), row(5, 'next_steps', null, null), row(6, 'find_people', 'employer', id(1)), { key: 'reply:x', kind: 'reply', id: null, verb: 'draft_email', company: { type: 'employer', id: id(2) } }];
  const links = new Map([[id(55), { link_type: 'plan_goal', link_id: id(900) }], [id(56), { link_type: 'plan_goal', link_id: id(901) }]]);
  const names = (goal, r = rows) => todosForGoal(goal, r, { links, records }).map(t => [Number(t.id.slice(-2)), t.counts]);
  const line = (key, vertical = null) => ({ id: id(900), measure_kind: 'funnel', measure_key: key, vertical });
  assert.deepEqual(names(line('approached')), [[55, 'linked'], [51, 'rule'], [52, 'rule']]);
  assert.deepEqual(names(line('approached', 'hospitality')), [[55, 'linked'], [51, 'rule']], 'a vertical line takes its own companies only');
  assert.deepEqual(names(line('meeting')), [[55, 'linked'], [53, 'rule'], [54, 'rule']]);
  assert.deepEqual(names(line('client')), [[55, 'linked'], [53, 'rule'], [54, 'rule']], 'any to-do on a company at Meeting or later - and never one linked to another goal');
  assert.deepEqual(names(line('client', 'real_estate')), [[55, 'linked'], [54, 'rule']]);
  assert.deepEqual(names(line('returned')), [[55, 'linked']], 'no rule guesses what brings a company back');
  assert.deepEqual(names({ id: id(900), measure_kind: 'scorecard', measure_key: 'delivered', vertical: null }), [[55, 'linked']]);
  assert.match(todosForGoal(line('approached', 'hospitality'), rows, { links, records })[1].why, /^By rule: a Draft email to-do in Hospitality$/);
  // the route, over Today's own rows
  const sb = db({ sales_plan_goals: [g(900 - 0, { id: id(900), measure_key: 'approached' })] });
  planReads.today = async () => ({ view: { groups: [{ id: 'a', rows: rows.slice(0, 3) }, { id: 'b', rows: rows.slice(3) }] }, todos: [{ id: id(55), link_type: 'plan_goal', link_id: id(900) }] });
  planReads.records = async () => ({ opportunities: [{ id: id(2), stage: 'contacted' }], targets: [{ id: id(4), kind: 'employer' }], partners: [] });
  const r = await goalTodos(sb, { businessId: B, id: id(900) });
  assert.deepEqual([r.body.n, r.body.linked, r.body.todos.map(t => t.counts)], [3, 1, ['linked', 'rule', 'rule']]);
  // the link itself
  assert.ok(LINK_TYPES.includes('plan_goal'));
  const live = db({ sales_plan_goals: [g(1), g(2, { archived_at: '2026-11-30T00:00:00Z' }), g(3, { measure_kind: null, measure_key: null })] });
  const link = lid => checkLink(live, B, { link_type: 'plan_goal', link_id: lid }, { kind: 'todo', link_type: null, link_id: null });
  assert.deepEqual([await link(id(1)), (await link(id(2)))?.error, (await link(id(3)))?.error, (await link('nope'))?.error], [null, 'link: plan_goal not found in this workspace', 'link: plan_goal not found in this workspace', 'link: plan_goal not found in this workspace']);
  assert.ok(salesVerbs.some(v => v.id === 'plan_count' && v.accepts.includes('todos')));
});

test('the typed vertical: a member sets it on a record, it is one flow event, a stale screen is refused, empty gives the record back to the derivation', async () => {
  const sb = db({ sales_opportunities: [{ id: id(1), business_id: B, organization: 'Hotel A', vertical: null }] });
  assert.ok(FLOW_KINDS.includes('vertical_set'));
  for (const bad of [{ type: 'visitor', id: id(1), vertical: 'hospitality' }, { type: 'employer', id: 'x', vertical: 'hospitality' }, { type: 'employer', id: id(1), vertical: 'crypto' }]) assert.equal((await setVertical(sb, { businessId: B, userId: CY, body: bad })).status, 400);
  assert.equal((await setVertical(sb, { businessId: B, userId: CY, body: { type: 'employer', id: id(9), vertical: 'hospitality' } })).status, 404);
  const set = await setVertical(sb, { businessId: B, userId: CY, body: { type: 'employer', id: id(1), vertical: 'real_estate', expect: null } });
  assert.deepEqual([set.status, sb.db.sales_opportunities[0].vertical, sb.db.sales_flow_events.map(e => [e.kind, e.text, e.prev, e.meta.set, e.by_user])], [200, 'real_estate', [['vertical_set', 'Vertical: derived → Real estate', { vertical: null, vertical_via: null }, { vertical: 'real_estate', vertical_via: null }, CY]]]);
  assert.equal((await setVertical(sb, { businessId: B, userId: CY, body: { type: 'employer', id: id(1), vertical: 'hospitality', expect: null } })).status, 409);
  assert.equal((await setVertical(sb, { businessId: B, userId: CY, body: { type: 'employer', id: id(1), vertical: 'real_estate' } })).body.unchanged, true);
  await setVertical(sb, { businessId: B, userId: CY, body: { type: 'employer', id: id(1), vertical: null, expect: 'real_estate' } });
  assert.deepEqual([sb.db.sales_opportunities[0].vertical, sb.db.sales_flow_events.length], [null, 2]);
});

test('C5 + C6: the snapshot keeps the plan as the page reads it (nothing when there is no plan); Scout answers from the plan route, with no number of its own', async () => {
  stubReads();
  assert.equal(await planSnapshot(db(), B, { now: FEB19 }), null);
  const sb = db({ sales_plan_goals: [g(1, { target: 100, owner_user_id: CY }), g(2, { parent_id: id(1), vertical: 'hospitality', owner_user_id: CY, target: 1 }), g(3, { year: 2028, period_start: '2028-01-01', period_end: '2028-12-31' })] });
  const snap = await planSnapshot(sb, B, { now: FEB19 });
  assert.deepEqual(snap.years.map(y => [y.year, y.goals.map(r => [r.name, r.to_date, r.status]), y.tolerance_pct]), [[2027, [['Goal 1', 4, 'behind'], ['Goal 2', 2, 'done']], DEFAULT_TOLERANCE_PCT], [2028, [['Goal 3', 0, 'not_started']], DEFAULT_TOLERANCE_PCT]]);
  const ask = (q, over = {}) => ({ q, company: [], flags: {}, member: null, mine: false, ...over });
  assert.deepEqual([planAsk(ask('how are we doing against the plan')), planAsk(ask("what's behind")), planAsk(ask("Cyrus's goals", { member: { id: CY, name: 'Cyrus' } })), planAsk(ask('my goals', { mine: true })), planAsk(ask('show me the 2027 plan')), planAsk(ask("this week's goals", { mine: true })), planAsk(ask('who visited the site'))],
    ['all', 'behind', 'member', 'member', 'all', null, null]);
  const intent = salesIntents.find(i => i.id === 'plan');
  assert.ok(intent.match(ask('how are we doing against the plan')) && !intent.match(ask('who visited the site')) && !intent.match(ask("what's behind", { company: ['Hilton'] })));
  const run = (q, over) => intent.run(sb, { businessId: B, auth: { user: { id: JACK } }, ask: ask(q, over), now: FEB19, today: '2027-02-19' });
  const all = await run('how are we doing against the plan');
  assert.match(all.items[0].text, /^2027 plan as of 2027-02-19 · no vision line yet · 1 goal lines · 1 behind · 0 with no target · 14 of 15 verticals have no owner · on pace = within 10 % \(tolerance\)$/);
  assert.deepEqual(all.items.slice(1).map(i => i.text), [
    'Goal 1 · Funnel · approached · owner Cyrus · 2027-01-01 to 2027-12-31 · to date 4 · goal 100 · on pace for ~29 · Behind · children add to 1 of 100 · unallocated 99',
    '› Goal 2 · Funnel · approached · Hospitality · owner Cyrus · 2027-01-01 to 2027-12-31 · to date 2 · goal 1 · on pace for ~15 · Done']);
  assert.deepEqual([(await run("what's behind")).items.slice(1).map(i => i.title), (await run("Cyrus's goals", { member: { id: CY, name: 'Cyrus' } })).items.length - 1, (await run('my goals', { mine: true })).items.length - 1], [['Goal 1'], 2, 0]);
  assert.equal((await intent.run(sb, { businessId: B, auth: { user: { id: JACK } }, ask: ask('how are we doing against the plan'), now: NOV30, today: '2026-11-30' })).items[0].title, '2027 plan', 'before the year opens, the plan that has lines');
  assert.ok(!/@/.test(JSON.stringify([all, snap])));
});

test('rulings C-3 + C-8: Public Sector & HFAs is government; an approached line also takes a to-do on a company that moved to Contacted in the period and a person still to mark contacted', async () => {
  const { verticalOf } = await import('../../src/constants/verticals.js');
  assert.deepEqual([verticalOf({ kind: 'partner', category: '12. Public Sector & HFAs' }).vertical, verticalOf({ kind: 'partner', category: 'Unheard-of category' }).vertical], ['government', null]);
  const records = classifyRecords({
    opportunities: [{ id: id(1), stage: 'contacted' }, { id: id(2), stage: 'responded' }, { id: id(3), stage: 'target' }, { id: id(4), stage: 'contacted' }],
    stageMoves: [{ opportunity_id: id(1), to_stage: 'contacted', changed_at: '2027-02-03T20:00:00Z' }, { opportunity_id: id(1), to_stage: 'responded', changed_at: '2027-02-09T20:00:00Z' }, { opportunity_id: id(2), to_stage: 'contacted', changed_at: '2026-12-15T20:00:00Z' }, { opportunity_id: id(3), to_stage: 'lost', changed_at: '2027-02-04T20:00:00Z' }],
  });
  assert.deepEqual([1, 2, 3, 4].map(n => records.get(`employer:${id(n)}`).contacted_on), ['2027-02-03', '2026-12-15', null, null]);
  const row = (n, over) => ({ key: `todo:${id(50 + n)}`, kind: 'todo', id: id(50 + n), text: `To-do ${n}`, verb: 'next_steps', person: null, company: { type: 'employer', id: id(n) }, ...over });
  const rows = [row(1), row(2), row(3, { person: { key: 'p', name: 'Pat' } }), row(4, { person: { key: 'q', name: 'Quinn' } }), row(4, { id: id(60), key: `todo:${id(60)}`, verb: 'draft_email' })];
  const line = { id: id(900), measure_kind: 'funnel', measure_key: 'approached', vertical: null, period_start: '2027-02-01', period_end: '2027-02-28' };
  assert.deepEqual(todosForGoal(line, rows, { records }).map(t => [Number(t.id.slice(-2)), t.why]), [[51, 'By rule: its company moved to Contacted in this period'], [53, 'By rule: a person to mark contacted'], [60, 'By rule: a Draft email to-do']]);
  assert.deepEqual(todosForGoal({ ...line, measure_key: 'audience', period_start: '2026-12-01', period_end: '2026-12-31' }, rows, { records }).map(t => Number(t.id.slice(-2))), [52, 53, 60]);
  // C-5: the card of "Counts toward" shows what the to-do was linked to and the goal it now counts toward
  const { salesVerbs, salesWrites } = await import('./scoutVerbs.js');
  const sb = db({ sales_plan_goals: [g(1, { name: 'Approach employers' })], sales_opportunities: [{ id: id(7), business_id: B, organization: 'Hotel A' }] });
  salesWrites.todoLoad = async (s, b, tid) => ({ id: tid, kind: 'todo', status: 'open', text: 'Send the deck', prospect_contact_id: null, ...(tid === id(71) ? { link_type: 'employer', link_id: id(7) } : tid === id(72) ? { link_type: 'plan_goal', link_id: id(1) } : { link_type: null, link_id: null }) });
  const verb = salesVerbs.find(v => v.id === 'plan_count');
  const plan = await verb.plan(sb, { businessId: B }, [71, 72, 73].map(n => ({ key: `todos:${id(n)}`, entity: 'todos', id: id(n), title: 'Send the deck' })), { goal_id: id(1) });
  assert.deepEqual(plan.rows.map(r => [r.from, r.to, r.skipped || r.note || null, r.exec?.before || null]), [
    ['was: Hotel A', 'now: Approach employers', 'Undo puts the record link back', { link_type: 'employer', link_id: id(7) }],
    ['was: Approach employers', 'now: Approach employers', 'already counts toward it', null],
    ['was: no link', 'now: Approach employers', null, { link_type: null, link_id: null }]]);
  assert.ok((await verb.plan(sb, { businessId: B }, [], { goal_id: id(99) })).cant);
});

test('Stage 2 rulings: the four partner categories - CPA, Tax & Law Firms is brokers · consultants; Co-opetition & Housing Counseling is membership; Current Partners (active) is a status that names no vertical and yields to a real category; HR Research & Thought Leadership stays Partner · other', async () => {
  const { verticalOf, verticalLabel, categoryOf } = await import('../../src/constants/verticals.js');
  const v = category => verticalOf({ kind: 'partner', category }).vertical;
  assert.deepEqual([v('11. CPA, Tax & Law Firms'), v('14. Co-opetition & Housing Counseling'), v('1. Current Partners (active)'), v('13. HR Research & Thought Leadership')], ['brokers_consultants', 'membership', null, null]);
  assert.equal(verticalLabel({ kind: 'partner', vertical: v('13. HR Research & Thought Leadership') }), 'Partner · other');
  assert.equal(categoryOf(['1. Current Partners (active)', null, 'PEOs']), 'PEOs', 'the other category is the one read');
  assert.equal(v(categoryOf(['1. Current Partners (active)', 'PEOs'])), 'peo_platforms');
  assert.equal(categoryOf(['1. Current Partners (active)']), '1. Current Partners (active)');
  assert.equal(categoryOf([null, undefined]), null);
});

// ---- Stage 3: the monthly plan email (C5, P36-P39) ----
import { buildPlanEmail, PLAN_VERSIONS, PLAN_METHOD, PLAN_FOOT } from './teamEmails/planEmail.js';
import { planForEmail, planEmailPreview } from './planRoutes.js';
import { planEmailJob, planEmailDaysFor, hlJobs, PLAN_EMAIL_JOB } from './teamEmails/jobs.js';
import { loadSettings, KINDS, PLAN_PENDING_ERROR } from './teamEmails/send.js';
import { sendTest, updateTeamEmails, teamEmailState } from './teamEmails/settings.js';

const planDb = (extra = {}) => db({
  sales_plan_goals: [
    g(1, { name: 'Companies approached', target: 100, owner_user_id: JACK, obstacle: 'Zzobstacle list quality' }),
    g(2, { parent_id: id(1), level: 'quarter', name: 'Q1', period_start: '2027-01-01', period_end: '2027-03-31', target: 30 }), g(3, { parent_id: id(1), level: 'quarter', name: 'Q2', period_start: '2027-04-01', period_end: '2027-06-30', target: null }),
    g(4, { parent_id: id(1), name: 'Hotels', vertical: 'hospitality', owner_user_id: CY, target: 10 }),
    g(5, { name: 'Meetings held', measure_key: 'meeting', owner_user_id: null, target: null }),
    g(6, { name: 'A home for every hourly worker', measure_kind: null, measure_key: null, owner_user_id: null }),
  ], ...extra,
});

test('C5 the plan email: tables and inline styles only; both versions carry the vision, the goals with "on pace for" as a count, the lead goal by quarter, the seven verticals, the four funnel tiles and the method box; gaps are said, never left out', async () => {
  stubReads();
  assert.equal(await planForEmail(db(), B, { now: FEB19 }), null, 'no plan, no email');
  const sb = planDb();
  const plan = await planForEmail(sb, B, { now: FEB19 });
  assert.deepEqual([plan.year, plan.today, plan.week_of_year, plan.vision], [2027, '2027-02-19', 7, 'A home for every hourly worker']);
  assert.equal((await planForEmail(sb, B, { now: NOV30 })).year, 2027, 'before the year opens, the next year that has a line');
  const internal = buildPlanEmail(plan), investor = buildPlanEmail(plan, { version: 'investor' });
  assert.deepEqual(PLAN_VERSIONS, ['internal', 'investor']);
  assert.throws(() => buildPlanEmail(plan, { version: 'board' }), /version must be/);
  assert.equal(internal.subject, '2027 plan · February snapshot — 2 goals · as of Feb 19');
  assert.deepEqual([internal.goals, internal.quarters, internal.obstacles, investor.obstacles], [2, 2, 1, 0]);
  const lines = internal.text.split('\n');
  assert.equal(lines[1], 'As of Feb 19, 2027 · week 7 of 52 · actuals are read from the Scorecard and the account funnel');
  assert.deepEqual(lines.slice(lines.indexOf('GOALS'), lines.indexOf('GOALS') + 4), ['GOALS', 'Goal · Owner · To date · On pace for · Goal · Status',
    'Companies approached · Jack · 4 · ~29 · 100 · ▼ Behind', 'Meetings held · No owner · 1 · — · — · No target yet']);
  assert.deepEqual(lines.slice(lines.indexOf('THE LEAD GOAL BY QUARTER'), lines.indexOf('THE LEAD GOAL BY QUARTER') + 4), ['THE LEAD GOAL BY QUARTER', 'Companies approached', 'Q1: goal 30 · to date 4', 'Q2: goal No target yet · to date —']);
  const v = lines.indexOf('BY VERTICAL');
  assert.deepEqual(lines.slice(v + 1, v + 9), ['Vertical · Owner · Approached · Meetings · Clients · Status', 'Hospitality · Cyrus · 2 · 1 · 1 · ▲ Ahead', 'Real estate · No owner · 1 · 0 · 0 · —',
    'Wealth · banks · credit unions · No owner · 0 · 0 · 0 · —', 'Government · No owner · 0 · 0 · 0 · —', 'Brokers · consultants · No owner · 0 · 0 · 0 · —', 'PEO · platforms · No owner · 0 · 0 · 0 · —', 'Membership · No owner · 0 · 0 · 0 · —']);
  assert.ok(internal.text.includes('THE ACCOUNT FUNNEL · COMPANIES FIRST APPROACHED IN 2027\nApproached 4 · Came back 0 · Meetings 1 · Clients 1'));
  assert.ok(internal.text.includes('OBSTACLES · INTERNAL\nCompanies approached: Zzobstacle list quality'));
  for (const mail of [internal, investor]) {
    assert.ok(mail.text.includes(`How to read this. ${PLAN_METHOD}`) && /is a count, not a forecast/.test(mail.html), 'the method box says it is not a forecast');
    assert.ok(mail.text.includes('A home for every hourly worker') && mail.html.includes('A home for every hourly worker'));
    assert.ok(!/<style|<img|<svg|<script|class=|display:\s*(?:flex|grid)|position:/i.test(mail.html), 'tables and inline styles only');
    assert.ok((mail.html.match(/<table role="presentation"/g) || []).length >= 8);
    assert.ok(!/%\s*(?:of|on pace|ahead|behind)|\d%/.test(mail.text), 'no percentage: pace and status are counts and words');
    assert.ok(!/@/.test(mail.text + mail.subject + mail.html.replace(/font-family[^;"]*/g, '')), 'no address');
    assert.ok(/~29/.test(mail.html) && />▼ Behind</.test(mail.html) && />No target yet</.test(mail.html));
  }
  // top-level vertical lines typed before the company-wide goal: the company-wide one still leads
  const mixed = buildPlanEmail({ ...plan, goals: [{ ...plan.goals.find(r => r.name === 'Hotels'), parent_id: null, depth: 0 }, ...plan.goals.filter(r => r.name !== 'Hotels')] });
  assert.deepEqual([mixed.goals, mixed.quarters, mixed.text.split('\n')[mixed.text.split('\n').indexOf('THE LEAD GOAL BY QUARTER') + 1]], [2, 2, 'Companies approached']);
  // F-4: the Goals table lists company-wide lines only - a vertical's line is said once, under "By vertical"
  const goalsBlock = t => { const l = t.split('\n'); return l.slice(l.indexOf('GOALS') + 2, l.indexOf('', l.indexOf('GOALS'))); };
  assert.deepEqual(goalsBlock(mixed.text).map(l => l.split(' · ')[0]), ['Companies approached', 'Meetings held']);
  assert.ok(!goalsBlock(internal.text).some(l => l.startsWith('Hotels')) && internal.text.includes('Hospitality · Cyrus · 2 · 1 · 1 · ▲ Ahead'));
  const onlyVerticals = buildPlanEmail({ ...plan, goals: plan.goals.filter(r => r.name === 'Hotels').map(r => ({ ...r, parent_id: null, depth: 0, obstacle: 'Zzgm turnover' })) });
  assert.deepEqual([onlyVerticals.goals, goalsBlock(onlyVerticals.text), onlyVerticals.text.includes('THE LEAD GOAL BY QUARTER\nHotels'), onlyVerticals.text.includes('Hotels: Zzgm turnover')], [0, ['No company-wide goal yet'], true, true]);
  // a plan with no vision and no quarters says so
  const bare = db({ sales_plan_goals: [g(1, { target: 100 })] });
  const b = buildPlanEmail(await planForEmail(bare, B, { now: NOV30 }));
  assert.ok(b.text.includes('No vision line yet') && b.text.includes('No quarter split yet') && />No vision line yet</.test(b.html));
  assert.equal(b.text.split('\n')[1], 'As of Nov 30, 2026 · the plan year opens Jan 1, 2027 · actuals are read from the Scorecard and the account funnel');
  assert.ok(b.text.includes('Goal 1 · Jack · 0 · — · 100 · ○ Not started'));
});

test('P37 the investor plan email strips owners, obstacles and scores by rule: no member name, no Owner column, no obstacle, no link into the app; an unowned vertical reads "Not yet staffed"', async () => {
  stubReads();
  const sb = planDb();
  const plan = await planForEmail(sb, B, { now: FEB19 });
  // a field the builder has never heard of cannot ride through: the builder only ever sees investorPlan(plan)
  const dirty = { ...plan, goals: plan.goals.map(r => ({ ...r, score: 97, tier: 'A', note: 'Zznote', todos: [{ text: 'call Zzperson' }] })) };
  const investor = buildPlanEmail(dirty, { version: 'investor' });
  const all = investor.subject + investor.text + investor.html;
  for (const word of ['Jack', 'Cyrus', 'Claire', 'Zzobstacle', 'Zznote', 'Zzperson', 'Owner', 'No owner', 'Obstacle', 'OBSTACLES', 'What could stop it', 'Open the Plan', 'tab=dashboard', 'manage recipients', JACK, CY]) assert.ok(!all.includes(word), `the investor version holds ${word}`);
  const lines = investor.text.split('\n');
  assert.deepEqual(lines.slice(lines.indexOf('GOALS') + 1, lines.indexOf('GOALS') + 4), ['Goal · To date · On pace for · Goal · Status', 'Companies approached · 4 · ~29 · 100 · ▼ Behind', 'Meetings held · 1 · — · — · No target yet']);
  const v = lines.indexOf('BY VERTICAL');
  assert.deepEqual(lines.slice(v + 1, v + 4), ['Vertical · Approached · Meetings · Clients · Status', 'Hospitality · 2 · 1 · 1 · ▲ Ahead', 'Real estate · 1 · 0 · 0 · Not yet staffed']);
  assert.equal(lines[lines.length - 1], PLAN_FOOT.investor);
  assert.ok(!/<a /.test(investor.html), 'nothing links anywhere');
  const internal = buildPlanEmail(dirty);
  assert.ok(internal.text.includes('Cyrus') && internal.text.includes('Zzobstacle') && internal.text.endsWith(PLAN_FOOT.internal) && /Open the Plan/.test(internal.html));
  const prev = await planEmailPreview(sb, B, { version: 'investor', now: FEB19 });
  assert.deepEqual([prev.status, prev.body.version, /Cyrus|Zzobstacle/.test(JSON.stringify(prev.body))], [200, 'investor', false]);
  assert.deepEqual([(await planEmailPreview(sb, B, { version: 'x' })).status, (await planEmailPreview(db(), B, { now: FEB19 })).status], [400, 404]);
});

test('C5 the plan email job: its switch ships OFF and sends nothing; "Send a test to me only" goes to the sending mailbox alone in the version asked for, through the one send path; ON runs on the first of the LA month; no plan sends nothing; before the migration every door says so', async () => {
  stubReads();
  assert.ok(KINDS.includes('plan'));
  const OWNER_MAIL = addr('jack');
  const team = (plan_on, goals = true) => planDb({
    ...(goals ? {} : { sales_plan_goals: [] }),
    sales_team_email_settings: [{ business_id: B, sender_user_id: null, visitor_on: true, client_on: true, client_alert_since: '2026-11-01T00:00:00Z', weekend_on: false, funnel_tables: false, weekly_on: false, funnel_on: false, plan_on }],
    sales_team_email_recipients: [{ id: 'r1', business_id: B, address: addr('ana'), visitor_email: true, client_alert: true, added_at: '2026-11-04T01:00:00Z', archived_at: null }, { id: 'r2', business_id: B, address: addr('bo'), visitor_email: true, client_alert: true, added_at: '2026-11-04T02:00:00Z', archived_at: null }],
    sales_team_email_sends: [], sales_team_email_changes: [], sales_job_slots: [], visit_pull_runs: [],
  });
  const graph = () => {
    const calls = [];
    const grant = { scopes: ['Mail.Send'], error: null, account_email: OWNER_MAIL, connected_at: '2026-11-03T00:00:00Z' };
    return { calls, grantOf: async () => grant, deps: { now: () => FEB19, getGrant: async () => grant, accessTokenFor: async () => 'tok', fetch: async (url, init) => { calls.push(Buffer.from(init.body, 'base64').toString('utf8')); return { status: 202, ok: true, json: async () => ({}) }; } } };
  };
  const off = team(false), g1 = graph();
  assert.deepEqual(await planEmailJob(off, B, { now: FEB19, deps: g1.deps }), { status: 'skipped', reason: 'plan email is off' });
  assert.equal(g1.calls.length, 0);
  const t = await sendTest(off, { businessId: B, body: { kind: 'plan', version: 'investor' }, isOwner: true, deps: g1.deps });
  assert.deepEqual([t.status, t.body.status, t.body.recipients, t.body.version, t.body.year, t.body.goals], [200, 'sent', 1, 'investor', 2027, 2]);
  assert.match(t.body.subject, /^2027 plan · \w+ snapshot — 2 goals · as of \w+ \d+$/);
  assert.equal(g1.calls.length, 1);
  assert.ok(g1.calls[0].startsWith(`To: ${OWNER_MAIL}\r\n`), 'the sending mailbox only, never the list');
  assert.deepEqual(off.db.sales_team_email_sends.map(r => [r.kind, r.test, r.recipients, r.status]), [['plan', true, 1, 'sent']]);
  assert.equal(/@/.test(JSON.stringify(t.body)), false);
  assert.equal(off.db.sales_team_email_settings[0].plan_on, false, 'a test never turns the switch');
  assert.equal((await sendTest(off, { businessId: B, body: { kind: 'plan', version: 'x' }, isOwner: true, deps: g1.deps })).status, 400);
  assert.equal((await sendTest(off, { businessId: B, body: { kind: 'plan' }, isOwner: false, deps: g1.deps })).status, 403);
  assert.deepEqual(await planEmailDaysFor(off, B, Date.parse('2027-02-01T16:00:00Z')), []);

  const on = team(true), g2 = graph();
  assert.equal((await planEmailDaysFor(on, B, Date.parse('2027-02-01T16:00:00Z'))).length, 7);
  assert.deepEqual(await planEmailDaysFor(on, B, Date.parse('2027-02-02T16:00:00Z')), []);
  const r = await planEmailJob(on, B, { now: FEB19, deps: g2.deps });
  assert.deepEqual([r.status, r.recipients, r.version, r.year], ['sent', 2, 'internal', 2027]);
  const job = hlJobs({ runApolloSync: async () => ({}), pull: async () => ({}), deps: {} }).find(j => j.name === PLAN_EMAIL_JOB);
  assert.ok(job && job.at === '07:20' && job.scope === 'team');
  assert.equal((await teamEmailState(on, B, JACK, { isOwner: true, grantOf: g2.grantOf, now: FEB19 })).body.plan_on, true);
  assert.equal((await updateTeamEmails(on, { businessId: B, userId: JACK, body: { plan_on: false }, isOwner: true, grantOf: g2.grantOf })).body.plan_on, false);
  assert.equal((await updateTeamEmails(on, { businessId: B, userId: JACK, body: { plan_on: 'yes' }, isOwner: true, grantOf: g2.grantOf })).status, 400);
  assert.equal((await updateTeamEmails(on, { businessId: B, userId: CY, body: { plan_on: true }, isOwner: false, grantOf: g2.grantOf })).status, 403);

  const empty = team(true, false), g4 = graph();
  assert.deepEqual(await planEmailJob(empty, B, { now: FEB19, deps: g4.deps }), { status: 'skipped', reason: 'the plan has no line yet' });
  const te = await sendTest(empty, { businessId: B, body: { kind: 'plan' }, isOwner: true, deps: g4.deps });
  assert.deepEqual([te.status, te.body.status, te.body.reason, g4.calls.length], [200, 'skipped', 'the plan has no line yet', 0]);

  const base = team(false), g3 = graph();
  const pending = { ...base, from: tb => (tb === 'sales_team_email_settings' ? { ...base.from(tb), select: cols => (/plan_on/.test(cols) ? { eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '42703', message: 'column sales_team_email_settings.plan_on does not exist' } }) }) } : base.from(tb).select(cols)) } : base.from(tb)) };
  const ps = await loadSettings(pending, B);
  assert.deepEqual([ps.plan_pending, ps.funnel_pending, ps.funnel_on], [true, undefined, false]);
  assert.ok(!('plan_on' in (await teamEmailState(pending, B, JACK, { isOwner: true, grantOf: g3.grantOf, now: FEB19 })).body));
  assert.deepEqual(await planEmailJob(pending, B, { now: FEB19, deps: g3.deps, test: true }), { status: 'skipped', reason: PLAN_PENDING_ERROR });
  assert.equal((await sendTest(pending, { businessId: B, body: { kind: 'plan' }, isOwner: true, deps: g3.deps })).status, 503);
  assert.equal((await updateTeamEmails(pending, { businessId: B, userId: JACK, body: { plan_on: true }, isOwner: true, grantOf: g3.grantOf })).status, 503);
  assert.deepEqual(await planEmailDaysFor(pending, B, Date.parse('2027-02-01T16:00:00Z')), []);
  assert.equal(g3.calls.length, 0);
  assert.match(fs.readFileSync(new URL('../../supabase/migrations/20261206_company_plan_v1_stage3.sql', import.meta.url), 'utf8'), /plan_on boolean NOT NULL DEFAULT false[\s\S]*'funnel', 'plan'\)/);
});

import { leadOf, attachesTo } from './planMath.js';
import { attachVerticalLines, planPulse } from './planRoutes.js';

test('F-4 one lead rule: the company-wide goal leads the Plan, Home’s pulse and the email whatever was typed first; vertical lines follow as typed', async () => {
  stubReads();
  const typed = [g(1, { name: 'Hospitality', vertical: 'hospitality', measure_key: 'meeting', target: 10 }), g(2, { name: 'Real estate', vertical: 'real_estate', measure_key: 'client', target: 3 }), g(3, { name: 'The sentence', measure_kind: null, measure_key: null }),
    g(4, { name: 'Meetings with targets', measure_key: 'meeting', target: 31 }), g(5, { name: 'Clients', measure_key: 'client', target: 6 })];
  assert.deepEqual([leadOf(typed.filter(x => x.measure_kind)).name, leadOf(typed.slice(0, 2)).name, leadOf([])], ['Meetings with targets', 'Hospitality', null]);
  const sb = db({ sales_plan_goals: typed });
  const plan = (await loadPlan(sb, B, { year: 2027, now: FEB19, role: 'owner', userId: JACK })).body;
  assert.deepEqual(plan.goals.map(r => r.name), ['Meetings with targets', 'Clients', 'Hospitality', 'Real estate'], 'company-wide first, then the vertical lines in the order typed');
  const pulse = (await planPulse(db({ sales_plan_goals: typed.map(x => ({ ...x, year: 2027 })) }), B, { now: FEB19 })).body.pulse;
  assert.equal(pulse.goal.name, 'Meetings with targets');
  assert.equal((await planPulse(db({ sales_plan_goals: typed.slice(0, 2) }), B, { now: FEB19 })).body.pulse.goal.name, 'Hospitality', 'a plan of vertical lines only leads with its first');
  const mail = buildPlanEmail(await planForEmail(sb, B, { now: FEB19 }));
  assert.ok(mail.text.includes('THE LEAD GOAL BY QUARTER\nMeetings with targets') && mail.subject.includes('2 goals'));
});

test('F-2 a vertical line finds the company-wide goal with its measure: at its own creation, when the goal is typed after it, in the one-time pass, and by the owner’s hand from the edit panel - one event each, never a second number', async () => {
  stubReads();
  const sb = db(), owner = as(sb, JACK, 'owner'), cy = as(sb, CY, 'member');
  let minute = 0;
  const make = async body => (await createGoal(sb, { ...owner, now: NOV30 + 60000 * minute++, body: { year: 2027, ...body } })).body;
  // typed first, at the top level: nothing to sit under yet
  const hosp = await make({ name: 'Hospitality', measure_kind: 'funnel', measure_key: 'meeting', vertical: 'hospitality', owner_user_id: CY, target: 10 });
  const realty = await make({ name: 'Real estate', measure_kind: 'funnel', measure_key: 'client', vertical: 'real_estate', target: 3 });
  assert.deepEqual([hosp.goal.parent_id, hosp.attached_under, realty.goal.parent_id], [null, null, null]);
  // the company-wide goal typed after them takes the lines on its measure, and only those
  const wide = await make({ name: 'Meetings with target accounts', measure_kind: 'funnel', measure_key: 'meeting', target: 31 });
  assert.deepEqual([wide.goal.parent_id, wide.attached_lines.map(l => [l.name, l.under.name])], [null, [['Hospitality', 'Meetings with target accounts']]]);
  const row = id => sb.db.sales_plan_goals.find(r => r.id === id);
  assert.deepEqual([row(hosp.goal.id).parent_id, row(realty.goal.id).parent_id], [wide.goal.id, null], 'the clients line has no company-wide goal and stands alone');
  // a vertical line typed after the goal goes under it at creation - no parent sent
  const gov = await make({ name: 'Government', measure_kind: 'funnel', measure_key: 'meeting', vertical: 'government', target: 5 });
  assert.deepEqual([gov.goal.parent_id, gov.attached_under], [wide.goal.id, { id: wide.goal.id, name: 'Meetings with target accounts' }]);
  const events = id => sb.db.sales_plan_goal_events.filter(e => e.goal_id === id).map(e => [e.kind, e.after.parent_id ?? null, e.note]);
  assert.deepEqual(events(hosp.goal.id), [['create', null, null], ['edit', wide.goal.id, 'Now under “Meetings with target accounts” (same measure)']]);
  assert.deepEqual(events(gov.goal.id), [['create', wide.goal.id, null]]);
  // the children-add-to line now works without re-typing; every to-date is still read from its own source
  const plan = (await loadPlan(sb, B, { year: 2027, now: FEB19, role: 'owner', userId: JACK })).body;
  const top = plan.goals.find(r => r.id === wide.goal.id);
  assert.deepEqual([plan.goals.map(r => [r.name, r.depth]), top.allocations.map(a => a.line), top.to_date, plan.goals.find(r => r.name === 'Hospitality').to_date],
    [[['Meetings with target accounts', 0], ['Hospitality', 1], ['Government', 1], ['Real estate', 0]], ['children add to 15 of 31 · unallocated 16'], 1, 1]);
  // the edit panel: the owner moves a line out and back; a member, a mismatched measure, a period row and a vertical goal are refused
  const out = await updateGoal(sb, { ...owner, id: hosp.goal.id, body: { parent_id: null } });
  assert.deepEqual([out.status, out.body.goal.parent_id, out.body.event.kind, sb.db.sales_plan_goal_events.at(-1).note], [200, null, 'edit', 'Now its own line']);
  assert.equal((await updateGoal(sb, { ...cy, id: hosp.goal.id, body: { parent_id: wide.goal.id } })).status, 403, 'a member owns the line but not its place');
  assert.deepEqual([(await updateGoal(sb, { ...owner, id: realty.goal.id, body: { parent_id: wide.goal.id } })).status, (await updateGoal(sb, { ...owner, id: hosp.goal.id, body: { parent_id: gov.goal.id } })).status,
    (await updateGoal(sb, { ...owner, id: wide.goal.id, body: { parent_id: gov.goal.id } })).status, (await updateGoal(sb, { ...owner, id: hosp.goal.id, body: { parent_id: id(999) } })).status], [400, 400, 400, 404]);
  const back = await updateGoal(sb, { ...owner, id: hosp.goal.id, body: { parent_id: wide.goal.id, note: 'Back under the goal' } });
  assert.deepEqual([back.body.goal.parent_id, sb.db.sales_plan_goal_events.at(-1).note, (await updateGoal(sb, { ...owner, id: hosp.goal.id, body: { parent_id: wide.goal.id } })).body.unchanged], [wide.goal.id, 'Back under the goal', true]);
  // the one-time pass over lines typed before this rule: the matching ones move, the rest stay, a second run moves nothing
  const old = db({ sales_plan_goals: [g(1, { name: 'Hospitality', vertical: 'hospitality', measure_key: 'meeting', target: 10 }), g(2, { name: 'Real estate', vertical: 'real_estate', measure_key: 'client', target: 3 }), g(3, { name: 'Brokers', vertical: 'brokers_consultants', measure_key: 'meeting', target: 5 }),
    g(4, { name: 'Meetings', measure_key: 'meeting', target: 31 }), g(5, { name: 'Other year', year: 2028, period_start: '2028-01-01', period_end: '2028-12-31', vertical: 'government', measure_key: 'meeting' })] });
  const moved = await attachVerticalLines(old, { businessId: B, year: 2027, userId: JACK, now: NOV30 });
  assert.deepEqual([moved.map(m => [m.name, m.under.name]), old.db.sales_plan_goals.map(r => r.parent_id), old.db.sales_plan_goal_events.map(e => [e.kind, e.by_user, e.before.parent_id, e.after.parent_id])],
    [[['Hospitality', 'Meetings'], ['Brokers', 'Meetings']], [id(4), null, id(4), null, null], [['edit', JACK, null, id(4)], ['edit', JACK, null, id(4)]]]);
  assert.deepEqual([(await attachVerticalLines(old, { businessId: B, year: 2027, userId: JACK, now: NOV30 })).length, old.db.sales_plan_goal_events.length], [0, 2]);
  assert.deepEqual([attachesTo(g(1, { vertical: 'hospitality' }), g(2)), attachesTo(g(1, { vertical: 'hospitality' }), g(2, { measure_key: 'meeting' })), attachesTo(g(1, { vertical: 'hospitality' }), g(2, { vertical: 'government' })), attachesTo(g(1), g(2)),
    attachesTo(g(1, { vertical: 'hospitality' }), g(2, { period_end: '2027-06-30' })), attachesTo(g(1, { vertical: 'hospitality' }), g(2, { parent_id: id(9) }))], [true, false, false, false, false, false]);
});

test('F-3 + Goal splits across quarters in the same call: evenly from the typed target or typed, with the split’s own event; a split that cannot be made is refused before the line is written', async () => {
  stubReads();
  const sb = db(), owner = as(sb, JACK, 'owner');
  const even = await createGoal(sb, { ...owner, body: { year: 2027, name: 'Meetings with target accounts', measure_kind: 'funnel', measure_key: 'meeting', target: 31, split: { mode: 'even' } } });
  assert.deepEqual([even.status, even.body.goal.target, even.body.split.mode, even.body.split.children.map(c => [c.name, c.target, c.parent_id === even.body.goal.id])], [201, 31, 'even', [['Q1', 8, true], ['Q2', 8, true], ['Q3', 8, true], ['Q4', 7, true]]]);
  assert.deepEqual([sb.db.sales_plan_goals.find(r => r.id === even.body.goal.id).split, sb.db.sales_plan_goal_events.map(e => e.kind)], ['even', ['create', 'split']]);
  const typed = await createGoal(sb, { ...owner, body: { year: 2027, name: 'Clients', measure_kind: 'funnel', measure_key: 'client', target: 6, split: { mode: 'typed', values: [1, 1, null, 3] } } });
  assert.deepEqual(typed.body.split.children.map(c => c.target), [1, 1, null, 3]);
  const before = sb.db.sales_plan_goals.length;
  for (const [body, why] of [[{ measure_kind: 'funnel', measure_key: 'approached', split: { mode: 'even' } }, 'an even split with no target'], [{ measure_kind: 'funnel', measure_key: 'approached', target: 4, split: { mode: 'typed', values: [1, 2] } }, 'two values for four quarters'],
    [{ measure_kind: 'funnel', measure_key: 'approached', target: 4, split: { mode: 'thirds' } }, 'an unknown mode'], [{ measure_kind: 'outcome_date', split: { mode: 'even' } }, 'a yes / no line'], [{ split: { mode: 'even' } }, 'the vision line'],
    [{ parent_id: even.body.goal.id, period_start: '2027-01-01', split: { mode: 'even' } }, 'a quarter']]) assert.equal((await createGoal(sb, { ...owner, body: { year: 2027, name: 'x', ...body } })).status, 400, why);
  assert.equal(sb.db.sales_plan_goals.length, before, 'a refused split writes no line');
  // a vertical line typed with a split: under the goal AND split, one call
  const hosp = await createGoal(sb, { ...owner, body: { year: 2027, name: 'Hospitality', measure_kind: 'funnel', measure_key: 'meeting', vertical: 'hospitality', target: 10, split: { mode: 'even' } } });
  assert.deepEqual([hosp.body.attached_under.name, hosp.body.split.children.map(c => [c.target, c.vertical])], ['Meetings with target accounts', [[3, 'hospitality'], [3, 'hospitality'], [2, 'hospitality'], [2, 'hospitality']]]);
});
