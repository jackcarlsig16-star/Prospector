// node --test api/sales/accountFunnel.test.mjs
// audience-funnel-v1 Stage 1: the one account funnel over a fixture - first touch is an outreach touch of ours only
// (never an open, a done to-do, a note or a stage move), visits before it are kept apart, returned = 2+ weeks, a row
// with more visitors than visits is flagged and never summed, the audience leaves unknown headcounts out and says how
// many, partners are a separate reach line, one name on two records is one company, the meeting reader's three
// sources, typed / observed / model never share a label, no constant percentage in the code, no address in any output;
// the Q3 planner; the route, the tier writes, the snapshot and its job; Scout's intent. Invented companies, ids only.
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
import { salesIntents, salesReads, isAccountFunnel } from './scoutIntents.js';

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
  assert.deepEqual(R.audience, { sum: 47200, companies: 5, known: 3, unknown: 2 });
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
  assert.equal(R.gaps.audience_unknown, 2);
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
  assert.equal(SUGGESTED_TIERS.length, 7);
  assert.ok(SUGGESTED_TIERS.every(t => t.likelihood_pct === null), 'the suggested shapes carry no likelihood');
  assert.deepEqual(SUGGESTED_TIERS.filter(t => !t.enabled).map(t => t.tier), ['3+ distinct visitors']);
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
  const files = ['api/sales/accountFunnel.js', 'api/sales/funnelTiers.js', 'api/sales/accountFunnelRoutes.js', 'api/sales/outreachRecords.js', 'supabase/migrations/20261202_audience_funnel_v1_stage1.sql'];
  for (const f of files) {
    const text = fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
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
  assert.equal(r.body.suggested_tiers.length, 7);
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

test('T7: Scout reads the account funnel for its four asks and names one company when asked', async () => {
  for (const q of ['how many accounts have we approached', 'what audience have we reached', 'which accounts returned to the site after we emailed them', "Hilton's funnel"]) assert.equal(isAccountFunnel({ q }), true, q);
  for (const q of ['show me the referral funnel', 'how are our emails doing this month', 'who visited yesterday', 'my top targets']) assert.equal(isAccountFunnel({ q }), false, q);
  const intent = salesIntents.find(i => i.id === 'account_funnel');
  const sb = fakeSupabase(seed());
  const real = salesReads.loadAccountFunnel;
  let calls = 0;
  salesReads.loadAccountFunnel = async (...a) => { calls++; return loadAccountFunnel(...a); };
  try {
    const all = await intent.run(sb, { businessId: B, now: NOW, ask: { q: 'what audience have we reached', company: [] } });
    assert.equal(all.read, 'goals/account-funnel?cohort=all');
    assert.match(all.items[0].text, /companies approached 6 · employer audience 47,200 employees over 3 companies \(2 with unknown headcount left out\) · partner reach \(channel, kept apart\) 5,000/);
    assert.ok(all.items.some(i => i.title === 'Acme' && /returned to the site/.test(i.text)));
    assert.match(all.items[all.items.length - 1].text, /No likelihood is shown until an owner types the tiers/);
    const one = await intent.run(sb, { businessId: B, now: NOW, ask: { q: "Acme's funnel", company: ['acme'] } });
    assert.equal(one.items.length, 1);
    assert.match(one.items[0].text, /Acme · approached 2026-11-02 \(email\) · 1 touch · employees 1,000 · visited after touch on 2 days in 2 weeks · returned · on the site before we reached out/);
    assert.equal(calls, 2);
    assert.equal(/@/.test(JSON.stringify([all, one])), false);
  } finally { salesReads.loadAccountFunnel = real; }
});
