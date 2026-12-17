// node --test api/sales/topVisiting.test.mjs  (react-scripts' Jest only runs src/)
// home-top-visiting-v1 (H27-H37) + dashboard-rev-v1 D3: every visiting company of the week by the gauge's own test -
// tier A, B, C, NQ, then the untiered, each by page views; partner track / outside the US never show; each row's
// figures, owner and touches. In-memory Supabase. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { rankVisiting, loadTopVisiting } from './topVisiting.js';
import { weekMeasures } from './weeklyTargets.js';
import { mergeSettings } from '../../src/utils/visitorMetrics.js';
import { SCORECARD_DEFAULTS } from '../../src/utils/weeklyTargets.js';

const THIS = '2026-12-07', NOW = Date.parse('2026-12-10T20:00:00Z');
let seq = 0;
// Two pulls: one before the week, one inside it that adds `views` page views.
const pulls = (key, name, views, over = {}) => [
  { id: ++seq, company_key: key, company_name: name, domain: `${key}.example`, pulled_on: '2026-12-04', visits_7d: 1, unique_visitors_7d: 10, matched_type: null, matched_id: null, ...over },
  { id: ++seq, company_key: key, company_name: name, domain: `${key}.example`, pulled_on: '2026-12-08', visits_7d: views, unique_visitors_7d: 10 + views, matched_type: null, matched_id: null, ...over },
];
const q = (key, tier, over = {}) => ({ key, name: key, tier, reason: tier === 'NQ' ? 'low_intent' : null, parts: { why: `size 1 · 1 active week 1 = 2`, size: { points: 1, employees: 1000, band: null }, people: { count: 0 } }, always_on: false, employees: 1000, ...over });
const inputs = (visits, qualItems, rows = {}) => ({
  rows: { opportunities: [], targets: [], partners: [], prospects: [], sequenced: [], events: [], todos: [], partnerEvents: [], outlook: [], notes: [], mailboxes: [], messages: [], calEvents: [], delivered: [], ...rows, visits },
  companies: [], stageLog: [], qualItems, daily: [], strategicPartners: [], visitorSettings: mergeSettings(), settings: SCORECARD_DEFAULTS, fortune500: { employers: new Set(), targets: new Set(), list: null },
});

test('order: A, B, C, NQ, then the untiered, each by page views - every visiting company; partner track and outside the US never show', () => {
  const visits = [
    ...pulls('b-small', 'B Small', 3), ...pulls('a-small', 'A Small', 2), ...pulls('a-big', 'A Big', 40), ...pulls('b-big', 'B Big', 90),
    ...pulls('c-big', 'C Big', 500), ...pulls('c-small', 'C Small', 1), ...pulls('nq', 'Not Qualified', 900), ...pulls('untiered', 'No Tier', 900),
    ...pulls('partner', 'Broker Co', 900), ...pulls('abroad', 'Abroad Co', 900), ...pulls('quiet', 'Quiet A', 0),
    { id: ++seq, company_key: 'first-pull', company_name: 'First Pull', domain: null, pulled_on: '2026-12-09', visits_7d: 70, unique_visitors_7d: 70, matched_type: null, matched_id: null },
  ];
  const quals = [q('b-small', 'B'), q('a-small', 'A'), q('a-big', 'A'), q('b-big', 'B'), q('c-big', 'C'), q('c-small', 'C'), q('nq', 'NQ'), q('partner', 'NQ', { reason: 'partner_kind' }), q('abroad', 'NQ', { reason: 'non_us' }), q('quiet', 'A'), q('first-pull', 'A')];
  const i = inputs(visits, quals), r = rankVisiting(i, THIS);
  assert.deepEqual(r.picked.map(p => [p.name, p.tier, p.page_views]), [['First Pull', 'A', 70], ['A Big', 'A', 40], ['A Small', 'A', 2], ['B Big', 'B', 90], ['B Small', 'B', 3], ['C Big', 'C', 500], ['C Small', 'C', 1], ['Not Qualified', 'NQ', 900], ['No Tier', null, 900]]);
  assert.equal(r.picked.length, r.n, 'every visiting company is a row');
  assert.equal(r.n, 9, 'seven tiered (a first pull adds its total), the NQ and the untiered one - partner track, outside the US and a week with no page view are not visiting');
  assert.equal(r.n, weekMeasures(i, THIS, { now: NOW }).high_intent_lives.detail.visiting_companies, 'the gauge\'s own count');
  assert.equal(r.last_pull, '2026-12-09');
  assert.deepEqual(r.picked[0].size, { points: 1, employees: 1000, band: null });
});

test('an NQ company is a row, after the tiered; no visiting company: none, with the last pull', () => {
  const few = rankVisiting(inputs([...pulls('a', 'Alpha', 4), ...pulls('nq', 'Not Qualified', 9)], [q('a', 'A'), q('nq', 'NQ')]), THIS);
  assert.deepEqual([few.n, few.picked.map(p => p.name)], [2, ['Alpha', 'Not Qualified']]);
  const none = rankVisiting(inputs(pulls('a', 'Alpha', 0), [q('a', 'A')]), THIS);
  assert.deepEqual(none, { n: 0, picked: [], last_pull: '2026-12-08' });
});

test('the rows: page views of the week, active weeks from the stored buckets, the identified count, the record with its owner, touches from touches.js', async () => {
  const B = 'tv-b1', OWNER = '11111111-1111-4111-8111-111111111111', O1 = '22222222-2222-4222-8222-222222222222', T1 = '33333333-3333-4333-8333-333333333333';
  const weekly = [{ week_start: '2026-11-20', count: 3 }, { week_start: '2026-11-27', count: 0 }, { week_start: '2026-12-04', count: 6 }];
  const visits = [
    ...pulls('hilton', 'Hilton', 12, { matched_type: 'employer', matched_id: O1, weekly, business_id: B, first_visit: null, last_visit: null, seen_to: null }),
    ...pulls('snap', 'Snap-on', 4, { matched_type: 'target', matched_id: T1, weekly: [{ week_start: '2026-12-04', count: 4 }], business_id: B, first_visit: null, last_visit: null, seen_to: null }),
    ...pulls('newco', 'Newco', 7, { weekly: [{ week_start: '2026-12-04', count: 7 }], business_id: B, first_visit: null, last_visit: null, seen_to: null }),
  ];
  const quals = [q('hilton', 'A', { parts: { why: 'size 2 · 2 active weeks 2 · identified people: 3 1 · decider 0 = 5', size: { points: 2, employees: null, band: '10k_plus' }, people: { points: 1, count: 3 } } }), q('snap', 'C'), q('newco', 'B')];
  const rows = {
    opportunities: [{ id: O1, organization: 'Hilton', apollo_account_id: 'acc-h', domain: 'hilton.example' }], targets: [{ id: T1, name: 'Snap-on', apollo_account_id: null, employer_id: null, domain: 'snap.example', source_note_id: null }],
    sequenced: [{ account_id: 'acc-n', name: 'Newco', employees: 900 }],
    delivered: [
      { apollo_message_id: 'm1', contact_id: 'c1', account_id: 'acc-h', mailbox: 'x', delivered_at: '2026-12-01T17:00:00Z', delivered_day: '2026-12-01' },
      { apollo_message_id: 'm2', contact_id: 'c2', account_id: 'acc-h', mailbox: 'x', delivered_at: '2026-12-02T17:00:00Z', delivered_day: '2026-12-02' },
      { apollo_message_id: 'm3', contact_id: 'c3', account_id: 'acc-n', mailbox: 'x', delivered_at: '2026-12-03T17:00:00Z', delivered_day: '2026-12-03' },
    ],
  };
  const sb = fakeSupabase({
    web_visits: visits, sales_settings: [{ business_id: B }], sales_people: [], sales_company_scores: [], sales_visit_qualifications: [],
    sales_opportunities: [{ id: O1, business_id: B, owner_user_id: OWNER }], sales_targets: [{ id: T1, business_id: B, owner_user_id: null }], sales_goals: [],
  });
  const body = await loadTopVisiting(sb, B, { inputs: inputs(visits, quals, rows), weekStart: THIS });
  assert.deepEqual([body.week_start, body.n, body.last_pull], [THIS, 3, '2026-12-08']);
  assert.deepEqual(body.rows.map(r => r.name), ['Hilton', 'Newco', 'Snap-on']);
  const [hilton, newco, snap] = body.rows;
  assert.deepEqual(hilton, { company_key: 'hilton', name: 'Hilton', tier: 'A', flag: null, why: '10,000+ staff · active 2 of 3 weeks · 3 identified people', page_views: 12, active_weeks: 2, weeks_total: 3, identified: 3, record: { type: 'employer', id: O1 }, owner_user_id: OWNER, touches: 2 });
  assert.deepEqual([snap.record, snap.owner_user_id, snap.touches, snap.identified, snap.active_weeks], [{ type: 'target', id: T1 }, null, 0, 0, 1]);
  assert.deepEqual([newco.record, newco.owner_user_id, newco.touches], [null, null, 1], 'no record: its Apollo emails are still counted, by name');
  assert.deepEqual([snap.why, newco.why], ['500+ staff · active 1 of 3 weeks · none identified', '500+ staff · active 1 of 3 weeks · none identified']);
  assert.ok(body.rows.every(r => !/size|decider|points|=/.test(r.why)), 'words only: no breakdown key, no points');
  assert.ok(body.rows.every(r => !/@/.test(JSON.stringify(r))));
});
