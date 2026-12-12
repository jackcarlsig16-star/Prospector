// node --test api/sales/weeklyTargetsStage2.test.mjs  (react-scripts' Jest only runs src/)
// scorecard-2027-v1 Stage 2: the gauges body (this week to date + the closed week, one read set; the closed week as
// written; a typed row over a read; "Not typed" / "No list yet"; empty tables), the words every surface prints, the
// email row / section / snapshot lines, the typed save with its event and Undo, the writer's replaced-value detail,
// the Fortune 500 list (domain, exact name, no match; diff first; one event; Undo) and Scout's targets intent.
// In-memory Supabase. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { loadGauges, gaugesForEmail, typeActuals, undoEvent, importFortune500, writeWeekActuals, weeklyState, weekMeasures, weeklyReads } from './weeklyTargets.js';
import { scorecardRow, scorecardSection, scorecardLines } from './teamEmails/scorecardBlock.js';
import { salesIntents, salesReads, isTargetsAsk, isWeekly } from './scoutIntents.js';
import { mergeSettings } from '../../src/utils/visitorMetrics.js';
import { SCORECARD_DEFAULTS, gaugeFigure, gaugeBase, gaugeLine, readFortune500Csv, matchFortune500, bareDomain, toCsv } from '../../src/utils/weeklyTargets.js';

const B = 'b1', U = '11111111-1111-4111-8111-111111111111', LAST = '2026-11-30', THIS = '2026-12-07';
const NOW = Date.parse('2026-12-10T20:00:00Z');
const inputs = (fortune500 = { employers: new Set(), targets: new Set(), list: null }) => ({
  rows: {
    opportunities: [{ id: 'o1', organization: 'Acme', client_status: 'signed', signed_date: '2026-12-01', employees: 1200 }],
    targets: [], partners: [], prospects: [], sequenced: [], events: [], todos: [], partnerEvents: [], outlook: [], notes: [], mailboxes: [], messages: [], calEvents: [], visits: [],
    delivered: [
      { apollo_message_id: 'm1', contact_id: 'c1', account_id: 'a1', delivered_day: '2026-12-01' }, { apollo_message_id: 'm2', contact_id: 'c2', account_id: 'a2', delivered_day: '2026-12-02' },
      { apollo_message_id: 'm3', contact_id: 'c3', account_id: 'a1', delivered_day: '2026-12-08' }, { apollo_message_id: 'm4', contact_id: 'c4', account_id: 'a3', delivered_day: '2026-12-09' }, { apollo_message_id: 'm5', contact_id: 'c5', account_id: 'a4', delivered_day: '2026-12-09' },
    ],
  },
  companies: [], stageLog: [], qualItems: [], daily: [], strategicPartners: [], visitorSettings: mergeSettings(), settings: SCORECARD_DEFAULTS, fortune500,
});
const target = (week, label, over = {}) => ({ business_id: B, week_start: week, label, quarter: 'History', phase: null, first_meetings: 2, high_intent_lives: 1000, emails_delivered: 4, fortune500_reached: 2, fortune500_to_date: 10, strategic_partners_to_date: 0, lives_to_date: 2000, new_employers_reached: 100, ...over });
const actual = (week, measure, value, source, detail = null) => ({ business_id: B, week_start: week, measure, value, source, detail });
const db = (seed = {}) => fakeSupabase({ sales_weekly_targets: [], sales_weekly_actuals: [], sales_weekly_events: [], sales_opportunities: [], sales_targets: [], ...seed });
const withInputs = async (value, work) => { const was = weeklyReads.inputs; weeklyReads.inputs = async () => value; try { return await work(); } finally { weeklyReads.inputs = was; } };
const byKey = list => Object.fromEntries(list.map(g => [g.key, g]));

test('the gauges body: this week to date and the closed week from one read; the closed week as written; typed over read', async () => {
  const sb = db({
    sales_weekly_targets: [target(LAST, 'Actual'), target(THIS, 'Actual', { emails_delivered: 300 })],
    sales_weekly_actuals: [
      actual(LAST, 'emails_delivered', 110, 'read', { hard_bounced: 3, spam_blocked: 1 }), actual(LAST, 'linkedin_tasks', 150, 'imported'), actual(LAST, 'first_meetings', 1, 'imported'),
      actual(THIS, 'emails_delivered', 999, 'read'), actual(THIS, 'first_meetings', 3, 'typed'),
    ],
  });
  let reads = 0;
  const r = await withInputs(null, async () => { weeklyReads.inputs = async () => { reads += 1; return inputs(); }; return loadGauges(sb, B, { now: NOW }); });
  assert.equal(r.status, 200);
  assert.equal(reads, 1, 'both weeks from one read set');
  const b = r.body, now = byKey(b.gauges), last = byKey(b.last.gauges);
  assert.deepEqual([b.week_start, b.closed, b.today, b.last.week_start, b.last.closed], [THIS, false, '2026-12-10', LAST, true]);
  assert.deepEqual([now.G3.actual, now.G3.from, now.G3.pct, now.G3.colour], [3, 'live', 1, 'red'], 'an open week reads live: a stale read row does not stand');
  assert.deepEqual([now.G1.actual, now.G1.from, now.G1.colour], [3, 'typed', 'green'], 'a typed row stands over the read');
  assert.deepEqual([last.G3.actual, last.G3.from, last.G3.detail], [110, 'read', { hard_bounced: 3, spam_blocked: 1 }], 'the closed week is the row the writer left, not a recount (live would be 2)');
  assert.deepEqual([last.G1.actual, last.G1.from], [1, 'imported']);
  assert.deepEqual([now.G4.actual, now.G4.text, now.G4.colour], [null, 'No list yet', 'none']);
  const linkedin = week => week.measures.find(m => m.measure === 'linkedin_tasks');
  assert.deepEqual([linkedin(b).value, linkedin(b).text], [null, 'Not typed']);
  assert.deepEqual([linkedin(b.last).value, linkedin(b.last).from, linkedin(b.last).text], [150, 'imported', undefined]);
  assert.equal(b.target.new_employers_reached, 100);
});

test('empty tables: every gauge says no target set and carries no colour; the email blocks print nothing', async () => {
  const r = await withInputs(inputs(), () => loadGauges(db(), B, { now: NOW }));
  assert.equal(r.body.target, null);
  assert.equal(r.body.last.target, null);
  assert.ok(r.body.gauges.every(g => g.colour === 'none' && g.target === null));
  assert.deepEqual(r.body.gauges.map(g => g.text), ['no target set', 'no target set', 'no target set', 'No list yet', 'no target set', 'no target set']);
  assert.equal(gaugeFigure(r.body.gauges[2]), '3 · no target set');
  assert.equal(scorecardRow(r.body), null);
  assert.equal(scorecardSection(r.body), null);
  assert.equal(scorecardLines(r.body), null);
  assert.equal(scorecardRow(null), null);
  assert.equal(await withInputs(null, async () => { weeklyReads.inputs = async () => { throw new Error('down'); }; return gaugesForEmail(db(), B, { now: NOW }); }), null, 'a failed read is no row, never a thrown email');
  assert.equal((await loadGauges(db(), B, { week: '2026-12-08', now: NOW })).status, 400);
});

test('the words: figure, base and line, the same on every surface', () => {
  const g3 = { key: 'G3', label: 'Emails delivered this week', actual: 143, target: 300, pct: 48, colour: 'red', from: 'live', cap: 300, above_cap: false, detail: { hard_bounced: 2, spam_blocked: 0 } };
  assert.equal(gaugeFigure(g3), '143 / 300 · 48 %');
  assert.equal(gaugeBase(g3), 'of 300 cap · 2 bounced · 0 spam');
  assert.equal(gaugeLine(g3), 'Emails delivered this week: 143 / 300 · 48 % (miss)');
  assert.equal(gaugeBase({ ...g3, above_cap: true, from: 'typed', detail: {} }), 'of 300 cap · target above cap · typed');
  assert.equal(gaugeFigure({ key: 'G4', actual: null, target: 25, pct: null, colour: 'none', text: 'No list yet' }), 'No list yet');
  assert.equal(gaugeBase({ key: 'G4', actual: 2, to_date: 53, to_date_target: 500, from: 'live', detail: {} }), '53 of 500 to date');
  assert.equal(gaugeFigure({ key: 'G1', actual: 0, target: 1.5, pct: 0, colour: 'red' }), '0 / 1.5 · 0 %');
  assert.equal(gaugeBase({ key: 'G1', from: 'live', detail: { calendar_held: 4, calendar_unmatched: 4, apollo_deals: 'Apollo deals not read' } }), 'calendar held 4, 4 unmatched · Apollo deals not read');
  assert.equal(gaugeBase({ key: 'G6', from: 'live', detail: { direct: 1200, strategic: 0 } }), 'direct 1,200 · strategic 0');
  assert.equal(gaugeLine({ key: 'G5', label: 'Strategic partners signed', actual: 0, target: 0, pct: null, colour: 'grey' }), 'Strategic partners signed: 0 / 0 (not started)');
});

test('the daily row, the Friday section and the snapshot lines read the gauges body and nothing else', async () => {
  const sb = db({ sales_weekly_targets: [target(LAST, 'Actual'), target(THIS, 'Actual')], sales_weekly_actuals: [actual(LAST, 'emails_delivered', 2, 'read', { hard_bounced: 0, spam_blocked: 0 })] });
  const body = (await withInputs(inputs(), () => loadGauges(sb, B, { now: NOW }))).body;
  const row = scorecardRow(body);
  assert.equal(row.gauges, 6);
  assert.equal(row.text, '2027 TARGETS · WEEK OF DEC 7 TO DATE\nFirst meetings 0 / 2 · 0 % (miss) · High-intent lives 0 · target 1,000 · basis differs — not read against · Emails delivered 3 / 4 · 75 % (gap) · Fortune 500 reached No list yet · Strategic partners 0 / 0 (not started) · Covered lives 1,200 / 2,000 · 60 % (gap)');
  assert.match(row.html, /Emails delivered<\/span> 3 \/ 4 · 75 % <span style="color:#F2B544">\(gap\)<\/span>/);
  assert.doesNotMatch(row.html, /<img|<script|<style/);
  const section = scorecardSection(body);
  const lines = section.text.split('\n');
  assert.equal(lines[0], '2027 TARGETS · WEEK OF DEC 7 TO DATE');
  assert.equal(lines[3], 'Emails delivered this week: 3 / 4 · 75 % (gap) · of 300 cap · 0 bounced · 0 spam · last week 2 / 4 · 50 % (gap)');
  assert.deepEqual(lines.slice(-4), ['Replies: 0', 'LinkedIn tasks: Not typed', 'Accounts emailed: 3', 'New employers reached: 0 (target 100)']);
  assert.deepEqual([section.gauges, section.lines], [6, 4]);
  const internal = scorecardLines(body), investor = scorecardLines(body, { investor: true });
  assert.equal(internal.text.split('\n')[3], 'Emails delivered this week: 3 / 4 · 75 % (gap)');
  assert.equal(investor.text.split('\n').length, 7, 'a title and six lines');
  assert.equal(investor.text.split('\n')[3], 'Emails delivered this week: 3 / 4 · 75 %');
  assert.doesNotMatch(investor.text, /\(gap\)|\(miss\)|calendar|bounced/, 'the investor version is the figure alone');
  assert.doesNotMatch(`${row.text}${section.text}${investor.text}`, /@/);
});

test('typed actuals: the two measures only, one event a save, a typed row survives the writer, Undo puts back what stood', async () => {
  const sb = db({ sales_weekly_actuals: [actual(LAST, 'linkedin_tasks', 150, 'imported'), actual(LAST, 'emails_delivered', 110, 'read')] });
  const type = (body, at = NOW) => typeActuals(sb, { businessId: B, userId: U, body, now: at });
  assert.match((await type({ week: LAST, values: { emails_delivered: 5 } })).body.error, /Only LinkedIn tasks and Fortune 500 reached are typed/);
  assert.match((await type({ week: LAST, values: {} })).body.error, /at least one value/);
  assert.match((await type({ week: LAST, values: { linkedin_tasks: 1.5 } })).body.error, /LinkedIn tasks must be a whole number/);
  assert.match((await type({ week: '2026-12-14', values: { linkedin_tasks: 1 } })).body.error, /has not started/);
  assert.equal((await type({ week: '2026-12-08', values: { linkedin_tasks: 1 } })).status, 400);
  assert.equal((await sb.from('sales_weekly_events').select('*')).data.length, 0);

  const done = await type({ week: LAST, values: { linkedin_tasks: 61, fortune500_reached: 4 } });
  assert.equal(done.status, 200);
  assert.deepEqual(done.body.typed.map(t => [t.label, t.value]), [['LinkedIn tasks', 61], ['Fortune 500 reached', 4]]);
  const e = done.body.event;
  assert.deepEqual([e.kind, e.week_start, e.measure, e.by_user], ['type_actual', LAST, null, U]);
  assert.deepEqual(e.detail, { measures: ['linkedin_tasks', 'fortune500_reached'], replaced: { linkedin_tasks: { source: 'imported', value: 150 } } });
  assert.deepEqual(e.before.rows.map(r => [r.measure, r.value, r.source]), [['linkedin_tasks', 150, 'imported']]);
  const rows = async () => Object.fromEntries((await sb.from('sales_weekly_actuals').select('*').eq('week_start', LAST)).data.map(r => [r.measure, [Number(r.value), r.source]]));
  assert.deepEqual(await rows(), { linkedin_tasks: [61, 'typed'], emails_delivered: [110, 'read'], fortune500_reached: [4, 'typed'] });
  assert.equal((await type({ week: LAST, values: { linkedin_tasks: 61 } }, NOW + 500)).body.applied, false, 'the same value again writes nothing');

  // typed over read: the gauge shows the typed Fortune 500 figure with no list, and the Monday writer leaves both rows.
  await sb.from('sales_weekly_targets').insert(target(LAST, 'Actual'));
  const g4 = (await withInputs(inputs(), () => loadGauges(sb, B, { week: LAST, now: NOW }))).body.gauges[3];
  assert.deepEqual([g4.actual, g4.from, g4.text, g4.colour], [4, 'typed', null, 'green']);
  const wrote = await withInputs(inputs({ employers: new Set(['o1']), targets: new Set(), list: 1 }), () => writeWeekActuals(sb, { businessId: B, weekStart: LAST, origin: 'system', now: NOW + 1000 }));
  assert.deepEqual(wrote.body.kept_typed.sort(), ['fortune500_reached', 'linkedin_tasks']);
  assert.deepEqual((await rows()).fortune500_reached, [4, 'typed']);

  const single = await type({ week: LAST, values: { linkedin_tasks: 70 } }, NOW + 2000);
  assert.equal(single.body.event.measure, 'linkedin_tasks');
  assert.equal((await undoEvent(sb, { businessId: B, userId: U, eventId: e.id, now: NOW + 3000 })).body.error, 'Only the latest typed save can be undone');
  await sb.from('sales_weekly_actuals').update({ value: 71 }).eq('week_start', LAST).eq('measure', 'linkedin_tasks');
  assert.match((await undoEvent(sb, { businessId: B, userId: U, eventId: single.body.event.id, now: NOW + 3000 })).body.error, /LinkedIn tasks for the week of 2026-11-30 has changed since/);
  await sb.from('sales_weekly_actuals').update({ value: 70 }).eq('week_start', LAST).eq('measure', 'linkedin_tasks');
  const undone = await undoEvent(sb, { businessId: B, userId: U, eventId: single.body.event.id, now: NOW + 4000 });
  assert.equal(undone.status, 200);
  assert.deepEqual((await rows()).linkedin_tasks, [61, 'typed'], 'back to the value typed before it');
  assert.equal((await undoEvent(sb, { businessId: B, userId: U, eventId: single.body.event.id, now: NOW + 5000 })).body.error, 'That typed save is already undone');
  assert.equal((await undoEvent(sb, { businessId: B, userId: U, eventId: '22222222-2222-4222-8222-222222222222', now: NOW })).status, 404);

  const state = (await weeklyState(sb, B, { now: NOW })).body;
  assert.deepEqual(state.typed.weeks.map(w => [w.week_start, w.word]), [[THIS, 'This week'], [LAST, 'Last week']]);
  assert.deepEqual(state.typed.weeks[1].values, { linkedin_tasks: { value: 61, source: 'typed' }, fortune500_reached: { value: 4, source: 'typed' } });
  assert.deepEqual(state.typed.weeks[0].values, { linkedin_tasks: null, fortune500_reached: null });
  assert.equal(state.typed.can_undo, false);
});

test('the writer records the imported value a read replaces (rulings Dec 10 5:15 PM, 8)', async () => {
  const sb = db({ sales_weekly_actuals: [actual(LAST, 'replies', 1, 'imported'), actual(LAST, 'emails_delivered', 100, 'read'), actual(LAST, 'linkedin_tasks', 150, 'imported')] });
  const wrote = await withInputs(inputs(), () => writeWeekActuals(sb, { businessId: B, weekStart: LAST, origin: 'system', now: NOW }));
  assert.deepEqual(wrote.body.event.detail.replaced, { replies: { source: 'imported', value: 1 } }, 'the replaced imported value, and only a measure the writer wrote');
  const again = await withInputs(inputs(), () => writeWeekActuals(sb, { businessId: B, weekStart: LAST, origin: 'system', now: NOW + 1000 }));
  assert.equal('replaced' in again.body.event.detail, false);
});

const LIST = toCsv([
  ['Company', 'Domain', 'Owner', 'Track'],
  ['Acme Corporation', 'https://www.acme.com/about', 'Jack', 'Travel'],
  ['Globex', '', 'Cyrus', 'Retail'],
  ['Initech', 'initech.com', 'Jack', 'Tech'],
  ['Hooli', 'hooli.com', '', ''],
  ['globex', '', '', ''],
]);
const records = () => ({
  sales_opportunities: [
    { id: 'o1', business_id: B, organization: 'Acme', domain: 'acme.com', fortune_500: false }, { id: 'o2', business_id: B, organization: 'GLOBEX ', domain: null, fortune_500: false },
    { id: 'o3', business_id: B, organization: 'Initech Holdings', domain: 'initech.io', fortune_500: true }, { id: 'o9', business_id: B, organization: 'Acme', domain: 'acme.com', fortune_500: false, archived_at: '2026-11-01T00:00:00Z' },
    { id: 'x1', business_id: 'other', organization: 'Hooli', domain: 'hooli.com', fortune_500: false },
  ],
  sales_targets: [{ id: 't1', business_id: B, name: 'Acme Travel', domain: 'www.acme.com', fortune_500: false }, { id: 't2', business_id: B, name: 'Umbrella', domain: 'umbrella.com', fortune_500: true }],
});

test('the Fortune 500 file: a Company and a Domain column; a domain read bare; a repeated name counted once', () => {
  assert.deepEqual(readFortune500Csv(LIST), { rows: [{ name: 'Acme Corporation', domain: 'acme.com' }, { name: 'Globex', domain: null }, { name: 'Initech', domain: 'initech.com' }, { name: 'Hooli', domain: 'hooli.com' }], repeated: 1 });
  assert.equal(readFortune500Csv('Domain\nacme.com\n').column, 'Company');
  assert.equal(readFortune500Csv('Company name\nAcme\n').column, 'Domain');
  assert.match(readFortune500Csv('Name,Website\n,\n').error, /no company rows/);
  assert.equal(readFortune500Csv('').error, 'The file is empty');
  assert.deepEqual(['HTTP://WWW.Acme.com/x?y', 'acme', ' acme.co.uk ', ''].map(bareDomain), ['acme.com', null, 'acme.co.uk', null]);
});

test('the Fortune 500 flag: by domain, then by the exact name, and a row matching nothing is listed, never guessed', () => {
  const r = records(), m = matchFortune500(readFortune500Csv(LIST).rows, { employers: r.sales_opportunities.filter(o => o.business_id === B && !o.archived_at), targets: r.sales_targets });
  assert.deepEqual([...m.employers].sort(), ['o1', 'o2'], 'Acme by its domain; Globex by its exact name (case and outer spaces aside)');
  assert.deepEqual([...m.targets], ['t1'], 'a target on the same domain is flagged too');
  assert.deepEqual(m.unmatched, ['Initech', 'Hooli'], 'Initech Holdings on another domain is not Initech: no near match');
  assert.deepEqual([m.by_domain, m.by_name], [1, 1]);
});

test('the Fortune 500 import: the diff first and nothing written; apply flags both tables with ONE event; Undo puts the flags back', async () => {
  const sb = db(records());
  const flags = async () => ({ e: (await sb.from('sales_opportunities').select('*').eq('fortune_500', true)).data.map(r => r.id).sort(), t: (await sb.from('sales_targets').select('*').eq('fortune_500', true)).data.map(r => r.id).sort() });
  const look = await importFortune500(sb, { businessId: B, userId: U, body: { csv: LIST, filename: 'fortune_500_2027.csv' }, now: NOW });
  assert.equal(look.status, 200);
  assert.deepEqual(look.body.diff, { rows: 4, repeated: 1, matched: 2, by_domain: 1, by_name: 1, unmatched: 2, employers: 2, targets: 1, flag_new: 3, flag_kept: 0, flag_removed: 2 });
  assert.equal(look.body.line, '4 companies · 2 in Prospector · 2 not found');
  assert.deepEqual(look.body.unmatched, ['Initech', 'Hooli']);
  assert.deepEqual(await flags(), { e: ['o3'], t: ['t2'] }, 'nothing written before Import');
  assert.equal((await sb.from('sales_weekly_events').select('*')).data.length, 0);
  assert.equal((await weeklyState(sb, B, { now: NOW })).body.fortune500.list, null);
  assert.equal((await importFortune500(sb, { businessId: B, userId: U, body: { csv: 'Domain\nx.com\n', apply: true }, now: NOW })).body.column, 'Company');

  const done = await importFortune500(sb, { businessId: B, userId: U, body: { csv: LIST, filename: 'fortune_500_2027.csv', apply: true }, now: NOW + 1000 });
  assert.equal(done.body.applied, true);
  assert.deepEqual(await flags(), { e: ['o1', 'o2'], t: ['t1'] }, 'the archived Acme and the other workspace are untouched; a record the list no longer names loses its flag');
  const events = (await sb.from('sales_weekly_events').select('*')).data;
  assert.deepEqual(events.map(e => e.kind), ['import_fortune500']);
  assert.deepEqual(events[0].before, { employers: ['o3'], targets: ['t2'] });
  assert.deepEqual([events[0].detail.file, events[0].detail.rows, events[0].detail.unmatched_names], ['fortune_500_2027.csv', 4, ['Initech', 'Hooli']]);
  const state = (await weeklyState(sb, B, { now: NOW + 2000 })).body.fortune500;
  assert.deepEqual([state.list, state.flagged, state.unmatched, state.can_undo], [4, 3, 2, true]);
  assert.equal((await importFortune500(sb, { businessId: B, userId: U, body: { csv: LIST, apply: true }, now: NOW + 3000 })).body.nothing, 'The list matches what is stored; nothing was written');

  const undone = await undoEvent(sb, { businessId: B, userId: U, eventId: done.body.event.id, now: NOW + 4000 });
  assert.equal(undone.status, 200);
  assert.deepEqual(await flags(), { e: ['o3'], t: ['t2'] });
  assert.equal((await weeklyState(sb, B, { now: NOW + 5000 })).body.fortune500.list, null, 'an undone list is no list');
});

test('a list with nobody on it yet reads 0, not "No list yet"', () => {
  assert.equal('fortune500_reached' in weekMeasures(inputs(), THIS, { now: NOW }), false);
  const m = weekMeasures(inputs({ employers: new Set(), targets: new Set(), list: 500 }), THIS, { now: NOW });
  assert.deepEqual(m.fortune500_reached, { value: 0, detail: { to_date: 0, on_list: 500, flagged: 0 } });
});

test('Scout: "are we on pace", "how are we doing this week" and "what\'s red" read the gauges; the plan and the weekly funnel keep their asks', async () => {
  const ask = q => ({ q, flags: { weekly: /\bpac(e|ing)\b|\bon (track|pace)\b/.test(q) }, company: [], member: null, mine: false });
  assert.deepEqual(['are we on pace', 'how are we doing this week', "what's red", 'show me the six gauges'].map(q => isTargetsAsk(ask(q))), [true, true, true, true]);
  assert.deepEqual(['how are we doing against the plan', 'how are we pacing this week', 'what are we on pace for in replies', 'how are our emails doing'].map(q => isTargetsAsk(ask(q))), [false, false, false, false]);
  assert.equal(isWeekly(ask('are we on pace')), false, 'one read, not two');
  assert.equal(isWeekly(ask('how are we pacing this week')), true);
  assert.equal(isTargetsAsk({ ...ask('are we on pace'), company: ['Hilton'] }), false);

  const sb = db({ sales_weekly_targets: [target(LAST, 'Actual'), target(THIS, 'W1', { phase: 'Warm-up' })] });
  const body = (await withInputs(inputs(), () => loadGauges(sb, B, { now: NOW }))).body;
  const was = salesReads.loadGauges; let calls = 0;
  salesReads.loadGauges = async () => { calls += 1; return { status: 200, body }; };
  try {
    const intent = salesIntents.find(i => i.id === 'targets');
    const all = await intent.run(null, { businessId: B, ask: ask('are we on pace'), now: NOW });
    assert.equal(calls, 1);
    assert.equal(all.read, 'goals/weekly-targets/gauges · week of 2026-12-07 · 6 of 6 gauges');
    assert.deepEqual(all.items.map(i => i.id), ['targets:week', 'targets:G1', 'targets:G2', 'targets:G3', 'targets:G4', 'targets:G5', 'targets:G6', 'targets:also']);
    assert.equal(all.items[0].text, '2027 targets · week of 2026-12-07, to date 2026-12-10 · targets row W1 (Warm-up) · 0 green · 2 amber · 1 red · 1 not started · 2 with no colour · green from 90 % of target, amber from 50 %');
    assert.match(all.items[3].text, /^Emails delivered this week: 3 \/ 4 · 75 % \(gap\) · of 300 cap · 0 bounced · 0 spam · last week \(2026-11-30\): 2 \/ 4 · 50 % \(gap\) · Apollo emails delivered in the week/);
    assert.match(all.items[7].text, /LinkedIn tasks Not typed/);
    const red = await intent.run(null, { businessId: B, ask: ask("what's red"), now: NOW });
    assert.deepEqual(red.items.map(i => i.id), ['targets:week', 'targets:G1'], 'G2 has no colour until its basis is typed');
    assert.ok(all.items.every(i => i.entity === 'targets' && !/@/.test(i.text)));
    salesReads.loadGauges = async () => ({ status: 500, body: { error: 'x' } });
    assert.deepEqual(await intent.run(null, { businessId: B, ask: ask('are we on pace'), now: NOW }), { read: 'goals/weekly-targets/gauges (500)', items: [] });
  } finally { salesReads.loadGauges = was; }
});
