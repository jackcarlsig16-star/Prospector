// node --test api/sales/accountFunnel.test.mjs
// audience-funnel-v1 Stage 1: the one account funnel over a fixture - first touch is an outreach touch of ours only
// (never an open, a done to-do, a note or a stage move), visits before it are kept apart, returned = 2+ weeks, a row
// with more visitors than visits is flagged and never summed, the audience leaves unknown headcounts out and says how
// many, partners are a separate reach line, one name on two records is one company, the meeting reader's three
// sources, typed / observed / model never share a label, no constant percentage in the code, no address in any output;
// the Q3 planner; the route, the tier writes, the snapshot and its job; Scout's tool. Invented companies, ids only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { accountFunnel, cohortOf, funnelRollup, STEP_KEYS, PARTIAL_HISTORY_NOTE } from './accountFunnel.js';
import { validateRule, matchesRule, tierOf, tierTable, usesPending, SUGGESTED_TIERS, MIN_OBSERVED_BASE, MODEL_LABEL, OBSERVED_LABEL, TYPED_LABEL, VISITORS_PENDING } from './funnelTiers.js';
import { loadAccountFunnelRows, loadAccountFunnel, saveTier, deleteTier, writeFunnelSnapshot } from './accountFunnelRoutes.js';
import { meetingIndex, OUTREACH_KINDS } from './touches.js';
import { planOutreachRecords } from './outreachRecords.js';
import { hlJobs, schedulerLine, firstOfMonthDays, FUNNEL_SNAPSHOT_JOB } from './teamEmails/jobs.js';
import { salesTools, salesReads } from './scoutTools.js';

const B = '00000000-0000-4000-8000-0000000000b1';
const NOW = Date.parse('2026-11-20T18:00:00Z');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const O1 = id(1), O2 = id(2), O3 = id(3), T1 = id(11), T3 = id(13), G1 = id(21), G2 = id(22), U = id(90);
const b = r => ({ business_id: B, ...r });
const visit = (n, key, day, visits, visitors, type = null, rid = null) => b({ id: id(100 + n), company_key: key, pulled_on: day, seen_from: day, seen_to: day, matched_type: type, matched_id: rid, last_visit: day, visits_7d: visits, unique_visitors_7d: visitors });

const seed = () => ({
  sales_opportunities: [
    b({ id: O1, organization: 'Acme', apollo_account_id: 'a1', domain: 'acme.test', stage: 'contacted', client_status: null, employees: 1000, employees_source: 'apollo', archived_at: null }),
    b({ id: O2, organization: 'Delta', apollo_account_id: null, domain: 'delta.test', stage: 'contacted', client_status: null, employees: 300, employees_source: 'manual', archived_at: null }),
    b({ id: O3, organization: 'Echo', apollo_account_id: null, domain: 'echo.test', stage: 'contract', client_status: 'signed', employees: 200, employees_source: 'manual', archived_at: null }),
  ],
  sales_targets: [
    b({ id: T1, name: 'Beta Co', apollo_account_id: 'a2', employer_id: null, domain: null, source_note_id: null, employees: null, employees_source: null, status: 'researching' }),
    b({ id: T3, name: 'MetLife', apollo_account_id: 'a3', employer_id: null, domain: null, source_note_id: null, employees: 46000, employees_source: 'apollo', status: 'researching' }),
  ],
  sales_goals: [
    b({ id: G1, goal_type: 'partnership', name: 'MetLife Inc', last_touch_at: null, company_domain: null, employees: 46000, employees_source: 'apollo', reach_employees: null }),
    b({ id: G2, goal_type: 'partnership', name: 'Broker Co', last_touch_at: null, company_domain: null, employees: 40, employees_source: 'manual', reach_employees: 5000 }),
  ],
  sales_prospect_state: [b({ contact_id: 'c7', name: 'Pat Example', company: 'Zeta Corp', opportunity_id: null, goal_id: null, status: 'new', updated_at: '2026-10-12T15:00:00Z' })],
  sales_sequenced_accounts: [b({ account_id: 'a9', name: 'Zeta Corp', employees: 700 }), b({ account_id: 'a8', name: 'Zeta Corp.', employees: null }), b({ account_id: 'a7', name: 'Acme Inc', employees: 9 })],
  sales_email_delivered: [
    b({ apollo_message_id: 'm1', contact_id: 'c1', account_id: 'a1', mailbox: 'box', delivered_at: '2026-11-02T16:00:00Z' }),
    b({ apollo_message_id: 'm2', contact_id: 'c2', account_id: 'a2', mailbox: 'box', delivered_at: '2026-11-05T16:00:00Z' }),
    b({ apollo_message_id: 'm3', contact_id: 'c3', account_id: 'a3', mailbox: 'box', delivered_at: '2026-11-09T16:00:00Z' }),
    b({ apollo_message_id: 'm5', contact_id: 'c5', account_id: 'a9', mailbox: 'box', delivered_at: '2026-11-12T16:00:00Z' }),
    b({ apollo_message_id: 'm6', contact_id: 'c6', account_id: 'a8', mailbox: 'box', delivered_at: '2026-11-13T16:00:00Z' }),
  ],
  sales_email_messages: [
    b({ apollo_message_id: 'm0', contact_id: 'c7', delivered_at: '2026-10-12T15:00:00Z', replied: false, reply_class: null, replied_at: null, replied_seen_at: null }),
    b({ apollo_message_id: 'm2', contact_id: 'c2', delivered_at: '2026-11-05T16:00:00Z', replied: true, reply_class: 'follow_up_question', replied_at: '2026-11-06T10:00:00Z', replied_seen_at: null }),
    b({ apollo_message_id: 'm3', contact_id: 'c3', delivered_at: '2026-11-09T16:00:00Z', replied: true, reply_class: 'unsubscribe', replied_at: '2026-11-10T10:00:00Z', replied_seen_at: null }),
  ],
  // Delta: an open, a done to-do and a stage move - none of them approaches a company.
  sales_email_activity: [b({ id: id(300), apollo_message_id: 'm1', contact_id: 'c1', event: 'open', occurred_at: '2026-11-02T19:00:00Z', user_agent: 'Mozilla', tracking_service: null })],
  sales_week_goals: [b({ id: id(310), kind: 'todo', status: 'done', link_type: 'employer', link_id: O2, completed_at: '2026-11-03T18:00:00Z', owner_user_id: U, source_note_id: null })],
  sales_opportunity_events: [b({ id: id(320), opportunity_id: O2, event_type: 'stage_change', changed_at: '2026-11-04T18:00:00Z' })],
  sales_partner_events: [
    b({ id: id(330), goal_id: G1, event: 'touch', at: '2026-11-09T18:00:00Z', touch_type: 'email', by_user: U, meta: {} }),
    b({ id: id(331), goal_id: G2, event: 'touch', at: '2026-11-10T18:00:00Z', touch_type: 'meeting', by_user: U, meta: {} }),
    b({ id: id(332), goal_id: G2, event: 'note', at: '2026-09-01T18:00:00Z', touch_type: null, by_user: U, meta: {} }),
  ],
  microsoft_events: [
    b({ id: id(340), graph_id: 'g1', ical_uid: 'i1', external_domains: ['echo.test'], start_at: '2026-10-15T17:00:00Z', is_cancelled: false }),
    b({ id: id(341), graph_id: 'g2', ical_uid: 'i1', external_domains: ['echo.test'], start_at: '2026-10-15T17:00:00Z', is_cancelled: false }),
    b({ id: id(342), graph_id: 'g3', ical_uid: 'i3', external_domains: ['delta.test'], start_at: '2026-11-01T17:00:00Z', is_cancelled: true }),
  ],
  web_visits: [
    visit(1, 'acme', '2026-10-28', 2, 1, 'employer', O1),   // before the first touch: inbound, kept apart
    visit(2, 'acme', '2026-11-03', 5, 2, 'employer', O1),
    visit(3, 'acme', '2026-11-11', 3, 9, 'employer', O1),   // more visitors than visits: flagged, never summed
    visit(4, 'beta', '2026-11-06', 1, 1, 'target', T1),
    visit(5, 'delta', '2026-11-06', 4, 2, 'employer', O2),  // Delta was never approached
  ],
  sales_people: [b({ id: id(400), company_name: null, opportunity_id: null, target_id: T1, created_at: '2026-11-07T18:00:00Z', source_kind: 'web_visit', archived_at: null })],
  sales_funnel_tiers: [], sales_funnel_snapshots: [],
});
const load = async (sb = fakeSupabase(seed())) => accountFunnel(await loadAccountFunnelRows(sb, B));
const named = (list, name) => list.find(c => c.name === name);

test('T1: a company is approached by an outreach touch of ours only, on its earliest day', async () => {
  const list = await load();
  assert.deepEqual(list.map(c => c.name), ['Acme', 'Beta Co', 'Broker Co', 'Echo', 'MetLife', 'Zeta Corp']);
  assert.equal(named(list, 'Delta'), undefined, 'an open, a done to-do and a stage move approach no one');
  assert.deepEqual(OUTREACH_KINDS, ['email', 'call', 'meeting', 'linkedin']);
  const acme = named(list, 'Acme');
  assert.equal(acme.first_touch, '2026-11-02');
  assert.equal(acme.first_touch_kind, 'email');
  assert.equal(named(list, 'Broker Co').first_touch, '2026-11-10', "a partner's note in September is not a touch to them");
  const zeta = named(list, 'Zeta Corp');
  assert.equal(zeta.first_touch, '2026-10-12', 'the engaged-only message before Oct 26 sets the first touch');
  assert.equal(zeta.partial_history, true);
  assert.equal(zeta.type, 'name');
  assert.equal(zeta.touches, 3);
  const echo = named(list, 'Echo');
  assert.deepEqual([echo.first_touch, echo.first_touch_kind], ['2026-10-15', 'meeting'], 'a calendar meeting is a touch; two calendars, one meeting');
  assert.equal(echo.touches, 1);
});

test('T1: visits before the first touch are kept apart; returned = 2+ weeks; an inconsistent row is flagged, not summed', async () => {
  const acme = named(await load(), 'Acme');
  assert.equal(acme.inbound_before, true);
  assert.equal(acme.visited_after_touch, true);
  assert.deepEqual([acme.visit_days, acme.visit_weeks, acme.returned], [2, 2, true]);
  assert.equal(acme.inconsistent, true);
  assert.equal(acme.distinct_visitors, 2, 'the row storing 9 visitors on 3 visits never reaches the count');
  const beta = named(await load(), 'Beta Co');
  assert.deepEqual([beta.visited_after_touch, beta.visit_weeks, beta.returned, beta.inbound_before, beta.distinct_visitors], [true, 1, false, false, 1]);
  assert.equal(beta.people_identified, 1);
  const sb = fakeSupabase(seed());
  sb.db.web_visits = sb.db.web_visits.filter(v => v.company_key !== 'acme' || v.pulled_on === '2026-11-11');
  const only = named(await load(sb), 'Acme');
  assert.equal(only.visited_after_touch, true, 'an inconsistent row still counts as a visit');
  assert.equal(only.distinct_visitors, null, 'and leaves the visitor count unknown, not zero');
});

test('T1: replies, the meeting reader (Q6), clients, and one name on two records (Q7)', async () => {
  const list = await load();
  assert.equal(named(list, 'Beta Co').replied, true);
  const met = named(list, 'MetLife');
  assert.deepEqual([met.type, met.folded, met.employees], ['target', 1, 46000], 'the partner and the target are one company, headcount once');
  assert.deepEqual([met.replied, met.replied_any], [false, true], 'an unsubscribe is a reply of a class that does not count');
  assert.equal(met.touches, 2);
  const broker = named(list, 'Broker Co');
  assert.deepEqual([broker.type, broker.meeting, broker.meeting_sources, broker.partner_reach], ['partner', true, ['logged'], 5000]);
  const echo = named(list, 'Echo');
  assert.deepEqual([echo.meeting_sources, echo.client, echo.client_status, echo.stage], [['calendar', 'stage'], true, 'signed', 'contract']);
  const idx = meetingIndex(await loadAccountFunnelRows(fakeSupabase(seed()), B));
  assert.deepEqual(idx.get(`employer:${O3}`).map(m => m.source), ['calendar', 'stage']);
  assert.equal(idx.has(`employer:${O2}`), false, 'a cancelled meeting is no meeting');
});

test('T2: the audience leaves unknown headcounts out and counts them; partner reach is its own line', async () => {
  const list = await load(), R = funnelRollup(list);
  assert.equal(R.approached, 6);
  // campaign-tracking-v1 K7a: Zeta Corp has no record, so its size is the sequenced account's of the same name (700)
  assert.deepEqual(R.audience, { sum: 47900, companies: 5, known: 4, unknown: 1 });
  assert.deepEqual(R.partner_reach, { sum: 5000, companies: 1, known: 1, unknown: 0 });
  assert.deepEqual(R.steps.map(s => [s.key, s.n]), [['visited', 2], ['returned', 1], ['identified', 1], ['replied', 1], ['meeting', 2], ['client', 1]]);
  assert.deepEqual(R.steps.map(s => s.key), STEP_KEYS);
  const visited = R.steps[0], identified = R.steps[2];
  assert.deepEqual(visited.of_approached, { n: 2, d: 6 });
  assert.deepEqual(visited.audience, { sum: 1000, companies: 2, known: 1, unknown: 1 });
  assert.deepEqual(identified.of_previous, { n: 0, d: 1 }, 'of the one company that came back, none had a person identified');
  for (const s of R.steps) assert.ok(s.of_previous.n <= s.of_previous.d);
  assert.deepEqual(R.inbound_before, { companies: 1, also_after: 1, only_before: 0 });
  assert.deepEqual(R.meeting_sources, { calendar: 1, logged: 1, stage: 1 });
  assert.equal(R.visitors.pending, true);
  assert.equal(R.gaps.audience_unknown, 1);
  assert.equal(R.gaps.no_record, 1);
  assert.equal(R.gaps.folded, 1);
  assert.equal(R.partial_history.note, PARTIAL_HISTORY_NOTE);
  assert.equal(R.partial_history.companies, 2);
  assert.deepEqual(R.months.map(m => [m.month, m.approached]), [['2026-10', 2], ['2026-11', 4]]);
  assert.equal(funnelRollup(cohortOf(list, '2026-11')).partial_history, null, 'the note appears only where it applies');
  assert.equal(cohortOf(list, '2026-11-01_2026-11-05').length, 2);
  assert.equal(cohortOf(list, 'november'), null);
});

test('T3: a rule is validated; a company stands in one tier; a distinct-visitor rule is never on (Q5)', async () => {
  assert.ok(validateRule({ all: [{ field: 'visit_weeks', op: 'gte', value: 2 }, { field: 'replied', op: 'is', value: true }] }).rule);
  for (const bad of [null, { all: 'x' }, { all: [{ field: 'likes', op: 'is', value: true }] }, { all: [{ field: 'returned', op: 'gte', value: 1 }] }, { all: [{ field: 'visit_weeks', op: 'gte', value: 1.5 }] }, { all: [{ field: 'stage', op: 'gte', value: 'client' }] }]) assert.ok(validateRule(bad).error);
  assert.equal(SUGGESTED_TIERS.length, 6);
  assert.ok(SUGGESTED_TIERS.every(t => t.likelihood_pct === null), 'the suggested shapes carry no likelihood');
  assert.deepEqual(SUGGESTED_TIERS.filter(t => !t.enabled).map(t => t.tier), [], 'no suggested tier reads a page-view total as visitors');
  assert.equal(JSON.stringify(SUGGESTED_TIERS).includes('distinct_visitors'), false);
  const list = await load();
  const tiers = [
    { id: 'a', tier: 'Approached only', rule: { all: [] }, sort: 1, enabled: true, likelihood_pct: null },
    { id: 'v', tier: 'Visited once', rule: { all: [{ field: 'visited_after_touch', op: 'is', value: true }] }, sort: 2, enabled: true, likelihood_pct: null },
    { id: 'x', tier: '3+ distinct visitors', rule: { all: [{ field: 'distinct_visitors', op: 'gte', value: 1 }] }, sort: 9, enabled: true, likelihood_pct: null },
    { id: 'p', tier: 'Pilot', rule: { all: [{ field: 'stage', op: 'gte', value: 'proposal_pilot' }] }, sort: 5, enabled: true, likelihood_pct: null },
  ];
  assert.equal(tierOf(named(list, 'Acme'), tiers).id, 'v', 'the visitor rule is skipped even when its row says enabled');
  assert.equal(tierOf(named(list, 'Echo'), tiers).id, 'p');
  assert.equal(tierOf(named(list, 'Zeta Corp'), tiers).id, 'a');
  assert.equal(matchesRule(named(list, 'Zeta Corp'), tiers[3].rule), false, 'a company with no stage is not at a stage');
  assert.equal(usesPending(tiers[2].rule), true);
});

test('T3: typed, observed and model never share a label; nothing is modelled until a likelihood is typed', async () => {
  const list = await load();
  const rule = { all: [{ field: 'visited_after_touch', op: 'is', value: true }] };
  const base = [{ id: 'a', tier: 'Approached only', rule: { all: [] }, sort: 1, enabled: true, likelihood_pct: null }, { id: 'v', tier: 'Visited once', rule, sort: 2, enabled: true, likelihood_pct: null }, { id: 'x', tier: 'Visitors', rule: { all: [{ field: 'distinct_visitors', op: 'gte', value: 3 }] }, sort: 3, enabled: false, likelihood_pct: null }];
  const empty = tierTable(list, base);
  assert.equal(empty.model, null);
  assert.ok(empty.rows.every(r => r.model === null && r.typed.likelihood_pct === null && r.typed.label === TYPED_LABEL));
  const all = empty.rows.find(r => r.id === 'a');
  assert.deepEqual(all.observed, { clients: 1, base: 6, too_few: true, label: OBSERVED_LABEL }, 'one client of six approached, marked too few');
  assert.ok(MIN_OBSERVED_BASE > 6);
  assert.deepEqual([all.companies, empty.rows.find(r => r.id === 'v').companies, empty.untiered], [4, 2, 0]);
  const off = empty.rows.find(r => r.id === 'x');
  assert.deepEqual([off.enabled, off.pending, off.observed], [false, VISITORS_PENDING, null]);
  const typedValue = Number(process.env.TEST_TYPED_LIKELIHOOD || MIN_OBSERVED_BASE);
  const typed = tierTable(list, base.map(t => (t.id === 'v' ? { ...t, likelihood_pct: typedValue } : t)));
  const v = typed.rows.find(r => r.id === 'v');
  assert.equal(v.typed.likelihood_pct, typedValue);
  assert.equal(v.model.label, MODEL_LABEL);
  assert.ok(Math.abs(v.model.clients - 2 * typedValue / 100) < 1e-9, 'expected clients = the typed likelihood x the two companies standing in the tier');
  assert.ok(Math.abs(v.model.audience - 1000 * typedValue / 100) < 1e-9);
  assert.equal(v.model.audience_unknown, 1);
  assert.equal(typed.model.label, MODEL_LABEL);
  assert.equal(typed.model.tiers_typed, 1);
  assert.notEqual(v.observed.label, v.model.label);
  assert.notEqual(v.typed.label, v.observed.label);
});

test('no constant percentage and no seeded likelihood anywhere in the feature', () => {
  const files = ['api/sales/accountFunnel.js', 'api/sales/funnelTiers.js', 'api/sales/accountFunnelRoutes.js', 'api/sales/outreachRecords.js', 'supabase/migrations/20261202_audience_funnel_v1_stage1.sql',
    'api/sales/funnelGaps.js', 'api/sales/teamEmails/funnelEmail.js', 'supabase/migrations/20261203_audience_funnel_v1_stage2.sql',
    'src/components/salesAnalytics/goals/funnel/FunnelView.js', 'src/components/salesAnalytics/goals/funnel/FunnelGaps.js', 'src/components/salesAnalytics/goals/funnel/FunnelTiers.js', 'src/components/salesAnalytics/goals/funnel/funnelText.js', 'src/constants/funnelWords.js',
    'src/components/salesAnalytics/goals/funnel/FunnelFlow.js', 'src/components/salesAnalytics/goals/funnel/FunnelDrill.js', 'supabase/migrations/20261204_audience_funnel_v1_polish.sql'];
  for (const f of files) {
    // a layout width (CSS or a table cell's) is not a likelihood
    const text = fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').replace(/width(?:: '|=\\?")\d+%/g, '');
    assert.equal((text.match(/\d+(?:\.\d+)?\s*%/g) || []).length, 0, `${f} holds a literal percentage`);
    assert.equal((text.match(/likelihood(?:_pct)?\s*[:=]\s*\d/gi) || []).length, 0, `${f} seeds a likelihood`);
    assert.equal(/INSERT INTO public\.sales_funnel_tiers/i.test(text), false, `${f} seeds a tier row`);
  }
});

test('route: 200 with names only, a bad cohort is a 400, tiers are written by saveTier and read back', async () => {
  const sb = fakeSupabase(seed(), { unique: { sales_funnel_tiers: r => `${r.business_id}|${r.tier}` } });
  const r = await loadAccountFunnel(sb, B, { now: NOW });
  assert.equal(r.status, 200);
  assert.equal(r.body.rollup.approached, 6);
  assert.deepEqual(r.body.cohorts, ['2026-10', '2026-11']);
  assert.equal(r.body.suggested_tiers.length, 6, 'the distinct-visitor shape is hidden (A2)');
  assert.equal(r.body.last_snapshot, null);
  assert.equal(/@/.test(JSON.stringify(r.body)), false, "no '@' in the body");
  assert.equal(JSON.stringify(r.body).includes('Pat Example'), false, 'no person is named');
  assert.equal((await loadAccountFunnel(sb, B, { cohort: 'soon', now: NOW })).status, 400);
  assert.equal((await loadAccountFunnel(sb, B, { cohort: '2026-10', now: NOW })).body.rollup.approached, 2);

  const rule = { all: [{ field: 'visited_after_touch', op: 'is', value: true }] };
  const made = await saveTier(sb, { businessId: B, userId: U, body: { tier: '  Visited   once ', rule, sort: 2 } });
  assert.equal(made.status, 201);
  assert.deepEqual([made.body.tier.tier, made.body.tier.likelihood_pct, made.body.tier.enabled, made.body.tier.set_by], ['Visited once', null, true, U]);
  assert.equal((await saveTier(sb, { businessId: B, userId: U, body: { tier: 'Visited once', rule } })).status, 409);
  assert.equal((await saveTier(sb, { businessId: B, userId: U, body: { tier: 'Bad', rule: { all: [{ field: 'x' }] } } })).status, 400);
  assert.equal((await saveTier(sb, { businessId: B, userId: U, body: { tier: 'Over', rule, likelihood_pct: 101 } })).status, 400);
  assert.equal((await saveTier(sb, { businessId: B, userId: U, body: { tier: 'name@example.test', rule } })).status, 400);
  const visitors = { all: [{ field: 'distinct_visitors', op: 'gte', value: 3 }] };
  assert.equal((await saveTier(sb, { businessId: B, userId: U, body: { tier: 'Visitors', rule: visitors, enabled: true } })).status, 409);
  const kept = await saveTier(sb, { businessId: B, userId: U, body: { tier: 'Visitors', rule: visitors } });
  assert.deepEqual([kept.status, kept.body.tier.enabled], [201, false], 'kept in the table, disabled');
  const after = await loadAccountFunnel(sb, B, { now: NOW });
  assert.equal(after.body.suggested_tiers.length, 0);
  assert.equal(named(after.body.companies, 'Acme').tier, 'Visited once');
  assert.equal(named(after.body.companies, 'Zeta Corp').tier, null);
  assert.equal(after.body.tiers.model, null);
  assert.equal((await deleteTier(sb, { businessId: B, id: kept.body.tier.id })).status, 200);
  assert.equal((await deleteTier(sb, { businessId: B, id: kept.body.tier.id })).status, 404);
  assert.equal((await deleteTier(sb, { businessId: B, id: 'nope' })).status, 400);
});

test('T6: the snapshot is one row per day, rewritten by a second run; its job runs on the first of the LA month only', async () => {
  const sb = fakeSupabase(seed(), { unique: { sales_funnel_snapshots: r => `${r.business_id}|${r.taken_on}|${r.cohort}` } });
  const first = await writeFunnelSnapshot(sb, B, { now: NOW });
  assert.deepEqual(first, { taken_on: '2026-11-20', approached: 6, tiers: 0 });
  await writeFunnelSnapshot(sb, B, { now: NOW });
  assert.equal(sb.db.sales_funnel_snapshots.length, 1);
  assert.equal(sb.db.sales_funnel_snapshots[0].json.rollup.approached, 6);
  assert.equal((await loadAccountFunnel(sb, B, { now: NOW })).body.last_snapshot.taken_on, '2026-11-20');
  const list = hlJobs({ runApolloSync: async () => ({}), pull: async () => ({}), deps: {} });
  const job = list.find(j => j.name === FUNNEL_SNAPSHOT_JOB);
  assert.ok(job && job.at && job.scope === 'team');
  assert.match(schedulerLine(list), /funnel-snapshot \d\d:\d\d 1st of the month/);
  assert.deepEqual(await firstOfMonthDays(sb, B, Date.parse('2026-12-01T15:00:00Z')), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(await firstOfMonthDays(sb, B, Date.parse('2026-12-02T15:00:00Z')), []);
  assert.deepEqual(await firstOfMonthDays(sb, B, Date.parse('2026-12-01T07:30:00Z')), [], 'still Nov 30 in Los Angeles');
});

test('Q3: one target per emailed Apollo account with no record; two accounts with one name fold; a held name is never made twice', async () => {
  const rows = await loadAccountFunnelRows(fakeSupabase(seed()), B);
  const s = seed();
  const ctx = { partners: s.sales_goals, opportunities: s.sales_opportunities, companies: s.sales_sequenced_accounts, targets: s.sales_targets, domains: [] };
  const plan = planOutreachRecords({ ...rows, sequenced: s.sales_sequenced_accounts }, ctx);
  assert.deepEqual(plan.create.map(c => [c.name, c.apollo_account_id, c.account_ids.length, c.employees, c.emails, c.first_day]), [['Zeta Corp', 'a8', 2, 700, 3, '2026-10-12']]);
  assert.deepEqual(plan.folded, [{ name: 'Zeta Corp', accounts: 2 }]);
  assert.equal(plan.already.length, 0);
  const again = planOutreachRecords({ ...rows, sequenced: s.sales_sequenced_accounts }, { ...ctx, targets: [...ctx.targets, { id: id(19), name: 'Zeta Corp', status: 'rejected' }] });
  assert.deepEqual([again.create.length, again.already.map(a => a.type)], [0, ['target']], 'a rejected target still holds the name');
  const bare = planOutreachRecords({ ...rows, delivered: [], sequenced: s.sales_sequenced_accounts }, ctx);
  assert.deepEqual([bare.create.length, bare.no_account], [0, 1], 'a company known only from a contact has no Apollo account to carry');
});

test('T7: Scout\'s account_funnel tool reads the roll-up with the companies that returned, and one company\'s row when it is named', async () => {
  const tool = salesTools.find(t => t.name === 'account_funnel');
  const ctx = { businessId: B, business: null, auth: { user: { id: 'u1' } }, today: new Date(NOW).toISOString().slice(0, 10), now: NOW, shared: {}, names: null, vocab: { sources: {}, members: [] }, entities: [] };
  const sb = fakeSupabase(seed());
  const real = salesReads.loadAccountFunnel;
  let calls = 0;
  salesReads.loadAccountFunnel = async (...a) => { calls++; return loadAccountFunnel(...a); };
  try {
    const all = await tool.run(sb, ctx, {});
    assert.deepEqual([all.read, all.total, all.items.map(i => i.title)], ['account funnel · 6 approached · 1 returned', 1, ['Account funnel', 'Acme', 'How the account funnel is computed']]);
    assert.deepEqual((await tool.run(sb, ctx, { returned_only: true })).items.map(i => i.title), ['Acme', 'How the account funnel is computed'], 'returned only: the companies without the roll-up');
    assert.match(all.items[0].text, /companies approached 6 · employer audience 47,900 employees over 4 companies \(1 with unknown headcount left out\) · partner reach \(channel, kept apart\) 5,000/);
    assert.ok(all.items.some(i => i.title === 'Acme' && /returned to the site/.test(i.text)));
    assert.match(all.items[all.items.length - 1].text, /No likelihood is shown until an owner types the tiers/);
    const one = await tool.run(sb, ctx, { company: 'Acme' });
    assert.equal(one.items.length, 1);
    assert.match(one.items[0].text, /Acme · approached 2026-11-02 \(email\) · 1 touch · employees 1,000 · visited after touch on 2 days in 2 active weeks · returned · on the site before we reached out/);
    assert.equal(calls, 3);
    assert.equal(/@/.test(JSON.stringify([all, one])), false);
  } finally { salesReads.loadAccountFunnel = real; }
});

// ---- Stage 2: the gaps (T9), the email (T5), the brief line (T7) ----
import { funnelGaps, GAP_KINDS } from './funnelGaps.js';
import { buildFunnelEmail, cohortWords, topReturned, FUNNEL_VERSIONS } from './teamEmails/funnelEmail.js';
import { funnelEmailJob, funnelEmailDaysFor, FUNNEL_EMAIL_JOB } from './teamEmails/jobs.js';
import { funnelEmailPreview, recentAccountFunnel, forgetFunnel, FUNNEL_MEMO_MS } from './accountFunnelRoutes.js';
import { loadSettings, KINDS, FUNNEL_PENDING_ERROR } from './teamEmails/send.js';
import { sendTest, updateTeamEmails, teamEmailState } from './teamEmails/settings.js';
import { briefLines } from './companyBrief.js';
import { ORIGIN } from './teamEmails/format.js';
import { audienceWords } from '../../src/constants/funnelWords.js';

test('T9: the four gap lists come off the one funnel - unknown audience, name-only touch, visited never touched, people with no record', async () => {
  const sb = fakeSupabase(seed());
  const rows = await loadAccountFunnelRows(sb, B);
  const everyone = accountFunnel(rows);
  const g = funnelGaps(rows, everyone);
  assert.deepEqual(Object.keys(g.lists), GAP_KINDS);
  assert.deepEqual(g.lists.audience_unknown.map(c => c.name), ['Beta Co'], 'a partner with a reach, every employer with a headcount and a no-record company its sequenced account sizes are known');
  assert.deepEqual(g.lists.people_no_company.map(c => [c.name, c.type, c.id]), [['Zeta Corp', 'name', null]]);
  assert.ok(g.lists.touch_unknown.some(c => c.name === 'Zeta Corp'));
  assert.deepEqual(g.lists.visited_untouched.map(c => [c.name, c.type, c.id, c.visit_weeks, c.noise]), [['delta', 'employer', O2, 1, false]], 'Delta was on the site and never approached; Acme and Beta were approached');
  assert.ok(!('inconsistent' in g.lists), 'funnel-in-out-v1: the inconsistent-visits list is gone');
  assert.equal(g.email_rows_no_record, 2, 'the two Zeta emails land on no record');
  assert.equal(g.total, GAP_KINDS.reduce((n, k) => n + g.lists[k].length, 0));
  // a cohort narrows the approached lists, never the visited-never-touched one
  const oct = funnelGaps(rows, cohortOf(everyone, '2026-10'), everyone);
  assert.deepEqual(oct.lists.audience_unknown.map(c => c.name), []);
  assert.equal(oct.lists.visited_untouched.length, 1);
  const body = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  assert.equal(body.gaps.total, g.total);
  assert.equal(body.companies.some(c => 'aliases' in c), false, 'the join keys stay on the server');
  assert.equal(body.wording.visitors_review, 'Distinct visitors under review');
});

test('A1-A3: a constituency from stored fields only; no distinct-visitor number or tier leaves the server; a typed tier gives each company its value', async () => {
  const s = seed();
  s.sales_goals[1].category = '4. Mid-Market Benefits Brokers';
  s.sales_targets[0].suggested_category = '12. Membership Orgs & Unions';
  const sb = fakeSupabase(s, { unique: { sales_funnel_tiers: r => `${r.business_id}|${r.tier}` } });
  const body = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  assert.deepEqual(Object.fromEntries(body.companies.map(c => [c.name, c.constituency])), { Acme: 'Employer · unclassified', 'Beta Co': 'Membership', 'Broker Co': 'Brokers · consultants', Echo: 'Employer · unclassified', MetLife: 'Employer · unclassified', 'Zeta Corp': 'Other · no record' });
  assert.deepEqual(Object.fromEntries(body.companies.map(c => [c.name, c.kind])), { Acme: 'employer', 'Beta Co': 'partner', 'Broker Co': 'partner', Echo: 'employer', MetLife: 'employer', 'Zeta Corp': 'other' });
  assert.deepEqual(body.rollup.kinds.map(k => [k.label, k.approached]), [['Employer', 3], ['Partner', 2], ['Other', 1]], 'kind is its own axis and sums to the approached');
  assert.deepEqual(body.rollup.constituencies.map(c => [c.constituency, c.approached]), [['Brokers · consultants', 1], ['Membership', 1], ['Employer · unclassified', 3], ['Other · no record', 1]], 'the verticals first, then what nothing classifies - counted, visible and last');
  assert.equal(body.rollup.constituencies.reduce((n, c) => n + c.approached, 0), body.rollup.approached);
  assert.equal('visitors' in body.rollup, false);
  assert.equal(body.companies.some(c => 'distinct_visitors' in c), false);
  assert.equal(/distinct_visitors|two_plus|three_plus/.test(JSON.stringify(body)), false);
  assert.equal('distinct_visitors' in body.rule_fields, false);
  const visitors = { all: [{ field: 'distinct_visitors', op: 'gte', value: 3 }] };
  await saveTier(sb, { businessId: B, userId: U, body: { tier: 'Visitors', rule: visitors, sort: 9 } });
  await saveTier(sb, { businessId: B, userId: U, body: { tier: 'Warm accounts', rule: { all: [{ field: 'visited_after_touch', op: 'is', value: true }] }, sort: 2, likelihood_pct: body.rollup.approached } });
  const typed = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  assert.deepEqual(typed.tiers.rows.map(r => r.tier), ['Warm accounts'], 'a tier on distinct visitors is hidden, not shown as off');
  assert.deepEqual([named(typed.companies, 'Acme').tier, named(typed.companies, 'Acme').tier_likelihood_pct, named(typed.companies, 'Zeta Corp').tier_likelihood_pct], ['Warm accounts', 6, null]);
  assert.equal(typed.tiers.model.label, MODEL_LABEL);
});

test('T5: one flow in both versions; the investor version is counts only with Company · Employees - no share, no stage, no link into the app, no gap list', async () => {
  const sb = fakeSupabase(seed(), { unique: { sales_funnel_tiers: r => `${r.business_id}|${r.tier}` } });
  const body = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  assert.deepEqual(FUNNEL_VERSIONS, ['internal', 'investor']);
  assert.throws(() => buildFunnelEmail(body, { version: 'public' }), /version must be/);
  for (const version of FUNNEL_VERSIONS) {
    const m = buildFunnelEmail(body, { version });
    assert.match(m.subject, /^Account funnel · all accounts — 6 companies approached · /);
    for (const part of [m.subject, m.html, m.text]) assert.equal(/@/.test(part), false, `${version}: no '@'`);
    assert.equal(m.text.includes('Pat Example'), false);
    assert.ok(m.text.includes('counts are companies, each out of the 6 approached'));
    assert.ok(m.text.includes('↓ 4 companies have not been on the site yet') && m.text.includes('↓ 1 visited in one week only'));
    assert.ok(m.text.includes('ALSO HAPPENED, ON THE SAME 6 (NOT SUB-STEPS)') && m.text.includes('Meeting: 2 of 6'));
    assert.ok(m.text.includes('1 partner · reach 5,000 · known for 1'));
    assert.ok(m.text.includes('BY VERTICAL') && /Employer · unclassified\s+\d/.test(m.text));
    assert.ok(m.text.includes('No likelihood tiers are typed yet, so no likelihood and no expected value is shown.'));
    assert.ok(m.text.includes('Distinct visitors under review: no count of distinct visitors is shown.'));
    assert.ok(m.text.includes('History before Oct 26 is partial for 2 companies.'));
    assert.ok(m.text.includes('It says the company visited, not that the person we emailed did.'));
  }
  const inv = buildFunnelEmail(body, { version: 'investor' }), int = buildFunnelEmail(body, { version: 'internal' });
  assert.equal(inv.html.includes(ORIGIN), false, 'no link into Prospector');
  assert.equal(/\d\s*%/.test(inv.text), false, 'the investor version prints counts only');
  assert.ok(inv.text.includes('2 of 6 · ') && int.text.includes('2 of 6 (33.3%) · '), 'a share only beside its base, and only internally');
  assert.equal(/contacted|first touch \w{3} \d|active weeks/.test(inv.text), false, 'no stage, no touch date, no weeks on site');
  assert.ok(inv.text.includes('Acme · 1,000 employees\n'));
  assert.equal(/Funnel gaps/.test(inv.text), false);
  assert.ok(int.html.includes(`${ORIGIN}/?tab=dashboard&amp;view=funnel`));
  assert.ok(/Funnel gaps: audience unknown 1 · /.test(int.text));
  assert.ok(int.text.includes('Acme · 1,000 employees · 2 active weeks · identified people: 0 · contacted · first touch Nov 2'));
  assert.equal(cohortWords('2026-11'), 'first touched in Nov 2026');
  assert.equal(cohortWords('2026-11-01_2026-11-15'), 'first touched Nov 1 – Nov 15');
  // the audience line names how many it is known for when that is under half (design ruling 3)
  assert.equal(audienceWords({ sum: 950, companies: 5, known: 1, unknown: 4 }), 'audience known for 1 of 5');
  assert.equal(audienceWords({ sum: 620802, companies: 23, known: 20, unknown: 3 }), '620,802 employees · 3 unknown');
  assert.ok(inv.text.includes('6  Companies approached · 47,900 employees + 1 size unknown'), 'the headline always prints its sum');

  // a typed tier: labelled typed, the observed rate beside its base, the expected audience labelled as the model
  const rule = { all: [{ field: 'visited_after_touch', op: 'is', value: true }] };
  await saveTier(sb, { businessId: B, userId: U, body: { tier: 'Warm accounts', rule, sort: 2, likelihood_pct: body.rollup.approached } });
  const typed = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  const t2 = buildFunnelEmail(typed, { version: 'internal' }), i2 = buildFunnelEmail(typed, { version: 'investor' });
  for (const m of [t2, i2]) {
    assert.ok(m.text.includes('Warm accounts: 2 companies now · 6% · typed · observed 0 of 2 · too few to rely on'));
    assert.ok(/Expected audience won: [\d,]+ — model \(typed tiers\)/.test(m.text));
  }
  assert.deepEqual(topReturned(typed.companies).map(c => c.name), typed.companies.filter(c => c.returned && c.type !== 'partner' && c.employees).map(c => c.name));
  assert.equal((await funnelEmailPreview(sb, B, { version: 'investor', now: NOW })).body.version, 'investor');
  assert.equal((await funnelEmailPreview(sb, B, { version: 'x', now: NOW })).status, 400);
});

const OWNER_MAIL = ['owner', 'hl.test'].join('@');
const team = (funnel_on, extra = {}) => fakeSupabase({
  ...seed(),
  sales_team_email_settings: [{ business_id: B, sender_user_id: null, visitor_on: true, client_on: true, client_alert_since: '2026-11-01T00:00:00Z', weekend_on: false, funnel_tables: false, weekly_on: false, funnel_on }],
  sales_team_email_recipients: [{ id: 'r1', business_id: B, address: ['ana', 'hl.test'].join('@'), visitor_email: true, client_alert: true, added_at: '2026-11-04T01:00:00Z', archived_at: null }],
  business_members: [{ business_id: B, user_id: U, role: 'owner', email: OWNER_MAIL, created_at: '2026-09-01T00:00:00Z' }],
  profiles: [{ id: U, email: OWNER_MAIL, display_name: 'Ana Owner' }],
  sales_team_email_sends: [], sales_team_email_changes: [], sales_job_slots: [], visit_pull_runs: [], sales_settings: [], ...extra,
});
function graph() {
  const calls = [];
  const grant = { scopes: ['Mail.Send'], error: null, account_email: OWNER_MAIL, connected_at: '2026-11-03T00:00:00Z' };
  return { calls, grantOf: async () => grant, deps: { now: () => NOW, getGrant: async () => grant, accessTokenFor: async () => 'tok', fetch: async (url, init) => { calls.push(Buffer.from(init.body, 'base64').toString('utf8')); return { status: 202, ok: true, json: async () => ({}) }; } } };
}

test('T5 job: OFF sends nothing; a test goes to the sending mailbox in the version asked for; ON runs on the first of the LA month; before the migration every door says so', async () => {
  assert.ok(KINDS.includes('funnel'));
  const off = team(false), g = graph();
  assert.deepEqual(await funnelEmailJob(off, B, { now: NOW, deps: g.deps }), { status: 'skipped', reason: 'account funnel email is off' });
  assert.equal(g.calls.length, 0);
  const t = await sendTest(off, { businessId: B, body: { kind: 'funnel', version: 'investor' }, isOwner: true, deps: g.deps });
  assert.deepEqual([t.status, t.body.status, t.body.recipients, t.body.version, t.body.approached], [200, 'sent', 1, 'investor', 6]);
  assert.equal(g.calls.length, 1);
  assert.deepEqual(off.db.sales_team_email_sends.map(r => [r.kind, r.test, r.recipients, r.status]), [['funnel', true, 1, 'sent']]);
  assert.equal(/@/.test(JSON.stringify(t.body)), false);
  assert.equal((await sendTest(off, { businessId: B, body: { kind: 'funnel', version: 'x' }, isOwner: true, deps: g.deps })).status, 400);
  assert.equal((await sendTest(off, { businessId: B, body: { kind: 'funnel' }, isOwner: false, deps: g.deps })).status, 403);
  assert.deepEqual(await funnelEmailDaysFor(off, B, Date.parse('2026-12-01T16:00:00Z')), []);
  const on = team(true), g2 = graph();
  assert.equal((await funnelEmailDaysFor(on, B, Date.parse('2026-12-01T16:00:00Z'))).length, 7);
  assert.deepEqual(await funnelEmailDaysFor(on, B, Date.parse('2026-12-02T16:00:00Z')), []);
  const r = await funnelEmailJob(on, B, { now: NOW, deps: g2.deps });
  assert.deepEqual([r.status, r.recipients, r.version], ['sent', 1, 'internal']);
  const job = hlJobs({ runApolloSync: async () => ({}), pull: async () => ({}), deps: {} }).find(j => j.name === FUNNEL_EMAIL_JOB);
  assert.ok(job && job.at === '07:15' && job.scope === 'team');
  const state = await teamEmailState(on, B, U, { isOwner: true, grantOf: g2.grantOf, now: NOW });
  assert.equal(state.body.funnel_on, true);
  assert.equal((await updateTeamEmails(on, { businessId: B, userId: U, body: { funnel_on: false }, isOwner: true, grantOf: g2.grantOf })).body.funnel_on, false);

  const base = team(false), g3 = graph();
  const pending = { ...base, from: tb => (tb === 'sales_team_email_settings' ? { ...base.from(tb), select: cols => (/funnel_on/.test(cols) ? { eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '42703', message: 'column sales_team_email_settings.funnel_on does not exist' } }) }) } : base.from(tb).select(cols)) } : base.from(tb)) };
  const ps = await loadSettings(pending, B);
  assert.deepEqual([ps.funnel_pending, ps.weekly_pending, ps.weekly_on], [true, undefined, false]);
  assert.ok(!('funnel_on' in (await teamEmailState(pending, B, U, { isOwner: true, grantOf: g3.grantOf, now: NOW })).body));
  assert.deepEqual(await funnelEmailJob(pending, B, { now: NOW, deps: g3.deps, test: true }), { status: 'skipped', reason: FUNNEL_PENDING_ERROR });
  assert.equal((await sendTest(pending, { businessId: B, body: { kind: 'funnel' }, isOwner: true, deps: g3.deps })).status, 503);
  assert.equal((await updateTeamEmails(pending, { businessId: B, userId: U, body: { funnel_on: true }, isOwner: true, grantOf: g3.grantOf })).status, 503);
  assert.deepEqual(await funnelEmailDaysFor(pending, B, Date.parse('2026-12-01T16:00:00Z')), []);
  assert.equal(g3.calls.length, 0);
});

test('T7: the Brief says where a company stands in the funnel once we have reached out; the memo answers a second read without loading', async () => {
  const line = f => briefLines({ type: 'employer', name: 'Acme', detail: { funnel: f } }).find(l => l.kind === 'funnel')?.text;
  assert.equal(line({ first_touch: '2026-11-02', visited_after_touch: true, returned: true, tier: 'Warm accounts' }), 'Funnel: approached Nov 2 · visited after touch · returned · tier Warm accounts');
  assert.equal(line({ first_touch: '2026-11-02', visited_after_touch: false, returned: false, tier: null }), 'Funnel: approached Nov 2');
  assert.equal(line(null), undefined);
  forgetFunnel();
  const sb = fakeSupabase(seed());
  let reads = 0;
  const counting = { ...sb, from: tb => { if (tb === 'sales_funnel_tiers') reads++; return sb.from(tb); } };
  const a = await recentAccountFunnel(counting, B, { now: NOW });
  await recentAccountFunnel(counting, B, { now: NOW + 60e3 });
  assert.equal(reads, 1);
  await recentAccountFunnel(counting, B, { now: NOW + FUNNEL_MEMO_MS + 1 });
  assert.equal(reads, 2);
  assert.equal(a.rollup.approached, 6);
  forgetFunnel();
});

// ---- the polish: evidence, checks (A-3, A-6), clients outside (A12), the estimate (A-1, A-2), settings ----
import { saveCheck, saveModelSettings, loadModelSettings, audienceEstimate, POLISH_PENDING_ERROR, RANGE_RULES } from './accountFunnelRoutes.js';
import { undoFlow, FLOW_KINDS } from './flowEvents.js';
import { MEETING_LINE, CHECK_VERDICTS } from './accountFunnel.js';

test('audit: each step carries its evidence; a check is one Activity line; "not a meeting" leaves the company out of that count only, and Undo puts it back', async () => {
  const sb = fakeSupabase({ ...seed(), sales_flow_events: [], sales_settings: [], business_members: [{ business_id: B, user_id: U, role: 'owner', email: null, created_at: '2026-09-01T00:00:00Z' }], profiles: [{ id: U, email: null, display_name: 'Ana Owner' }] });
  const before = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  const broker = named(before.companies, 'Broker Co'), echo = named(before.companies, 'Echo'), beta = named(before.companies, 'Beta Co'), acme = named(before.companies, 'Acme');
  assert.deepEqual(broker.evidence.meeting, [{ source: 'logged', day: '2026-11-10', line: MEETING_LINE.logged }]);
  assert.deepEqual(echo.evidence.meeting.map(e => e.source), ['calendar', 'stage'], 'the weaker reason sorts after the stronger');
  assert.equal(echo.evidence.meeting[1].line, 'Stage is Meeting or later; no dated meeting found');
  assert.deepEqual(beta.evidence.replied, { day: '2026-11-06', kind: 'follow_up_question' });
  assert.deepEqual([beta.evidence.identified.day, acme.evidence.visited.day], ['2026-11-07', '2026-11-03']);
  assert.deepEqual(before.rollup.overlaps, { identified_returned: 0, meeting_visited: 0, replied_visited: 1 });
  assert.equal(/@/.test(JSON.stringify(before)) || JSON.stringify(before).includes('Pat Example'), false);
  assert.ok(FLOW_KINDS.includes('funnel_check'));
  assert.deepEqual(CHECK_VERDICTS.not_meeting, ['meeting']);

  assert.equal((await saveCheck(sb, { businessId: B, userId: U, body: { type: 'partner', id: G2, step: 'replied', verdict: 'not_meeting' } })).status, 400, 'a verdict must fit its step');
  assert.equal((await saveCheck(sb, { businessId: B, userId: U, body: { type: 'name', id: G2, step: 'meeting', verdict: 'looks_right' } })).status, 400);
  assert.equal((await saveCheck(sb, { businessId: B, userId: U, body: { type: 'partner', id: id(999), step: 'meeting', verdict: 'looks_right' } })).status, 404);
  const good = await saveCheck(sb, { businessId: B, userId: U, body: { type: 'employer', id: O3, step: 'meeting', verdict: 'looks_right' }, now: new Date(NOW) });
  assert.equal(good.status, 201);
  const not = await saveCheck(sb, { businessId: B, userId: U, body: { type: 'partner', id: G2, step: 'meeting', verdict: 'not_meeting' }, now: new Date(NOW + 1000) });
  assert.deepEqual(sb.db.sales_flow_events.map(e => [e.record_type, e.kind, e.meta.step, e.meta.verdict, e.text]), [['employer', 'funnel_check', 'meeting', 'looks_right', 'Funnel check · Meeting: looks right'], ['partner', 'funnel_check', 'meeting', 'not_meeting', 'Funnel check · Meeting: not a meeting']]);
  const after = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  const step = b => b.rollup.steps.find(s => s.key === 'meeting');
  assert.deepEqual([step(before).n, step(after).n, step(after).checked, after.rollup.excluded.meeting], [2, 1, 1, 1]);
  const out = named(after.companies, 'Broker Co');
  assert.deepEqual([out.meeting, out.meeting_found, out.checks.meeting.verdict, after.checkers[out.checks.meeting.by]], [false, true, 'not_meeting', 'Ana']);
  assert.equal(sb.db.sales_partner_events.length, seed().sales_partner_events.length, 'the touch itself is never changed');
  const undone = await undoFlow(sb, { businessId: B, eventId: not.body.event.id, byUser: U, now: new Date(NOW + 5000) });
  assert.equal(undone.status, 200);
  assert.equal(step((await loadAccountFunnel(sb, B, { now: NOW })).body).n, 2, 'Undo is a reversing event; the company counts again');
  // before the migration the table refuses the kind
  const refusing = { ...sb, from: tb => (tb === 'sales_flow_events' ? { ...sb.from(tb), insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: '23514', message: 'new row violates check constraint "sales_flow_events_kind_check"' } }) }) }) } : sb.from(tb)) };
  const pending = await saveCheck(refusing, { businessId: B, userId: U, body: { type: 'employer', id: O3, step: 'meeting', verdict: 'looks_right' } });
  assert.deepEqual([pending.status, pending.body.error], [503, POLISH_PENDING_ERROR]);
});

test('clients: a tracked client no approached company answers to is beside the funnel, never in it; the investor email counts it and names it only by the switch', async () => {
  const s = seed();
  s.sales_opportunities.push(b({ id: id(5), organization: 'Referral Co', apollo_account_id: null, domain: 'referral.test', stage: 'contract', client_status: 'signed', employees: null, employees_source: null, archived_at: null, source_kind: 'partner_referral', source_partner_id: null }));
  const sb = fakeSupabase({ ...s, sales_flow_events: [], sales_settings: [{ business_id: B, funnel_range_rule: 'none', funnel_investor_estimate: false, funnel_investor_name_clients: false }], sales_client_files: [] });
  const body = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  assert.deepEqual(body.outside_clients.map(c => [c.name, c.employees]), [['Referral Co', null]]);
  assert.equal(named(body.companies, 'Referral Co'), undefined);
  assert.equal(body.rollup.steps.find(x => x.key === 'client').n, 1, 'Echo, approached and a client, is the one inside');
  const inv = buildFunnelEmail(body, { version: 'investor' }), int = buildFunnelEmail(body, { version: 'internal' });
  assert.ok(inv.text.includes('Client (signed): 1 of 6 · + 1 signed client outside this funnel\n') && !inv.text.includes('Referral Co'));
  assert.ok(int.text.includes('+ 1 signed client outside this funnel (Referral Co)'));
  assert.equal((await saveModelSettings(sb, { businessId: B, body: { investor_name_clients: true } })).body.model_settings.investor_name_clients, true);
  assert.ok(buildFunnelEmail((await loadAccountFunnel(sb, B, { now: NOW })).body, { version: 'investor' }).text.includes('(Referral Co)'));
});

test('the estimate: none until an owner picks a rule; quartiles of the known sizes beside the counted floor, never added to it; off in the investor version unless switched on', async () => {
  const sb = fakeSupabase({ ...seed(), sales_flow_events: [], sales_settings: [{ business_id: B, funnel_range_rule: 'none', funnel_investor_estimate: false, funnel_investor_name_clients: false }], sales_client_files: [] });
  assert.deepEqual(RANGE_RULES, ['none', 'quartiles', 'apollo_bands']);
  const none = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  assert.equal(none.rollup.estimate, null);
  assert.equal(/estimate ·/.test(buildFunnelEmail(none, { version: 'internal' }).text), false);
  assert.equal((await saveModelSettings(sb, { businessId: B, body: { range_rule: 'halves' } })).status, 400);
  assert.equal((await saveModelSettings(sb, { businessId: B, body: { investor_estimate: 'yes' } })).status, 400);
  assert.equal((await saveModelSettings(sb, { businessId: B, body: { range_rule: 'quartiles' } })).status, 200);
  const q = (await loadAccountFunnel(sb, B, { now: NOW })).body, e = q.rollup.estimate;
  // known employer sizes 200, 1000, 46000 (Echo, Acme, MetLife); two of unknown size (Beta Co, Zeta Corp)
  assert.deepEqual([e.floor, e.known, e.unknown, e.each.low, e.each.high, e.low, e.high], [47900, 4, 1, 200, 1000, 48100, 48900]);
  assert.equal(q.rollup.audience.sum, 47900, 'the counted audience is unchanged');
  assert.equal(e.label, 'estimate · quartiles of the known sizes');
  assert.ok(buildFunnelEmail(q, { version: 'internal' }).text.includes('estimate · quartiles of the known sizes: 48,100 to 48,900 with the 1 employer of unknown size.'));
  assert.equal(/estimate ·/.test(buildFunnelEmail(q, { version: 'investor' }).text), false);
  await saveModelSettings(sb, { businessId: B, body: { investor_estimate: true } });
  assert.ok(/estimate ·/.test(buildFunnelEmail((await loadAccountFunnel(sb, B, { now: NOW })).body, { version: 'investor' }).text));
  assert.equal(audienceEstimate(q.companies, 'apollo_bands').unavailable, 'No Apollo size band is stored for the companies of unknown size');
  // before the migration: none, off, and a write says so
  const pend = { ...sb, from: tb => (tb === 'sales_settings' ? { ...sb.from(tb), select: cols => (/funnel_range_rule/.test(cols) ? { eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '42703', message: 'column sales_settings.funnel_range_rule does not exist' } }) }) } : sb.from(tb).select(cols)) } : sb.from(tb)) };
  assert.deepEqual(await loadModelSettings(pend, B), { range_rule: 'none', investor_estimate: false, investor_name_clients: false, pending: true });
  assert.deepEqual((await saveModelSettings(pend, { businessId: B, body: { range_rule: 'quartiles' } })).status, 503);
});

// ---- company-plan-v1 rulings 2, 3, 5: a client is a signed client; kind and vertical from the one code table ----
test('ruling 2: the Client step counts signed clients only; a verbal yes is a labelled count beside it - in the funnel or outside it - never summed, on the body and in both emails', async () => {
  const s = seed();
  s.sales_opportunities.find(o => o.id === O1).client_status = 'verbal_yes';
  s.sales_opportunities.find(o => o.id === O3).client_status = 'launched';
  s.sales_opportunities.push(b({ id: id(5), organization: 'Referral Co', apollo_account_id: null, domain: 'referral.test', stage: 'verbal', client_status: 'agreement_sent', employees: 50, employees_source: 'manual', archived_at: null }));
  const sb = fakeSupabase({ ...s, sales_flow_events: [], sales_settings: [{ business_id: B, funnel_range_rule: 'none', funnel_investor_estimate: false, funnel_investor_name_clients: false }], sales_client_files: [] });
  const { body } = await loadAccountFunnel(sb, B, { now: NOW });
  const by = Object.fromEntries(body.companies.map(c => [c.name, [c.client, c.verbal_yes]]));
  assert.deepEqual([by.Acme, by.Echo], [[false, true], [true, false]], 'a verbal yes is not a client; a launched client is a signed one');
  assert.equal(body.rollup.steps.find(x => x.key === 'client').n, 1);
  assert.deepEqual(body.clients, { signed: 1, verbal_yes: 2, verbal_yes_outside: 1, signed_outside: 0, verbal_words: '+ 2 verbal yes' });
  for (const version of ['internal', 'investor']) {
    const m = buildFunnelEmail(body, { version });
    assert.ok(m.text.includes('Client (signed): 1 of 6 · + 2 verbal yes\n'), `${version}: ${m.text.split('\n').find(l => l.startsWith('Client'))}`);
    assert.ok(!m.text.includes('outside this funnel'), 'a client that is not signed is not a client outside the funnel');
  }
  const none = await loadAccountFunnel(fakeSupabase({ ...seed(), sales_flow_events: [], sales_client_files: [] }), B, { now: NOW });
  assert.equal(none.body.clients.verbal_words, '', 'no verbal yes, no line');
});

test('rulings 3 + 5: the override wins, a partner reads its category, an employer reads hospitality from its Apollo industry or its cohort text; the funnel narrows to a vertical and to a first-touch year', async () => {
  const { kindOf, verticalOf, verticalLabel, VERTICALS, HOSPITALITY_INDUSTRIES } = await import('../../src/constants/verticals.js');
  assert.deepEqual([kindOf({ type: 'employer' }), kindOf({ type: 'target', targetKind: 'employer' }), kindOf({ type: 'target', targetKind: 'partner' }), kindOf({ type: 'target', category: '7. PEOs' }), kindOf({ type: 'partner' }), kindOf({ type: 'name' })], ['employer', 'employer', 'partner', 'partner', 'partner', 'other']);
  const cat = c => verticalOf({ kind: 'partner', category: c }).vertical;
  assert.deepEqual(['1. Enterprise Benefits Consultants', '4. Mid-Market Benefits Brokers', 'PEOs', 'Perk Marketplaces & Benefit Platforms', 'HR / Payroll / HRIS', 'Benefits Admin & Enrollment', 'Financial Wellness & EWA', 'Rental Rewards & Renter Platforms', 'Membership Orgs & Unions', 'Banks & Credit Unions', 'Wealth Managers', 'HR Research'].map(cat),
    ['brokers_consultants', 'brokers_consultants', 'peo_platforms', 'peo_platforms', 'peo_platforms', 'peo_platforms', 'peo_platforms', 'peo_platforms', 'membership', 'wealth_banks_credit_unions', 'wealth_banks_credit_unions', null]);
  for (const industry of HOSPITALITY_INDUSTRIES) assert.deepEqual(verticalOf({ kind: 'employer', industry: industry.toLowerCase() }), { vertical: 'hospitality', via: 'industry' });
  assert.deepEqual(verticalOf({ kind: 'employer', cohortText: 'Retail & Hospitality' }), { vertical: 'hospitality', via: 'cohort' });
  assert.deepEqual(verticalOf({ kind: 'employer', cohortText: 'Government', industry: 'software' }), { vertical: null, via: null }, 'only hospitality has an industry rule today');
  assert.deepEqual(verticalOf({ kind: 'employer', override: 'real_estate', industry: 'Hotels' }), { vertical: 'real_estate', via: 'typed' }, 'the typed override wins over both');
  assert.deepEqual([verticalOf({ kind: 'partner', industry: 'Hotels' }), verticalOf({ kind: 'partner', industry: 'Hotels', category: 'Benefits Brokers' }), verticalOf({ kind: 'partner', industry: 'Retail' })], [{ vertical: 'hospitality', via: 'industry' }, { vertical: 'brokers_consultants', via: 'category' }, { vertical: null, via: null }], 'campaign-tracking 2b K1: a partner is read by its category first, then by an industry rule its kind shares');
  assert.deepEqual([verticalLabel({ kind: 'employer', vertical: null }), verticalLabel({ kind: 'partner', vertical: null }), verticalLabel({ kind: 'other', vertical: null })], ['Employer · unclassified', 'Partner · other', 'Other · no record']);

  const s = seed();
  s.sales_opportunities.find(o => o.id === O1).apollo_firmographics = { industry: 'hotels' };
  s.sales_opportunities.find(o => o.id === O3).cohort = 'Hotel';
  s.sales_targets.find(t => t.id === T3).vertical = 'government';
  s.sales_targets.find(t => t.id === T1).suggested_category = '9. Membership Orgs & Unions';
  s.sales_goals.find(g => g.id === G2).category = '4. Mid-Market Benefits Brokers';
  const sb = fakeSupabase({ ...s, sales_flow_events: [], sales_client_files: [] });
  const all = (await loadAccountFunnel(sb, B, { now: NOW })).body;
  assert.deepEqual(Object.fromEntries(all.companies.filter(c => c.vertical).map(c => [c.name, [c.vertical, c.vertical_via]])), { Acme: ['hospitality', 'industry'], Echo: ['hospitality', 'cohort'], MetLife: ['government', 'typed'], 'Beta Co': ['membership', 'category'], 'Broker Co': ['brokers_consultants', 'category'] });
  const hosp = await loadAccountFunnel(sb, B, { now: NOW, vertical: 'hospitality' });
  assert.deepEqual([hosp.body.companies.map(c => c.name), hosp.body.rollup.approached, hosp.body.vertical], [['Acme', 'Echo'], 2, 'hospitality']);
  assert.equal((await loadAccountFunnel(sb, B, { now: NOW, vertical: 'crypto' })).status, 400);
  assert.ok(VERTICALS.length === 16);
  const year = await loadAccountFunnel(sb, B, { now: NOW, cohort: '2026' });
  assert.equal(year.body.rollup.approached, all.rollup.approached, 'every first touch of the fixture is in 2026');
  assert.equal((await loadAccountFunnel(sb, B, { now: NOW, cohort: '2027' })).body.rollup.approached, 0);
  assert.equal(cohortOf(accountFunnel(await loadAccountFunnelRows(sb, B)), '27'), null);
});
