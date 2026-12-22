// node --test api/sales/weeklyTargets.test.mjs  (react-scripts' Jest only runs src/)
// scorecard-2027-v1 Stage 1: the importer's diff (TOTAL skipped, a changed column refused by name, "Actual:" cells only
// for closed weeks with no row), the Undo of the latest import, the round trip of the export, the Monday writer (closed
// week only, never over a typed row, no LinkedIn row, no Fortune 500 row without a list), each of the eight measures on
// one fixture week, and the colour rule. In-memory Supabase. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { weekMeasures, toDateReads, buildGauges, importTargets, undoImport, writeWeekActuals, exportCsv, weeklyReads, WEEKLY_ACTUALS_JOB } from './weeklyTargets.js';
import { hlJobs, schedulerLine } from './teamEmails/jobs.js';
import { mergeSettings, PAGE_VIEWS_TOTAL_COL } from '../../src/utils/visitorMetrics.js';
import {
  CSV_HEADER, TARGET_KEYS, MEASURES, readTargetsCsv, diffTargets, diffCounts, exportTargetsCsv, toCsv, gaugeColour, scorecardSettings, emailCapacity,
  closedWeekStart, isClosedWeek, mondayOf, SCORECARD_DEFAULTS,
 gaugeFigure } from '../../src/utils/weeklyTargets.js';

const B = 'b1', U = 'u1', WEEK = '2026-11-30';
const NOW = Date.parse('2026-12-10T20:00:00Z');
const targets16 = n => TARGET_KEYS.map((k, i) => n + i);
const line = (label, week, quarter, targets = [], actuals = []) => [label, week, quarter, ...TARGET_KEYS.map((k, i) => targets[i] ?? ''), ...MEASURES.map((m, i) => actuals[i] ?? '')];
const FILE = toCsv([
  CSV_HEADER,
  line('Actual', '2026-11-23', 'History', [], ['', '', 32, '', '', 0, 9, 16]),
  line('Actual', '2026-12-07', 'History', [], ['', '', 167, '', '', 1, 61, 101]),
  line('Ramp', '2026-12-14', 'Dec 2026', targets16(100)),
  line('W1', '2027-01-04', 'Q1 2027', [300, 150, 100, 385, 30, 158, 651000, 143220, 100254, '4.0', 13731, 0, 13731, 13731, 687, 0]),
  line('TOTAL', '', 'Dec 2026 + 2027', targets16(9000)),
]);
const db = (seed = {}) => fakeSupabase({ sales_weekly_targets: [], sales_weekly_actuals: [], sales_weekly_events: [], ...seed });

test('the file: TOTAL is skipped, a blank cell is no value, weeks come back in order', () => {
  const r = readTargetsCsv(FILE);
  assert.equal(r.error, undefined);
  assert.equal(r.total_skipped, 1);
  assert.deepEqual(r.weeks.map(w => w.label), ['Actual', 'Actual', 'Ramp', 'W1']);
  assert.equal(r.weeks[3].targets.first_meetings, 4);
  assert.equal(r.weeks[0].targets.emails_delivered, null);
  assert.deepEqual(r.weeks[0].actuals, { first_meetings: null, lives_signed: null, emails_delivered: 32, fortune500_reached: null, high_intent_lives: null, replies: 0, linkedin_tasks: 9, accounts_touched: 16 });
});

test('a changed column set is refused, naming the column; a reworded bracket is not a change', () => {
  const rows = [CSV_HEADER, line('W1', '2027-01-04', 'Q1 2027', targets16(1))];
  const drop = CSV_HEADER.indexOf('Registered users');
  const lacks = readTargetsCsv(toCsv(rows.map(r => r.filter((c, i) => i !== drop))));
  assert.equal(lacks.column, 'Registered users');
  assert.match(lacks.error, /lacks the column "Registered users"/);
  const adds = readTargetsCsv(toCsv(rows.map((r, n) => [...r, n ? '5' : 'Deals won'])));
  assert.equal(adds.column, 'Deals won');
  assert.match(adds.error, /adds the column "Deals won"/);
  const reworded = readTargetsCsv(toCsv([CSV_HEADER.map(h => h.replace('(30/day each in warm-up, 60/day from Jan 18)', '(60/day)')), rows[1]]));
  assert.equal(reworded.weeks.length, 1);
  assert.match(readTargetsCsv(toCsv([CSV_HEADER, line('W1', '2027-01-05', 'Q1', targets16(1))])).error, /not a Monday/);
  assert.match(readTargetsCsv(toCsv([CSV_HEADER, line('W1', '2027-01-04', 'Q1', ['lots'])])).error, /Line 2: "Emails delivered.*is not a number/);
  assert.match(readTargetsCsv(toCsv([CSV_HEADER, line('Week 1', '2027-01-04', 'Q1', targets16(1))])).error, /is not Actual, Ramp or W1 to W52/);
});

test('the diff: new, changed, unchanged; "Actual:" cells only for closed weeks with no row', () => {
  const { weeks } = readTargetsCsv(FILE);
  const first = diffTargets(weeks, { today: '2026-12-10' });
  assert.deepEqual(diffCounts(first), { weeks: 4, new: 4, changed: 0, unchanged: 0, actuals_imported: 4, actuals_kept: 0, actuals_open_skipped: 4 });
  assert.ok(first.actuals.imported.every(a => a.week_start === '2026-11-23'));
  const stored = weeks.map(w => ({ week_start: w.week_start, label: w.label, quarter: w.quarter, ...w.targets }));
  stored[3] = { ...stored[3], emails_delivered: 250 };
  const again = diffTargets(weeks, { stored, actuals: [{ week_start: '2026-11-23', measure: 'emails_delivered', source: 'read' }], today: '2026-12-14' });
  assert.deepEqual(diffCounts(again), { weeks: 4, new: 0, changed: 1, unchanged: 3, actuals_imported: 7, actuals_kept: 1, actuals_open_skipped: 0 });
  assert.deepEqual(again.changed, ['2027-01-04']);
});

test('import: the diff first and nothing written; apply writes the weeks, the imported actuals and ONE event; Undo takes it back', async () => {
  const sb = db();
  const dry = await importTargets(sb, { businessId: B, userId: U, body: { csv: FILE, filename: 'f.csv' }, now: NOW });
  assert.equal(dry.status, 200);
  assert.equal(dry.body.applied, false);
  assert.equal(dry.body.line, '4 weeks · 4 new · 0 changed · 0 unchanged');
  assert.equal(dry.body.diff.total_skipped, 1);
  assert.equal(sb.from('sales_weekly_targets').select('*').then ? (await sb.from('sales_weekly_targets').select('*')).data.length : 0, 0);

  const done = await importTargets(sb, { businessId: B, userId: U, body: { csv: FILE, filename: 'f.csv', apply: true }, now: NOW });
  assert.equal(done.body.applied, true);
  const rows = (await sb.from('sales_weekly_targets').select('*')).data;
  assert.equal(rows.length, 4);
  assert.ok(rows.every(r => r.label !== 'TOTAL' && !('phase' in r)));
  const actuals = (await sb.from('sales_weekly_actuals').select('*')).data;
  assert.deepEqual(actuals.map(a => [a.week_start, a.measure, a.value, a.source]), [['2026-11-23', 'emails_delivered', 32, 'imported'], ['2026-11-23', 'replies', 0, 'imported'], ['2026-11-23', 'linkedin_tasks', 9, 'imported'], ['2026-11-23', 'accounts_touched', 16, 'imported']]);
  let events = (await sb.from('sales_weekly_events').select('*')).data;
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'import_targets');
  assert.equal(events[0].detail.new, 4);

  const same = await importTargets(sb, { businessId: B, userId: U, body: { csv: FILE, apply: true }, now: NOW + 1000 });
  assert.equal(same.body.applied, false);
  assert.equal((await sb.from('sales_weekly_events').select('*')).data.length, 1);

  const edited = FILE.replace('W1,2027-01-04,Q1 2027,300,', 'W1,2027-01-04,Q1 2027,360,');
  const second = await importTargets(sb, { businessId: B, userId: U, body: { csv: edited, apply: true }, now: NOW + 2000 });
  assert.equal(second.body.line, '4 weeks · 0 new · 1 changed · 3 unchanged');
  assert.equal(second.body.event.before.targets[0].emails_delivered, 300);
  const w1 = async () => (await sb.from('sales_weekly_targets').select('*').eq('week_start', '2027-01-04')).data[0].emails_delivered;
  assert.equal(await w1(), 360);

  assert.equal((await undoImport(sb, { businessId: B, userId: U, eventId: done.body.event.id, now: NOW + 3000 })).status, 409);
  const undone = await undoImport(sb, { businessId: B, userId: U, eventId: second.body.event.id, now: NOW + 3000 });
  assert.equal(undone.status, 200);
  assert.equal(await w1(), 300);
  assert.equal((await sb.from('sales_weekly_targets').select('*')).data.length, 4);
  assert.equal((await undoImport(sb, { businessId: B, userId: U, eventId: second.body.event.id, now: NOW + 4000 })).status, 409);
  events = (await sb.from('sales_weekly_events').select('*')).data;
  assert.deepEqual(events.map(e => e.kind), ['import_targets', 'import_targets', 'undo']);
});

test('Undo of a first import removes its weeks and its imported actuals, but not a row read since', async () => {
  const sb = db();
  const done = await importTargets(sb, { businessId: B, userId: U, body: { csv: FILE, apply: true }, now: NOW });
  await sb.from('sales_weekly_actuals').update({ source: 'read', value: 31 }).eq('week_start', '2026-11-23').eq('measure', 'emails_delivered');
  const undone = await undoImport(sb, { businessId: B, userId: U, eventId: done.body.event.id, now: NOW + 1000 });
  assert.deepEqual(undone.body.event.detail, { weeks_removed: 4, weeks_restored: 0, actuals_removed: 3, actuals_left: 1 });
  assert.equal((await sb.from('sales_weekly_targets').select('*')).data.length, 0);
  assert.deepEqual((await sb.from('sales_weekly_actuals').select('*')).data.map(a => [a.measure, a.source]), [['emails_delivered', 'read']]);
});

test('the export round-trips the file and computes the TOTAL row (a to-date column = its last week)', async () => {
  const sb = db();
  await importTargets(sb, { businessId: B, userId: U, body: { csv: FILE, apply: true }, now: NOW });
  const out = await exportCsv(sb, B);
  const back = readTargetsCsv(out), src = readTargetsCsv(FILE);
  assert.equal(back.total_skipped, 1);
  assert.deepEqual(back.weeks.map(w => [w.week_start, w.label, w.quarter, w.targets]), src.weeks.map(w => [w.week_start, w.label, w.quarter, w.targets]));
  assert.deepEqual(back.weeks[0].actuals, src.weeks[0].actuals);
  assert.equal(back.weeks[1].actuals.emails_delivered, null);
  const total = out.trim().split('\n').pop().split(',');
  assert.equal(total[0], 'TOTAL');
  assert.equal(total[3], '400');
  assert.equal(total[3 + TARGET_KEYS.indexOf('lives_to_date')], '13731');
  assert.equal(exportTargetsCsv([], []).trim().split('\n').length, 2);
});

const visit = (key, pulled_on, total, extra = {}) => ({ id: `${key}-${pulled_on}`, company_key: key, company_name: key, domain: `${key}.com`, pulled_on, visits_7d: 1, [PAGE_VIEWS_TOTAL_COL]: total, ...extra });
const qual = (key, tier, employees) => ({ key, tier, employees, reason: null, computed_at: '2026-12-10T12:00:00Z' });
const fixture = ({ fortune500 = { employers: new Set(), targets: new Set() } } = {}) => ({
  rows: {
    opportunities: [
      { id: 'o1', organization: 'Acme', apollo_account_id: 'a1', client_status: 'signed', signed_date: '2026-12-01', employees: 1200 },
      { id: 'o5', organization: 'Earlier', client_status: 'launched', signed_date: '2026-11-01', employees: 500 },
      { id: 'o6', organization: 'No size', client_status: 'signed', signed_date: '2026-12-05', employees: null },
      { id: 'o7', organization: 'Verbal', client_status: 'verbal_yes', signed_date: null, employees: 9000 },
    ],
    targets: [], partners: [], prospects: [], sequenced: [], events: [], todos: [], partnerEvents: [], outlook: [], notes: [], mailboxes: [],
    delivered: [
      { apollo_message_id: 'm1', contact_id: 'c1', account_id: 'a1', delivered_day: '2026-11-30', delivered_at: '2026-11-30T17:00:00Z' },
      { apollo_message_id: 'm2', contact_id: 'c2', account_id: 'a1', delivered_day: '2026-12-02', delivered_at: '2026-12-02T17:00:00Z' },
      { apollo_message_id: 'm3', contact_id: 'c3', account_id: 'a2', delivered_day: null, delivered_at: '2026-12-07T07:30:00Z' },
      { apollo_message_id: 'm4', contact_id: 'c4', account_id: null, delivered_day: '2026-12-04', delivered_at: '2026-12-04T17:00:00Z' },
      { apollo_message_id: 'm5', contact_id: 'c5', account_id: 'a3', delivered_day: null, delivered_at: '2026-11-30T07:00:00Z' },
      { apollo_message_id: 'm6', contact_id: 'c6', account_id: 'a4', delivered_day: '2026-12-07', delivered_at: '2026-12-07T17:00:00Z' },
    ],
    messages: [
      { apollo_message_id: 'm1', contact_id: 'c1', replied: true, reply_class: null, replied_at: '2026-12-01T18:00:00Z' },
      { apollo_message_id: 'm2', contact_id: 'c2', replied: true, reply_class: 'follow_up_question', replied_at: '2026-12-03T18:00:00Z' },
      { apollo_message_id: 'm3', contact_id: 'c3', replied: true, reply_class: 'out_of_office', replied_at: '2026-12-03T18:00:00Z' },
      { apollo_message_id: 'm4', contact_id: 'c4', replied: true, reply_class: 'not_interested', replied_at: '2026-12-04T18:00:00Z' },
      { apollo_message_id: 'm6', contact_id: 'c6', replied: true, reply_class: null, replied_at: '2026-12-08T18:00:00Z' },
      { apollo_message_id: 'm7', contact_id: 'c7', replied: false, reply_class: null, replied_at: null },
    ],
    calEvents: [
      { id: 'e1', ical_uid: 'i1', external_domains: ['acme.com'], start_at: '2026-12-02T18:00:00Z', is_cancelled: false },
      { id: 'e1b', ical_uid: 'i1', external_domains: ['acme.com'], start_at: '2026-12-02T18:00:00Z', is_cancelled: false },
      { id: 'e2', ical_uid: 'i2', external_domains: ['nobody.com'], start_at: '2026-12-03T18:00:00Z', is_cancelled: false },
      { id: 'e3', ical_uid: 'i3', external_domains: ['gone.com'], start_at: '2026-12-03T18:00:00Z', is_cancelled: true },
      { id: 'e4', ical_uid: 'i4', external_domains: [], start_at: '2026-12-03T18:00:00Z', is_cancelled: false },
    ],
    visits: [
      visit('k1', '2026-11-29', 5), visit('k1', '2026-12-01', 9),
      visit('k2', '2026-11-28', 2), visit('k2', '2026-12-04', 3),
      visit('k3', '2026-11-29', 1), visit('k3', '2026-12-02', 4),
      visit('k4', '2026-12-03', 7),
      visit('k5', '2026-11-29', 1), visit('k5', '2026-12-02', 2),
      visit('k6', '2026-11-29', 4), visit('k6', '2026-12-02', 4),
    ],
  },
  companies: [
    { key: 'employer:o1', name: 'Acme', meeting: true, aliases: ['employer:o1'], meeting_refs: [{ table: 'microsoft_events', id: 'e1', kind: 'calendar', day: '2026-12-02' }] },
    { key: 'employer:o2', name: 'Met before', meeting: true, aliases: ['employer:o2'], meeting_refs: [{ table: 'sales_partner_events', id: 'x', kind: 'logged', day: '2026-11-20' }, { table: 'sales_partner_events', id: 'y', kind: 'logged', day: '2026-12-03' }] },
    { key: 'employer:o3', name: 'Staged', meeting: true, aliases: ['employer:o3'], meeting_refs: [{ table: 'sales_opportunities', id: 'o3', kind: 'stage', day: null }] },
    { key: 'employer:o4', name: 'Checked out', meeting: false, aliases: ['employer:o4'], meeting_refs: [{ table: 'sales_partner_events', id: 'z', kind: 'logged', day: '2026-12-04' }] },
    { key: 'employer:o8', name: 'Next week', meeting: true, aliases: ['employer:o8'], meeting_refs: [{ table: 'sales_partner_events', id: 'n', kind: 'logged', day: '2026-12-07' }] },
  ],
  stageLog: [{ id: 's1', opportunity_id: 'o3', event_type: 'stage_change', from_stage: 'responded', to_stage: 'meeting', changed_at: '2026-12-04T18:00:00Z' }],
  qualItems: [qual('k1', 'A', 1000), qual('k2', 'B', null), qual('k3', 'C', 300), qual('k4', 'A', 5000), qual('k5', 'NQ', 80), qual('k6', 'A', 700)],
  daily: [{ day: '2026-12-02', hard_bounced: 2, spam_blocked: 1 }, { day: '2026-12-08', hard_bounced: 9, spam_blocked: 9 }],
  visitorSettings: mergeSettings(undefined), settings: scorecardSettings(null), fortune500,
  strategicPartners: [{ id: 'p1', name: 'Big', pipeline_status: 'live', strategic: true, strategic_lives: 150000 }, { id: 'p2', name: 'Soon', pipeline_status: 'proposal_pilot', strategic: true, strategic_lives: 90000 }],
});

test('each of the eight measures on the fixture week of Nov 30', () => {
  const m = weekMeasures(fixture(), WEEK, { now: NOW });
  assert.equal(m.first_meetings.value, 2);
  assert.deepEqual(m.first_meetings.detail, { companies: ['Acme', 'Staged'], taken_out_by_a_check: 1, calendar_held: 2, calendar_unmatched: 1 });
  assert.equal(m.lives_signed.value, 1200);
  assert.deepEqual(m.lives_signed.detail, { clients: 2, headcount_unknown: 1 });
  assert.equal(m.emails_delivered.value, 4);
  assert.deepEqual(m.emails_delivered.detail, { hard_bounced: 2, spam_blocked: 1 });
  assert.equal(m.accounts_touched.value, 2);
  assert.deepEqual(m.accounts_touched.detail, { contacts: 4, emails_with_no_account: 1 });
  assert.equal(m.replies.value, 2);
  assert.equal(m.replies.detail.any_class, 4);
  assert.equal(m.high_intent_lives.value, 6000, 'k4 has one pull in the week: its first, which adds its total');
  assert.deepEqual(m.high_intent_lives.detail, { companies: 3, headcount_unknown: 1, visiting_companies: 5, qualified_lives_visiting: 6300, qualified_companies: 4, qualified_headcount_unknown: 1, tiers_as_of: '2026-12-10' });
  assert.equal('fortune500_reached' in m, false, 'no list imported = no measure, never 0');
  assert.equal('linkedin_tasks' in m, false, 'typed only');
});

test('Fortune 500 reached: flagged companies with a delivered email, call or meeting in the week', () => {
  const m = weekMeasures(fixture({ fortune500: { employers: new Set(['o1', 'o8', 'o5']), targets: new Set() } }), WEEK, { now: NOW });
  assert.equal(m.fortune500_reached.value, 1);
  assert.equal(m.fortune500_reached.detail.on_list, 3);
  const next = weekMeasures(fixture({ fortune500: { employers: new Set(['o1', 'o8']), targets: new Set() } }), '2026-12-07', { now: NOW });
  assert.equal(next.fortune500_reached.value, 1);
  assert.equal(next.fortune500_reached.detail.to_date, 2);
});

test('the gauges: this week against this week\'s target row, the colour rule, the cap, no list, no target', () => {
  const inputs = fixture(), measures = weekMeasures(inputs, WEEK, { now: NOW }), toDate = toDateReads(inputs, WEEK);
  assert.deepEqual(toDate.strategic_partners.value, 1);
  assert.deepEqual(toDate.covered_lives.detail, { direct: 1700, strategic: 150000, clients: 3, headcount_unknown: 1 });
  const target = { first_meetings: 2, high_intent_lives: 12000, emails_delivered: 400, fortune500_reached: 25, fortune500_to_date: 78, strategic_partners_to_date: 0, lives_to_date: 200000 };
  const g = Object.fromEntries(buildGauges({ weekStart: WEEK, target, measures, toDate, settings: inputs.settings }).map(x => [x.key, x]));
  assert.deepEqual([g.G1.actual, g.G1.target, g.G1.pct, g.G1.colour], [2, 2, 100, 'green']);
  // G2 basis state: until the basis row is typed the target is printed and read against nothing.
  assert.deepEqual([g.G2.actual, g.G2.target, g.G2.pct, g.G2.colour, g.G2.basis_unmatched, g.G2.under.value], [6000, 12000, null, 'none', true, 6300]);
  assert.equal(gaugeFigure(g.G2), '6,000 · target 12,000 · basis differs — not read against');
  assert.ok(Object.values(g).every(x => x.key === 'G2' || !x.basis_unmatched));
  for (const basis of ['prospector', 'file']) {
    const read = buildGauges({ weekStart: WEEK, target, measures, toDate, settings: { ...inputs.settings, g2_basis: basis } })[1];
    assert.deepEqual([read.pct, read.colour, read.basis_unmatched], [50, 'amber', undefined], basis);
  }
  assert.equal(buildGauges({ weekStart: WEEK, target: { ...target, high_intent_lives: null }, measures, toDate, settings: inputs.settings })[1].basis_unmatched, undefined, 'no target = nothing to mismatch');
  const ramp = buildGauges({ weekStart: WEEK, target: { ...target, high_intent_lives: 0 }, measures, toDate, settings: inputs.settings })[1];
  assert.deepEqual([ramp.colour, ramp.basis_unmatched], ['grey', undefined], 'a target of 0 stays "not started"');
  assert.deepEqual([g.G3.pct, g.G3.colour, g.G3.cap, g.G3.above_cap], [1, 'red', 300, true]);
  assert.deepEqual([g.G4.actual, g.G4.text, g.G4.colour], [null, 'No list yet', 'none']);
  assert.equal(g.G5.colour, 'grey');
  assert.deepEqual([g.G6.actual, g.G6.pct, g.G6.colour], [151700, 76, 'amber']);
  assert.equal(g.G1.detail.apollo_deals, 'Apollo deals not read');
  const typed = buildGauges({ weekStart: WEEK, target, measures, toDate, stored: [{ measure: 'first_meetings', value: 1, source: 'typed' }, { measure: 'emails_delivered', value: 400, source: 'read' }], settings: inputs.settings });
  assert.deepEqual([typed[0].actual, typed[0].colour, typed[2].actual], [1, 'amber', 4]);
  const none = buildGauges({ weekStart: WEEK, target: null, measures, toDate, settings: inputs.settings });
  assert.ok(none.every(x => x.colour === 'none' && x.target === null));
  assert.equal(none[0].text, 'no target set');
});

test('the colour rule reads the settings rows, code defaults when a row is empty', () => {
  assert.deepEqual(scorecardSettings(null), SCORECARD_DEFAULTS);
  const s = scorecardSettings({ scorecard_green_pct: '80', scorecard_amber_pct: 40, scorecard_email_cap_after_date: '2027-01-18T00:00:00' });
  assert.deepEqual([s.green_pct, s.amber_pct, s.red_weeks, s.email_cap_after_date], [80, 40, 2, '2027-01-18']);
  assert.deepEqual([90, 89.9, 50, 49.9].map(a => gaugeColour(a, 100)), ['green', 'amber', 'amber', 'red']);
  assert.deepEqual([85, 45, 39].map(a => gaugeColour(a, 100, s)), ['green', 'amber', 'red']);
  assert.equal(gaugeColour(5, 0), 'grey');
  assert.equal(gaugeColour(5, null), 'none');
  assert.equal(gaugeColour(0, 10), 'red');
  assert.deepEqual([emailCapacity('2027-01-11', s), emailCapacity('2027-01-18', s)], [300, 600]);
});

test('the closed-week boundary: a week closes when its Sunday has passed in LA', () => {
  assert.equal(mondayOf('2026-12-06'), '2026-11-30');
  assert.equal(closedWeekStart('2026-12-07'), '2026-11-30');
  assert.equal(closedWeekStart('2026-12-06'), '2026-11-23');
  assert.equal(closedWeekStart('2026-12-13'), '2026-11-30');
  assert.equal(isClosedWeek('2026-11-30', '2026-12-06'), false);
  assert.equal(isClosedWeek('2026-11-30', '2026-12-07'), true);
});

test('the writer: a closed week only, asks before replacing by hand, never over a typed row, no LinkedIn or Fortune 500 row, one event a run', async () => {
  const was = weeklyReads.inputs;
  weeklyReads.inputs = async () => fixture();
  try {
    const sb = db({ sales_weekly_actuals: [
      { business_id: B, week_start: WEEK, measure: 'emails_delivered', value: 999, source: 'typed', typed_by: U },
      { business_id: B, week_start: WEEK, measure: 'replies', value: 1, source: 'imported' },
      { business_id: B, week_start: WEEK, measure: 'linkedin_tasks', value: 150, source: 'imported' },
    ] });
    const open = await writeWeekActuals(sb, { businessId: B, weekStart: '2026-12-07', origin: 'manual', confirm: true, now: NOW });
    assert.equal(open.status, 400);
    assert.match(open.body.error, /still open/);
    // Sunday 23:59 LA: the week of Nov 30 has not closed; Monday 00:01 LA: it has.
    assert.equal((await writeWeekActuals(sb, { businessId: B, weekStart: WEEK, origin: 'system', now: Date.parse('2026-12-07T07:59:00Z') })).status, 400);
    const ask = await writeWeekActuals(sb, { businessId: B, weekStart: WEEK, userId: U, origin: 'manual', now: NOW });
    assert.equal(ask.status, 409);
    assert.deepEqual([ask.body.code, ask.body.error, ask.body.rows, ask.body.typed], ['confirm', 'Replace the week of 2026-11-30? Typed values are kept.', 3, 1]);
    assert.equal((await sb.from('sales_weekly_events').select('*')).data.length, 0);

    const done = await writeWeekActuals(sb, { businessId: B, weekStart: WEEK, userId: U, origin: 'manual', confirm: true, now: NOW });
    assert.equal(done.status, 200);
    assert.deepEqual(done.body.written.map(r => [r.measure, r.value]), [['first_meetings', 2], ['lives_signed', 1200], ['high_intent_lives', 6000], ['replies', 2], ['accounts_touched', 2], ['new_employers_reached', 0], ['signed_employers', 2]]);
    assert.deepEqual(done.body.kept_typed, ['emails_delivered']);
    assert.deepEqual(done.body.not_written, { linkedin_tasks: 'typed only', fortune500_reached: 'no Fortune 500 list imported', qualified_employers: 'the tier history does not reach the week' });
    const rows = async () => Object.fromEntries((await sb.from('sales_weekly_actuals').select('*')).data.map(r => [r.measure, [Number(r.value), r.source]]));
    assert.deepEqual(await rows(), { emails_delivered: [999, 'typed'], replies: [2, 'read'], linkedin_tasks: [150, 'imported'], first_meetings: [2, 'read'], lives_signed: [1200, 'read'], high_intent_lives: [6000, 'read'], accounts_touched: [2, 'read'], new_employers_reached: [0, 'read'], signed_employers: [2, 'read'] });

    const again = await writeWeekActuals(sb, { businessId: B, origin: 'system', now: Date.parse('2026-12-07T14:30:00Z') });
    assert.equal(again.status, 200, 'the scheduled run never asks');
    assert.equal(again.body.week_start, WEEK);
    assert.equal(Object.keys(await rows()).length, 9);
    const events = (await sb.from('sales_weekly_events').select('*')).data;
    assert.deepEqual(events.map(e => [e.kind, e.week_start, e.origin]), [['write_actuals', WEEK, 'manual'], ['write_actuals', WEEK, 'system']]);
    assert.deepEqual(events[0].before.rows.find(r => r.measure === 'replies'), { measure: 'replies', value: 1, source: 'imported' });
  } finally { weeklyReads.inputs = was; }
});

test('the Monday job: 06:30 on Mondays, after the 06:00 sync, and it writes the week that closed', async () => {
  const calls = [];
  const READ = { rows: {} };
  const jobs = hlJobs({ weekInputs: async () => READ, writeActuals: async (sb, o) => { calls.push(o); return { status: 200, body: { week_start: WEEK, written: [1, 2], kept_typed: [] } }; }, writeCategoryActuals: async (sb, o) => { calls.push(o); return { status: 200, body: { written: 102 } }; }, regenerate: async (sb, o) => { hooked.push(o); return { regenerate: 'settings unchanged' }; } });
  const hooked = [];
  const job = jobs.find(j => j.name === WEEKLY_ACTUALS_JOB);
  assert.deepEqual([job.at, job.days, job.scope], ['06:30', [1], 'team']);
  assert.ok(jobs.findIndex(j => j.name === 'apollo-sync') < jobs.indexOf(job));
  const { memory, ...detail } = await job.run({ supabase: null, scope: B, now: NOW });
  assert.deepEqual(detail, { week_start: WEEK, written: 2, kept_typed: 0, category_rows: 102, regenerate: 'settings unchanged' });
  // sync-memory-v1 D1: the slot's detail keeps the process memory at each step of the writer.
  assert.deepEqual(memory.steps.map(m => m.step), ['start', 'inputs', 'actuals', 'category', 'regenerate', 'end']);
  assert.ok(memory.steps.every(m => m.rss > 0 && m.heapUsed > 0 && m.heapTotal > 0) && memory.peak_rss >= memory.steps[0].rss);
  // goals-loop-v1 D8: the targets' hook runs after both passes.
  assert.deepEqual(hooked, [{ businessId: B, now: NOW }]);
  // category-scorecard-v1 D9: the second pass runs after the first, off the one read set the job loaded.
  assert.deepEqual(calls, Array(2).fill({ businessId: B, origin: 'system', inputs: READ, now: NOW }));
  const failing = hlJobs({ weekInputs: async () => READ, writeActuals: async () => ({ status: 200, body: { week_start: WEEK, written: [1], kept_typed: [] } }), writeCategoryActuals: async () => { throw new Error('boom'); }, regenerate: async () => { throw new Error('bang'); } }).find(j => j.name === WEEKLY_ACTUALS_JOB);
  const { memory: _failed, ...failedDetail } = await failing.run({ supabase: null, scope: B, now: NOW });
  assert.deepEqual(failedDetail, { week_start: WEEK, written: 1, kept_typed: 0, category_error: 'boom', regenerate_error: 'bang' });
  assert.match(schedulerLine(jobs), /weekly-actuals 06:30 Mon/);
});
