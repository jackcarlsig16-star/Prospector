// node --test api/sales/funnelInOut.test.mjs
// funnel-in-out-v1 F1: Home › Funnel's one read over a fixture - the four "where the two meet" buckets sum to the
// visiting count, a measured rate and a model rate never share a tag and the model rates are the targets file's own
// column ratios, the lives stages come from the stored tiers, "new this week" is a first visit, the scorecard's
// meeting reader fills the box, Who narrows by mailbox and record owner. In-memory Supabase. 0 network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { loadFunnelInOut, modelRates, meetBucket, windowOf, MEASURED, MODEL, MEET_KEYS, APOLLO_DEALS } from './funnelInOut.js';
import { GAP_KINDS } from './funnelGaps.js';
import { TARGET_KEYS } from '../../src/utils/weeklyTargets.js';

const B = '00000000-0000-4000-8000-0000000000b1';
const NOW = Date.parse('2026-12-10T20:00:00Z');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const O1 = id(1), O2 = id(2), T1 = id(11), U1 = id(91), U2 = id(92);
const b = r => ({ business_id: B, ...r });
let seq = 100;
const pull = (key, name, day, total, over = {}) => b({ id: id(++seq), company_key: key, company_name: name, domain: `${key}.test`, pulled_on: day, seen_from: day, seen_to: day, matched_type: null, matched_id: null, first_visit: null, last_visit: day, visits_7d: 1, unique_visitors_7d: total, ...over });
const twice = (key, name, first, over = {}) => [pull(key, name, '2026-11-10', 5, { first_visit: first, ...over }), pull(key, name, '2026-11-12', 9, { first_visit: first, ...over })];
const score = (n, key, tier, employees, reason = null) => b({ company_type: 'target', company_id: id(200 + n), components: { meta: { name: key } }, duplicate_of: null, qual_tier: tier, qual_points: 4, qual_parts: { company_key: key, size: { employees }, repeat: { weeks: n }, people: { count: 0 } }, qual_reason: reason, qual_always_on: false, qual_computed_at: '2026-12-09T10:00:00Z' });
const target = (week, label, quarter, over = {}) => b({ id: id(++seq), week_start: week, label, quarter, ...Object.fromEntries(TARGET_KEYS.map(k => [k, null])), ...over });
const PLAN = { qualified_lives_visiting: 1000, high_intent_lives: 220, lives_in_first_meetings: 154, lives_signed_direct: 50, lives_signed_strategic: 10, lives_signed_total: 60, registered_users: 3 };

const seed = () => ({
  sales_opportunities: [
    b({ id: O1, organization: 'Alpha', apollo_account_id: 'a1', domain: 'alpha.test', stage: 'proposal_pilot', client_status: null, employees: 10000, archived_at: null, owner_user_id: U1 }),
    b({ id: O2, organization: 'Bravo', apollo_account_id: 'a2', domain: 'bravo.test', stage: 'contacted', client_status: null, employees: 5000, archived_at: null, owner_user_id: U2 }),
  ],
  sales_targets: [b({ id: T1, name: 'Charlie', apollo_account_id: null, employer_id: null, domain: 'charlie.test', source_note_id: null, employees: 2000, owner_user_id: U2 })],
  sales_goals: [],
  sales_mailbox_owners: [b({ mailbox_email: 'one@box.test', user_id: U1 }), b({ mailbox_email: 'two@box.test', user_id: U2 })],
  sales_email_delivered: [
    b({ apollo_message_id: 'm1', contact_id: 'c1', account_id: 'a1', mailbox: 'one@box.test', delivered_at: '2026-11-01T17:00:00Z', delivered_day: '2026-11-01' }),
    b({ apollo_message_id: 'm2', contact_id: 'c2', account_id: 'a2', mailbox: 'two@box.test', delivered_at: '2026-11-20T17:00:00Z', delivered_day: '2026-11-20' }),
    b({ apollo_message_id: 'm3', contact_id: 'c2', account_id: 'a2', mailbox: 'two@box.test', delivered_at: '2026-12-08T17:00:00Z', delivered_day: '2026-12-08' }),
  ],
  microsoft_messages: [b({ id: id(40), graph_id: 'g1', internet_message_id: 'i1', user_id: U2, occurred_at: '2026-11-05T17:00:00Z', external_domains: ['charlie.test'], direction: 'sent' })],
  microsoft_events: [b({ id: id(41), graph_id: 'e1', ical_uid: 'ical-1', external_domains: ['bravo.test'], start_at: '2026-11-25T18:00:00Z', is_cancelled: false })],
  web_visits: [
    ...twice('alpha', 'Alpha', '2026-11-09', { matched_type: 'employer', matched_id: O1 }),
    ...twice('bravo', 'Bravo', '2026-11-09', { matched_type: 'employer', matched_id: O2 }),
    ...twice('charlie', 'Charlie', '2026-11-09', { matched_type: 'target', matched_id: T1 }),
    pull('delta', 'Delta', '2026-11-12', 2, { first_visit: '2026-11-11' }),
    ...twice('echo', 'Echo', '2026-11-09'),
    pull('fresh', 'Fresh', '2026-12-09', 3, { first_visit: '2026-12-08' }),
  ],
  sales_company_scores: [score(3, 'alpha', 'A', 10000), score(2, 'bravo', 'B', 5000), score(1, 'charlie', 'C', 2000), score(1, 'delta', 'NQ', null, 'low_intent'), score(1, 'echo', 'A', 90000, 'non_us'), score(1, 'fresh', 'B', 3000)],
  sales_weekly_targets: [
    target('2026-12-07', 'Ramp', 'Dec 2026', { emails_delivered: 300, first_meetings: 2 }),
    target('2027-01-04', 'W1', 'Q1 2027', { ...PLAN, emails_delivered: 300, first_meetings: 4, lives_to_date: 60 }),
    target('2027-01-11', 'W2', 'Q1 2027', { ...PLAN, emails_delivered: 600, first_meetings: 5, lives_to_date: 120 }),
    target('2027-04-05', 'W14', 'Q2 2027', { emails_delivered: 600, first_meetings: 3, lives_to_date: 900 }),
  ],
  business_members: [b({ user_id: U1, role: 'owner', email: null, created_at: '2026-01-01T00:00:00Z' }), b({ user_id: U2, role: 'member', email: null, created_at: '2026-01-02T00:00:00Z' })],
  profiles: [{ id: U1, email: null, display_name: 'One Example' }, { id: U2, email: null, display_name: 'Two Example' }],
});
const read = async (opts = {}) => { const r = await loadFunnelInOut(fakeSupabase(seed()), B, { now: NOW, ...opts }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const bucket = (d, k) => d.boxes.meet.buckets.find(x => x.key === k);

test('the window: 7w and pace are the seven closed Mon-Sun weeks, week is this week to date', () => {
  assert.deepEqual(windowOf('7w', '2026-12-10'), { key: '7w', from: '2026-10-19', to: '2026-12-06', weeks: 7, closed: true });
  assert.deepEqual(windowOf('pace', '2026-12-10'), { key: 'pace', from: '2026-10-19', to: '2026-12-06', weeks: 7, closed: true });
  assert.deepEqual(windowOf('week', '2026-12-10'), { key: 'week', from: '2026-12-07', to: '2026-12-10', weeks: 1, closed: false });
});

test('where the two meet: four buckets, one company in exactly one, summing to the visiting count', async () => {
  const d = await read();
  assert.equal(d.boxes.visiting.n, 4, 'Alpha, Bravo, Charlie stepped up; Delta’s one pull is its first, which adds its total; Echo is outside the US; Fresh came after the window');
  assert.equal(d.boxes.visiting.added_views, undefined, 'one test, no second count beside it');
  assert.deepEqual(d.boxes.meet.buckets.map(x => x.key), MEET_KEYS);
  assert.deepEqual(d.boxes.meet.buckets.map(x => x.companies), [1, 1, 1, 1]);
  assert.equal(d.boxes.meet.buckets.reduce((n, x) => n + x.companies, 0), d.boxes.visiting.n);
  assert.equal(bucket(d, 'emailed_then_visited').lives, 10000, 'Alpha: a sequence email on Nov 1, first visit Nov 9');
  assert.equal(bucket(d, 'visited_then_followed').lives, 5000, 'Bravo: first visit Nov 9, first email Nov 20');
  assert.equal(bucket(d, 'outlook').lives, 2000, 'Charlie: its first touch is an Outlook email');
  assert.equal(bucket(d, 'not_emailed').companies, 1, 'Delta: no outreach touch');
  assert.equal(meetBucket({ company: null }), 'not_emailed');
  assert.equal(meetBucket({ first: '2026-11-09', company: { first_touch: '2026-11-09', first_touch_kind: 'email', first_touch_sequence: true } }), 'emailed_then_visited', 'the same day reads as emailed first');
});

test('measured and model never share a tag; a model rate is the plan file’s own column ratio', async () => {
  const d = await read();
  assert.deepEqual(d.rates.map(r => r.tag), [MEASURED, MODEL, MODEL, MODEL]);
  assert.equal(d.rates[0].parts[0].rate, 3 / 4);
  assert.equal(d.rates[0].parts[1].rate, 15000 / 17000);
  assert.equal(d.rates[1].rate, (154 * 2) / (220 * 2));
  assert.equal(d.rates[2].rate, 100 / 308);
  assert.equal(d.rates[3].rate, 6 / 120);
  assert.deepEqual(modelRates([]).meet, { rate: null, weeks: 0 }, 'no file, no rate');
  assert.deepEqual(d.rates[1].actual, { n: 1, d: 2, text: 'high-intent companies have had a first meeting' });
  assert.equal(d.rates[3].actual, null);
  const src = fs.readFileSync(new URL('./funnelInOut.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /0\.\d+|\d+ ?%/, 'no rate, share or percentage is typed into the code');
});

test('the lives table: stages 1-2 from the stored tiers with companies beside lives, 3-5 the model on top of them, the rule between', async () => {
  const d = await read(), [q, hi, meet, sign, reg] = d.lives.rows;
  assert.deepEqual([q.key, hi.key, meet.key, sign.key, reg.key], ['qualified', 'high_intent', 'first_meetings', 'sign', 'registered']);
  assert.deepEqual([q.lives, q.companies, q.tag], [17000, 3, MEASURED], 'tiers A, B and C');
  assert.deepEqual([hi.lives, hi.companies, hi.tag], [15000, 2, MEASURED], 'tiers A and B');
  assert.deepEqual(hi.active_weeks, { min: 3, companies: 1, lives: 10000, headcount_unknown: 0 });
  assert.equal(d.lives.model_from, 'first_meetings');
  assert.deepEqual([meet.tag, sign.tag, reg.tag], [MODEL, MODEL, MODEL]);
  assert.ok(Math.abs(meet.lives - 10500) < 1e-6);
  assert.ok(Math.abs(sign.lives - 10500 * (100 / 308)) < 1e-6);
  assert.deepEqual(meet.actual, { lives: 5000, companies: 1, headcount_unknown: 0 }, 'Bravo met in the window');
  assert.equal(q.a_week, 17000 / 7);
  assert.equal(q.pace, null, 'the file’s row for this week carries no lives figure');
  assert.equal((await read({ window: 'pace' })).lives.scale, 'pace');
});

test('new this week = a company whose first visit falls in the week; the 7-week pace is the same read over the closed weeks', async () => {
  const d = await read(), line = k => d.outputs.find(x => x.key === k);
  assert.deepEqual([line('new_high_intent_lives').value, line('new_high_intent_lives').companies], [3000, 1], 'Fresh: first visit Dec 8, tier B');
  assert.equal(line('new_qualified_lives').value, 3000);
  assert.equal(line('new_high_intent_lives').pace.a_week, 15000 / 7);
  assert.equal(d.boxes.visiting.fresh.companies, 4);
  const w = await read({ window: 'week' });
  assert.equal(w.boxes.visiting.n, 1, 'this week: Fresh alone');
  assert.equal(w.boxes.emails.n, 1);
});

test('the boxes: the scorecard’s meeting reader, deals past Meeting, customers and the file’s own targets', async () => {
  const d = await read(), x = d.boxes;
  assert.equal(x.emails.n, 2);
  assert.deepEqual(x.emails.next_target, { from: '2027-01-11', value: 600 });
  assert.equal(x.emails.per_meeting, 2);
  assert.deepEqual([x.meetings.n, x.meetings.to_date, x.meetings.last, x.meetings.apollo, x.meetings.target_now], [1, 1, '2026-11-25', APOLLO_DEALS, 2]);
  assert.deepEqual(x.meetings.peak, { value: 5, label: 'W2', week_start: '2027-01-11' });
  assert.deepEqual([x.deals.n, x.deals.lives, x.deals.undated], [1, 10000, 1], 'Alpha at Proposal/Pilot');
  assert.deepEqual([x.customers.n, x.customers.covered_lives], [0, 0]);
  assert.deepEqual(x.customers.q1, { value: 120, label: 'W2', week_start: '2027-01-11' }, 'the Q1-end row’s Covered lives to date');
  assert.equal(x.customers.year.value, 900);
  assert.equal(d.inputs.find(i => i.key === 'emails_delivered').value, 1);
  assert.deepEqual(d.inputs.find(i => i.key === 'high_intent_emailed'), { key: 'high_intent_emailed', label: 'High-intent employers emailed', value: 2, of: 2, lives_share: 1, window: '7w' });
});

test('the gaps ride the same read, without the inconsistent-visits list', async () => {
  const d = await read();
  assert.deepEqual(Object.keys(d.gaps.lists), GAP_KINDS);
  assert.ok(!GAP_KINDS.includes('inconsistent') && !('inconsistent' in d.gap_words));
  assert.equal(d.rollup.approached, 3);
  assert.doesNotMatch(JSON.stringify(d), /@|distinct_visitors/);
});

test('who: one member’s emails and the companies and visits on their records; a stranger and a bad window are refused', async () => {
  const d = await read({ who: U1 });
  assert.deepEqual(d.who, { id: U1, name: 'One' });
  assert.equal(d.boxes.emails.n, 1);
  assert.equal(d.boxes.visiting.n, 1, 'Alpha is on a record One owns');
  assert.equal(d.rollup.approached, 3, 'the gaps stay the workspace’s');
  assert.equal((await loadFunnelInOut(fakeSupabase(seed()), B, { who: id(99), now: NOW })).status, 400);
  assert.equal((await loadFunnelInOut(fakeSupabase(seed()), B, { window: 'year', now: NOW })).status, 400);
});
