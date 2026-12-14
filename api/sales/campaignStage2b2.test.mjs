// node --test api/sales/campaignStage2b2.test.mjs
// campaign-tracking-v1 Stage 2b.2: the record's engine is stored by the sync and a typed one is never touched; the typed
// engine goes plan -> act -> undo with one flow event; a meeting / opportunity / signing is credited to ONE place (the
// last campaign email inside the window, else Outlook mail, else the engine); a partial campaign takes its verdict on
// held rows; R6 names its parent; the fills are a dry run until told, write DERIVED + one event each and never over a
// typed value; delivery counts stand on their base; the two Needs-attention rows and the 48-hour count; engine= on the
// funnel. No address in any output.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { accountFunnel } from './accountFunnel.js';
import { loadAccountFunnel, forgetFunnel } from './accountFunnelRoutes.js';
import { recordEngines, syncEngines, planEngine, actEngine, engineReads } from './engineWrite.js';
import { undoFlow } from './flowEvents.js';
import { creditOf, creditFor, DEFAULT_ATTRIBUTION_DAYS, OPPORTUNITY_STAGES } from './campaignMetrics.js';
import { verdictOf, verdictLine, bucketScores, deliveryOf, deliveryWords, DEFAULT_THRESHOLDS, HELD_WORD } from './campaignMath.js';
import { planFills, runFills, fillReads, fillText } from './verticalFill.js';
import { visitorAttention } from './visitorAttention.js';
import { buildFixes, COMPANIES_ATTENTION_URL } from './todayRoutes.js';
import { classifyRecords } from './planMath.js';
import { verticalOf, cohortVertical, storedVertical } from '../../src/constants/verticals.js';
import { salesReads, salesTools } from './scoutTools.js';

const B = '00000000-0000-4000-8000-0000000000b1';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const JACK = id(901), CY = id(902);
const NOV20 = Date.parse('2026-11-20T20:00:00Z');
const box = n => [n, 'hl.test'].join('@');
const O1 = id(1), O2 = id(2), O3 = id(3), O4 = id(4), O5 = id(5), T1 = id(11), G1 = id(21);
const d = (m, c, a, day, seq, step = 1, mailbox = box('jack')) => ({ apollo_message_id: m, contact_id: c, account_id: a, mailbox, delivered_at: `${day}T17:00:00Z`, delivered_day: day, sequence_id: seq, step });
const opp = (oid, organization, a, over = {}) => ({ id: oid, business_id: B, organization, apollo_account_id: a, domain: `${a}.test`, stage: 'contacted', client_status: null, signed_date: null, employees: null, employees_source: null, apollo_firmographics: null, cohort: null, vertical: null, vertical_via: null, source_kind: null, engine: null, engine_typed: false, archived_at: null, ...over });
const rows = () => ({
  opportunities: [
    opp(O1, 'Hotel A', 'a1', { employees: 1000, apollo_firmographics: { industry: 'hospitality' }, stage: 'meeting' }),
    opp(O2, 'Bank B', 'a2', { source_kind: 'partner_referral', stage: 'proposal_pilot' }),
    opp(O3, 'Plain C', 'a3', { cohort: 'Healthcare & Life Sciences' }),
    opp(O4, 'Visitor D', 'a4', { client_status: 'signed', signed_date: '2026-11-18', stage: 'launched' }),
    opp(O5, 'Outlook E', 'a5', { stage: 'meeting' }),
  ],
  targets: [{ id: T1, business_id: B, name: 'Gym F', apollo_account_id: 'a6', employer_id: null, domain: 'gymf.test', source_note_id: null, employees: null, employees_source: null, status: 'new', suggested_category: null, kind: 'employer', vertical: null, vertical_via: null, apollo_firmographics: null, source_kind: null, engine: null, engine_typed: false }],
  partners: [{ id: G1, business_id: B, name: 'Broker Co', category: 'Benefits Brokers', employees: 40, reach_employees: 9000, engine: null, engine_typed: false, vertical: null, vertical_via: null }],
  prospects: [], partnerContacts: [], sequenced: [],
  mailboxes: [{ mailbox_email: box('jack'), user_id: JACK }, { mailbox_email: box('cy'), user_id: CY }],
  delivered: [d('m1', 'c1', 'a1', '2026-10-28', 'S1'), d('m2', 'c1', 'a1', '2026-11-09', 'S2'), d('m3', 'c2', 'a2', '2026-11-03', 'S1'), d('m4', 'c3', 'a3', '2026-11-04', 'S1'), d('m6', 'c6', 'a6', '2026-11-05', 'S3'), d('m7', 'c4', 'a4', '2026-11-06', null)],
  messages: [], replies: [], events: [],
  visits: [['Visitor D', O4, '2026-11-01'], ['Plain C', O3, '2026-11-18'], ['Hotel A', O1, '2026-11-19']].map(([name, rid, day], i) => ({ id: id(100 + i), company_key: name.toLowerCase(), company_name: name, pulled_on: day, seen_from: day, seen_to: day, matched_type: 'employer', matched_id: rid, last_visit: day, visits_7d: 2, unique_visitors_7d: 1 })),
  runs: [], people: [], checks: [], todos: [], notes: [],
  calEvents: [{ id: 'e1', graph_id: 'g1', ical_uid: 'u1', external_domains: ['a1.test'], start_at: '2026-11-12T18:00:00Z', is_cancelled: false }, { id: 'e2', graph_id: 'g2', ical_uid: 'u2', external_domains: ['a5.test'], start_at: '2026-11-15T18:00:00Z', is_cancelled: false }],
  oppEvents: [{ id: id(400), opportunity_id: O2, changed_at: '2026-11-10T18:00:00Z' }],
  partnerEvents: [],
  outlook: [{ graph_id: 'x1', internet_message_id: 'x1', user_id: CY, occurred_at: '2026-11-10T18:00:00Z', external_domains: ['a5.test'] }],
});
const noAddress = (value, what) => assert.ok(!/@/.test(JSON.stringify(value)), `${what} holds an address`);

test('A-1 the sync stores each record’s derived engine; a typed one is never touched; a record no approached company answers to is left alone', async () => {
  const r = rows();
  assert.deepEqual([...recordEngines(r)].sort(), [[`employer:${O1}`, 'outbound'], [`employer:${O2}`, 'partner'], [`employer:${O3}`, 'outbound'], [`employer:${O4}`, 'visitor'], [`employer:${O5}`, 'outbound'], [`target:${T1}`, 'outbound']], 'a non-sequence email (Outlook E) is outbound - the K3a pick; the partner was never approached');
  r.opportunities[0].engine = 'referral'; r.opportunities[0].engine_typed = true;
  const sb = fakeSupabase({ sales_opportunities: r.opportunities, sales_targets: r.targets, sales_goals: r.partners });
  const first = await syncEngines(sb, { businessId: B, rows: r });
  assert.deepEqual([first.records, first.set, first.typed_kept, first.by_engine], [6, 5, 1, { partner: 1, outbound: 3, visitor: 1 }]);
  assert.deepEqual(sb.db.sales_opportunities.map(o => [o.organization, o.engine, o.engine_typed]), [['Hotel A', 'referral', true], ['Bank B', 'partner', false], ['Plain C', 'outbound', false], ['Visitor D', 'visitor', false], ['Outlook E', 'outbound', false]]);
  assert.equal(sb.db.sales_goals[0].engine, null);
  assert.equal(accountFunnel(r).find(c => c.name === 'Hotel A').engine_derived, 'outbound', 'the derivation stands beside the typed value');
  const again = await syncEngines(sb, { businessId: B, rows: { ...r, opportunities: sb.db.sales_opportunities, targets: sb.db.sales_targets } });
  assert.equal(again.set, 0, 'a second sync writes nothing');
});

test('A-1 the typed engine: plan writes nothing, act writes one row and one event, a stale stamp is refused, empty gives it back to the derivation, undo restores', async () => {
  const r = rows();
  const sb = fakeSupabase({ sales_opportunities: r.opportunities, sales_targets: r.targets, sales_goals: r.partners, sales_flow_events: [] });
  engineReads.rows = async () => ({ ...r, opportunities: sb.db.sales_opportunities });
  const who = { businessId: B, userId: CY, now: NOV20 };
  assert.deepEqual([(await planEngine(sb, { ...who, body: { type: 'employer', id: O3, engine: 'telepathy' } })).status, (await planEngine(sb, { ...who, body: { type: 'nope', id: O3 } })).status, (await planEngine(sb, { ...who, body: { type: 'employer', id: id(999), engine: 'network' } })).status], [400, 400, 404]);
  const plan = await planEngine(sb, { ...who, body: { type: 'employer', id: O3, engine: 'network' } });
  assert.deepEqual([plan.status, plan.body.record.name, plan.body.from.says, plan.body.to.says, plan.body.expect, plan.body.unchanged, sb.db.sales_flow_events.length], [200, 'Plain C', 'derived: none', 'typed: network', 'derived:none', false, 0]);
  assert.equal((await actEngine(sb, { ...who, body: { type: 'employer', id: O3, engine: 'network' } })).status, 400, 'act needs the stamp');
  assert.equal((await actEngine(sb, { ...who, body: { type: 'employer', id: O3, engine: 'network', expect: 'typed:referral' } })).status, 409);
  const act = await actEngine(sb, { ...who, body: plan.body.confirm });
  const rec = () => sb.db.sales_opportunities.find(o => o.id === O3);
  assert.deepEqual([act.status, act.body.says, rec().engine, rec().engine_typed, sb.db.sales_flow_events.map(e => [e.kind, e.text, e.prev, e.meta.set, e.by_user])], [200, 'typed: network', 'network', true, [['engine_set', 'Engine: derived: none → typed: network', { engine: null, engine_typed: false }, { engine: 'network', engine_typed: true }, CY]]]);
  assert.equal(accountFunnel({ ...r, opportunities: sb.db.sales_opportunities }).find(c => c.name === 'Plain C').engine, 'network', 'the funnel reads the typed engine');
  assert.equal((await syncEngines(sb, { businessId: B, rows: { ...r, opportunities: sb.db.sales_opportunities } })).typed_kept, 1);
  assert.equal(rec().engine, 'network', 'a sync never overwrites it');
  const back = await planEngine(sb, { ...who, body: { type: 'employer', id: O3, engine: null } });
  assert.deepEqual([back.body.to.says, back.body.expect], ['derived: outbound', 'typed:network'], 'empty = back to what the data says now');
  const undone = await undoFlow(sb, { businessId: B, eventId: act.body.event.id, byUser: CY, now: new Date(NOV20 + 30e3) });
  assert.deepEqual([undone.status, rec().engine, rec().engine_typed, sb.db.sales_flow_events.map(e => e.kind)], [200, null, false, ['engine_set', 'undo']]);
  noAddress([plan.body, act.body], 'the engine replies');
});

test('A-2 credit: one place per meeting, opportunity and signing - the last campaign email inside the window, else Outlook mail, else the engine; an undated outcome goes to the engine', () => {
  const c = creditOf(rows());
  const where = Object.fromEntries(c.list.map(x => [`${x.company.name}|${x.outcome}`, x.to === 'campaign' ? `${x.sequence} ${x.touch_day}` : x.to === 'outlook' ? `outlook ${x.touch_day}` : `engine ${x.engine}${x.undated ? ' undated' : ''}`]));
  assert.deepEqual(where, {
    'Hotel A|meetings': 'S2 2026-11-09', // S1 touched it too, 15 days before: only the last touch is credited
    'Bank B|opportunities': 'S1 2026-11-03',
    'Bank B|meetings': 'engine partner undated', // a stage with no dated meeting cannot be placed in a window
    'Visitor D|meetings': 'engine visitor undated',
    'Visitor D|signed': 'engine visitor', // its only email of ours is an Apollo one-off that carries no sequence
    'Outlook E|meetings': 'outlook 2026-11-10',
  });
  assert.deepEqual([creditFor(c, 'S1'), creditFor(c, 'S2'), creditFor(c, 'S3'), c.totals, c.window_days, c.undated], [{ meetings: 0, opportunities: 1, signed: 0 }, { meetings: 1, opportunities: 0, signed: 0 }, { meetings: 0, opportunities: 0, signed: 0 }, { meetings: 4, opportunities: 1, signed: 1 }, DEFAULT_ATTRIBUTION_DAYS, 2]);
  assert.deepEqual(c.outlook, [{ owner_user_id: CY, companies: 1, meetings: 1, opportunities: 0, signed: 0 }], 'the Outlook row is computed: one company only Outlook reached, its meeting credited to its sender');
  assert.deepEqual(c.by_engine, { partner: { meetings: 1, opportunities: 0, signed: 0 }, visitor: { meetings: 1, opportunities: 0, signed: 1 } });
  // the window is the setting
  const tight = creditOf(rows(), { windowDays: 2 });
  assert.deepEqual([...new Set(tight.list.map(x => x.to))], ['engine'], 'a 2-day window reaches no email');
  assert.equal(creditOf(rows(), { windowDays: 3 }).list.find(x => x.company.name === 'Hotel A').sequence, 'S2', 'a 3-day window reaches the Nov 9 email');
  // no date, no window
  const r = rows(); r.opportunities[3].signed_date = null;
  assert.deepEqual([creditOf(r).list.find(x => x.outcome === 'signed').undated, creditOf(r).undated], [true, 3]);
  assert.deepEqual(OPPORTUNITY_STAGES, ['proposal_pilot', 'verbal', 'contract']);
  noAddress(c, 'the credit');
});

test('A-3 a partial campaign takes its verdict on the rows held and says so; A-4 R6 names the line it scores under', () => {
  assert.deepEqual([verdictOf({ people: 107, replies: 4 }, DEFAULT_THRESHOLDS), verdictLine('scale', { people: 107, replies: 4, partial: true }), verdictLine('keep_testing', { people: 234, replies: 1, partial: true }), HELD_WORD], ['scale', 'Scale · 4 of 107 held', 'Keep testing · 1 of 234 held', 'on held rows']);
  const lines = [{ id: 'P', name: 'Meetings with target accounts', target: 31, vertical: null, parent_id: null }, { id: 'H', name: 'Hospitality', target: 10, vertical: 'hospitality', parent_id: 'P' }];
  const r6 = bucketScores({ lines, campaigns: [], drafts: [], bonuses: { proven: 25, untested: 15, too_little: 10, keep_testing: 5, not_working: -10 } });
  assert.deepEqual(r6.rows.map(r => [r.vertical, r.share_of, r.parent.name, r.why]), [['hospitality', 'share of: Meetings with target accounts', 'Meetings with target accounts', '32 share + 15 untested = 47']]);
});

test('K7 fills: a dry run writes nothing; the writes are DERIVED with their source and one event each; a typed vertical is never filled and wins on every read', async () => {
  const r = rows();
  const visits = [{ id: 'v1', matched_type: 'employer', matched_id: O5, domain: null, company_name: 'Outlook E', naics_codes: ['621111'] }, { id: 'v2', matched_type: null, matched_id: null, domain: 'a2.test', company_name: 'Bank B', naics_codes: ['111110'] }];
  const sequenced = [{ account_id: 'a3', name: 'Plain C', employees: 420 }, { account_id: 'zz', name: 'Gym F', employees: 65 }, { account_id: 'a5', name: 'Outlook E', employees: 10 }, { account_id: 'y5', name: 'Outlook E', employees: 99 }];
  const campaigns = [{ id: 'k1', sequence_id: 'S3', name: 'Fitness Employers / Gyms' }, { id: 'k2', sequence_id: 'S1', name: 'HomeLover 5-Step' }];
  const plan = planFills({ rows: r, visits, sequenced, campaigns });
  assert.deepEqual(plan.vertical.fills.map(f => [f.name, f.vertical, f.via, f.why]), [['Plain C', 'healthcare', 'cohort', 'Healthcare & Life Sciences'], ['Outlook E', 'healthcare', 'naics', '621111'], ['Gym F', 'fitness', 'campaign', 'Fitness Employers / Gyms']]);
  assert.deepEqual([plan.vertical.employers, plan.vertical.unclassified, plan.vertical.by_via, plan.vertical.still, plan.vertical.unmapped], [6, 5, { campaign: 1, cohort: 1, naics: 1 }, 2, { naics: 1, cohort: 0, campaign: 0 }], 'Bank B’s NAICS 11 names no vertical; Visitor D has no source at all');
  assert.equal(fillText(plan.vertical.fills[1]), 'Vertical derived from NAICS 621111: Healthcare');
  assert.deepEqual([plan.headcount.unknown, plan.headcount.fills.map(f => [f.name, f.employees, f.by]), plan.headcount.conflicts], [5, [['Gym F', 65, 'name'], ['Plain C', 420, 'account id']], 1], 'two different numbers for Outlook E = no fill');
  assert.deepEqual(['Restaurant / QSR', 'Finance & Insurance', 'Education & Nonprofit', 'Software & Technology', 'Biotechnology', 'Cruise', 'Personal email', ''].map(cohortVertical), ['hospitality', 'financial_services', 'general', 'tech', 'healthcare', 'hospitality', null, null], 'the spec’s table and the three rows of rulings 1440');
  assert.deepEqual(['Airline', 'Travel / tech', 'Business & Consumer Services'].map(cohortVertical), ['hospitality', 'hospitality', 'general']);
  // a company with no record takes the sequenced account's size at read time; two different sizes under one name say nothing
  const loose = { ...r, delivered: [...r.delivered, d('m8', 'c8', 'zz8', '2026-11-07', 'S1'), d('m9', 'c9', 'zz9', '2026-11-07', 'S1')], sequenced: [{ account_id: 'zz8', name: 'No Record Inc', employees: 310 }, { account_id: 'zz9', name: 'Two Sizes', employees: 5 }, { account_id: 'zz7', name: 'Two Sizes', employees: 9 }] };
  assert.deepEqual(accountFunnel(loose).filter(c => c.type === 'name').map(c => [c.name, c.employees, c.employees_source]), [['No Record Inc', 310, 'apollo'], ['Two Sizes', null, null]]);

  const sb = fakeSupabase({ sales_opportunities: r.opportunities, sales_targets: r.targets, sales_goals: r.partners, sales_flow_events: [] });
  Object.assign(fillReads, { rows: async () => ({ ...r, opportunities: sb.db.sales_opportunities.map(o => ({ ...o })), targets: sb.db.sales_targets.map(t => ({ ...t })) }), visits: async () => visits, sequenced: async () => sequenced, campaigns: async () => campaigns });
  const dry = await runFills(sb, { businessId: B, now: NOV20 });
  assert.deepEqual([dry.applied, sb.db.sales_flow_events.length, sb.db.sales_opportunities.filter(o => o.vertical).length], [false, 0, 0]);
  // a member types a vertical between the plan and the write: the fill leaves it alone
  sb.db.sales_opportunities.find(o => o.id === O5).vertical = 'tech';
  const done = await runFills(sb, { businessId: B, apply: true, now: NOV20 });
  assert.deepEqual([done.wrote, sb.db.sales_opportunities.map(o => [o.organization, o.vertical, o.vertical_via, o.employees, o.employees_source]), sb.db.sales_targets.map(t => [t.name, t.vertical, t.vertical_via, t.employees, t.employees_source])], [{ vertical: 2, events: 2, headcount: 2, refilled: 0 },
    [['Hotel A', null, null, 1000, null], ['Bank B', null, null, null, null], ['Plain C', 'healthcare', 'cohort', 420, 'apollo'], ['Visitor D', null, null, null, null], ['Outlook E', 'tech', null, null, null]], [['Gym F', 'fitness', 'campaign', 65, 'apollo']]]);
  assert.deepEqual(sb.db.sales_flow_events.map(e => [e.kind, e.record_type, e.text, e.prev, e.meta.set, e.by_user]).sort((a, b) => a[2].localeCompare(b[2])), [
    ['vertical_fill', 'employer', 'Vertical derived from cohort text “Healthcare & Life Sciences”: Healthcare', { vertical: null, vertical_via: null }, { vertical: 'healthcare', vertical_via: 'cohort' }, null],
    ['vertical_fill', 'target', 'Vertical derived from the campaign “Fitness Employers / Gyms”: Fitness', { vertical: null, vertical_via: null }, { vertical: 'fitness', vertical_via: 'campaign' }, null]]);
  // the reads: a fill is derived (its via), a typed value is typed, an industry rule still comes before a fill
  const after = classifyRecords({ opportunities: sb.db.sales_opportunities, targets: sb.db.sales_targets, partners: [] });
  assert.deepEqual([after.get(`employer:${O3}`), after.get(`employer:${O5}`), after.get(`target:${T1}`)].map(x => [x.vertical, x.via]), [['healthcare', 'cohort'], ['tech', 'typed'], ['fitness', 'campaign']]);
  assert.deepEqual([verticalOf({ kind: 'employer', industry: 'Retail', ...storedVertical({ vertical: 'healthcare', vertical_via: 'naics' }) }), verticalOf({ kind: 'employer', ...storedVertical({ vertical: 'healthcare', vertical_via: 'naics' }) }), verticalOf({ kind: 'employer', ...storedVertical({ vertical: 'tech', vertical_via: null }) })], [{ vertical: 'retail', via: 'industry' }, { vertical: 'healthcare', via: 'naics' }, { vertical: 'tech', via: 'typed' }]);
  assert.equal((await runFills(sb, { businessId: B, apply: true, now: NOV20 })).wrote.vertical, 0, 'a second run fills nothing new');
  // rulings 1440 #1: a record filed from a campaign's name is filed again when a stronger source appears - one new event
  const gym = sb.db.sales_targets[0];
  assert.deepEqual((await runFills(sb, { businessId: B, apply: true, refillOnly: true, now: NOV20 })).wrote.refilled, 0, 'nothing stronger yet');
  visits.push({ id: 'v3', matched_type: 'target', matched_id: T1, domain: null, company_name: 'Gym F', naics_codes: ['713940', '561110'] });
  const re = await runFills(sb, { businessId: B, apply: true, refillOnly: true, now: NOV20 + 1000 });
  const last = sb.db.sales_flow_events[sb.db.sales_flow_events.length - 1];
  assert.deepEqual([re.wrote.refilled, re.wrote.vertical, gym.vertical, gym.vertical_via, last.text, last.prev, last.meta.set, last.meta.refill], [1, 0, 'general', 'naics', 'Vertical derived from NAICS 713940: General (was Fitness, derived from a campaign name)', { vertical: 'fitness', vertical_via: 'campaign' }, { vertical: 'general', vertical_via: 'naics' }, true]);
  assert.equal((await runFills(sb, { businessId: B, apply: true, refillOnly: true, now: NOV20 + 2000 })).wrote.refilled, 0, 'a NAICS-filed record is not filed again');
  // a fill is undone through its event
  const undone = await undoFlow(sb, { businessId: B, eventId: last.id, byUser: JACK, now: new Date(NOV20 + 864e5) });
  assert.deepEqual([undone.status, gym.vertical, gym.vertical_via], [200, 'fitness', 'campaign'], 'the undo puts the name-derived value back');
});

test('K8 delivery: counts with the base they stand on, never a percentage', () => {
  const dly = deliveryOf([{ delivered: 4000, hard_bounced: 70, spam_blocked: 100 }, { delivered: 554, hard_bounced: 7, spam_blocked: 78 }]);
  assert.deepEqual([dly, deliveryWords(dly), deliveryWords(deliveryOf([{ delivered: 3, hard_bounced: 1 }])), deliveryWords(deliveryOf([]))], [{ delivered: 4554, hard_bounced: 77, spam_blocked: 178 }, '77 hard bounces · 178 spam-blocked of 4,554 delivered', '1 hard bounce · 0 spam-blocked of 3 delivered', '0 hard bounces · 0 spam-blocked of 0 delivered']);
  assert.ok(!/%/.test(deliveryWords(dly)));
});

test('K9 the two Needs-attention rows read the funnel’s own lists with the settings’ numbers; each opens Companies on its records; the 48-hour count', () => {
  const companies = [
    { id: 'c1', type: 'employer', name: 'Came back', last_visit: '2026-11-18', last_touch: '2026-11-10' },
    { id: 'c2', type: 'employer', name: 'Answered', last_visit: '2026-11-17', last_touch: '2026-11-18' },
    { id: 'c3', type: 'target', name: 'Fresh touch', last_visit: '2026-11-20', last_touch: '2026-11-19' },
    { id: null, type: 'name', name: 'No record', last_visit: '2026-11-19', last_touch: '2026-10-01' },
  ];
  const untouched = [{ type: 'target', id: 't1', name: 'New visitor', last_visit: '2026-11-19', noise: false }, { type: 'target', id: 't2', name: 'Old visitor', last_visit: '2026-11-01', noise: false }, { type: 'target', id: 't3', name: 'Bot', last_visit: '2026-11-19', noise: true }, { type: null, id: null, name: 'Unmatched', last_visit: '2026-11-19', noise: false }];
  const a = visitorAttention({ companies, untouched, today: '2026-11-20', windowDays: 7, untouchedDays: 2 });
  assert.deepEqual([a.visited_never.title, a.visited_never.rows.map(r => r.key), a.visited_since.title, a.visited_since.rows.map(r => r.name)], ['Visited, never approached · 1 in 7 days', ['target:t1'], 'Visited since our last touch, untouched ≥ 2 days · 1', ['Came back']]);
  assert.deepEqual(a.within, { n: 1, of: 4, hours: 48, week_start: '2026-11-16', words: 'contacted within 48 h · 1 of 4 this week' });
  const wide = visitorAttention({ companies, untouched, today: '2026-11-20', windowDays: 30, untouchedDays: 1 });
  assert.deepEqual([wide.visited_never.n, wide.visited_since.rows.map(r => r.name), wide.visited_since.title], [2, ['Came back', 'Fresh touch'], 'Visited since our last touch, untouched ≥ 1 day · 2']);
  const view = { groups: [{ rows: [] }] };
  const fx = buildFixes({ team: view, mine: view, todos: [], records: [], visitors: a });
  assert.deepEqual(fx.items.map(i => [i.id, i.n, i.title, i.action]), [['visited_never', 1, 'Visited, never approached · 1 in 7 days', { label: 'Open list ▸', href: COMPANIES_ATTENTION_URL('visited_never'), open: { tab: 'pipeline', view: 'companies', attention: 'visited_never' } }], ['visited_since', 1, 'Visited since our last touch, untouched ≥ 2 days · 1', { label: 'Open list ▸', href: '/?tab=pipeline&view=companies&attention=visited_since', open: { tab: 'pipeline', view: 'companies', attention: 'visited_since' } }]]);
  assert.deepEqual(buildFixes({ team: view, mine: view, todos: [], records: [], visitors: visitorAttention({ companies: [], untouched: [], today: '2026-11-20', windowDays: 7, untouchedDays: 2 }) }).items, [], 'nothing to say = no row');
  assert.deepEqual(buildFixes({ team: view, mine: view, todos: [], records: [] }).items, []);
});

test('engine= narrows the funnel the way vertical= does, with the chips’ counts; Scout reads an engine from the ask', async () => {
  const r = rows();
  const sb = fakeSupabase({ sales_funnel_tiers: [], sales_settings: [], sales_funnel_snapshots: [], business_members: [], profiles: [], sales_opportunities: r.opportunities, sales_targets: r.targets, sales_goals: r.partners.map(p => ({ ...p, goal_type: 'partnership' })),
    sales_email_delivered: r.delivered.map(x => ({ ...x, business_id: B })), sales_email_messages: [], sales_email_activity: [], sales_week_goals: [], sales_opportunity_events: [], sales_partner_events: [], microsoft_messages: [], web_visits: r.visits.map(v => ({ ...v, business_id: B })), visit_pull_runs: [], sales_people: [], microsoft_events: [], sales_flow_events: [], sales_prospect_state: [], partner_contacts: [], sales_sequenced_accounts: [], sales_mailbox_owners: [], sales_call_notes: [] });
  forgetFunnel();
  const all = await loadAccountFunnel(sb, B, { now: NOV20 });
  assert.equal(all.status, 200, JSON.stringify(all.body).slice(0, 300));
  const visitor = await loadAccountFunnel(sb, B, { engine: 'visitor', now: NOV20 }), none = await loadAccountFunnel(sb, B, { engine: 'none', now: NOV20 });
  assert.deepEqual([all.body.engine, all.body.companies.length, visitor.body.engine, visitor.body.companies.map(c => c.name), visitor.body.rollup.approached, none.body.companies.length], [null, 5, 'visitor', ['Visitor D'], 1, 0]);
  assert.deepEqual(visitor.body.engines.map(e => [e.engine, e.word, e.approached]), all.body.engines.map(e => [e.engine, e.word, e.approached]), 'the chips count the cohort, whichever is picked');
  assert.deepEqual(all.body.engines.map(e => [e.engine, e.approached]), [['visitor', 1], ['outbound', 3], ['partner', 1]]);
  assert.equal((await loadAccountFunnel(sb, B, { engine: 'telepathy', now: NOV20 })).status, 400);
  const scout = await salesTools.find(t => t.name === 'account_funnel').run(sb, { businessId: B, business: null, auth: { user: { id: 'u1' } }, today: '2026-11-20', now: NOV20, shared: {}, names: null, vocab: { sources: {}, members: [] }, entities: [] }, { engine: 'visitor' });
  assert.deepEqual([scout.read, /^account funnel, all time · engine visitor · companies approached 1 · /.test(scout.items[0].text)], ['account funnel · 1 approached · 0 returned', true], 'Scout\'s account_funnel tool passes the engine to the same route');
});

test('Scout: the campaigns tool with status draft reads the drafts of the campaign list - names, filing and Apollo’s flag, no number', async () => {
  const keep = salesReads.listCampaigns;
  salesReads.listCampaigns = async () => ({ status: 200, body: { today: '2026-12-01', campaigns: [{ id: 'c1', name: 'V2 Fintech', status: 'live' }], thresholds: { live_days: 14 }, partial_note: '',
    drafts: [{ id: 'd1', name: 'Gov Wellness — 20-Min Ask', vertical_word: 'Government', engine_word: 'Outbound', steps: 4, built_on: '2026-11-20', active_in_apollo: true }, { id: 'd2', name: 'Warm Referral Cadence', vertical_word: null, engine_word: 'Outbound', steps: 6, built_on: '2026-08-26', active_in_apollo: false }] } });
  try {
    const out = await salesTools.find(t => t.name === 'campaigns').run({}, { businessId: B, business: null, auth: { user: { id: 'u1' } }, today: '2026-11-20', now: NOV20, shared: {}, names: null, vocab: { sources: {}, members: [] }, entities: [] }, { status: 'draft' });
    assert.deepEqual([out.read, out.total, out.items.map(i => i.text)], ['campaigns · 2 drafts (built, not sent) · 1 campaigns', 2, [
      'drafts as of 2026-12-01 · 2 built, not sent · a draft is an Apollo sequence none of our mailboxes has sent: it has no number and stands in no rate · 1 campaigns have sent',
      'draft · Gov Wellness — 20-Min Ask · built, not sent · Government · Outbound · 4 steps · built 2026-11-20 · Apollo says active',
      'draft · Warm Referral Cadence · built, not sent · vertical unclassified · Outbound · 6 steps · built 2026-08-26 · Apollo says inactive']]);
  } finally { salesReads.listCampaigns = keep; }
});
