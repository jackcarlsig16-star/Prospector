// node --test api/sales/visitorPeopleHistory.test.mjs  (react-scripts' Jest only runs src/)
// qualification-score-v2 Stage 1 - the people history: each role class (whole words; "president" never inside "vice
// president"), the pull's upsert (first_seen / last_seen / seen_runs), absence, the call ledger, the hand-list import,
// the typed person's write + event + Undo. In-memory Supabase, the fixture Apollo through the real allowlist (0 real
// calls); fixture people carry email / phone keys ON PURPOSE so the tests prove they never land. 0 network, 0 Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { installApolloFixture, apolloFixtureCalls } from './testing/apolloFixture.mjs';
import { CONFIG_V2, mergeConfigV2, roleClassifier, roleClassStamp, ROLE_CLASSES } from './qualificationV2.js';
import { runPeopleHistoryPull, importHandList, upsertHistory, addTypedPerson, mapIdentifiedPeople, identifiedPeopleRequest, historyState } from './visitorPeopleHistory.js';
import { undoFlow, listFlow } from './flowEvents.js';
import { VISITOR_ROLE } from './visitorPeopleMove.js';

const B = randomUUID(), U = randomUUID(), OPP = randomUUID(), GOAL = randomUUID();
const DAY1 = Date.parse('2026-12-16T18:00:00Z'), DAY2 = DAY1 + 864e5, DAY3 = DAY2 + 864e5;
const T = 'sales_visitor_people_history';
const person = (id, first, last, title, company, extra = {}) => ({ id, first_name: first, last_name_obfuscated: last, title, has_email: true, email: `${first}@secret.example`, phone_numbers: [{ raw_number: '+1 312 555 0100' }], organization: { name: company, primary_domain: `${company.toLowerCase().replace(/[^a-z]/g, '')}.example` }, ...extra });
const seed = (extra = {}) => ({
  sales_settings: [{ business_id: B, visitor_filters: null, qualification_rules: null, people_pull_pages: null }],
  sales_company_scores: [], sales_visit_qualifications: [], sales_people: [], partner_contacts: [], sales_opportunities: [{ id: OPP, business_id: B, organization: 'Acme Health' }],
  sales_targets: [], sales_goals: [{ id: GOAL, business_id: B, goal_type: 'partnership', name: 'Harbor Brokers' }], web_visits: [], sales_flow_events: [], [T]: [],
  ...extra,
});
const db = (extra, now = DAY1) => fakeSupabase(seed(extra), { now: () => now, unique: { [T]: r => `${r.business_id}|${r.company_key}|${r.person_key}` } });
const rows = async sb => (await sb.from(T).select('*').eq('business_id', B)).data;
const calls = () => apolloFixtureCalls.filter(c => c === 'POST /mixed_people/api_search').length;

test('role classes: one title per class, first match wins, whole words only', () => {
  const cls = roleClassifier();
  const cases = {
    NOT_INTENT: ['Clinical Recruiter', 'Professor of Finance', 'Director of Talent Acquisition', 'Student'],
    PARTNER_SIGNAL: ['Senior Loan Officer', 'Real Estate Agent', 'Operating Partner', 'VP Value Creation'],
    BUYER_HR: ['CHRO', 'Chief People Officer', 'VP, Human Resources', 'Director of Total Rewards', 'Benefits Manager', 'Head of People & Culture'],
    EXEC: ['President', 'CEO', 'Co-Founder', 'Chief Financial Officer', 'COO', 'Owner', 'Vice President of Finance', 'Treasurer', 'President & Vice President of Sales'],
    INFLUENCER_OTHER: ['Global Total Rewards Expert', 'HR Advisor', 'HR Business Partner', 'Chief of Staff', 'Director, Corporate Development', 'Head of Compliance'],
    EMPLOYEE: ['Vice President', 'Senior Vice President, Sales', 'Vice-President Operations', 'Software Engineer', 'HR Coordinator', 'HR Specialist', 'Executive Assistant to the CEO', 'Compliance Engineer', 'Director of Sales Strategy', '', null,
      'Shrine Keeper', 'Peoples Bank Teller', 'Ownership Analyst'],
  };
  for (const [want, titles] of Object.entries(cases)) for (const t of titles) assert.equal(cls(t), want, `${t} -> ${want}`);
  assert.deepEqual(Object.keys(cases), ROLE_CLASSES);
  assert.equal(cls('Software Engineer', { partnerCompany: true }), 'PARTNER_SIGNAL', 'a partner company\'s person is a partner signal');
  assert.equal(cls('Clinical Recruiter', { partnerCompany: true }), 'NOT_INTENT', 'NOT_INTENT is tried first');
});

test('config v2: a settings row\'s v2 lists merge under the code default and move the stamp', () => {
  assert.equal(mergeConfigV2(null), CONFIG_V2);
  const v1Only = mergeConfigV2({ version: 1, gate: {} });
  assert.deepEqual([v1Only.version, v1Only.window_days, v1Only.role_classes, roleClassStamp(v1Only)], ['v2', 90, CONFIG_V2.role_classes, roleClassStamp()], 'v1 keys at the top level are not v2\'s');
  const own = mergeConfigV2({ v2: { window_days: 60, role_classes: { exec: ['ceo'] } } });
  assert.equal(own.window_days, 60);
  assert.equal(own.version, 'v2');
  assert.deepEqual(own.role_classes.not_intent, CONFIG_V2.role_classes.not_intent);
  assert.equal(roleClassifier(own)('President'), 'EMPLOYEE');
  assert.notEqual(roleClassStamp(own), roleClassStamp());
  assert.match(roleClassStamp(), /^v2:[0-9a-f]{10}$/);
});

test('the request is the Stage 0 call-6 shape and the mapper reads names and titles only', () => {
  const r = identifiedPeopleRequest({ windowDays: 90, page: 2 });
  assert.deepEqual(r, { method: 'POST', path: '/mixed_people/api_search', body: { website_visitors_from_domains: ['homelover.ai', 'homelover.com'], website_visitors_people_from_domains: ['homelover.ai', 'homelover.com'], website_visitors_people_from_past: 90, per_page: 100, page: 2 } });
  const m = mapIdentifiedPeople({ people: [person('p1', 'Dana', 'Wh***', 'VP HR @Acme', 'Acme Health'), { id: 'p2', first_name: 'NoCompany' }, person('', 'NoId', 'X', 'CEO', 'Acme Health')] });
  assert.deepEqual(m, { people: [{ person_key: 'p1', company_key: 'acme health', company_name: 'Acme Health', first_name: 'Dana', last_name_initial: 'W', title: 'VP HR at Acme' }], skipped: 2 });
  assert.ok(!/@|secret|555/.test(JSON.stringify(m)));
});

test('the pull: two calls, an upsert, absence keeps last_seen, the ledger stops a 3rd call', async () => {
  const people = Array.from({ length: 120 }, (_, i) => person(`ap-${i}`, `First${i}`, `L${i}`, i === 0 ? 'Chief People Officer' : i === 1 ? 'President' : i === 2 ? 'Vice President' : 'Analyst', i < 3 ? 'Acme Health' : `Company ${i % 40}`));
  const fixture = { identified: people };
  installApolloFixture({}, null, null, fixture);
  const sb = db();
  const at0 = calls();
  const r1 = await runPeopleHistoryPull(sb, { businessId: B, now: DAY1 });
  assert.equal(r1.status, 200);
  assert.equal(calls() - at0, 2, '120 people = two pages = two calls, and no balance read');
  assert.equal(apolloFixtureCalls.filter(c => c.includes('api_profile')).length, 0);
  assert.deepEqual({ ran: r1.body.ran, calls: r1.body.calls, credits: r1.body.credits }, { ran: true, calls: 2, credits: 0 });
  assert.deepEqual({ people: r1.body.counts.people, added: r1.body.counts.added, total: r1.body.counts.apollo_total, partial: r1.body.counts.partial }, { people: 120, added: 120, total: 120, partial: false });
  assert.deepEqual([r1.body.counts.per_class.BUYER_HR, r1.body.counts.per_class.EXEC, r1.body.counts.per_class.EMPLOYEE], [1, 1, 118]);
  let all = await rows(sb);
  assert.equal(all.length, 120);
  assert.ok(all.every(r => r.first_seen === '2026-12-16' && r.last_seen === '2026-12-16' && r.seen_runs === 1 && r.source === 'apollo' && r.role_class_version === roleClassStamp()));
  assert.deepEqual(Object.keys(all[0]).filter(k => /mail|phone/i.test(k)), [], 'no email or phone key on a row');
  assert.ok(!/@|secret\.example|555 0100/.test(JSON.stringify(all)), 'no address or number in any value');
  assert.equal(all.find(r => r.person_key === 'ap-0').last_name_initial, 'L');

  // The same day again: the day's guard answers, no call. Forced: the day's two calls are spent, no call.
  const again = await runPeopleHistoryPull(sb, { businessId: B, now: DAY1 + 60e3 });
  assert.deepEqual([again.body.ran, calls() - at0], [false, 2]);
  const forced = await runPeopleHistoryPull(sb, { businessId: B, now: DAY1 + 120e3, force: true });
  assert.deepEqual([forced.body.ran, forced.body.reason, calls() - at0], [false, 'Today\'s 2 Apollo people calls are spent', 2]);

  // Day 2: ap-0 is gone from Apollo, ap-1 has a new title, one new person. The absent row is not touched.
  fixture.identified = [person('ap-1', 'First1', 'L1', 'Vice President', 'Acme Health'), person('ap-200', 'Nova', 'Z', 'CFO', 'Acme Health')];
  const before = { ...all.find(r => r.person_key === 'ap-0') };
  const r2 = await runPeopleHistoryPull(sb, { businessId: B, now: DAY2 });
  assert.deepEqual([r2.body.calls, r2.body.counts.people, r2.body.counts.added, r2.body.counts.seen_again], [1, 2, 1, 1]);
  all = await rows(sb);
  assert.equal(all.length, 121);
  assert.deepEqual(all.find(r => r.person_key === 'ap-0'), before, 'absent from the pull: last_seen, seen_runs and every other value stay');
  const p1 = all.find(r => r.person_key === 'ap-1');
  assert.deepEqual([p1.first_seen, p1.last_seen, p1.seen_runs, p1.title, p1.role_class], ['2026-12-16', '2026-12-17', 2, 'Vice President', 'EMPLOYEE']);
  assert.equal(historyState((await sb.from('sales_settings').select('*').eq('business_id', B).maybeSingle()).data).calls, 1);

  // Day 3: people_pull_pages 1 = one call, and the read says it is partial.
  fixture.identified = people;
  (await sb.from('sales_settings').update({ people_pull_pages: 1 }).eq('business_id', B));
  const at3 = calls();
  const r3 = await runPeopleHistoryPull(sb, { businessId: B, now: DAY3 });
  assert.deepEqual([calls() - at3, r3.body.calls, r3.body.counts.partial, r3.body.counts.people], [1, 1, true, 100]);
});

test('a list change re-computes every row\'s class through the stamp, seen or not', async () => {
  installApolloFixture({}, null, null, { identified: [person('ap-1', 'Ada', 'B', 'President', 'Acme Health')] });
  const sb = db({ [T]: [{ id: randomUUID(), business_id: B, company_key: 'old co', person_key: 'ap-9', first_name: 'Old', last_name_initial: 'T', title: 'Vice President', role_class: 'EXEC', role_class_version: 'v2:stale', first_seen: '2026-11-01', last_seen: '2026-11-01', seen_runs: 3, source: 'apollo', archived_at: null }] });
  const r = await runPeopleHistoryPull(sb, { businessId: B, now: DAY1 });
  assert.equal(r.body.counts.reclassed + r.body.hand_list.reclassed, 1);
  const old = (await rows(sb)).find(x => x.person_key === 'ap-9');
  assert.deepEqual([old.role_class, old.role_class_version, old.last_seen, old.seen_runs], ['EMPLOYEE', roleClassStamp(), '2026-11-01', 3]);
});

test('the hand list is imported once: filing day as first_seen, source hand_list, seen_runs 0; the pull then finds the same person on the row', async () => {
  const sp = (name, title, over) => ({ id: randomUUID(), business_id: B, name, title, source_kind: 'web_visit', company_name: null, opportunity_id: null, target_id: null, archived_at: null, created_at: '2026-10-28T20:00:00Z', ...over });
  const sb = db({
    sales_people: [sp('Dana White', 'Chief People Officer', { opportunity_id: OPP }), sp('Lee', 'Analyst', { company_name: 'Parked Co', created_at: '2026-11-12T20:00:00Z' }), sp('Gone Person', 'CEO', { company_name: 'Parked Co', archived_at: '2026-11-01T00:00:00Z' }),
      sp('Other Source', 'CEO', { company_name: 'Parked Co', source_kind: 'apollo' }), sp('No Company', 'CEO', {})],
    partner_contacts: [{ id: randomUUID(), business_id: B, goal_id: GOAL, name: 'Pat Broker', title: 'Account Executive', role_in_notes: VISITOR_ROLE, first_seen: '2026-11-13T20:00:00Z' }],
  });
  installApolloFixture({}, null, null, { identified: [person('ap-dana', 'Dana', 'Wh***', 'Chief People Officer', 'Acme Health')] });
  const r = await runPeopleHistoryPull(sb, { businessId: B, now: DAY1 });
  assert.deepEqual({ stored: r.body.hand_list.stored, added: r.body.hand_list.added, skipped: r.body.hand_list.skipped }, { stored: 4, added: 3, skipped: 1 });
  const all = await rows(sb);
  assert.equal(all.length, 3, 'the Apollo person joined the hand-list row instead of adding a second Dana');
  const dana = all.find(x => x.first_name === 'Dana'), lee = all.find(x => x.first_name === 'Lee'), pat = all.find(x => x.first_name === 'Pat');
  assert.deepEqual([dana.source, dana.company_key, dana.first_seen, dana.last_seen, dana.seen_runs, dana.last_name_initial, dana.role_class], ['hand_list', 'acme health', '2026-10-28', '2026-12-16', 1, 'W', 'BUYER_HR']);
  assert.deepEqual([lee.source, lee.first_seen, lee.last_seen, lee.seen_runs, lee.last_name_initial], ['hand_list', '2026-11-12', '2026-11-12', 0, null]);
  assert.deepEqual([pat.source, pat.first_seen, pat.role_class, pat.person_key.startsWith('hand:pc:')], ['hand_list', '2026-11-13', 'PARTNER_SIGNAL', true]);
  // Once: the next day's pull does not import again, and a direct second import adds nothing.
  const r2 = await runPeopleHistoryPull(sb, { businessId: B, now: DAY2 });
  assert.equal(r2.body.hand_list, null);
  const twice = await importHandList(sb, { businessId: B, config: CONFIG_V2, now: new Date(DAY2) });
  assert.equal(twice.added, 0);
  assert.equal((await rows(sb)).length, 3);
});

test('a failed first page writes nothing but the ledger', async () => {
  const sb = db();
  installApolloFixture({}, null, null, null);
  const r = await runPeopleHistoryPull(sb, { businessId: B, now: DAY1 });
  assert.equal(r.status, 502);
  assert.equal((await rows(sb)).length, 0);
  const st = historyState((await sb.from('sales_settings').select('*').eq('business_id', B).maybeSingle()).data);
  assert.ok(st.calls >= 1 && st.day === '2026-12-16' && !st.last_pull_on);
});

test('the typed person: the write, the event, the Undo', async () => {
  const sb = db({ web_visits: [{ id: randomUUID(), business_id: B, company_key: 'acme health inc', company_name: 'Acme Health Inc', matched_type: 'employer', matched_id: OPP }, { id: randomUUID(), business_id: B, company_key: 'woodland gourmet', company_name: 'Woodland Gourmet', matched_type: null, matched_id: null }] });
  const now = new Date(DAY1);
  for (const [body, error] of [
    [{ type: 'employer', id: OPP, name: '', title: 'COO', seen_on: '2026-12-14' }, /name/i],
    [{ type: 'employer', id: OPP, name: 'Sam Roe', title: '', seen_on: '2026-12-14' }, /title/i],
    [{ type: 'employer', id: OPP, name: 'Sam Roe', title: 'COO', seen_on: '2026-12-25' }, /today or earlier/],
    [{ type: 'employer', id: OPP, name: 'Sam Roe', title: 'COO', seen_on: 'Dec 14' }, /today or earlier/],
    [{ type: 'apollo', id: 'x', name: 'Sam Roe', title: 'COO', seen_on: '2026-12-14' }, /type must be/],
  ]) { const bad = await addTypedPerson(sb, { businessId: B, userId: U, body, now }); assert.equal(bad.status, 400); assert.match(bad.body.error, error); }
  assert.equal((await addTypedPerson(sb, { businessId: B, userId: U, body: { type: 'employer', id: randomUUID(), name: 'Sam Roe', title: 'COO', seen_on: '2026-12-14' }, now })).status, 404);
  assert.equal((await rows(sb)).length, 0);

  const r = await addTypedPerson(sb, { businessId: B, userId: U, body: { type: 'employer', id: OPP, name: 'Sam van Roe', title: 'COO', seen_on: '2026-12-14', email: 'sam@secret.example', phone: '+1 312 555 0100' }, now });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.person, { id: r.body.person.id, first_name: 'Sam', last_name_initial: 'R', title: 'COO', role_class: 'EXEC', first_seen: '2026-12-14', last_seen: '2026-12-14', source: 'typed' });
  const [row] = await rows(sb);
  assert.deepEqual([row.company_key, row.company_name, row.source, row.created_by, row.seen_runs, row.archived_at ?? null, row.person_key.startsWith('typed:')], ['acme health inc', 'Acme Health', 'typed', U, 0, null, true]);
  assert.ok(!/@|secret|555|van/i.test(JSON.stringify(row)), 'only the first name and one letter of the last are stored');
  const [ev] = await listFlow(sb, B, 'employer', OPP);
  assert.deepEqual([ev.id, ev.kind, ev.text, ev.by_user, ev.meta.history_id], [r.body.event.id, 'person_typed', 'Typed a visitor: Sam R. · COO · seen 2026-12-14', U, row.id]);

  const undone = await undoFlow(sb, { businessId: B, eventId: ev.id, byUser: U, now: new Date(DAY1 + 5e3) });
  assert.equal(undone.status, 200);
  const [after] = await rows(sb);
  assert.ok(after.archived_at, 'Undo archives the row; nothing is deleted');
  assert.equal((await undoFlow(sb, { businessId: B, eventId: ev.id, byUser: U, now: new Date(DAY1 + 6e3) })).status, 409);
  assert.deepEqual((await listFlow(sb, B, 'employer', OPP)).map(e => e.kind).sort(), ['person_typed', 'undo']);

  // A visitor card's id is the company key itself.
  const v = await addTypedPerson(sb, { businessId: B, userId: U, body: { type: 'visitor', id: 'woodland gourmet', name: 'Cher', title: 'Chief Financial Officer', seen_on: '2026-12-14' }, now });
  assert.deepEqual([v.status, v.body.person.last_name_initial, v.body.person.role_class], [200, null, 'EXEC']);
  assert.equal((await addTypedPerson(sb, { businessId: B, userId: U, body: { type: 'visitor', id: 'nobody', name: 'Cher', title: 'CFO', seen_on: '2026-12-14' }, now })).status, 404);
});

test('upsertHistory: a second sighting on the same day counts once', async () => {
  const sb = db();
  const p = [{ person_key: 'a', company_key: 'k', company_name: 'K', first_name: 'A', last_name_initial: 'B', title: 'CEO' }];
  await upsertHistory(sb, { businessId: B, people: p, source: 'apollo', today: '2026-12-16', config: CONFIG_V2, countRun: true });
  await upsertHistory(sb, { businessId: B, people: p, source: 'apollo', today: '2026-12-16', config: CONFIG_V2, countRun: true });
  assert.equal((await rows(sb))[0].seen_runs, 1);
});
