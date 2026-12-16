// node --test api/sales/mine.test.mjs  (react-scripts' Jest only runs src/)
// owners-and-verticals-v1 Stage 2: the hub's own pieces - what a member holds, the campaigns by family, the two enrol
// rules as facts (another owner inside the window; people emailed this week), the hygiene rows for a member and for the
// workspace, the Settings values with their defaults, and who may open whose hub. Invented rows, 0 network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { verticalTable, DEFAULT_VERTICALS } from '../../src/constants/verticals.js';
import { holdings, campaignRows, enrolFacts, enrolRules, memberHygiene, workspaceHygiene, loadMine, ENROL_DEFAULTS } from './mine.js';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const B = id(1), JACK = id(901), CY = id(902), SEIF = id(903);
const NOW = Date.parse('2026-12-11T20:00:00Z'), TODAY = '2026-12-11';
const table = verticalTable(DEFAULT_VERTICALS.map((d, i) => ({ ...d, id: id(100 + i), sort: i, play: d.key === 'hospitality' ? 'fix_and_push' : null })));
const vid = key => table.byKey.get(key).id;
const owners = { verticals: table, labels: { outbound: 'Outbound engine' },
  byVertical: new Map([[vid('hospitality'), { lead: CY, support: [JACK] }], [vid('real_estate'), { lead: SEIF, support: [] }]]),
  byResponsibility: new Map([['outbound', { lead: JACK, support: [CY] }]]) };

test('holdings: what a member leads and supports, verticals and responsibilities, with the typed label', () => {
  assert.deepEqual(holdings(owners, CY), { verticals: [{ key: 'hospitality', label: 'Hospitality', role: 'lead' }], responsibilities: [{ key: 'outbound', label: 'Outbound engine', role: 'support' }] });
  assert.deepEqual(holdings(owners, JACK).verticals, [{ key: 'hospitality', label: 'Hospitality', role: 'support' }]);
  assert.deepEqual(holdings(owners, id(999)), { verticals: [], responsibilities: [] });
});

const camp = (n, extra = {}) => ({ id: id(200 + n), name: `Campaign ${n}`, bucket_code: null, family: null, version: null, vertical: 'hospitality', vertical_word: 'Hospitality', engine_word: 'Outbound', status: 'live', verdict: 'keep_testing', verdict_word: 'Keep testing', owner: { id: CY, name: 'Cyrus' }, owner_typed: false,
  play: null, code_owner: null, metrics: { people: 200, replies: { n: 4 }, meetings: { n: 0 }, partial: false }, dictionary: { replies_per_100: { value: 2 } }, ...extra });
const C1 = camp(1, { bucket_code: 'HOS-PUSH-COLD-v1', family: 'HOS-PUSH-COLD', version: 1, play: 'fix_and_push', code_owner: 'CY' });
const C2 = camp(2, { bucket_code: 'HOS-PUSH-COLD-v2', family: 'HOS-PUSH-COLD', version: 2, play: 'fix_and_push', code_owner: 'CY', verdict: 'scale', verdict_word: 'Scale', metrics: { people: 300, replies: { n: 12 }, meetings: { n: 1 }, partial: false }, dictionary: { replies_per_100: { value: 4 } } });
const C3 = camp(3, { name: 'Hotel GMs autumn', metrics: { people: 107, replies: { n: 4 }, meetings: { n: 0 }, partial: true }, dictionary: { replies_per_100: { value: null } }, verdict: 'partial_history', verdict_word: 'Partial history' });
const C4 = camp(4, { name: 'RET-LEAD-COLD-v1 | JC | Shops', bucket_code: 'RET-LEAD-COLD-v1', family: 'RET-LEAD-COLD', version: 1, play: 'lead_now', code_owner: 'JC', vertical: 'retail', vertical_word: 'Retail' });
const C5 = camp(5, { name: 'HOS-LEAD-WARM-v1 | CL | Resorts', bucket_code: 'HOS-LEAD-WARM-v1', family: 'HOS-LEAD-WARM', version: 1, play: 'lead_now', code_owner: 'CL', owner: null });
const DRAFT = { id: id(290), name: 'HOS-HARVEST-VISIT-v1 | CY | Visitors', bucket_code: 'HOS-HARVEST-VISIT-v1', family: 'HOS-HARVEST-VISIT', version: 1, vertical: 'hospitality', vertical_word: 'Hospitality', engine_word: 'Visitor', status: 'draft', verdict: 'draft', verdict_word: 'Draft', play: 'harvest_inbound', code_owner: 'CY' };

test('campaigns by family: v1 and v2 side by side on one measure, the family reads its best version\'s verdict; a partial one says "n of n held"; a name with no code is a row of its own', () => {
  const rows = campaignRows([C1, C2, C3], [DRAFT]);
  assert.deepEqual(rows.map(r => [r.family, r.verdict_word, r.versions.map(v => `${v.version ? `v${v.version} ` : ''}${v.measure}`)]), [
    ['HOS-HARVEST-VISIT', 'Draft', ['v1 no send yet']],
    ['HOS-PUSH-COLD', 'Scale', ['v1 2 per 100', 'v2 4 per 100']],
    [null, 'Partial history', ['4 of 107 held']],
  ]);
  assert.deepEqual([rows[2].name, rows[2].code, rows[1].vertical_word, rows[1].engine_word], ['Hotel GMs autumn', null, 'Hospitality', 'Outbound']);
});

const rows = {
  opportunities: [{ id: id(301), organization: 'Harbor Inns', apollo_account_id: 'a1', domain: 'harbor.test' }, { id: id(302), organization: 'Quarry Hotels', apollo_account_id: 'a2', domain: 'quarry.test' }],
  targets: [], partners: [], prospects: [], partnerContacts: [], sequenced: [], messages: [], events: [], todos: [], partnerEvents: [], outlook: [], visits: [], notes: [],
  mailboxes: [{ mailbox_email: 'jack@x.test', user_id: JACK }, { mailbox_email: 'cy@x.test', user_id: CY }],
  delivered: [
    { apollo_message_id: 'm1', contact_id: 'p1', account_id: 'a1', mailbox: 'jack@x.test', delivered_at: '2026-12-07T18:00:00Z', delivered_day: '2026-12-07' },
    { apollo_message_id: 'm2', contact_id: 'p2', account_id: 'a1', mailbox: 'cy@x.test', delivered_at: '2026-12-08T18:00:00Z', delivered_day: '2026-12-08' },
    { apollo_message_id: 'm3', contact_id: 'p3', account_id: 'a1', mailbox: 'cy@x.test', delivered_at: '2026-12-09T18:00:00Z', delivered_day: '2026-12-09' },
    { apollo_message_id: 'm4', contact_id: 'p3', account_id: 'a1', mailbox: 'cy@x.test', delivered_at: '2026-12-10T18:00:00Z', delivered_day: '2026-12-10' },
    { apollo_message_id: 'm5', contact_id: 'p9', account_id: 'a2', mailbox: 'jack@x.test', delivered_at: '2026-10-01T18:00:00Z', delivered_day: '2026-10-01' },
    { apollo_message_id: 'm6', contact_id: 'p8', account_id: 'a2', mailbox: 'cy@x.test', delivered_at: '2026-12-10T18:00:00Z', delivered_day: '2026-12-10' },
  ],
};
const HARBOR = `employer:${id(301)}`, QUARRY = `employer:${id(302)}`;

test('the two enrol rules as facts: the latest touch by another member inside the window (never one\'s own, never an older one); the people emailed at a company since Monday, each once', () => {
  const f = enrolFacts(rows, { today: TODAY, now: NOW, days: 30 });
  assert.deepEqual(f.others(HARBOR, CY), { by: JACK, days: 4 });
  assert.deepEqual(f.others(HARBOR, JACK), { by: CY, days: 1 });
  assert.equal(f.others(QUARRY, CY), null, 'Jack\'s touch there is 71 days old: outside 30');
  assert.deepEqual(enrolFacts(rows, { today: TODAY, now: NOW, days: 90 }).others(QUARRY, CY), { by: JACK, days: 71 });
  assert.deepEqual([f.people(HARBOR), f.people(QUARRY), f.people('employer:nobody')], [3, 1, 0]);
  assert.deepEqual([f.owners(HARBOR).sort(), f.owners(QUARRY)], [[CY, JACK].sort(), [CY]]);
});

const hub = { campaigns: [C1, C2, C3, C4, C5], drafts: [DRAFT], initials: { CY, JC: JACK }, rows, verticals: table,
  companies: new Map([[C1.id, [{ key: HARBOR, name: 'Harbor Inns', vertical: 'hospitality' }, { key: 'name:mystery co', name: 'Mystery Co', vertical: null }]], [C2.id, [{ key: 'name:mystery co', name: 'Mystery Co', vertical: null }]]]),
  outlook_rows: [{ key: 'outlook:cy', name: 'Outlook · Cyrus', computed: true, owner: { id: CY, name: 'Cyrus' }, companies: 5, meetings: 0, opportunities: 0, signed: 0 }],
  lines: [{ id: id(401), name: 'Meetings', vertical: 'hospitality', vertical_word: 'Hospitality', owner: { id: JACK, name: 'Jack' }, lead: { id: CY, name: 'Cyrus' }, lead_is: 'lead is Cyrus', updated_at: 't1' }, { id: id(402), name: 'Clients', vertical: null, owner: { id: JACK, name: 'Jack' }, lead: null, lead_is: null }] };
const names = new Map([[JACK, 'Jack'], [CY, 'Cyrus'], [SEIF, 'Seif']]);

test('a member\'s hygiene: his sequences with no code, the companies of his campaigns with no vertical (each once), two owners inside the window, over the weekly cap, his Outlook touches - each a count with its rows', () => {
  const facts = enrolFacts(rows, { today: TODAY, now: NOW, days: 30 });
  const h = memberHygiene({ h: hub, user: CY, facts, rules: { other_owner_days: 30, people_per_week: 2 }, names });
  assert.deepEqual(h.map(x => [x.id, x.n]), [['no_code', 1], ['unclassified', 1], ['two_owners', 1], ['people_cap', 1], ['outlook', 5]]);
  assert.deepEqual([h[0].rows[0].name, h[0].note], ['Hotel GMs autumn', 'of 5 sequences']);
  assert.deepEqual(h[1].rows, [{ name: 'Mystery Co', note: 'in “Campaign 2”' }]);
  assert.deepEqual(h[2].rows, [{ name: 'Harbor Inns', note: 'Cyrus · Jack' }]);
  assert.deepEqual([h[3].label, h[3].rows[0].name, h[3].rows[0].note], ['Over 2 people emailed at one company this week', 'Harbor Inns', '3 people this week']);
  assert.equal(memberHygiene({ h: hub, user: CY, facts, rules: { other_owner_days: 30, people_per_week: 3 }, names })[3].n, 0, 'three is at the cap, not over it');
  assert.deepEqual(memberHygiene({ h: hub, user: SEIF, facts, rules: ENROL_DEFAULTS, names }).map(x => x.n), [0, 0, 0, 0, 0]);
});

test('the workspace\'s hygiene: verticals with no lead, plan lines whose owner is not the lead (with what "Use lead" needs), no code, code and owner disagree, a play that is not the vertical\'s, initials nobody answers to', () => {
  const h = workspaceHygiene({ h: hub, o: owners });
  assert.deepEqual(h.map(x => [x.id, x.n]), [['no_lead', 14], ['plan_lead', 1], ['no_code', 1], ['code_owner', 1], ['play', 2], ['initials', 1]]);
  assert.deepEqual(h[1].rows[0], { name: 'Hospitality · Meetings', note: 'owner Jack · lead is Cyrus', plan_goal: { id: id(401), lead: { id: CY, name: 'Cyrus' }, owner: { id: JACK, name: 'Jack' }, stamp: 't1' } });
  assert.deepEqual(h[3].rows, [{ name: 'RET-LEAD-COLD-v1 | JC | Shops', note: 'code says JC · owner Cyrus' }]);
  assert.deepEqual(h[4].rows.map(r => r.note), ['code says Lead now · Hospitality is Fix and push', 'code says Harvest inbound · Hospitality is Fix and push']);
  assert.deepEqual([h[5].rows, h[5].note], [[{ name: 'CL', note: '1 sequence files as “owner unknown”' }], 'CL']);
});

test('the Settings values: empty reads 30 days and 3 people; a typed value wins; a table without the columns reads the defaults', async () => {
  assert.deepEqual(await enrolRules(fakeSupabase({ sales_settings: [{ business_id: B }] }), B), { other_owner_days: 30, people_per_week: 3, typed: { other_owner_days: false, people_per_week: false } });
  assert.deepEqual(await enrolRules(fakeSupabase({ sales_settings: [{ business_id: B, enrol_other_owner_days: 14, enrol_people_per_week: 5 }] }), B), { other_owner_days: 14, people_per_week: 5, typed: { other_owner_days: true, people_per_week: true } });
  const missing = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '42703', message: 'column sales_settings.enrol_other_owner_days does not exist' } }) }) }) }) };
  assert.deepEqual((await enrolRules(missing, B)).other_owner_days, 30);
});

test('who opens whose hub: a member only their own (403 for another\'s), an unknown member is 404, an owner who is no member is asked to pick; the 403 and a malformed id answer before the hub\'s read', async () => {
  const db = fakeSupabase({ business_members: [[JACK, 'owner', 'Jack Zz'], [CY, 'member', 'Cyrus Yy']].map(([user_id, role, name], i) => ({ business_id: B, user_id, role, name, email: `m${i}@example.test`, created_at: `2026-09-0${i + 1}T00:00:00Z` })), profiles: [[JACK, 'Jack Zz'], [CY, 'Cyrus Yy']].map(([pid, display_name]) => ({ id: pid, display_name })) });
  const denied = await loadMine(db, B, { memberId: JACK, viewerId: CY, isOwner: false, now: NOW });
  assert.deepEqual([denied.status, denied.body.error], [403, 'A member opens their own hub; the workspace owner opens anyone’s']);
  assert.equal((await loadMine(db, B, { memberId: id(999), viewerId: JACK, isOwner: true, now: NOW })).status, 404);
  assert.equal((await loadMine(db, B, { memberId: 'not-an-id', viewerId: JACK, isOwner: true, now: NOW })).status, 404);
  const pick = await loadMine(db, B, { memberId: null, viewerId: id(777), isOwner: true, now: NOW });
  assert.deepEqual([pick.status, pick.body.member, pick.body.members.map(m => m.name)], [200, null, ['Jack', 'Cyrus']]);
  assert.equal((await loadMine(db, B, { memberId: null, viewerId: id(777), isOwner: false, now: NOW })).status, 404);
});
