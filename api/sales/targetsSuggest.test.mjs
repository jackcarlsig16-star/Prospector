// node --test api/sales/targetsSuggest.test.mjs  (react-scripts' Jest only runs src/)
// targets-suggest-v1: the arithmetic on a fixture year (goal − to-date ÷ weeks left; each rate step; measured against
// the plan file's ratio when there is nothing to measure or the measured rate is 0; the four "no rate" lines; the
// settings row's window), the plan / act pair (one column of one row, one 'suggest_apply' event, a moved value or a
// moved suggestion refused), Undo, and Scout's targets_suggest tool. In-memory Supabase. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { buildSuggestion, suggest, planApply, actApply, tooFew, RATE_MIN_EVENTS, SUGGEST_ROWS, APPLY_KEYS } from './targetsSuggest.js';
import { undoEvent, weeklyReads } from './weeklyTargets.js';
import { MEASURED, MODEL } from './funnelInOut.js';
import { salesTools, salesReads, SUGGEST_RULE } from './scoutTools.js';
import { mergeSettings } from '../../src/utils/visitorMetrics.js';
import { SCORECARD_DEFAULTS, SCORECARD_ROWS, TARGET_KEYS, scorecardSettings } from '../../src/utils/weeklyTargets.js';

const B = 'b1', U = '11111111-1111-4111-8111-111111111111', THIS = '2026-12-07', TODAY = '2026-12-10';
const NOW = Date.parse('2026-12-10T20:00:00Z');
const FILE = { lives_signed_direct: 500, lives_signed_total: 600, lives_in_first_meetings: 1500, high_intent_lives: 2000, first_meetings: 3, emails_delivered: 300, new_employers_reached: 40, fortune500_reached: 2, strategic_partners_to_date: 1, linkedin_tasks: 150 };
const target = (week, label, over = {}) => ({ id: `t-${week}`, business_id: B, week_start: week, label, quarter: 'Q1 2027', phase: null, ...Object.fromEntries(TARGET_KEYS.map(k => [k, null])), ...FILE, ...over });
const targets = () => [target(THIS, 'Ramp'), target('2026-12-14', 'W1'), target('2026-12-21', 'W2'), target('2026-12-28', 'W3'), target('2027-01-04', 'W4', { lives_to_date: 100000 })];
const acme = { id: 'o1', organization: 'Acme', client_status: 'signed', signed_date: '2026-11-03', employees: 4000 };
const base = (over = {}, rows = {}) => ({
  rows: { opportunities: [acme], targets: [], partners: [], prospects: [], sequenced: [], events: [], todos: [], partnerEvents: [], outlook: [], notes: [], mailboxes: [], messages: [], calEvents: [], visits: [], delivered: [], ...rows },
  companies: [], stageLog: [], qualItems: [], daily: [], strategicPartners: [], visitorSettings: mergeSettings(), settings: SCORECARD_DEFAULTS, fortune500: { employers: new Set(), targets: new Set(), list: null }, ...over,
});
// Five of everything: five clients signed, five tier A companies met (each visiting that week), 200 emails, 20 replies.
const FIVE = [1, 2, 3, 4, 5];
const beta = i => ({ key: `employer:m${i}`, aliases: [`employer:m${i}`, `name:beta${i}`], id: `m${i}`, type: 'employer', name: `Beta ${i}`, employees: 8000, meeting_refs: [{ kind: 'calendar', id: `e${i}`, day: '2026-11-18' }] });
const measured = () => base({ companies: FIVE.map(beta), qualItems: FIVE.map(i => ({ key: `beta${i}`, name: `Beta ${i}`, tier: 'A', employees: 8000, reason: null })) }, {
  opportunities: [...FIVE.map(i => ({ ...acme, id: `s${i}`, organization: `Signed ${i}` })), ...FIVE.map(i => ({ id: `m${i}`, organization: `Beta ${i}`, client_status: null, employees: 8000 }))],
  visits: FIVE.map(i => ({ company_key: `beta${i}`, company_name: `Beta ${i}`, domain: `beta${i}.test`, pulled_on: '2026-11-17', matched_type: 'employer', matched_id: `m${i}`, first_visit: '2026-11-16', visits_7d: 5 })),
  delivered: Array.from({ length: 200 }, (_, i) => ({ apollo_message_id: `m${i}`, contact_id: `c${i}`, account_id: 'a1', delivered_day: '2026-11-19' })),
  messages: Array.from({ length: 20 }, (_, i) => ({ apollo_message_id: `m${i}`, replied: true, reply_class: 'interested', replied_at: '2026-11-20T18:00:00Z' })),
});
const build = (inputs, over = {}) => buildSuggestion({ inputs, targets: targets(), actuals: [], weekStart: THIS, today: TODAY, now: NOW, ...over });
const withInputs = async (value, work) => { const was = weeklyReads.inputs; weeklyReads.inputs = async () => value; try { return await work(); } finally { weeklyReads.inputs = was; } };
const db = (seed = {}) => fakeSupabase({ sales_weekly_targets: targets(), sales_weekly_actuals: [], sales_weekly_events: [], ...seed });

test('the plan-rate column: the year goal less covered lives over the weeks left, then every step on the plan file’s own ratio; with too few events today’s column takes the same ratio, tagged with how few', () => {
  const s = build(base()), m = s.measures;
  assert.deepEqual([s.goal.value, s.goal.label, s.covered, s.remaining, s.weeks_left, s.rate_weeks, s.window.from, s.window.to], [100000, 'W4', 4000, 96000, 4, 8, '2026-10-12', '2026-12-06']);
  assert.deepEqual(s.order, SUGGEST_ROWS.map(r => r[0]));
  assert.deepEqual(s.words, { suggested: 'at the plan file’s rates', today: 'at Prospector’s rates today', file: 'the plan file' });
  assert.deepEqual([m.lives_signed_total.suggested, m.lives_signed_total.file, m.lives_signed_total.tag], [24000, 600, null]);
  assert.equal(m.lives_signed_total.arithmetic, '100,000 − 4,000 = 96,000 over 4 weeks = 24,000 signed lives/week');
  assert.deepEqual(m.lives_signed_total.today, { value: 24000, tag: null, arithmetic: m.lives_signed_total.arithmetic });
  assert.deepEqual(APPLY_KEYS.map(k => [m[k].suggested, m[k].tag]), [[24000, null], [72000, MODEL], [144, MODEL], [96000, MODEL], [14400, MODEL]]);
  assert.equal(m.lives_in_first_meetings.arithmetic, '24,000 ÷ 33.3 % close rate, model · from the plan file = 72,000 lives in first meetings/week');
  assert.equal(m.first_meetings.arithmetic, '72,000 ÷ 500 lives per meeting, model · from the plan file = 144 first meetings/week');
  assert.equal(m.high_intent_lives.arithmetic, '72,000 ÷ 75 % meet rate, model · from the plan file = 96,000 high-intent lives/week');
  assert.equal(m.emails_delivered.arithmetic, '144 × 100 emails per meeting, model · from the plan file = 14,400 emails delivered/week');
  assert.deepEqual([m.replies.suggested, m.replies.tag, m.replies.file, m.replies.file_text, m.replies.column], [null, null, null, 'no figure in the plan file', null]);
  assert.equal(m.replies.arithmetic, 'not suggested: no reply rate: no figure in the plan file');

  assert.deepEqual([m.lives_in_first_meetings.today.value, m.lives_in_first_meetings.today.tag], [72000, 'model · too few to measure (1 of 5)']);
  assert.equal(m.lives_in_first_meetings.today.arithmetic, '24,000 ÷ 33.3 % close rate, model · too few to measure (1 of 5) = 72,000 lives in first meetings/week');
  assert.deepEqual([m.first_meetings.today.value, m.first_meetings.today.tag, m.first_meetings.file], [144, tooFew(0), 3]);
  assert.equal(m.first_meetings.today.arithmetic, '72,000 ÷ 500 lives per meeting, model · too few to measure (0 of 5) = 144 first meetings/week');
  assert.deepEqual([m.high_intent_lives.today.value, m.high_intent_lives.today.tag], [96000, tooFew(0)]);
  assert.deepEqual([m.emails_delivered.today.value, m.emails_delivered.today.tag], [14400, tooFew(0)]);
  assert.match(m.replies.today.arithmetic, /^not suggested: no reply rate: too few to measure \(0 of 5 in 8 closed weeks\), and no figure in the plan file$/);
  assert.deepEqual(Object.values(s.rates).map(r => r.tag), [tooFew(1), tooFew(0), tooFew(0), tooFew(0), null]);
  assert.deepEqual([RATE_MIN_EVENTS, s.min_events], [5, 5]);
  assert.deepEqual(s.gap, { times: 1, text: 'at today’s rates the plan needs 1× the emails' });
});

test('today’s column: with five events under it each step takes Prospector’s own rate over the closed weeks, says its parts, and is tagged measured; the plan-rate column beside it does not move with them', () => {
  const s = build(measured()), m = s.measures, t = k => m[k].today;
  assert.deepEqual([s.covered, s.remaining, m.lives_signed_total.suggested, t('lives_signed_total').value], [20000, 80000, 20000, 20000]);
  assert.deepEqual(Object.values(s.rates).map(r => [r.tag, r.events]), [[MEASURED, 5], [MEASURED, 5], [MEASURED, 5], [MEASURED, 5], [MEASURED, 20]]);
  assert.deepEqual([s.rates.close.value, s.rates.lives_per_meeting.value, s.rates.meet.value, s.rates.emails_per_meeting.value, s.rates.reply.value], [0.5, 8000, 1, 40, 0.1]);
  assert.equal(t('lives_in_first_meetings').arithmetic, '20,000 ÷ 50 % measured close rate (20,000 signed lives ÷ 40,000 lives in first meetings, 8 closed weeks) = 40,000 lives in first meetings/week');
  assert.equal(t('first_meetings').arithmetic, '40,000 ÷ 8,000 measured lives per meeting (40,000 lives ÷ 5 tier A and B companies met, 8 closed weeks) = 5 first meetings/week');
  assert.equal(t('high_intent_lives').arithmetic, '40,000 ÷ 100 % measured meet rate (40,000 lives in first meetings ÷ 40,000 high-intent lives, 8 closed weeks) = 40,000 high-intent lives/week');
  assert.equal(t('emails_delivered').arithmetic, '5 × 40 measured emails per meeting (200 emails ÷ 5 first meetings, 8 closed weeks) = 200 emails delivered/week');
  assert.equal(t('replies').arithmetic, '200 × 10 % measured reply rate (20 replies ÷ 200 emails, 8 closed weeks) = 20 replies/week');
  assert.deepEqual(APPLY_KEYS.map(k => [t(k).value, t(k).tag]), [[20000, null], [40000, MEASURED], [5, MEASURED], [40000, MEASURED], [200, MEASURED]]);
  assert.deepEqual(APPLY_KEYS.map(k => [m[k].suggested, m[k].tag]), [[20000, null], [60000, MODEL], [120, MODEL], [80000, MODEL], [12000, MODEL]]);
  assert.equal(m.emails_delivered.arithmetic, '120 × 100 emails per meeting, model · from the plan file = 12,000 emails delivered/week');
  assert.deepEqual([t('emails_delivered').capacity, s.gap], [undefined, { times: 0.02, text: 'at today’s rates the plan needs fewer emails than at the plan file’s rates (200 against 12,000)' }]);
});

test('emails above the week’s capacity say how many times over, in today’s column only; the gap line is today’s emails over the plan-rate emails', () => {
  const few = measured(); few.rows.delivered = Array.from({ length: 3000 }, (_, i) => ({ apollo_message_id: `m${i}`, contact_id: `c${i}`, account_id: 'a1', delivered_day: '2026-11-19' }));
  const settings = { ...SCORECARD_DEFAULTS, email_cap: 50, people_sending: 2, email_cap_after_date: null };
  const s = build({ ...few, settings }), e = s.measures.emails_delivered;
  assert.deepEqual([e.today.value, e.suggested], [3000, 12000]);
  assert.deepEqual(e.today.capacity, { cap: 500, times: 6, text: '6× the week’s capacity' });
  assert.equal(e.capacity, undefined);
  assert.equal(s.gap.times, 0.25);
  const over = build({ ...few, settings }, { targets: targets().map(x => ({ ...x, emails_delivered: 30 })) });
  assert.deepEqual([over.measures.emails_delivered.suggested, over.gap], [1200, { times: 2.5, text: 'at today’s rates the plan needs 2.5× the emails' }]);
  const under = build({ ...few, settings: { ...settings, email_cap: 400 } });
  assert.equal(under.measures.emails_delivered.today.capacity, undefined, '3,000 is under 4,000');
  assert.equal(build(base(), { targets: targets().map(x => ({ ...x, lives_to_date: null })) }).gap, null);
});

test('the minimum base: four events are too few - the step takes the plan file’s ratio and its tag says n of 5; the fifth makes it measured', () => {
  const four = measured(); four.companies = four.companies.slice(0, 4); four.rows.messages = four.rows.messages.slice(0, 4);
  const s = build(four), m = s.measures;
  assert.deepEqual([s.rates.lives_per_meeting.tag, s.rates.meet.tag, s.rates.emails_per_meeting.tag, s.rates.reply.tag, s.rates.close.tag], [tooFew(4), tooFew(4), tooFew(4), null, MEASURED]);
  assert.equal(tooFew(4), 'model · too few to measure (4 of 5)');
  assert.deepEqual([m.first_meetings.today.tag, m.first_meetings.tag], ['model · too few to measure (4 of 5)', MODEL]);
  assert.match(m.first_meetings.today.arithmetic, / ÷ 500 lives per meeting, model · too few to measure \(4 of 5\) = /);
  assert.deepEqual([m.replies.today.value, m.replies.today.arithmetic.includes('too few to measure (4 of 5 in 8 closed weeks)')], [null, true]);
  assert.equal(build(measured()).rates.reply.tag, MEASURED);
});

test('a measured rate of 0 with enough under it cannot be divided by: the plan file’s ratio, saying why; a written closed week stands over a recount', () => {
  const none = measured(); none.rows.opportunities = none.rows.opportunities.map(o => (o.client_status ? { ...o, employees: 0 } : o));
  const s = build(none);
  assert.deepEqual([s.rates.close.tag, s.rates.close.events], [MODEL, 5]);
  assert.match(s.measures.lives_in_first_meetings.today.arithmetic, / ÷ 33.3 % close rate, model · from the plan file \(0 signed lives ÷ 40,000 lives in first meetings over 8 closed weeks is 0\) = /);
  const stored = build(measured(), { actuals: [{ business_id: B, week_start: '2026-11-16', measure: 'emails_delivered', value: 80, source: 'read', detail: null }] });
  assert.deepEqual([stored.rates.emails_per_meeting.value, stored.measures.emails_delivered.today.value], [16, 80]);
});

test('the window is the settings row: scorecard_rate_weeks, default 8, 1 to 52 on Settings › Plan', () => {
  assert.equal(scorecardSettings({}).rate_weeks, 8);
  assert.equal(scorecardSettings({ scorecard_rate_weeks: 2 }).rate_weeks, 2);
  assert.deepEqual(SCORECARD_ROWS.filter(r => r.key === 'rate_weeks').map(r => [r.group, r.min, r.max, r.int]), [['Suggested targets', 1, 52, true]]);
  const s = build({ ...measured(), settings: { ...SCORECARD_DEFAULTS, rate_weeks: 2 } });
  assert.deepEqual([s.rate_weeks, s.window.from, s.rates.close.tag, s.rates.emails_per_meeting.tag], [2, '2026-11-23', tooFew(0), tooFew(0)], 'the meetings, the signings and the emails of November fall outside two weeks');
});

test('no rate: new employers, Fortune 500, strategic partners and LinkedIn keep the plan file’s figure', () => {
  const m = build(base()).measures;
  for (const [k, n] of [['new_employers_reached', '40'], ['fortune500_reached', '2'], ['strategic_partners_to_date', '1'], ['linkedin_tasks', '150']]) {
    assert.deepEqual([m[k].suggested, m[k].file, m[k].tag, m[k].no_rate, m[k].column, m[k].arithmetic], [Number(n), Number(n), null, true, null, `no rate — the plan file’s ${n} stands`], k);
  }
  const bare = buildSuggestion({ inputs: base(), targets: targets().map(t => ({ ...t, linkedin_tasks: null })), actuals: [], weekStart: THIS, today: TODAY, now: NOW });
  assert.equal(bare.measures.linkedin_tasks.arithmetic, 'no rate — no figure in the plan file');
});

test('no goal, no weeks left, the goal covered: said in words, nothing downstream invented', () => {
  const noGoal = buildSuggestion({ inputs: base(), targets: targets().map(t => ({ ...t, lives_to_date: null })), actuals: [], weekStart: THIS, today: TODAY, now: NOW });
  assert.deepEqual(APPLY_KEYS.map(k => noGoal.measures[k].suggested), [null, null, null, null, null]);
  assert.match(noGoal.measures.lives_signed_total.arithmetic, /^not suggested: the plan file has no “Covered lives to date” figure/);
  assert.equal(noGoal.measures.lives_in_first_meetings.arithmetic, 'not suggested: Covered lives signed has no suggestion');
  const last = buildSuggestion({ inputs: base(), targets: targets(), actuals: [], weekStart: '2027-01-04', today: '2027-01-06', now: Date.parse('2027-01-06T20:00:00Z') });
  assert.equal(last.measures.lives_signed_total.arithmetic, 'not suggested: the plan file has no target week after the week of 2027-01-04');
  const done = buildSuggestion({ inputs: base(), targets: targets().map(t => (t.lives_to_date ? { ...t, lives_to_date: 3000 } : t)), actuals: [], weekStart: THIS, today: TODAY, now: NOW });
  assert.deepEqual([done.remaining, done.measures.lives_signed_total.suggested, done.measures.emails_delivered.suggested], [0, 0, 0]);
  assert.equal(done.measures.lives_signed_total.arithmetic, '3,000 − 4,000: the year goal is covered, 0 signed lives/week needed');
});

test('Use this: the plan says the confirm card’s words and writes nothing; the act updates ONE column of ONE row and leaves one event; Undo restores', async () => {
  const sb = db();
  await withInputs(measured(), async () => {
    assert.equal((await suggest(sb, B, { now: NOW })).body.measures.emails_delivered.suggested, 12000);
    const plan = await planApply(sb, { businessId: B, body: { measures: ['emails_delivered'] }, now: NOW });
    assert.equal(plan.status, 200);
    assert.equal(plan.body.title, 'Set this week’s emails delivered target to 12,000 (was 300). Undo for 8 s.');
    assert.deepEqual(plan.body.rows, [{ key: 'emails_delivered', title: 'Emails delivered', kind: MODEL, from: '300', to: '12,000' }]);
    assert.deepEqual(plan.body.confirm, { measures: ['emails_delivered'], values: { emails_delivered: 12000 }, expect: { emails_delivered: 300 } });
    assert.equal(sb.db.sales_weekly_events.length, 0);
    assert.deepEqual(sb.db.sales_weekly_targets, targets(), 'the plan wrote nothing');

    const before = targets();
    const act = await actApply(sb, { businessId: B, userId: U, body: plan.body.confirm, now: NOW });
    assert.equal(act.status, 200);
    const row = sb.db.sales_weekly_targets.find(t => t.week_start === THIS), was = before.find(t => t.week_start === THIS);
    assert.deepEqual(Object.keys(row).filter(k => row[k] !== was[k]).sort(), ['emails_delivered', 'updated_at', 'updated_by']);
    assert.deepEqual([row.emails_delivered, row.updated_by], [12000, U]);
    assert.deepEqual(sb.db.sales_weekly_targets.filter(t => t.week_start !== THIS), before.filter(t => t.week_start !== THIS));
    assert.equal(sb.db.sales_weekly_events.length, 1);
    const ev = sb.db.sales_weekly_events[0];
    assert.deepEqual([ev.kind, ev.week_start, ev.measure, ev.before, ev.after, ev.by_user, ev.origin], ['suggest_apply', THIS, 'emails_delivered', { emails_delivered: 300 }, { emails_delivered: 12000 }, U, 'manual']);
    assert.deepEqual([ev.detail.rate_weeks, ev.detail.lines.emails_delivered.tag], [8, MODEL]);
    assert.match(ev.detail.lines.emails_delivered.arithmetic, /= 12,000 emails delivered\/week$/);

    const again = await planApply(sb, { businessId: B, body: { measures: ['emails_delivered'] }, now: NOW });
    assert.deepEqual([again.body.unchanged, again.body.skipped], [true, ['emails_delivered']]);
    const undo = await undoEvent(sb, { businessId: B, userId: U, eventId: ev.id, now: NOW });
    assert.equal(undo.status, 200);
    assert.equal(sb.db.sales_weekly_targets.find(t => t.week_start === THIS).emails_delivered, 300);
    assert.deepEqual(sb.db.sales_weekly_events.map(e => [e.kind, !!e.undone_at, e.undo_of || null]), [['suggest_apply', true, null], ['undo', false, ev.id]]);
    assert.equal((await undoEvent(sb, { businessId: B, userId: U, eventId: ev.id, now: NOW })).status, 409);
  });
});

test('Use all: one row update of the columns that differ, ONE event; a target or a suggestion that moved since is refused and nothing is written', async () => {
  const sb = db();
  await withInputs(measured(), async () => {
    const plan = await planApply(sb, { businessId: B, body: { measures: APPLY_KEYS }, now: NOW });
    assert.equal(plan.body.title, 'Set 5 of this week’s targets at the plan file’s rates. Undo for 8 s.');
    assert.deepEqual(plan.body.confirm.values, { lives_signed_total: 20000, lives_in_first_meetings: 60000, first_meetings: 120, high_intent_lives: 80000, emails_delivered: 12000 });

    const stale = await actApply(sb, { businessId: B, userId: U, body: { ...plan.body.confirm, expect: { ...plan.body.confirm.expect, first_meetings: 9 } }, now: NOW });
    assert.deepEqual([stale.status, stale.body.measure], [409, 'first_meetings']);
    const drift = await actApply(sb, { businessId: B, userId: U, body: { ...plan.body.confirm, values: { ...plan.body.confirm.values, emails_delivered: 999 } }, now: NOW });
    assert.deepEqual([drift.status, drift.body.error], [409, 'The suggestion moved since you looked - reload']);
    assert.equal(sb.db.sales_weekly_events.length, 0);
    assert.deepEqual(sb.db.sales_weekly_targets, targets());

    const act = await actApply(sb, { businessId: B, userId: U, body: plan.body.confirm, now: NOW });
    assert.equal(act.status, 200);
    assert.deepEqual([sb.db.sales_weekly_events.length, sb.db.sales_weekly_events[0].measure, Object.keys(sb.db.sales_weekly_events[0].after).length], [1, null, 5]);
    const row = sb.db.sales_weekly_targets.find(t => t.week_start === THIS);
    assert.deepEqual(APPLY_KEYS.map(k => row[k]), [20000, 60000, 120, 80000, 12000]);
    row.first_meetings = 7;
    const undo = await undoEvent(sb, { businessId: B, userId: U, eventId: sb.db.sales_weekly_events[0].id, now: NOW });
    assert.deepEqual([undo.status, undo.body.error], [409, `The target for the week of ${THIS} has changed since; nothing was undone`]);
  });
  for (const body of [{}, { measures: [] }, { measures: ['replies'] }, { measures: ['linkedin_tasks'] }, { measures: ['emails_delivered', 'emails_delivered'] }]) assert.equal((await planApply(sb, { businessId: B, body, now: NOW })).status, 400);
  await withInputs(measured(), async () => assert.equal((await planApply(db({ sales_weekly_targets: targets().slice(1) }), { businessId: B, body: { measures: ['emails_delivered'] }, now: NOW })).status, 409, 'no row for this week'));
});

test('Scout: targets_suggest returns both columns with their arithmetic and the gap in one line, no row to act on', async () => {
  const body = build(measured());
  const was = salesReads.suggestTargets; let calls = 0;
  salesReads.suggestTargets = async () => { calls += 1; return { status: 200, body }; };
  try {
    const tool = salesTools.find(t => t.name === 'targets_suggest');
    assert.deepEqual([tool.rule, tool.input_schema.properties, tool.pill], [SUGGEST_RULE, {}, { rank: 0, text: 'what should my targets be this week' }]);
    const r = await tool.run(null, { businessId: B, auth: { user: { id: U } }, today: TODAY, now: NOW, shared: {} }, {});
    assert.equal(calls, 1);
    assert.equal(r.read, 'suggested targets · week of 2026-12-07 · 10 measures');
    assert.deepEqual(r.items.map(i => i.id), ['suggest:week', ...SUGGEST_ROWS.map(x => `suggest:${x[0]}`)]);
    assert.equal(r.items[0].text, 'suggested targets · week of 2026-12-07 · the plan file’s row Ramp · year goal 100,000 covered lives (the plan file, W4) · covered to date 20,000 · 80,000 to go over 4 target weeks · measured rates read over the 8 closed weeks 2026-10-12 to 2026-12-06, each needing 5 events · the gap: at today’s rates the plan needs fewer emails than at the plan file’s rates (200 against 12,000) · set on Settings › Plan by the owner, never here');
    assert.equal(r.items[1].text, 'Covered lives signed · both columns: 20,000 a week · 100,000 − 20,000 = 80,000 over 4 weeks = 20,000 signed lives/week · the plan file’s row now holds: 600');
    assert.equal(r.items[5].text, 'Emails delivered · at the plan file’s rates: 12,000 a week · model · from the plan file · 120 × 100 emails per meeting, model · from the plan file = 12,000 emails delivered/week · at Prospector’s rates today (read-only): 200 a week · measured · 5 × 40 measured emails per meeting (200 emails ÷ 5 first meetings, 8 closed weeks) = 200 emails delivered/week · the plan file’s row now holds: 300');
    assert.equal(r.items[6].text, 'Replies · at the plan file’s rates: none · not suggested: no reply rate: no figure in the plan file · at Prospector’s rates today (read-only): 20 a week · measured · 200 × 10 % measured reply rate (20 replies ÷ 200 emails, 8 closed weeks) = 20 replies/week · the plan file’s row now holds: no figure in the plan file');
    assert.equal(r.items[10].text, 'LinkedIn tasks: not suggested · no rate — the plan file’s 150 stands');
    assert.ok(r.items.every(i => i.entity === 'targets' && !i.row && i.text.length <= 700));
    salesReads.suggestTargets = async () => ({ status: 500, body: { error: 'x' } });
    assert.deepEqual(await tool.run(null, { businessId: B, now: NOW }, {}), { read: 'suggested targets (500)', items: [] });
  } finally { salesReads.suggestTargets = was; }
});
