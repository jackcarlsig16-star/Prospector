// node --test api/sales/mondayCard.test.mjs  (react-scripts' Jest only runs src/)
// goals-loop-v1 Stage 3: qualified_employers (new A + B in the week, from the tier history), the four levers and the
// bottleneck -> lever map, the card's rows, Set this week (typed cells + the lever + ONE week_set event, a moved cell
// refused, Undo), the card's body, Today's lever group with its virtual rows, and the email block with its one link.
// In-memory Supabase. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { weekMeasures, newQualified, setWeekCells, undoEvent, weeklyReads, writeWeekActuals } from './weeklyTargets.js';
import { buildLevers, leverFor, LEVER_KEYS } from './levers.js';
import { cardRows, chosenLever, loadMondayCard, planSetWeek, actSetWeek, CARD_ROWS } from './mondayCard.js';
import { buildToday, LEVER_SHOWN, leverText } from './todayRank.js';
import { buildMondayEmail, SET_WEEK_URL, SET_WEEK_WORD } from './teamEmails/mondayEmail.js';
import { mergeSettings } from '../../src/utils/visitorMetrics.js';
import { SCORECARD_DEFAULTS, PLAN_MEASURES } from '../../src/utils/weeklyTargets.js';

const B = 'b1', U = '11111111-1111-4111-8111-111111111111', LAST = '2026-11-30', THIS = '2026-12-07', TODAY = '2026-12-10';
const NOW = Date.parse('2026-12-10T20:00:00Z');
const run = (key, day, tier, flags = {}) => ({ company_key: key, run_at: `${day}T15:00:00Z`, tier, flags });
const item = (key, name, tier) => ({ key, name, tier, employees: 900, reason: null, always_on: false, computed_at: '2026-11-20T15:00:00Z' });
const co = (id, name, over = {}) => ({ key: `employer:${id}`, aliases: [`employer:${id}`], id, type: 'employer', name, employees: 900, meeting_refs: [], first_touch: null, last_touch: null, replied: false, meeting: false, client: false, verbal_yes: false, stage: 'contacted', evidence: {}, ...over });
// Arbor became A on Dec 8 (this week), Birch B on Dec 2 (last week), Cedar was A all along; Dune went A -> C.
const RUNS = [
  run('employer:a', '2026-11-27', 'C'), run('employer:a', '2026-12-08', 'A'), run('employer:b', '2026-11-27', 'NQ'), run('employer:b', '2026-12-02', 'B'),
  run('employer:c', '2026-11-27', 'A'), run('employer:d', '2026-11-27', 'A'), run('employer:d', '2026-12-08', 'C'),
];
const inputs = (over = {}) => ({
  rows: { opportunities: [], targets: [], partners: [], messages: [], calEvents: [], visits: [], delivered: [], linkedinReplies: [] },
  companies: [
    co('a', 'Arbor'), co('b', 'Birch', { first_touch: '2026-12-03', last_touch: '2026-12-03' }), co('c', 'Cedar'),
    co('r', 'Reed', { replied: true, first_touch: '2026-11-10', last_touch: '2026-11-12', evidence: { replied: { day: '2026-11-17' } } }),
    co('m', 'Moss', { meeting: true, first_touch: '2026-11-01', last_touch: '2026-11-20', stage: 'meeting', meeting_refs: [{ kind: 'calendar', id: 'e1', day: '2026-11-18' }] }),
    co('p', 'Pine', { meeting: true, stage: 'proposal_pilot', meeting_refs: [{ kind: 'calendar', id: 'e2', day: '2026-11-18' }] }),
  ],
  stageLog: [], daily: [], strategicPartners: [], visitorSettings: mergeSettings(), settings: SCORECARD_DEFAULTS, fortune500: { employers: new Set(), targets: new Set(), list: null },
  qualItems: [item('employer:a', 'Arbor', 'A'), item('employer:b', 'Birch', 'B'), item('employer:c', 'Cedar', 'A'), item('employer:d', 'Dune', 'C')], tierRuns: RUNS, ...over,
});
const target = (week, over = {}) => ({ id: `t-${week}`, business_id: B, week_start: week, label: 'Ramp', quarter: 'Dec 2026', phase: 'ramp', sources: {}, basis: {}, lever: null, decision_text: null,
  emails_delivered: 300, replies_target: 3, first_meetings: 2, high_intent_lives: null, lives_signed_total: null, signed_employers_target: null, qualified_employers_target: 2, new_employers_reached: null, fortune500_reached: null, linkedin_tasks: null, ...over });
const db = (seed = {}) => fakeSupabase({ sales_weekly_targets: [target(LAST), target(THIS, { sources: { emails_delivered: 'formula', replies_target: 'formula' } })], sales_weekly_actuals: [], sales_weekly_events: [], sales_goal_settings: [], sales_channels: [], ...seed });
const withInputs = async (value, work) => { const was = weeklyReads.inputs; weeklyReads.inputs = async () => value; try { return await work(); } finally { weeklyReads.inputs = was; } };

test('qualified_employers: the companies that became A or B in the week; absent until the tier history reaches the Monday; the writer stores it and signed employers', async () => {
  assert.deepEqual(newQualified(inputs(), THIS).map(f => [f.name, f.track]), [['Arbor', 'A']], 'Cedar was A already; Dune left');
  assert.deepEqual(newQualified(inputs(), LAST).map(f => [f.name, f.track]), [['Birch', 'B']]);
  assert.deepEqual(weekMeasures(inputs(), THIS, { now: NOW }).qualified_employers, { value: 1, detail: { new_a: 1, new_b: 0, companies: ['Arbor'] } });
  assert.equal(newQualified(inputs(), '2026-11-16'), null, 'no run on or before that Monday');
  assert.equal(weekMeasures(inputs({ tierRuns: null }), THIS, { now: NOW }).qualified_employers, undefined);
  assert.deepEqual(PLAN_MEASURES, ['signed_employers', 'qualified_employers']);
  const sb = db();
  const done = await withInputs(inputs(), () => writeWeekActuals(sb, { businessId: B, weekStart: LAST, origin: 'system', now: NOW }));
  assert.deepEqual(done.body.written.filter(r => PLAN_MEASURES.includes(r.measure)).map(r => [r.measure, r.value]), [['signed_employers', 0], ['qualified_employers', 1]]);
});

test('the levers: each a count and a list by its own days setting; a setting not typed gives no list; business days', () => {
  const L = buildLevers({ inputs: inputs(), goal: { lever_days: 2, lever_reply_days: 5, lever_deal_days: 10 }, today: TODAY });
  assert.deepEqual(Object.keys(L), LEVER_KEYS);
  assert.deepEqual(L.new_ab_this_week.rows.map(r => [r.name, r.type, r.id, r.reason]), [['Arbor', 'employer', 'a', 'became tier A Dec 8 · not yet contacted']]);
  assert.deepEqual(L.qualified_not_emailed.rows.map(r => r.name), ['Cedar'], 'Arbor is 2 business days in (not over), Birch was touched after it became B');
  assert.match(L.qualified_not_emailed.rows[0].reason, /^tier A since Nov 27 · no touch in 9 business days$/);
  assert.deepEqual(L.replies_no_meeting.rows.map(r => [r.name, r.reason]), [['Reed', 'replied Nov 17 · no meeting in 17 business days']]);
  assert.deepEqual(L.meetings_no_deal.rows.map(r => r.name), ['Moss'], 'Pine is at the proposal stage');
  assert.deepEqual([L.meetings_no_deal.count, L.meetings_no_deal.days, L.meetings_no_deal.unset], [1, 10, false]);
  const none = buildLevers({ inputs: inputs(), goal: {}, today: TODAY });
  assert.deepEqual(LEVER_KEYS.map(k => [none[k].unset, none[k].count]), [[false, 1], [true, null], [true, null], [true, null]], 'new A and B needs no setting; the rest say not set');
  assert.equal(buildLevers({ inputs: inputs(), goal: { lever_reply_days: 30 }, today: TODAY }).replies_no_meeting.count, 0);
});

test('the bottleneck picks the lever: G1 -> replied no meeting, G3 -> new A and B, G6 -> met no proposal; replies below amber -> qualified not emailed; else none', () => {
  assert.equal(leverFor({ bottleneck: { key: 'G1' } }), 'replies_no_meeting');
  assert.equal(leverFor({ bottleneck: { key: 'G3' } }), 'new_ab_this_week');
  assert.equal(leverFor({ bottleneck: { key: 'G6' } }), 'meetings_no_deal');
  assert.equal(leverFor({ bottleneck: { key: 'G4' }, rows: [{ measure: 'replies', colour: 'red' }] }), 'qualified_not_emailed');
  assert.equal(leverFor({ bottleneck: null, rows: [{ measure: 'replies', colour: 'amber' }] }), null);
});

test('the card rows: target, actual, delta and colour word per measure, the cell’s source; a stored lever stands over the computed one', () => {
  const body = { measures: [{ measure: 'emails_delivered', value: 110 }, { measure: 'replies', value: 4 }, { measure: 'first_meetings', value: 2 }], plan_measures: [{ measure: 'qualified_employers', value: 1 }], gauges: [{ key: 'G3', label: 'Emails delivered this week', colour: 'red', target: 300, actual: 110, pct: 37 }] };
  const rows = cardRows(body, target(LAST, { sources: { replies_target: 'typed' } }), SCORECARD_DEFAULTS), by = Object.fromEntries(rows.map(r => [r.measure, r]));
  assert.equal(rows.length, CARD_ROWS.length);
  assert.deepEqual([by.emails_delivered.target, by.emails_delivered.actual, by.emails_delivered.delta, by.emails_delivered.colour, by.emails_delivered.word, by.emails_delivered.source], [300, 110, -190, 'red', 'miss', 'imported']);
  assert.deepEqual([by.replies.delta, by.replies.colour, by.replies.source], [1, 'green', 'typed']);
  assert.deepEqual([by.qualified_employers.target, by.qualified_employers.actual, by.qualified_employers.colour], [2, 1, 'amber']);
  assert.deepEqual([by.lives_signed.target, by.lives_signed.colour, by.lives_signed.word, by.lives_signed.source], [null, 'none', null, null]);
  const pick = t => chosenLever({ thisTarget: t, lastBody: body, lastTarget: target(LAST), settings: SCORECARD_DEFAULTS });
  assert.deepEqual(pick(target(THIS)), { key: 'new_ab_this_week', word: 'New A and B this week', source: 'computed' });
  assert.deepEqual(pick(target(THIS, { lever: 'meetings_no_deal' })), { key: 'meetings_no_deal', word: 'Met, no proposal', source: 'stored' });
});

test('Set this week: the plan writes nothing; the act types the cells, stores the lever and leaves ONE week_set event; a moved cell is refused; Undo puts all of it back', async () => {
  const sb = db(), row = async () => (await sb.from('sales_weekly_targets').select('*').eq('week_start', THIS)).data[0];
  const plan = await planSetWeek(sb, { businessId: B, body: { values: { emails_delivered: 250, first_meetings: 2 }, lever: 'new_ab_this_week' }, now: NOW });
  assert.equal(plan.status, 200);
  assert.deepEqual(plan.body.rows.map(r => [r.key, r.from, r.to]), [['emails_delivered', '300 · formula', '250 · typed'], ['first_meetings', '2 · imported', '2 · typed'], ['lever', 'none', 'New A and B this week']]);
  assert.deepEqual(plan.body.confirm, { week: THIS, values: { emails_delivered: 250, first_meetings: 2 }, expect: { emails_delivered: 300, first_meetings: 2 }, lever: 'new_ab_this_week' });
  assert.equal((await row()).emails_delivered, 300, 'the plan wrote nothing');
  assert.equal(sb.db.sales_weekly_events.length, 0);

  const stale = await actSetWeek(sb, { businessId: B, userId: U, body: { ...plan.body.confirm, expect: { ...plan.body.confirm.expect, emails_delivered: 299 } }, now: NOW });
  assert.deepEqual([stale.status, stale.body.measure], [409, 'emails_delivered']);
  assert.equal((await actSetWeek(sb, { businessId: B, userId: U, body: { ...plan.body.confirm, week: LAST }, now: NOW })).status, 409, 'the week turned over');

  const act = await actSetWeek(sb, { businessId: B, userId: U, body: plan.body.confirm, now: NOW });
  assert.deepEqual([act.status, act.body.applied], [200, true]);
  const after = await row();
  assert.deepEqual([after.emails_delivered, after.first_meetings, after.lever, after.sources], [250, 2, 'new_ab_this_week', { emails_delivered: 'typed', replies_target: 'formula', first_meetings: 'typed' }]);
  assert.equal(sb.db.sales_weekly_events.length, 1);
  const ev = sb.db.sales_weekly_events[0];
  assert.deepEqual([ev.kind, ev.week_start, ev.measure, ev.before, ev.after, ev.by_user], ['week_set', THIS, null,
    { values: { emails_delivered: 300, first_meetings: 2 }, sources: { emails_delivered: 'formula', first_meetings: null }, lever: null }, { values: { emails_delivered: 250, first_meetings: 2 }, lever: 'new_ab_this_week' }, U]);

  const again = await planSetWeek(sb, { businessId: B, body: { values: { emails_delivered: 250 }, lever: 'new_ab_this_week' }, now: NOW });
  assert.equal(again.body.unchanged, true);
  const undo = await undoEvent(sb, { businessId: B, userId: U, eventId: ev.id, now: NOW });
  assert.deepEqual([undo.status, undo.body.kind], [200, 'week_set']);
  const back = await row();
  assert.deepEqual([back.emails_delivered, back.lever, back.sources], [300, null, { emails_delivered: 'formula', replies_target: 'formula' }]);
  assert.deepEqual(sb.db.sales_weekly_events.map(e => [e.kind, !!e.undone_at]), [['week_set', true], ['undo', false]]);

  for (const body of [{}, { values: { lives_to_date: 5 } }, { values: { emails_delivered: -1 } }, { values: { emails_delivered: '250' } }, { lever: 'nope' }]) assert.equal((await planSetWeek(sb, { businessId: B, body, now: NOW })).status, 400);
  assert.equal((await planSetWeek(db({ sales_weekly_targets: [target(LAST)] }), { businessId: B, body: { values: { emails_delivered: 1 } }, now: NOW })).status, 409, 'no row for the week');
  assert.equal((await setWeekCells(sb, { businessId: B, userId: U, week: THIS, set: { emails_delivered: 300 }, expect: { emails_delivered: 300 }, lever: undefined, now: NOW })).body.applied, true, 'the same figure, typed: the source moves');
});

test('the card’s body: last week’s rows and bottleneck, this week’s cells with their source and what today’s rates imply, the levers with the chosen one', async () => {
  const sb = db({ sales_weekly_actuals: [{ business_id: B, week_start: LAST, measure: 'emails_delivered', value: 110, source: 'read', detail: {} }], sales_goal_settings: [{ business_id: B, key: 'lever_days', value: 2, updated_at: '2026-12-01T00:00:00Z' }] });
  const r = await withInputs(inputs(), () => loadMondayCard(sb, B, { now: NOW }));
  assert.equal(r.status, 200);
  const b = r.body;
  assert.deepEqual([b.last.week_start, b.this.week_start, b.this.has_row, b.last.has_target], [LAST, THIS, true, true]);
  assert.deepEqual(b.last.rows.find(x => x.measure === 'emails_delivered').delta, -190);
  assert.equal(b.last.bottleneck.key, 'G1', 'first meetings 0 of 2 is the first gauge below amber');
  assert.deepEqual(b.lever, { key: 'replies_no_meeting', word: 'Replied, no meeting', source: 'computed' });
  assert.equal(b.this.rows.length, CARD_ROWS.length);
  assert.deepEqual(b.this.rows.filter(x => x.target != null).map(x => [x.column, x.target, x.source, x.editable]), [['emails_delivered', 300, 'formula', true], ['replies_target', 3, 'formula', true], ['first_meetings', 2, 'imported', true], ['qualified_employers_target', 2, 'imported', true]]);
  assert.deepEqual(b.levers.map(l => [l.key, l.count, l.unset, l.chosen]), [['new_ab_this_week', 1, false, false], ['qualified_not_emailed', 1, false, false], ['replies_no_meeting', null, true, true], ['meetings_no_deal', null, true, false]]);
  assert.deepEqual([b.decision.week_start, b.decision.text, b.decision.has_row], [LAST, null, true]);
  assert.equal(b.this.set, null);
});

test('Today: the lever is one group above the rest - a to-do at a lever company moves in with the reason as its why, a company with no to-do is a virtual row, a done one is gone', () => {
  const lever = { key: 'qualified_not_emailed', word: 'Qualified, not emailed', source: 'stored', says: 'Tier A or B with no touch of ours since.', count: 3, done: new Set([leverText('Qualified, not emailed', 'Dune')]),
    rows: [{ key: 'employer:c', type: 'employer', id: 'c', name: 'Cedar', reason: 'tier A since Nov 27' }, { key: 'employer:e', type: 'employer', id: 'e', name: 'Elm', reason: 'tier B since Dec 1' }, { key: 'dune', type: null, id: null, name: 'Dune', reason: 'tier A' }, { key: 'fir', type: null, id: null, name: 'Fir', reason: 'tier B since Dec 2' }] };
  const todos = [{ id: 't1', text: 'Email Cedar', link_type: 'employer', link_id: 'c', owner_user_id: U, due_date: null, origin: 'manual', created_at: '2026-12-01' }, { id: 't2', text: 'Other', link_type: null, link_id: null, owner_user_id: U, due_date: TODAY, origin: 'manual', created_at: '2026-12-01' }];
  const scores = [{ type: 'employer', id: 'c', name: 'Cedar', score: 50 }, { type: 'employer', id: 'e', name: 'Elm', score: 40, owner_user_id: 'someone' }];
  const view = buildToday({ todos, scores, lever, today: TODAY, members: [{ id: U, name: 'Jack C' }] });
  assert.deepEqual(view.groups.map(g => g.id), ['lever', 'due', 'top', 'visited', 'reply', 'rest']);
  const g = view.groups[0];
  assert.equal(g.label, 'Qualified, not emailed');
  assert.match(g.note, /the lever set for the week$/);
  assert.deepEqual(g.rows.map(r => [r.key, r.kind, r.virtual, r.why, r.rank]), [['todo:t1', 'todo', false, 'tier A since Nov 27', 1], ['lever:qualified_not_emailed:employer:e', 'lever', true, 'tier B since Dec 1', 2], ['lever:qualified_not_emailed:fir', 'lever', true, 'tier B since Dec 2', 3]]);
  assert.deepEqual([g.rows[1].text, g.rows[1].company.name, g.rows[1].source, g.rows[2].company.id], ['Qualified, not emailed: Elm', 'Elm', 'plan', null]);
  assert.deepEqual(view.groups[1].rows.map(r => r.key), ['todo:t2'], 'the rest of the ranking is as it was');
  assert.deepEqual(view.lever, { key: 'qualified_not_emailed', word: 'Qualified, not emailed', source: 'stored', count: 3, unset: false });
  assert.match(view.rule, /^0 this week’s lever \(Qualified, not emailed\) · 1 due today/);
  const mine = buildToday({ todos, scores, lever, today: TODAY, filter: { owner: U } });
  assert.deepEqual(mine.groups[0].rows.map(r => r.key), ['todo:t1', 'lever:qualified_not_emailed:fir'], 'Elm has an owner who is not me; Fir has none and shows for everyone');
  const many = buildToday({ lever: { ...lever, source: 'computed', count: 40, done: new Set(), rows: Array.from({ length: 40 }, (_, i) => ({ key: `n${i}`, type: null, id: null, name: `Co ${i}`, reason: 'r' })) }, today: TODAY });
  assert.equal(many.groups[0].n, LEVER_SHOWN);
  assert.match(many.groups[0].note, /computed from last week’s bottleneck · the first 25 of 40$/);
  assert.deepEqual(buildToday({ todos, today: TODAY }).groups.map(g2 => g2.id), ['due', 'top', 'visited', 'reply', 'rest'], 'no lever, no group');
});

test('the Monday email: the card rides in it read-only with ONE link to the card; without a card the email reads as it did', async () => {
  const report = { week_start: LAST, closed: true, target: { label: 'Ramp', phase: 'ramp' }, has_target: false, gauges: [], measures: [], engines: [], meetings: 0, bottleneck: null, decision: { text: null }, red: [], tracks: null, categories: null };
  const card = (await withInputs(inputs(), () => loadMondayCard(db(), B, { now: NOW }))).body;
  const mail = buildMondayEmail(report, card), plain = buildMondayEmail(report);
  assert.equal(mail.html.split(SET_WEEK_URL.replace(/&/g, '&amp;')).length - 1, 1, 'one link to the card');
  assert.ok(mail.html.includes(SET_WEEK_WORD) && mail.text.includes(`${SET_WEEK_WORD} ${SET_WEEK_URL}`));
  assert.ok(mail.text.includes('THE WEEK’S GOALS') && mail.text.includes('Emails delivered: 300 · formula') && mail.text.includes('New A and B this week: 1'));
  assert.deepEqual(mail.card, { last: 4, this: 4, levers: 4 });
  assert.ok(!/<form|<input|<button/.test(mail.html), 'the email never writes');
  assert.ok(!plain.html.includes('card=open') && plain.card === null);
  assert.ok(!mail.text.includes('@'));
});

test('Done on a lever’s virtual row: the to-do is made already done and linked, with its create event; a company no longer on the lever is refused; the done row leaves the list', async () => {
  const { leverDoneAct, todayReads } = await import('./todayRoutes.js');
  const E = '22222222-2222-4222-8222-222222222222';
  const lever = { key: 'replies_no_meeting', word: 'Replied, no meeting', source: 'computed', says: 's', count: 1, rows: [{ key: `employer:${E}`, type: 'employer', id: E, name: 'Reed', reason: 'replied Nov 17' }] };
  const sb = fakeSupabase({ sales_week_goals: [], sales_todo_events: [], sales_week_reviews: [] });
  const was = todayReads.lever; todayReads.lever = async () => lever;
  try {
    assert.equal((await leverDoneAct(sb, { businessId: B, userId: U, body: { key: 'lever:replies_no_meeting:employer:gone' }, now: NOW })).status, 409);
    assert.equal((await leverDoneAct(sb, { businessId: B, userId: U, body: { key: 'lever:new_ab_this_week:x' }, now: NOW })).status, 409, 'another lever’s key');
    const r = await leverDoneAct(sb, { businessId: B, userId: U, body: { key: `lever:replies_no_meeting:employer:${E}` }, now: NOW });
    assert.equal(r.status, 201);
    const todo = sb.db.sales_week_goals[0], ev = sb.db.sales_todo_events[0];
    assert.deepEqual([todo.text, todo.status, todo.origin, todo.link_type, todo.link_id, todo.owner_user_id, todo.week_start, !!todo.completed_at], ['Replied, no meeting: Reed', 'done', 'plan', 'employer', E, U, THIS, true]);
    assert.deepEqual([ev.kind, ev.todo_id, ev.origin, r.body.event_id], ['create', todo.id, 'plan', ev.id]);
    const view = buildToday({ lever: { ...lever, done: new Set(sb.db.sales_week_goals.map(t => t.text)) }, today: TODAY });
    assert.equal(view.groups[0].n, 0);
  } finally { todayReads.lever = was; }
});
