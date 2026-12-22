// node --test api/sales/mondayReport.test.mjs  (react-scripts' Jest only runs src/)
// scorecard-2027-v1 Stage 3: the bottleneck pick, red weeks running (pure, and the Needs-attention read on stored
// rows), the decision line with its event and Undo, the email blocks printed only with a target SET, the ninth
// measure and the writer's `only`, the report body (meetings by engine, typed source first) and the Monday email job.
// In-memory Supabase. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { loadGauges, weekMeasures, writeWeekActuals, setDecision, undoEvent, weeklyReads, buildGauges, toDateReads } from './weeklyTargets.js';
import { loadMondayReport, redGaugeItems, writerGapItem, meetingsByEngine } from './mondayReport.js';
import { scorecardRow, scorecardSection, scorecardLines } from './teamEmails/scorecardBlock.js';
import { buildMondayEmail } from './teamEmails/mondayEmail.js';
import { mondayEmailJob, mondayEmailDaysFor, hlJobs, MONDAY_EMAIL_JOB, MONDAY } from './teamEmails/jobs.js';
import { sendTest, teamEmailState } from './teamEmails/settings.js';
import { KINDS } from './teamEmails/send.js';
import { mergeSettings } from '../../src/utils/visitorMetrics.js';
import { SCORECARD_DEFAULTS, ALL_MEASURES, MEASURES } from '../../src/utils/weeklyTargets.js';
import { bottleneckOf, redRuns, hasTargetSet, engineRows, engineKeyOf, NO_BOTTLENECK_NO_TARGET, NO_DECISION } from '../../src/utils/mondayReport.js';

const B = 'b1', U = '11111111-1111-4111-8111-111111111111', PRIOR = '2026-11-23', LAST = '2026-11-30', THIS = '2026-12-07';
const NOW = Date.parse('2026-12-10T20:00:00Z');
const company = (key, name, type, engine, over = {}) => ({ key, name, type, id: key.split(':')[1], aliases: [key], engine, first_touch: '2026-12-01', employees: 800, meeting_refs: [], replied: false, evidence: {}, ...over });
const inputs = () => ({
  rows: {
    opportunities: [{ id: 'o1', organization: 'Acme', apollo_account_id: 'a1', client_status: 'signed', signed_date: '2026-12-01', employees: 1200 }],
    targets: [], partners: [], prospects: [], sequenced: [], events: [], todos: [], partnerEvents: [], outlook: [], notes: [], mailboxes: [], messages: [], calEvents: [], visits: [],
    delivered: [
      { apollo_message_id: 'm1', contact_id: 'c1', account_id: 'a1', delivered_day: '2026-12-01', delivered_at: '2026-12-01T17:00:00Z' },
      { apollo_message_id: 'm2', contact_id: 'c2', account_id: 'a1', delivered_day: '2026-12-02', delivered_at: '2026-12-02T17:00:00Z' },
      { apollo_message_id: 'm3', contact_id: 'c3', account_id: 'a1', delivered_day: '2026-12-08', delivered_at: '2026-12-08T17:00:00Z' },
    ],
  },
  companies: [
    company('employer:o1', 'Acme', 'employer', 'outbound', { meeting_refs: [{ table: 'microsoft_events', id: 'ev1', kind: 'calendar', day: '2026-12-02' }], replied: true, evidence: { replied: { day: '2026-12-03' } } }),
    company('partner:p1', 'Brokerly', 'partner', 'partner', { meeting_refs: [{ table: 'sales_partner_events', id: 'pe1', kind: 'logged', day: '2026-12-04' }] }),
    company('target:t1', 'Visitco', 'target', 'visitor', { employees: null }),
    company('target:t2', 'Oldco', 'target', null, { first_touch: '2026-11-10', meeting_refs: [{ table: 'microsoft_events', id: 'ev9', kind: 'calendar', day: '2026-11-12' }, { table: 'microsoft_events', id: 'ev10', kind: 'calendar', day: '2026-12-03' }] }),
  ],
  stageLog: [], qualItems: [], daily: [], strategicPartners: [], visitorSettings: mergeSettings(), settings: SCORECARD_DEFAULTS, fortune500: { employers: new Set(), targets: new Set(), list: null },
});
const blank = (week, label = 'Actual') => ({ id: `t-${week}`, business_id: B, week_start: week, label, quarter: 'History', phase: null, decision_text: null, decision_by: null, decision_at: null });
const target = (week, over = {}) => ({ ...blank(week, 'W1'), first_meetings: 2, high_intent_lives: 1000, emails_delivered: 300, strategic_partners_to_date: 0, lives_to_date: 1000, new_employers_reached: 100, ...over });
const actual = (week, measure, value, source = 'read', detail = null) => ({ business_id: B, week_start: week, measure, value, source, detail, read_at: '2026-12-07T14:30:00Z' });
const db = (seed = {}) => fakeSupabase({
  sales_weekly_targets: [], sales_weekly_actuals: [], sales_weekly_events: [], sales_meeting_sources: [], sales_settings: [{ business_id: B }], sales_opportunities: [], sales_goals: [],
  business_members: [{ business_id: B, user_id: U, role: 'owner', email: 'jack@example.test', created_at: '2026-01-01T00:00:00Z' }], profiles: [{ id: U, email: 'jack@example.test', display_name: 'Jack C' }], ...seed,
});
const withInputs = async work => { const was = weeklyReads.inputs; weeklyReads.inputs = async () => inputs(); try { return await work(); } finally { weeklyReads.inputs = was; } };
const g = (key, colour, over = {}) => ({ key, label: `${key} label`, actual: 1, target: 10, pct: 10, colour, ...over });

test('the bottleneck is the first gauge below amber reading left to right; none below amber, or no target set, names none', () => {
  const gauges = [g('G1', 'green'), g('G2', 'amber'), g('G3', 'red', { label: 'Emails delivered this week', actual: 110, target: 300, pct: 37 }), g('G4', 'none', { target: null }), g('G5', 'grey'), g('G6', 'red')];
  assert.deepEqual(bottleneckOf(gauges), { key: 'G3', label: 'Emails delivered this week', actual: 110, target: 300, pct: 37, line: 'G3 Emails delivered this week: 110 / 300 · 37 %' });
  assert.equal(bottleneckOf(gauges.filter(x => x.colour !== 'red')), null, 'amber is not below amber');
  assert.equal(bottleneckOf([]), null);
  assert.equal(hasTargetSet(gauges), true);
  assert.equal(hasTargetSet(gauges.map(x => ({ ...x, target: null }))), false);
  assert.equal(hasTargetSet(undefined), false);
});

test('red weeks running: a gauge red in each of the last n weeks is one named item; one red week, or fewer weeks than n, is none', () => {
  const week = (w, colours) => ({ week_start: w, gauges: ['G1', 'G2', 'G3'].map((k, i) => g(k, colours[i])) });
  const two = redRuns([week(LAST, ['red', 'green', 'red']), week(PRIOR, ['amber', 'red', 'red'])], 2);
  assert.deepEqual(two.map(x => [x.key, x.weeks, x.since, x.line]), [['G3', 2, PRIOR, 'G3 red two weeks: name a fix']]);
  assert.equal(two[0].task, 'Fix for G3 Emails delivered (red two weeks running): ');
  assert.deepEqual(redRuns([week(LAST, ['red', 'red', 'red'])], 2), [], 'one week on hand says nothing about two');
  assert.deepEqual(redRuns([week(LAST, ['red', 'green', 'green']), week(PRIOR, ['red', 'green', 'green']), week('2026-11-16', ['green', 'green', 'green'])], 3), []);
  assert.deepEqual(redRuns([week(LAST, ['red', 'green', 'green'])], 1).map(x => x.line), ['G1 red one week: name a fix']);
});

test('the Needs-attention read: stored rows of the last two closed weeks only; a week with no row, a blank target or a missing actual is never red', async () => {
  const red = db({
    sales_weekly_targets: [target(LAST), target(PRIOR)],
    sales_weekly_actuals: [actual(LAST, 'emails_delivered', 110), actual(PRIOR, 'emails_delivered', 90), actual(LAST, 'first_meetings', 0), actual(PRIOR, 'first_meetings', 2), actual(LAST, 'high_intent_lives', 2000), actual(PRIOR, 'high_intent_lives', 2000)],
    sales_opportunities: [{ id: 'o1', business_id: B, client_status: 'signed', signed_date: '2026-11-01', employees: 1200, archived_at: null }],
  });
  const was = weeklyReads.inputs; let heavy = 0; weeklyReads.inputs = async () => { heavy += 1; return inputs(); };
  try {
    const items = await redGaugeItems(red, B, { now: NOW });
    assert.deepEqual(items.map(x => x.line), ['G3 red two weeks: name a fix'], 'G1 was red one week only; G6 reads the signed client (1,200 of 1,000)');
    assert.equal(heavy, 0, 'the funnel read set is never loaded for the badge');
    assert.deepEqual(await redGaugeItems(db({ sales_weekly_targets: [target(LAST)], sales_weekly_actuals: [actual(LAST, 'emails_delivered', 1)] }), B, { now: NOW }), [], 'one target row is not two weeks');
    assert.deepEqual(await redGaugeItems(db({ sales_weekly_targets: [blank(LAST), blank(PRIOR)], sales_weekly_actuals: [actual(LAST, 'emails_delivered', 1), actual(PRIOR, 'emails_delivered', 1)] }), B, { now: NOW }), [], 'no target set');
    assert.deepEqual(await redGaugeItems(db({ sales_weekly_targets: [target(LAST, { lives_to_date: 0 }), target(PRIOR, { lives_to_date: 0 })] }), B, { now: NOW }), [], 'a week nothing was written for is not red');
    const three = db({ sales_settings: [{ business_id: B, scorecard_red_weeks: 3 }], sales_weekly_targets: [target(LAST), target(PRIOR)], sales_weekly_actuals: [actual(LAST, 'emails_delivered', 1), actual(PRIOR, 'emails_delivered', 1)] });
    assert.deepEqual(await redGaugeItems(three, B, { now: NOW }), [], 'the settings row says three weeks');
  } finally { weeklyReads.inputs = was; }
});

test('the decision line: owner text on the week\'s row, one event a save, Undo puts back what stood and refuses once it has changed', async () => {
  const sb = db({ sales_weekly_targets: [blank(LAST)] });
  const row = async () => (await sb.from('sales_weekly_targets').select('*')).data[0];
  assert.equal((await setDecision(sb, { businessId: B, userId: U, body: { week: '2026-12-01', text: 'x' } })).status, 400);
  assert.equal((await setDecision(sb, { businessId: B, userId: U, body: { week: LAST } })).status, 400);
  assert.equal((await setDecision(sb, { businessId: B, userId: U, body: { week: LAST, text: 'x'.repeat(501) } })).status, 400);
  const none = await setDecision(sb, { businessId: B, userId: U, body: { week: THIS, text: 'Hire' } });
  assert.equal(none.status, 409);
  assert.match(none.body.error, /no target row/);

  const first = await setDecision(sb, { businessId: B, userId: U, body: { week: LAST, text: '  Move Seif to   outbound ' }, now: NOW });
  assert.deepEqual([first.status, first.body.applied, first.body.decision.decision_text, first.body.decision.decision_by], [200, true, 'Move Seif to outbound', U]);
  assert.deepEqual([(await row()).decision_text, (await row()).decision_by, (await row()).decision_at], ['Move Seif to outbound', U, new Date(NOW).toISOString()]);
  assert.deepEqual([first.body.event.kind, first.body.event.week_start, first.body.event.before, first.body.event.after.decision_text], ['decision', LAST, { decision_text: null, decision_by: null, decision_at: null }, 'Move Seif to outbound']);
  const same = await setDecision(sb, { businessId: B, userId: U, body: { week: LAST, text: 'Move Seif to outbound' }, now: NOW + 1000 });
  assert.deepEqual([same.body.applied, (await sb.from('sales_weekly_events').select('*')).data.length], [false, 1]);

  const second = await setDecision(sb, { businessId: B, userId: U, body: { week: LAST, text: 'Pause partners' }, now: NOW + 2000 });
  const stale = await undoEvent(sb, { businessId: B, userId: U, eventId: first.body.event.id, now: NOW + 3000 });
  assert.deepEqual([stale.status, stale.body.error], [409, 'Only the latest decision can be undone']);
  const back = await undoEvent(sb, { businessId: B, userId: U, eventId: second.body.event.id, now: NOW + 3000 });
  assert.equal(back.status, 200);
  assert.deepEqual([(await row()).decision_text, (await row()).decision_at], ['Move Seif to outbound', new Date(NOW).toISOString()], 'the earlier line and its own stamp are back');
  assert.equal((await undoEvent(sb, { businessId: B, userId: U, eventId: second.body.event.id, now: NOW + 4000 })).status, 409, 'already undone');

  const third = await setDecision(sb, { businessId: B, userId: U, body: { week: LAST, text: 'Third' }, now: NOW + 5000 });
  await sb.from('sales_weekly_targets').update({ decision_text: 'Edited elsewhere' }).eq('business_id', B).eq('week_start', LAST).select('id');
  const moved = await undoEvent(sb, { businessId: B, userId: U, eventId: third.body.event.id, now: NOW + 6000 });
  assert.deepEqual([moved.status, moved.body.error], [409, 'The decision for the week of 2026-11-30 has changed since; nothing was undone']);
  assert.equal((await row()).decision_text, 'Edited elsewhere');

  const cleared = await setDecision(sb, { businessId: B, userId: U, body: { week: LAST, text: '' }, now: NOW + 7000 });
  assert.deepEqual([cleared.body.applied, (await row()).decision_text, (await row()).decision_by, (await row()).decision_at], [true, null, null, null]);
});

test('the emails print the targets block only when a target is SET in either week: rows with every target blank print nothing', async () => {
  const body = async seed => (await withInputs(() => loadGauges(db(seed), B, { now: NOW }))).body;
  const rowsOnly = await body({ sales_weekly_targets: [blank(LAST), blank(THIS)] });
  assert.ok(rowsOnly.target && rowsOnly.last.target, 'both weeks hold a row');
  assert.deepEqual([scorecardRow(rowsOnly), scorecardSection(rowsOnly), scorecardLines(rowsOnly)], [null, null, null]);
  const lastSet = await body({ sales_weekly_targets: [target(LAST), blank(THIS)] });
  assert.equal(scorecardRow(lastSet).gauges, 6, 'a target in the closed week is enough');
  const oneSet = await body({ sales_weekly_targets: [blank(LAST), { ...blank(THIS), emails_delivered: 300 }] });
  assert.match(scorecardRow(oneSet).text, /Emails delivered 1 \/ 300/);
  assert.equal(scorecardSection(oneSet).gauges, 6);
  assert.equal(scorecardLines(oneSet, { investor: true }).gauges, 6);
  assert.match(scorecardSection(oneSet).text, /New employers reached: 0$/, 'the ninth measure is a count now');
});

test('the ninth measure: companies first touched in the week, partners excluded; `only` adds its row and leaves the week as written', async () => {
  assert.deepEqual(ALL_MEASURES, [...MEASURES, 'new_employers_reached']);
  assert.equal(MEASURES.length, 8, 'the file keeps its eight Actual columns');
  const m = weekMeasures(inputs(), LAST, { now: NOW });
  assert.deepEqual(m.new_employers_reached, { value: 2, detail: { staff_500_plus: 1, headcount_unknown: 1, partners_left_out: 1 } });
  assert.equal(weekMeasures(inputs(), THIS, { now: NOW }).new_employers_reached.value, 0);

  const sb = db({ sales_weekly_actuals: [actual(LAST, 'emails_delivered', 110), actual(LAST, 'replies', 5), actual(LAST, 'linkedin_tasks', 150, 'imported')] });
  await withInputs(async () => {
    assert.equal((await writeWeekActuals(sb, { businessId: B, weekStart: LAST, origin: 'manual', confirm: true, only: ['linkedin_tasks'], now: NOW })).status, 400);
    assert.equal((await writeWeekActuals(sb, { businessId: B, weekStart: LAST, origin: 'manual', confirm: true, only: [], now: NOW })).status, 400);
    const r = await writeWeekActuals(sb, { businessId: B, weekStart: LAST, userId: U, origin: 'manual', confirm: true, only: ['new_employers_reached'], now: NOW });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.written.map(w => [w.measure, w.value]), [['new_employers_reached', 2]]);
    assert.deepEqual([r.body.event.detail.only, r.body.event.before.rows, r.body.event.after.rows], [['new_employers_reached'], [], [{ measure: 'new_employers_reached', value: 2, source: 'read' }]]);
  });
  const rows = Object.fromEntries((await sb.from('sales_weekly_actuals').select('*')).data.map(r => [r.measure, [Number(r.value), r.source, r.read_at]]));
  assert.deepEqual(rows, {
    emails_delivered: [110, 'read', '2026-12-07T14:30:00Z'], replies: [5, 'read', '2026-12-07T14:30:00Z'], linkedin_tasks: [150, 'imported', '2026-12-07T14:30:00Z'],
    new_employers_reached: [2, 'read', new Date(NOW).toISOString()],
  }, 'the eight are as the writer left them (replies would read 0 now)');
});

test('the report: a company once at its first dated meeting, the typed source over the engine, warm as one row, sent and replied by engine', async () => {
  assert.deepEqual(['visitor', 'outbound', 'partner', 'friends_family', 'network', 'referral', null, 'x'].map(engineKeyOf), ['visitor', 'outbound', 'partner', 'warm', 'warm', 'warm', 'none', 'none']);
  const tallies = meetingsByEngine(inputs(), LAST, new Map([['sales_partner_events:pe1', 'referral']]));
  assert.deepEqual(tallies.outbound, { meetings: 1, sent: 2, replied: 1, companies: ['Acme'] });
  assert.deepEqual(tallies.warm, { meetings: 1, sent: 0, replied: 0, companies: ['Brokerly'] });
  assert.equal(tallies.none, undefined, 'Oldco first met on Nov 12: its Dec 3 meeting is not a first');
  const rows = engineRows(tallies, SCORECARD_DEFAULTS);
  assert.deepEqual(rows.map(r => [r.key, r.meetings, r.target, r.colour]), [['visitor', 0, 3, 'red'], ['outbound', 1, 1.5, 'amber'], ['partner', 0, 1.5, 'red'], ['warm', 1, null, 'none']]);

  const sb = db({
    sales_weekly_targets: [{ ...target(LAST), decision_text: 'Move Seif to outbound', decision_by: U, decision_at: '2026-12-07T16:00:00Z' }, target(PRIOR)],
    sales_weekly_actuals: [actual(LAST, 'emails_delivered', 110), actual(PRIOR, 'emails_delivered', 90), actual(LAST, 'first_meetings', 2), actual(PRIOR, 'first_meetings', 2), actual(LAST, 'high_intent_lives', 2000), actual(PRIOR, 'high_intent_lives', 2000)],
    sales_meeting_sources: [{ id: 's1', business_id: B, meeting_table: 'sales_partner_events', meeting_id: 'pe1', source: 'referral' }],
  });
  const r = await withInputs(() => loadMondayReport(sb, B, { now: NOW }));
  assert.equal(r.status, 200);
  const b = r.body;
  assert.deepEqual([b.week_start, b.closed, b.has_target, b.meetings, b.red_weeks, b.red_through], [LAST, true, true, 2, 2, LAST], 'default: the week that closed last Sunday');
  assert.deepEqual(b.engines.map(e => [e.word, e.meetings, e.sent, e.replied]), [['Visitors', 0, 0, 0], ['Outbound', 1, 2, 1], ['Partners', 0, 0, 0], ['Warm', 1, 0, 0]]);
  assert.deepEqual([b.bottleneck.key, b.bottleneck.line], ['G3', 'G3 Emails delivered this week: 110 / 300 · 37 %'], 'G1 and G2 are green as written, so G3 is the first below amber');
  assert.deepEqual(b.red.map(x => x.line), ['G3 red two weeks: name a fix']);
  assert.deepEqual([b.decision.text, b.decision.by, b.decision.has_row, b.decision.undo_event], ['Move Seif to outbound', 'Jack', true, null]);
  assert.equal(b.measures.length, 9);
  const gauges = (await withInputs(() => loadGauges(sb, B, { now: NOW }))).body;
  assert.deepEqual([b.this_week.week_start, b.this_week.closed], [THIS, false], '3b: the running week rides in the same body');
  assert.deepEqual(b.this_week, { week_start: gauges.week_start, closed: gauges.closed, target: gauges.target, gauges: gauges.gauges, measures: gauges.measures, plan_measures: gauges.plan_measures }, '3b: this_week is the gauges route\'s week, digit for digit');
  assert.deepEqual([gauges.last.gauges, gauges.settings], [b.gauges, b.settings], '3b: and the report is its last week');

  const open = (await withInputs(() => loadMondayReport(sb, B, { week: THIS, now: NOW }))).body;
  assert.deepEqual([open.week_start, open.closed, open.has_target, open.bottleneck, open.decision.has_row, open.red_through], [THIS, false, false, null, false, LAST], 'an open week reads live; red runs stay on closed weeks');
  assert.deepEqual(open.engines.find(e => e.key === 'outbound').sent, 1);
  assert.equal((await withInputs(() => loadMondayReport(sb, B, { week: '2026-12-14', now: NOW }))).status, 400);
  assert.equal((await withInputs(() => loadMondayReport(sb, B, { week: '2026-12-08', now: NOW }))).status, 400);

  const mail = buildMondayEmail(b), bare = buildMondayEmail(open);
  assert.equal(mail.subject, 'This week vs target · week of Nov 30 — bottleneck G3');
  for (const words of ['THE SIX GAUGES', 'MEETINGS BY ENGINE', 'Outbound: 1 / 1.5 meetings · 2 sent · 1 replied · Acme', 'Warm: 1 meeting · 0 sent · 0 replied · Brokerly', 'THE BOTTLENECK\nG3 Emails delivered this week: 110 / 300 · 37 %', 'ONE DECISION\nMove Seif to outbound (typed by Jack)', 'RED 2 WEEKS RUNNING\nG3 red two weeks: name a fix', 'New employers reached: 2']) assert.ok(mail.text.includes(words), words);
  assert.equal(bare.subject, 'This week vs target · week of Dec 7 — no target set');
  assert.ok(!bare.text.includes('THE SIX GAUGES') && bare.text.includes(NO_BOTTLENECK_NO_TARGET) && bare.text.includes(`ONE DECISION\n${NO_DECISION}`), 'no target set: no gauge block, the rest still prints');
  assert.deepEqual([mail.gauges, bare.gauges], [6, 0]);
  assert.ok(!/@/.test(mail.text) && !/@/.test(mail.html.replace(/@media/g, '')), 'no address in the body');
});

test('the Monday email job: ships OFF and sends nothing; a test goes to the sending mailbox alone for the week asked; ON runs Mondays at 07:10', async () => {
  assert.ok(KINDS.includes('monday'));
  const team = monday_on => db({
    sales_weekly_targets: [target(LAST), blank(THIS)], sales_weekly_actuals: [actual(LAST, 'emails_delivered', 110)],
    sales_team_email_settings: [{ business_id: B, sender_user_id: null, visitor_on: true, client_on: true, client_alert_since: '2026-11-01T00:00:00Z', weekend_on: false, funnel_tables: false, weekly_on: false, funnel_on: false, plan_on: false, monday_on }],
    sales_team_email_recipients: [{ id: 'r1', business_id: B, address: 'ana@example.test', visitor_email: true, client_alert: true, added_at: '2026-11-04T01:00:00Z', archived_at: null }],
    sales_team_email_sends: [], sales_team_email_changes: [], sales_job_slots: [], visit_pull_runs: [],
  });
  const graph = () => {
    const calls = [], grant = { scopes: ['Mail.Send'], error: null, account_email: 'jack@example.test', connected_at: '2026-11-03T00:00:00Z' };
    return { calls, grantOf: async () => grant, deps: { now: () => NOW, getGrant: async () => grant, accessTokenFor: async () => 'tok', fetch: async (url, init) => { calls.push(Buffer.from(init.body, 'base64').toString('utf8')); return { status: 202, ok: true, json: async () => ({}) }; } } };
  };
  await withInputs(async () => {
    const off = team(false), g1 = graph();
    assert.deepEqual(await mondayEmailJob(off, B, { now: NOW, deps: g1.deps }), { status: 'skipped', reason: 'Monday report is off' });
    assert.deepEqual(await mondayEmailDaysFor(off, B), []);
    assert.equal(g1.calls.length, 0);
    assert.equal((await sendTest(off, { businessId: B, body: { kind: 'monday' }, isOwner: false, deps: g1.deps })).status, 403);
    const t = await sendTest(off, { businessId: B, body: { kind: 'monday', week: THIS }, isOwner: true, deps: g1.deps });
    assert.deepEqual([t.status, t.body.status, t.body.recipients, t.body.week_start, t.body.gauges, t.body.subject], [200, 'sent', 1, THIS, 0, 'This week vs target · week of Dec 7 — no target set']);
    assert.equal(g1.calls.length, 1);
    assert.match(g1.calls[0], /^To: jack@example\.test\r\n/, 'the sending mailbox, never the list');
    assert.ok(!g1.calls[0].includes('ana@'));
    const log = (await off.from('sales_team_email_sends').select('*')).data;
    assert.deepEqual(log.map(s => [s.kind, s.test, s.status, s.recipients]), [['monday', true, 'sent', 1]]);
    assert.equal((await off.from('sales_team_email_settings').select('*')).data[0].monday_on, false, 'a test never turns the switch');
    const closed = await sendTest(off, { businessId: B, body: { kind: 'monday' }, isOwner: true, deps: g1.deps });
    assert.deepEqual([closed.body.week_start, closed.body.gauges], [LAST, 6], 'no week asked = the closed week');
    assert.equal((await sendTest(off, { businessId: B, body: { kind: 'monday', week: '2026-12-21' }, isOwner: true, deps: g1.deps })).body.status, 'skipped');

    const on = team(true), g2 = graph();
    assert.deepEqual(await mondayEmailDaysFor(on, B), MONDAY);
    const r = await mondayEmailJob(on, B, { now: NOW, deps: g2.deps });
    assert.deepEqual([r.status, r.recipients, r.week_start], ['sent', 1, LAST]);
    assert.match(g2.calls[0], /^To: ana@example\.test\r\n/);
    assert.equal((await teamEmailState(on, B, U, { isOwner: true, grantOf: g2.grantOf, now: NOW })).body.monday_on, true);
  });
  const job = hlJobs({ runApolloSync: async () => ({}), pull: async () => ({}), deps: {} }).find(j => j.name === MONDAY_EMAIL_JOB);
  assert.deepEqual([job.at, job.days, job.days_label, job.scope], ['07:10', [1], 'Mon (by its switch)', 'team']);
  const names = hlJobs({}).map(j => j.name);
  assert.ok(names.indexOf('weekly-actuals') < names.indexOf(MONDAY_EMAIL_JOB), 'after the 06:30 writer');
});

test('3b the writer\'s gap: the newest closed week with no row the writer wrote is one line; a typed or imported row is not the writer; Monday before 07:00 says nothing', async () => {
  const at = iso => ({ now: Date.parse(iso) });
  assert.deepEqual(await writerGapItem(db(), B, { now: NOW }), { week_start: LAST, line: 'Monday writer did not run for the week of Nov 30' });
  assert.equal(await writerGapItem(db({ sales_weekly_actuals: [actual(LAST, 'emails_delivered', 110)] }), B, { now: NOW }), null);
  assert.equal((await writerGapItem(db({ sales_weekly_actuals: [actual(LAST, 'linkedin_tasks', 40, 'typed'), actual(LAST, 'replies', 2, 'imported'), actual(PRIOR, 'emails_delivered', 90)] }), B, { now: NOW })).week_start, LAST);
  assert.equal((await writerGapItem(db({ sales_weekly_actuals: [actual(LAST, 'emails_delivered', 110)] }), 'b2', { now: NOW })).week_start, LAST, 'another workspace\'s rows do not count');
  assert.equal(await writerGapItem(db(), B, at('2026-12-14T14:59:00Z')), null, 'Monday 06:59 LA: the 06:30 slot is still running');
  assert.deepEqual(await writerGapItem(db(), B, at('2026-12-14T15:00:00Z')), { week_start: THIS, line: 'Monday writer did not run for the week of Dec 7' });
  assert.equal((await writerGapItem(db(), B, at('2026-12-14T07:59:00Z'))).week_start, LAST, 'Sunday 23:59 LA still reads the week before');
});

// home-top-visiting-v1 + G2 basis state (rulings Dec 12 9:45 AM, Part 1)
test('G2 with its basis not settled is read by neither the bottleneck nor the red-weeks run; the settings row puts it back', () => {
  const i = inputs(), stored = [actual(LAST, 'first_meetings', 2), actual(LAST, 'high_intent_lives', 100), actual(LAST, 'emails_delivered', 300)];
  const week = (w, settings) => ({ week_start: w, gauges: buildGauges({ weekStart: w, target: target(w), measures: {}, toDate: toDateReads(i, w), stored, settings, closed: true }) });
  const grey = [week(LAST, SCORECARD_DEFAULTS), week(PRIOR, SCORECARD_DEFAULTS)];
  assert.deepEqual(grey[0].gauges.slice(0, 3).map(g => g.colour), ['green', 'none', 'green']);
  assert.equal(bottleneckOf(grey[0].gauges), null);
  assert.deepEqual(redRuns(grey, 2), []);
  assert.equal(hasTargetSet(grey[0].gauges), true);
  const typed = { ...SCORECARD_DEFAULTS, g2_basis: 'prospector' }, read = [week(LAST, typed), week(PRIOR, typed)];
  assert.equal(bottleneckOf(read[0].gauges).line, 'G2 High-intent lives a week: 100 / 1,000 · 10 %');
  assert.deepEqual(redRuns(read, 2).map(r => r.line), ['G2 red two weeks: name a fix']);
});

test('the route asks for Home\'s list and year row and the email does not: top_visiting and to_date ride the report only on request, and the list\'s failure stays its own', async () => {
  const sb = db({ sales_weekly_targets: [target(LAST)], web_visits: [], sales_people: [], sales_company_scores: [], sales_visit_qualifications: [] });
  const plain = await withInputs(() => loadMondayReport(sb, B, { now: NOW }));
  assert.equal('top_visiting' in plain.body, false);
  assert.equal('to_date' in plain.body, false);
  const asked = await withInputs(() => loadMondayReport(sb, B, { now: NOW, home: true }));
  assert.deepEqual([asked.body.to_date.week_start, asked.body.to_date.gauges.map(g => g.key)], [THIS, ['Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6']]);
  assert.deepEqual(asked.body.top_visiting, { week_start: THIS, n: 0, rows: [], last_pull: null });
  const was = weeklyReads.inputs;
  const visit = (id, day, total) => ({ id, company_key: 'k1', company_name: 'Visitco', domain: null, pulled_on: day, visits_7d: 1, unique_visitors_7d: total, matched_type: null, matched_id: null });
  weeklyReads.inputs = async () => ({ ...inputs(), rows: { ...inputs().rows, visits: [visit(1, '2026-12-04', 5), visit(2, '2026-12-08', 9)] }, qualItems: [{ key: 'k1', tier: 'A', reason: null, parts: { people: { count: 0 } } }] });
  try {
    const broken = await loadMondayReport({ ...sb, from: t => { if (t === 'web_visits') throw new Error('web_visits is down'); return sb.from(t); } }, 'b-broken', { now: NOW, home: true });
    assert.equal(broken.status, 200);
    assert.equal(broken.body.to_date.gauges.length, 6);
    assert.deepEqual(broken.body.top_visiting, { error: 'web_visits is down' });
    assert.equal(broken.body.gauges.length, 6);
  } finally { weeklyReads.inputs = was; }
});

// dashboard-rev-v1 D2: the year row is built from every stored row - one read of each table, whatever the week asked.
test('to_date on the route: the plan\'s weeks summed (closed weeks as written + this week live; ramp weeks out) against the file, the file\'s year end and quarter', async () => {
  const W = (week, label, quarter, over = {}) => ({ ...blank(week, label), quarter, ...over });
  const sb = db({
    sales_weekly_targets: [
      W('2026-11-16', 'Actual', 'History'), W(PRIOR, 'Ramp', 'Dec 2026', { emails_delivered: 300, first_meetings: 2, lives_to_date: 0, strategic_partners_to_date: 0 }),
      W(LAST, 'Ramp', 'Dec 2026', { emails_delivered: 300, first_meetings: 2, lives_to_date: 500, strategic_partners_to_date: 0 }),
      W(THIS, 'W1', 'Q1 2027', { emails_delivered: 300, first_meetings: 4, lives_to_date: 2000, strategic_partners_to_date: 1 }),
      W('2027-03-29', 'W13', 'Q1 2027', { emails_delivered: 600, lives_to_date: 255000 }), W('2027-12-27', 'W52', 'Q4 2027', { emails_delivered: 600, lives_to_date: 2400000 }),
    ],
    sales_weekly_actuals: [actual('2026-11-16', 'emails_delivered', 999), actual(PRIOR, 'emails_delivered', 90), actual(PRIOR, 'first_meetings', 1), actual(LAST, 'emails_delivered', 110), actual(LAST, 'lives_signed', 1200)],
    web_visits: [], sales_people: [], sales_company_scores: [], sales_visit_qualifications: [],
  });
  const r = await withInputs(() => loadMondayReport(sb, B, { now: NOW, home: true }));
  const y = Object.fromEntries(r.body.to_date.gauges.map(g => [g.key, g]));
  assert.deepEqual([y.Y6.actual, y.Y6.target, y.Y6.weeks, y.Y6.from], [1, 300, 1, THIS], 'the history week\'s 999 and the two ramp weeks (goals-loop-v1 L10) are not in it; this week is the live count');
  assert.deepEqual([y.Y2.actual, y.Y2.target, y.Y2.missing], [r.body.this_week.measures.find(m => m.measure === 'first_meetings').value, 4, 0]);
  assert.deepEqual([y.Y1.actual, y.Y1.target], [r.body.this_week.measures.find(m => m.measure === 'lives_signed').value, 2000]);
  assert.deepEqual([y.Y4.actual, y.Y4.target, y.Y3.text], [r.body.this_week.gauges[4].actual, 1, 'No list yet']);
  assert.deepEqual(r.body.to_date.year_end, { quarter: 'Q4 2027', ends: '2027-12-31', lives_to_date: 2400000 });
  assert.deepEqual(r.body.to_date.quarter, { quarter: 'Q1 2027', ends: '2027-03-31', lives_to_date: 255000 });
  assert.equal(r.body.week_start, LAST, 'the report is still the closed week');
});
