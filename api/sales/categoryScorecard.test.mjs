// category-scorecard-v1 Stage 2 + 4b - node --test api/sales/categoryScorecard.test.mjs
// The widened accounts pull, the Apollo list read, the category reader (by channel since REVISION 4), the Monday second pass, the targets import and
// the export. No network (fetch is a stub), no real database (fakeSupabase).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import * as accounts from './adapters/accounts.js';
import { CallCapError } from './apolloClient.js';
import { planListRead, runListRead, listsRanToday, readListsNow, listReads, accountLists } from './apolloLists.js';
import { undoFlow } from './flowEvents.js';
import { planFills } from './verticalFill.js';
import { forgetVerticals } from './verticals.js';
import {
  categoryFacts, loadCategoryWeek, categoryBody, categoryReads, writeCategoryActuals, planTargetsImport, actTargetsImport, undoTargetsImport,
  exportCategoryScorecard, loadCategoryScorecard, saveStart, mondayCategories, loadStart, syncDerivedChannels,
} from './categoryScorecard.js';
import { buildMondayEmail } from './teamEmails/mondayEmail.js';
import { verticalTable, DEFAULT_VERTICALS } from '../../src/constants/verticals.js';
import { SCORECARD_DEFAULTS } from '../../src/utils/weeklyTargets.js';
import { mondaysOfMonth, readCategoryTargetsCsv, channelTable, channelsOf, signingChannels, inTwoLine, CATEGORY_MEASURES, EXPORT_HEADER, UNCATEGORISED } from '../../src/utils/categoryScorecard.js';

const B = '00000000-0000-4000-8000-0000000000b1', U = '00000000-0000-4000-8000-0000000000a1';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = Date.parse('2027-02-10T18:00:00Z'); // a Wednesday; this week = 2027-02-08, the closed week = 2027-02-01

// ── the widened accounts pull ──────────────────────────────────────────────────────────────────────────────────────
const withApollo = async (totalPages, run) => {
  const real = globalThis.fetch, key = process.env.APOLLO_API_KEY, calls = [];
  process.env.APOLLO_API_KEY = 'test-key';
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body); calls.push(body.page);
    return new Response(JSON.stringify({ accounts: Array.from({ length: 100 }, (_, i) => ({ id: `a${body.page}-${i}`, name: 'Co', domain: 'co.test', organization_id: 'o1', label_ids: ['L1'], account_stage_id: 's1', phone: '555 010 0199', raw_address: '1 Main St', contact_campaign_status_tally: { active: 1 }, contact_emailer_campaign_ids: ['seq1'] })), pagination: { total_pages: totalPages, total_entries: totalPages * 100 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try { return await run(calls); } finally { globalThis.fetch = real; if (key == null) delete process.env.APOLLO_API_KEY; else process.env.APOLLO_API_KEY = key; }
};

test('accounts pull: paged to the end (18 pages = 18 calls), label_ids + account_stage_id + organization_id kept, no phone or address', async () => {
  await withApollo(18, async calls => {
    const ctx = { callCounter: { count: 0, max: 50 }, endpointCounts: {} };
    const records = await accounts.fetchRecords(ctx);
    assert.deepEqual([records.length, calls.length, ctx.callCounter.count, ctx.accountsPull.truncated], [1800, 18, 18, false]);
    assert.deepEqual(Object.keys(records[0]).sort(), ['account_stage_id', 'contact_campaign_status_tally', 'contact_emailer_campaign_ids', 'domain', 'id', 'label_ids', 'name', 'num_contacts', 'organization_id']);
    assert.deepEqual(accounts.toMetrics(records, '2027-02-10', { ...ctx, sequenceCohortById: { seq1: 'Hospitality' } }).rows.map(r => [r.metric_key, r.dim_value, r.value]), [['accounts_total', 'all', 1800], ['companies_in_cadence', 'all', 1800], ['companies_in_cadence', 'Hospitality', 1800]]);
  });
});

test('accounts pull: stops at the declared cap of 25 pages and says so; the run cap still stops a call past it', async () => {
  await withApollo(30, async calls => {
    const ctx = { callCounter: { count: 0, max: 50 }, endpointCounts: {} };
    const records = await accounts.fetchRecords(ctx);
    assert.deepEqual([accounts.ACCOUNTS_MAX_PAGES, records.length, calls.length, ctx.accountsPull.pages, ctx.accountsPull.total_pages, ctx.accountsPull.truncated], [25, 2500, 25, 25, 30, true]);
    assert.match(accounts.toMetrics(records, '2027-02-10', ctx).missing[0], /read 25 of 30 pages \(cap 25\) - 2500 of 3000 accounts/);
    await assert.rejects(accounts.fetchRecords({ callCounter: { count: 0, max: 3 }, endpointCounts: {} }), CallCapError);
  });
});

// ── the list read ──────────────────────────────────────────────────────────────────────────────────────────────────
const VROWS = [
  { key: 'healthcare', label: 'Healthcare', short_code: 'HLT', kind: 'employer', apollo_label_ids: ['L-HLT'], channel_key: 'ch_direct_under_500' },
  { key: 'retail', label: 'Retail', short_code: 'RET', kind: 'employer', apollo_label_ids: ['L-RET'], channel_key: 'ch_direct_under_500' },
  { key: 'brokers_consultants', label: 'Brokers & consultants', short_code: 'BRK', kind: 'partner', apollo_label_ids: ['L-BRK'], lives_via_channel: 400, channel_key: 'ch_brokers' },
  { key: 'peo_platforms', label: 'PEOs & platforms', short_code: 'MKP', kind: 'partner', apollo_label_ids: ['L-PEO', 'L-PLT'] },
  { key: 'tech', label: 'Tech', short_code: 'TEC', kind: 'employer', apollo_label_ids: [] },
];
const LABELS = [['L-HLT', 'HLT-JC-MASTER'], ['L-RET', 'RET-JC-MASTER'], ['L-BRK', 'PTR-BRK'], ['L-PEO', 'PTR-PEO'], ['L-PLT', 'PTR-PLT'], ['L-X', 'Web visitors']].map(([lid, name]) => ({ id: lid, name, count: 1 }));
const acct = (aid, name, domain, label_ids, organization_id = null) => ({ id: aid, name, domain, label_ids, organization_id, account_stage_id: null });

test('list read plan: account id, then domain, then normalised name; an account that reaches no record is counted, never created', () => {
  const p = planListRead({
    verticals: VROWS, labels: LABELS,
    accounts: [acct('acc-1', 'Other Name', 'other.test', ['L-HLT'], 'org-1'), acct('acc-2', 'Whatever', 'www.Beta.test', ['L-HLT']), acct('acc-3', 'Gamma, Inc.', null, ['L-RET']), acct('acc-4', 'Nobody', 'nobody.test', ['L-RET']), acct('acc-5', 'Unlisted', 'unlisted.test', ['L-X'])],
    opportunities: [{ id: id(1), organization: 'Alpha', apollo_account_id: 'acc-1', domain: 'alpha.test', vertical: null, vertical_via: null, apollo_org_id: null }, { id: id(2), organization: 'Beta', apollo_account_id: null, domain: 'beta.test', vertical: null, vertical_via: null }],
    targets: [{ id: id(3), name: 'Gamma Inc', apollo_account_id: null, domain: null, vertical: null, vertical_via: null }],
    sequenced: [{ account_id: 'acc-1', name: 'Alpha' }, { account_id: 'acc-9', name: 'Gamma Inc' }, { account_id: 'acc-8', name: 'Not Here' }],
  });
  assert.deepEqual(p.writes.map(w => [w.type, w.id, w.vertical, w.by, w.why]), [['employer', id(1), 'healthcare', 'account_id', 'HLT-JC-MASTER'], ['employer', id(2), 'healthcare', 'domain', 'HLT-JC-MASTER'], ['target', id(3), 'retail', 'name', 'RET-JC-MASTER']]);
  assert.deepEqual([p.counts.in_lists, p.counts.matched_by, p.counts.not_in_prospector, p.counts.sequenced_not_in_prospector, p.counts.lists], [4, { account_id: 1, domain: 1, name: 1 }, 1, 1, 5]);
  assert.deepEqual(p.org_ids, [{ id: id(1), apollo_org_id: 'org-1' }]);
  assert.deepEqual(p.lists.find(l => l.id === 'L-RET'), { id: 'L-RET', name: 'RET-JC-MASTER', verticals: ['retail'], accounts: 2, not_in_prospector: 1 });
});

test('list read plan: a typed vertical wins; a fill is written over; two lists of one kind = no write; a partner list wins over a master list', () => {
  const opp = (n, vertical, vertical_via) => ({ id: id(n), organization: `Co ${n}`, apollo_account_id: `acc-${n}`, domain: null, vertical, vertical_via });
  const p = planListRead({
    verticals: VROWS, labels: LABELS,
    accounts: [acct('acc-1', 'Co 1', null, ['L-HLT']), acct('acc-2', 'Co 2', null, ['L-HLT']), acct('acc-3', 'Co 3', null, ['L-HLT', 'L-RET']), acct('acc-4', 'Co 4', null, ['L-RET', 'L-BRK']), acct('acc-5', 'Co 5', null, ['L-PEO', 'L-PLT']), acct('acc-6', 'Co 6', null, ['L-BRK', 'L-PEO']), acct('acc-7', 'Co 7', null, ['L-HLT'])],
    opportunities: [opp(1, 'tech', null), opp(2, 'tech', 'campaign'), opp(3, null, null), opp(4, null, null), opp(5, null, null), opp(6, null, null), opp(7, 'healthcare', 'apollo_list')],
  });
  assert.deepEqual(p.writes.map(w => [w.id, w.vertical, w.was, w.was_via]), [[id(2), 'healthcare', 'tech', 'campaign'], [id(4), 'brokers_consultants', null, null], [id(5), 'peo_platforms', null, null]]);
  assert.deepEqual([p.counts.kept_typed, p.counts.two_lists, p.counts.unchanged], [1, 2, 1]);
});

const listDb = (extra = {}) => fakeSupabase({
  sales_verticals: VROWS.map((v, i) => ({ id: id(900 + i), business_id: B, rules_json: {}, sort: i, archived_at: null, code_source: 'standard', apollo_label_names: [], lives_via_channel: null, lives_basis: null, ...v })),
  sales_opportunities: [{ id: id(1), business_id: B, organization: 'Alpha', apollo_account_id: 'acc-1', domain: null, vertical: 'tech', vertical_via: 'naics', apollo_org_id: null, archived_at: null }, { id: id(2), business_id: B, organization: 'Typed Co', apollo_account_id: 'acc-2', domain: null, vertical: 'retail', vertical_via: null, apollo_org_id: null, archived_at: null }],
  sales_targets: [], sales_goals: [{ id: id(5), business_id: B, goal_type: 'partnership', name: 'Broker One', company_domain: 'brokerone.test', vertical: null, vertical_via: null }],
  sales_sequenced_accounts: [], sales_flow_events: [], sales_category_scorecard_events: [], sales_raw_snapshots: [], ...extra,
}, { now: () => NOW });
const ACCOUNTS = [acct('acc-1', 'Alpha', null, ['L-HLT'], 'org-1'), acct('acc-2', 'Typed Co', null, ['L-HLT']), acct('acc-b', 'Broker 1', 'brokerone.test', ['L-BRK'])];

test('list read run: written records carry apollo_list with one flow event each, the ledger row holds the counts, Undo restores the prior vertical; a second run the same day is skipped', async () => {
  const sb = listDb(), swap = listReads.labels, readSet = categoryReads.inputs;
  listReads.labels = async ctx => { ctx.callCounter.count += 1; return LABELS; };
  // goals-loop-v1 closeout choice 3: a list read that writes a vertical refreshes the derived memberships off a fresh read set.
  let refreshed = 0;
  categoryReads.inputs = async () => { refreshed += 1; return inputsOf(); };
  try {
    const ctx = { callCounter: { count: 18, max: 50 }, endpointCounts: {} };
    assert.equal(await listsRanToday(sb, B, NOW), false);
    const dry = await runListRead(sb, { businessId: B, accounts: ACCOUNTS, ctx: { callCounter: { count: 0, max: 5 }, endpointCounts: {} }, apply: false, now: NOW });
    assert.deepEqual([dry.applied, dry.ledger.written, (await sb.from('sales_flow_events').select('id')).data.length, (await sb.from('sales_category_scorecard_events').select('id')).data.length], [false, 2, 0, 0]);
    const r = await runListRead(sb, { businessId: B, accounts: ACCOUNTS, ctx, pull: { pages: 18, total_pages: 18, truncated: false }, now: NOW });
    const d = r.ledger;
    assert.deepEqual([d.pages, d.accounts, d.matched, d.matched_by, d.written, d.kept_typed, d.two_lists, d.not_in_prospector, d.org_ids_stored, d.labels_calls, d.main_counter], [18, 3, 3, { account_id: 2, domain: 1, name: 0 }, 2, 1, 0, 0, 1, 1, 19]);
    assert.match(r.line, /^Read 2027-02-10 · 5 lists · 3 matched · 2 written$/);
    assert.deepEqual([refreshed, d.memberships, (await sb.from('sales_company_channels').select('*')).data.every(m => m.source === 'derived')], [1, { written: 4, removed: 0, kept_typed: 0 }, true], 'the dry run refreshed nothing; the run stored one derived row a record with a channel (the company with no vertical has none)');
    const opps = (await sb.from('sales_opportunities').select('*').order('id')).data, partner = (await sb.from('sales_goals').select('*')).data[0];
    assert.deepEqual([[opps[0].vertical, opps[0].vertical_via, opps[0].apollo_org_id], [opps[1].vertical, opps[1].vertical_via], [partner.vertical, partner.vertical_via]], [['healthcare', 'apollo_list', 'org-1'], ['retail', null], ['brokers_consultants', 'apollo_list']]);
    const events = (await sb.from('sales_flow_events').select('*')).data, mine = events.find(e => e.record_id === id(1));
    assert.deepEqual([events.length, mine.kind, mine.prev, mine.meta.set, mine.by_user], [2, 'vertical_fill', { vertical: 'tech', vertical_via: 'naics' }, { vertical: 'healthcare', vertical_via: 'apollo_list' }, null]);
    assert.match(mine.text, /^Vertical derived from the Apollo list “HLT-JC-MASTER”: Healthcare \(was Tech\)$/);
    const ledger = (await sb.from('sales_category_scorecard_events').select('*')).data;
    assert.deepEqual([ledger.length, ledger[0].kind, ledger[0].origin, ledger[0].after.labels.length, ledger[0].detail.written], [1, 'read_lists', 'system', 6, 2]);
    assert.deepEqual((await sb.from('sales_verticals').select('*').eq('key', 'peo_platforms')).data[0].apollo_label_names, ['PTR-PEO', 'PTR-PLT']);
    assert.equal(await listsRanToday(sb, B, NOW), true);
    assert.equal(await listsRanToday(sb, B, NOW + 36 * 3600e3), false);
    const again = await runListRead(sb, { businessId: B, accounts: ACCOUNTS, ctx, now: NOW });
    assert.deepEqual([again.ledger.written, again.ledger.unchanged, (await sb.from('sales_flow_events').select('id')).data.length], [0, 2, 2]);
    const undone = await undoFlow(sb, { businessId: B, eventId: mine.id, byUser: U, now: new Date(NOW + 60e3) });
    assert.deepEqual([undone.status, undone.body.restored], [200, { vertical: 'tech', vertical_via: 'naics' }]);
    const back = (await sb.from('sales_opportunities').select('*').eq('id', id(1))).data[0];
    assert.deepEqual([back.vertical, back.vertical_via], ['tech', 'naics']);
    await assert.rejects(runListRead(sb, { businessId: B, accounts: ACCOUNTS, ctx, verticals: VROWS, now: NOW }), /read dry/);
  } finally { listReads.labels = swap; categoryReads.inputs = readSet; forgetVerticals(sb, B); }
});

test('Read Apollo lists now: today’s stored snapshot is read at 0 account calls; with none, the accounts are pulled on the button’s own counter', async () => {
  const swap = listReads.labels;
  listReads.labels = async ctx => { ctx.callCounter.count += 1; return LABELS; };
  try {
    const sb = listDb({ sales_raw_snapshots: [{ id: id(70), business_id: B, entity: 'accounts', payload: ACCOUNTS, captured_at: new Date(NOW - 3600e3).toISOString() }] });
    let pulled = 0;
    const a = await readListsNow(sb, { businessId: B, userId: U, now: NOW, fetchAccounts: async () => { pulled += 1; return []; } });
    assert.deepEqual([a.status, pulled, a.body.ledger.source, a.body.ledger.written, a.body.ledger.main_counter], [200, 0, 'snapshot', 2, 1]);
    forgetVerticals(sb, B);
    const sb2 = listDb({ sales_raw_snapshots: [{ id: id(71), business_id: B, entity: 'accounts', payload: ACCOUNTS.map(({ label_ids, ...x }) => x), captured_at: new Date(NOW - 3600e3).toISOString() }] });
    const b = await readListsNow(sb2, { businessId: B, userId: U, now: NOW, fetchAccounts: async ctx => { pulled += 1; ctx.callCounter.count += 18; ctx.accountsPull = { pages: 18, total_pages: 18, truncated: false }; return ACCOUNTS; } });
    assert.deepEqual([pulled, b.body.ledger.source, b.body.ledger.pages, b.body.ledger.main_counter, (await sb2.from('sales_category_scorecard_events').select('*')).data[0].origin], [1, 'button', 18, 19, 'manual']);
    forgetVerticals(sb2, B);
  } finally { listReads.labels = swap; }
  assert.deepEqual(accountLists({ labels: [{ id: 'c', name: 'People', modality: 'contacts' }, { id: 'a', name: 'PTR-BRK', modality: 'accounts', cached_count: 26 }] }), [{ id: 'a', name: 'PTR-BRK', count: 26 }]);
});

test('reading a vertical: typed over the Apollo list, the Apollo list over every inferred rule; the refill never touches it', () => {
  const V = verticalTable(DEFAULT_VERTICALS);
  const hospitalityIndustry = DEFAULT_VERTICALS[0].rules.industries.any[0];
  assert.deepEqual(V.verticalOf({ kind: 'employer', industry: hospitalityIndustry, filled: { vertical: 'tech', via: 'apollo_list' } }), { vertical: 'tech', via: 'apollo_list' });
  assert.deepEqual(V.verticalOf({ kind: 'employer', override: 'retail', filled: { vertical: 'tech', via: 'apollo_list' } }), { vertical: 'retail', via: 'typed' });
  assert.deepEqual(V.verticalOf({ kind: 'employer', industry: hospitalityIndustry, filled: { vertical: 'tech', via: 'campaign' } }).via, 'industry');
  const rows = { verticals: V, opportunities: [{ id: id(1), organization: 'Listed', vertical: 'tech', vertical_via: 'apollo_list', apollo_firmographics: { industry: hospitalityIndustry }, cohort: 'hotels' }], targets: [], partners: [] };
  const plan = planFills({ rows }).vertical;
  assert.deepEqual([plan.fills.length, plan.refills.length], [0, 0]);
});

// ── the category reader ────────────────────────────────────────────────────────────────────────────────────────────
// Three invented channels: the two employer bands (the direct family; under 500 is the default band) and one partner
// channel. Healthcare and Retail point at the family, Brokers & consultants at the partner channel; PEOs and Tech at none.
const CH = [
  { key: 'ch_direct_500', name: 'Direct employers 500+', kind: 'employer', headcount_min: 500, headcount_max: null, default_band: false, lives_via_channel: null, lives_basis: null, sort: 0 },
  { key: 'ch_direct_under_500', name: 'Direct employers under 500', kind: 'employer', headcount_min: 1, headcount_max: 500, default_band: true, lives_via_channel: null, lives_basis: null, sort: 1 },
  { key: 'ch_brokers', name: 'Brokers & consultancies', kind: 'partner', headcount_min: null, headcount_max: null, default_band: false, lives_via_channel: 300, lives_basis: 'the plan', sort: 2 },
];
const BIG = 'ch_direct_500', SMALL = 'ch_direct_under_500', BRK = 'ch_brokers';
const V = verticalTable(VROWS.map((v, i) => ({ ...v, sort: i, rules: {} })));
const company = (n, type, name, vertical, first_touch, extra = {}) => ({ key: `${type}:${id(n)}`, type, id: id(n), name, kind: type === 'partner' ? 'partner' : 'employer', vertical, aliases: [`${type}:${id(n)}`, `name:${name.toLowerCase()}`], first_touch, last_touch: first_touch, meeting_refs: [], ...extra });
const msg = (n, contact, at, reply_class = 'interested') => ({ apollo_message_id: `m${n}`, contact_id: contact, replied: true, replied_at: at, reply_class });
function inputsOf(over = {}) {
  const opportunities = [
    { id: id(1), organization: 'Alpha Health', apollo_account_id: 'acc-1', domain: null, stage: 'meeting', client_status: 'signed', signed_date: '2027-02-03', employees: 1200, archived_at: null, vertical: 'healthcare', vertical_via: 'apollo_list' },
    { id: id(2), organization: 'Beta Shops', apollo_account_id: 'acc-2', domain: null, stage: 'contacted', client_status: null, signed_date: null, employees: 300, archived_at: null, vertical: 'retail', vertical_via: null },
    { id: id(3), organization: 'No Vertical Co', apollo_account_id: 'acc-3', domain: null, stage: 'contacted', client_status: null, signed_date: null, employees: null, archived_at: null, vertical: null, vertical_via: null },
    { id: id(4), organization: 'Quiet Signed Co', apollo_account_id: null, domain: null, stage: 'verbal', client_status: 'launched', signed_date: '2027-02-02', employees: 50, archived_at: null, vertical: 'retail', vertical_via: null },
  ];
  const partners = [{ id: id(5), name: 'Broker One', category: null, vertical: 'brokers_consultants', vertical_via: 'apollo_list' }];
  const rows = {
    verticals: V, opportunities, targets: [], partners, prospects: [{ contact_id: 'c1', opportunity_id: id(1) }, { contact_id: 'c2', opportunity_id: id(2) }], partnerContacts: [], sequenced: [],
    delivered: [], linkedinReplies: [{ id: id(60), company_key: `employer:${id(2)}`, replied_at: '2027-02-09T17:00:00Z', class: 'interested' }, { id: id(61), company_key: `employer:${id(3)}`, replied_at: '2027-02-09T17:00:00Z', class: 'not_interested' }],
    messages: [msg(1, 'c1', '2027-01-20T18:00:00Z'), msg(2, 'c1', '2027-02-04T18:00:00Z'), msg(3, 'c2', '2027-01-27T18:00:00Z', 'out_of_office')],
  };
  const companies = [
    company(1, 'employer', 'Alpha Health', 'healthcare', '2027-01-12', { meeting_refs: [{ kind: 'logged', id: 'x', day: '2027-01-28' }, { kind: 'logged', id: 'y', day: '2027-02-05' }] }),
    company(2, 'employer', 'Beta Shops', 'retail', '2027-02-08'),
    company(3, 'employer', 'No Vertical Co', null, '2027-02-02'),
    company(5, 'partner', 'Broker One', 'brokers_consultants', '2027-01-05'),
    { key: 'name:ghost co', type: 'name', id: null, name: 'Ghost Co', kind: 'other', vertical: null, aliases: ['name:ghost co'], first_touch: '2027-02-03', last_touch: '2027-02-03', meeting_refs: [] },
  ];
  return {
    rows, companies, channels: channelTable(CH), stageLog: [], settings: SCORECARD_DEFAULTS, start: '2027-01-04', start_from: 'plan',
    sequencedFirst: [{ account_id: 'acc-1', name: 'Alpha Health', first_sequenced_at: '2027-01-12T17:00:00Z' }, { account_id: 'acc-2', name: 'Beta Shops', first_sequenced_at: '2027-02-08T17:00:00Z' }, { account_id: 'acc-zz', name: 'Not In Prospector', first_sequenced_at: '2027-02-08T17:00:00Z' }],
    livePartners: [{ id: id(5), name: 'Broker One', pipeline_status: 'live' }], liveMoves: [{ id: id(80), goal_id: id(5), at: '2027-02-04T18:00:00Z', to_status: 'live' }, { id: id(81), goal_id: id(5), at: '2027-02-09T18:00:00Z', to_status: 'live' }],
    ...over,
  };
}

test('first event once, by channel: a company counts in the week of its FIRST reply, meeting, sequence email and signature, in the band its headcount picks, and never again', () => {
  const inputs = inputsOf(), facts = categoryFacts(inputs);
  const alpha = facts.list.find(f => f.name === 'Alpha Health');
  assert.deepEqual(alpha.days, { contacted: '2027-01-12', started: '2027-01-12', replied: '2027-01-20', first_meeting: '2027-01-28', signed: '2027-02-03' });
  assert.deepEqual(facts.list.map(f => [f.name, f.channel, f.headcount]).sort(), [['Alpha Health', BIG, 1200], ['Beta Shops', SMALL, 300], ['Broker One', BRK, null], ['No Vertical Co', UNCATEGORISED, null], ['Quiet Signed Co', SMALL, 50]], 'healthcare points at the under-500 row; 1,200 staff still land in 500+');
  assert.equal(categoryFacts(inputs), facts, 'one computation per read set');
  const week = (w, c, m) => loadCategoryWeek(inputs, w)[c][m].value;
  assert.deepEqual(['2027-01-18', '2027-02-01'].map(w => week(w, BIG, 'replied')), [1, 0], 'the second reply (Feb 4) is not a second count');
  assert.deepEqual(['2027-01-25', '2027-02-01'].map(w => week(w, BIG, 'first_meeting')), [1, 0]);
  assert.deepEqual([week('2027-02-01', BIG, 'signed'), week('2027-02-01', BIG, 'lives')], [1, 1200]);
  assert.deepEqual([week('2027-02-08', SMALL, 'started'), week('2027-02-08', SMALL, 'contacted'), week('2027-02-08', SMALL, 'replied'), week('2027-01-25', SMALL, 'replied')], [1, 1, 1, 0], 'a LinkedIn reply counts; an out-of-office does not');
  assert.deepEqual([week('2027-02-01', SMALL, 'signed'), week('2027-02-01', SMALL, 'lives')], [1, 50], 'a signed employer the funnel never approached still signs, in its own record’s band');
  const closed = loadCategoryWeek(inputs, '2027-02-01');
  assert.deepEqual([closed[SMALL].signed.detail.by_vertical, closed[SMALL].lives.detail.by_vertical, closed[BIG].signed.detail.by_vertical], [{ retail: 1 }, { retail: 50 }, { healthcare: 1 }], 'the per-vertical sub-total rides each cell');
});

test('partners and the uncategorised row: Live counts on the day it was first set with modelled lives (the vertical’s figure, else the channel’s); no channel = uncategorised; no record = no row at all', () => {
  const inputs = inputsOf(), facts = categoryFacts(inputs);
  const w = loadCategoryWeek(inputs, '2027-02-01');
  assert.deepEqual([w[BRK].signed.value, w[BRK].lives.value, w[BRK].lives.detail], [1, 400, { signed: 1, modelled: 1, lives_unknown: 0, by_vertical: { brokers_consultants: 400 } }]);
  assert.equal(loadCategoryWeek(inputs, '2027-02-08')[BRK].signed.value, 0);
  const noOverride = inputsOf();
  noOverride.rows = { ...noOverride.rows, verticals: verticalTable(VROWS.map((v, i) => ({ ...v, sort: i, rules: {}, lives_via_channel: null }))) };
  assert.equal(loadCategoryWeek(noOverride, '2027-02-01')[BRK].lives.value, 300, 'no figure on the vertical: the channel’s stands');
  assert.deepEqual([w[UNCATEGORISED].contacted.value, w[UNCATEGORISED].replied.value, w[UNCATEGORISED].contacted.detail.companies, w[UNCATEGORISED].contacted.detail.by_vertical], [1, 0, ['No Vertical Co'], { none: 1 }]);
  assert.deepEqual(facts.gaps, { sequenced_not_in_prospector: 1, approached_with_no_record: 1, live_partner_with_no_date: 0 });
  assert.ok(!facts.list.some(f => f.name === 'Ghost Co' || f.name === 'Not In Prospector'));
  assert.deepEqual(Object.keys(w), [BIG, SMALL, BRK, UNCATEGORISED], 'channels + 1');
});

test('no channel rows: one row, Uncategorised, holds every company - its figures are the business totals, split by vertical in the drawer', () => {
  const inputs = inputsOf({ channels: channelTable([]) });
  const body = categoryBody({ inputs, window: 'ytd', today: '2027-02-10' });
  assert.deepEqual(body.channels.map(r => [r.channel_key, r.companies, r.state]), [[UNCATEGORISED, 5, null]]);
  const c = body.channels[0].cells;
  assert.deepEqual([c.started.actual, c.contacted.actual, c.replied.actual, c.first_meeting.actual, c.signed.actual, c.lives.actual], [2, 4, 2, 1, 3, 1650]);
  assert.deepEqual(body.channels[0].verticals.map(v => [v.vertical_key, v.companies.length, v.cells.signed.actual]), [['healthcare', 1, 1], ['retail', 2, 1], ['brokers_consultants', 1, 1], ['none', 1, 0]]);
  assert.deepEqual(Object.keys(loadCategoryWeek(inputs, '2027-02-01')), [UNCATEGORISED]);
});

test('the body: week / to date / 12 months off one reader; the to-date boundary is the start week; no target = grey words; a closed week reads its stored row', () => {
  const inputs = inputsOf();
  const targets = [[BIG, '2027-01-04', 'replied', 1], [BIG, '2027-01-18', 'replied', 1], [BIG, '2026-12-28', 'replied', 5], [SMALL, '2027-02-08', 'contacted', 4]].map(([vertical_key, week_start, measure, target]) => ({ vertical_key, week_start, measure, target, source: 'imported' }));
  const actuals = [{ vertical_key: BIG, week_start: '2027-01-25', measure: 'first_meeting', value: 3, source: 'typed' }, { vertical_key: SMALL, week_start: '2027-02-08', measure: 'contacted', value: 9, source: 'read' }];
  const body = w => categoryBody({ inputs, targets, actuals, window: w, today: '2027-02-10' });
  const week = body('week'), ytd = body('ytd'), year = body('12m');
  const cell = (b, v, m) => b.channels.find(r => r.channel_key === v).cells[m];
  assert.deepEqual(week.channels.map(r => [r.channel_key, r.band, r.state]), [[BIG, '500+', null], [SMALL, 'under 500', null], [BRK, null, 'no target'], [UNCATEGORISED, null, null]]);
  assert.deepEqual([cell(week, BIG, 'replied').actual, cell(week, BIG, 'replied').to_date, cell(week, BIG, 'replied').colour], [0, { actual: 1, target: 2 }, 'amber'], 'the Dec 28 target sits before the start week and is not in the to-date pair');
  assert.deepEqual([cell(ytd, BIG, 'replied').actual, cell(ytd, BIG, 'replied').target, cell(year, BIG, 'replied').target], [1, 2, 7]);
  assert.deepEqual([cell(ytd, BIG, 'first_meeting').actual, cell(week, SMALL, 'contacted').actual, cell(week, SMALL, 'contacted').colour], [3, 1, 'red'], 'typed stands; a read row of an open week does not');
  assert.deepEqual([cell(week, BIG, 'signed').colour, cell(week, BIG, 'signed').text, cell(week, BRK, 'lives').modelled, cell(week, BIG, 'lives').modelled], ['grey', 'no target', true, undefined]);
  assert.deepEqual([week.summary, week.start, week.started, week.channels[3].label, week.channels[3].by_kind, week.channels[1].default_band, week.channels[2].lives_basis], [{ green: 0, with_target: 2, channels: 4 }, '2027-01-04', true, 'Uncategorised', { employer: 1, partner: 0, other: 0 }, true, 'the plan']);
  // channel -> verticals -> companies: both direct rows list the family's verticals; a company sits in one band only
  assert.deepEqual(week.channels[0].verticals.map(v => [v.vertical_key, v.short_code, v.no_list, v.companies.map(c => c.name)]), [['healthcare', 'HLT', false, ['Alpha Health']], ['retail', 'RET', false, []]]);
  assert.deepEqual(week.channels[1].verticals.map(v => [v.vertical_key, v.companies.map(c => c.name).sort()]), [['healthcare', []], ['retail', ['Beta Shops', 'Quiet Signed Co']]]);
  const retail = week.channels[1].verticals[1].cells;
  assert.deepEqual([retail.contacted, retail.signed, retail.lives], [{ actual: 1, to_date: { actual: 1 } }, { actual: 0, to_date: { actual: 1 } }, { actual: 0, to_date: { actual: 50 } }]);
  assert.deepEqual([week.channels[2].verticals.map(v => v.vertical_key), week.channels[3].verticals.map(v => [v.vertical_key, v.label, v.companies.map(c => c.name)])], [['brokers_consultants'], [['none', 'No vertical', ['No Vertical Co']]]]);
  assert.deepEqual(week.channels[0].verticals[0].companies.map(c => [c.name, c.stage, c.stage_day]), [['Alpha Health', 'signed', '2027-02-03']]);
  const more = categoryBody({ inputs: inputsOf({ channels: channelTable([...CH, { key: 'ch_marketplaces', name: 'Marketplaces', kind: 'partner', sort: 3 }]) }), today: '2027-02-10' });
  assert.deepEqual(more.channels.map(r => r.state), ['no target', 'no target', 'no target', 'no verticals mapped', null], 'one state word a row: no verticals mapped comes before no target');
  const notYet = categoryBody({ inputs: inputsOf({ start: '2027-03-01' }), targets, actuals, window: 'ytd', today: '2027-02-10' });
  assert.deepEqual([notYet.started, notYet.channels[0].cells.replied.to_date, notYet.channels[0].cells.replied.actual], [false, null, 0]);
});

test('Stage 3: a company line carries its record owner and stored tier; the body can stand on a closed week', () => {
  const inputs = inputsOf({ qualItems: [{ key: `employer:${id(1)}`, tier: 'A' }, { key: 'beta shops', tier: 'C' }] });
  const body = categoryBody({ inputs, today: '2027-02-10', owners: new Map([[`employer:${id(1)}`, U]]) });
  assert.deepEqual(body.channels[0].verticals[0].companies.map(c => [c.name, c.owner_user_id, c.tier]), [['Alpha Health', U, 'A']]);
  assert.deepEqual(body.channels[1].verticals[1].companies.map(c => [c.name, c.owner_user_id, c.tier]).sort(), [['Beta Shops', null, 'C'], ['Quiet Signed Co', null, null]], 'a visiting company’s tier is stored under its normalised name');
  const closed = categoryBody({ inputs, today: '2027-02-10', week: '2027-02-01' });
  assert.deepEqual([closed.week_start, closed.channels[0].cells.signed.actual, body.channels[0].cells.signed.actual, closed.channels[0].cells.signed.to_date.actual], ['2027-02-01', 1, 0, 1]);
});

// ── the Monday second pass, the import, the export ─────────────────────────────────────────────────────────────────
// A row keyed by a vertical is what Stage 3 wrote before the channels: the channel readers never see it.
const stale = (n, extra) => ({ id: id(n), business_id: B, vertical_key: 'healthcare', ...extra });
const scoreDb = (extra = {}) => fakeSupabase({
  sales_verticals: VROWS.map((v, i) => ({ id: id(900 + i), business_id: B, rules_json: {}, sort: i, archived_at: null, code_source: 'standard', apollo_label_names: [], lives_via_channel: null, lives_basis: null, ...v })),
  sales_channels: CH.map((c, i) => ({ id: id(950 + i), business_id: B, archived_at: null, ...c })),
  sales_category_weekly_targets: [], sales_category_weekly_actuals: [], sales_category_scorecard_events: [], sales_settings: [{ business_id: B, category_scorecard_start: null }], sales_settings_events: [], ...extra,
}, { now: () => NOW });
const withInputs = async run => { const swap = categoryReads.inputs; categoryReads.inputs = async () => inputsOf(); try { return await run(); } finally { categoryReads.inputs = swap; } };

test('Monday second pass: (channels + 1) x 6 read rows of the closed week, idempotent, never over a typed row, a vertical-keyed row left alone; by hand it asks before replacing', async () => {
  await withInputs(async () => {
    const sb = scoreDb({ sales_category_weekly_actuals: [{ id: id(40), business_id: B, vertical_key: BIG, week_start: '2027-02-01', measure: 'signed', value: 7, source: 'typed', typed_by: U }, stale(39, { week_start: '2027-02-01', measure: 'signed', value: 2, source: 'read' })] });
    const open = await writeCategoryActuals(sb, { businessId: B, weekStart: '2027-02-08', now: NOW });
    assert.deepEqual([open.status, /still open/.test(open.body.error)], [400, true]);
    const r = await writeCategoryActuals(sb, { businessId: B, now: NOW });
    assert.deepEqual([r.status, r.body.week_start, r.body.channels, r.body.written, r.body.kept_typed], [200, '2027-02-01', CH.length + 1, (CH.length + 1) * CATEGORY_MEASURES.length - 1, 1]);
    const all = (await sb.from('sales_category_weekly_actuals').select('*')).data, rows = all.filter(x => x.vertical_key !== 'healthcare');
    const of = (v, m) => rows.find(x => x.vertical_key === v && x.measure === m);
    assert.deepEqual([rows.length, all.length, of(BIG, 'signed').value, of(BIG, 'signed').source, of(BIG, 'lives').value, of(SMALL, 'signed').value, of(BRK, 'replied').value, of(UNCATEGORISED, 'contacted').value], [(CH.length + 1) * 6, 25, 7, 'typed', 1200, 1, 0, 1]);
    assert.deepEqual(all.find(x => x.vertical_key === 'healthcare').value, 2);
    const again = await writeCategoryActuals(sb, { businessId: B, now: NOW });
    assert.deepEqual([again.body.written, (await sb.from('sales_category_weekly_actuals').select('id')).data.length, (await sb.from('sales_category_scorecard_events').select('kind')).data.map(e => e.kind)], [23, 25, ['write_actuals', 'write_actuals']]);
    const hand = await writeCategoryActuals(sb, { businessId: B, origin: 'manual', userId: U, now: NOW });
    assert.deepEqual([hand.status, hand.body.code, hand.body.rows, hand.body.typed], [409, 'confirm', 24, 1]);
    assert.equal((await writeCategoryActuals(sb, { businessId: B, origin: 'manual', userId: U, confirm: true, now: NOW })).status, 200);
  });
});

test('the targets file: a category is a channel’s NAME, never a vertical’s name or code; a month is split evenly over its Mondays (4 and 5), a week row stands over the split', () => {
  assert.deepEqual([mondaysOfMonth('2027-02'), mondaysOfMonth('2027-03'), mondaysOfMonth('2027-13')], [['2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22'], ['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29'], []]);
  const read = readCategoryTargetsCsv('Category,Month,Week_start,Measure,Target,Lives_via_channel\ndirect employers 500+,2027-03,,replied,10,\nDirect  Employers 500+,2027-02,,First meeting,6,\nDirect employers 500+,,2027-02-08,first_meeting,5,\nBrokers & consultancies,,2027-02-01,signed,1,450\nHealthcare,,2027-02-01,signed,2,\nHLT,,2027-02-01,signed,2,\nch_brokers,,2027-02-01,signed,2,\n', CH);
  assert.deepEqual(read.rows.filter(r => r.measure === 'replied').map(r => [r.vertical_key, r.week_start, r.target, r.detail.of]), mondaysOfMonth('2027-03').map(w => [BIG, w, 2, 5]));
  assert.deepEqual(read.rows.filter(r => r.measure === 'first_meeting').map(r => [r.week_start, r.target, r.detail?.split || null]), [['2027-02-01', 1.5, 'month'], ['2027-02-08', 5, null], ['2027-02-15', 1.5, 'month'], ['2027-02-22', 1.5, 'month']]);
  assert.deepEqual([read.unmapped, read.lives, read.rows.length, read.file_rows], [['Healthcare', 'HLT', 'ch_brokers'], [{ channel_key: BRK, lives_via_channel: 450 }], 10, 7]);
  assert.deepEqual(readCategoryTargetsCsv('category,week_start,measure,target\nBrokers & consultancies,2027-02-01,signed,1\n', [{ ...CH[2], archived: true }]).unmapped, ['Brokers & consultancies'], 'an archived channel answers to nothing');
  const name = 'Brokers & consultancies';
  assert.match(readCategoryTargetsCsv(`category,week_start,measure,target\n${name},2027-02-02,replied,1\n`, CH).error, /Row 2: week_start must be a Monday/);
  assert.match(readCategoryTargetsCsv(`category,week_start,measure,target\n${name},2027-02-01,replied,1\n${name},2027-02-01,replied,2\n`, CH).error, /Row 3 repeats/);
  assert.match(readCategoryTargetsCsv(`category,measure,target\n${name},replied,1\n`, CH).error, /week_start or a month column/);
});

test('targets import: plan lists 3 and writes 0; act writes 3 under channel keys and one event; Undo removes 3 and puts the channel’s lives back; a typed row is never replaced', async () => {
  const sb = scoreDb();
  const csv = 'category,week_start,measure,target,lives_via_channel\nDirect employers 500+,2027-02-08,replied,4,\nDirect employers under 500,2027-02-08,contacted,12,\nBrokers & consultancies,2027-02-08,signed,1,450\nNorthwind,2027-02-08,signed,1,\n';
  const brokerLives = async db => (await db.from('sales_channels').select('*').eq('key', BRK)).data[0].lives_via_channel;
  const plan = await planTargetsImport(sb, { businessId: B, body: { csv } });
  assert.deepEqual([plan.status, plan.body.writes, plan.body.applied, plan.body.unmapped, plan.body.line, (await sb.from('sales_category_weekly_targets').select('id')).data.length], [200, 3, false, ['Northwind'], '3 rows · 3 new · 0 changed · 0 unchanged · 1 unmapped', 0]);
  assert.equal((await actTargetsImport(sb, { businessId: B, userId: U, body: { csv, expect: 2 }, now: NOW })).status, 409);
  const act = await actTargetsImport(sb, { businessId: B, userId: U, body: { csv, filename: 'fixture.csv', expect: 3 }, now: NOW });
  const stored = (await sb.from('sales_category_weekly_targets').select('*')).data;
  assert.deepEqual([act.status, act.body.written, stored.map(r => r.vertical_key).sort(), stored.every(r => r.source === 'imported' && r.detail.file === 'fixture.csv'), await brokerLives(sb), (await sb.from('sales_verticals').select('*').eq('key', 'brokers_consultants')).data[0].lives_via_channel], [200, 3, [BRK, BIG, SMALL].sort(), true, 450, 400]);
  const same = await actTargetsImport(sb, { businessId: B, userId: U, body: { csv }, now: NOW + 1000 });
  assert.deepEqual([same.body.applied, same.body.counts.unchanged], [false, 3]);
  assert.equal((await undoTargetsImport(sb, { businessId: B, userId: U, eventId: id(1), now: NOW })).status, 409);
  const undo = await undoTargetsImport(sb, { businessId: B, userId: U, eventId: act.body.event.id, now: NOW + 2000 });
  assert.deepEqual([undo.status, undo.body.removed, (await sb.from('sales_category_weekly_targets').select('id')).data.length, await brokerLives(sb), (await sb.from('sales_category_scorecard_events').select('kind')).data.map(e => e.kind)], [200, 3, 0, 300, ['import_targets', 'undo']]);
  assert.equal((await undoTargetsImport(sb, { businessId: B, userId: U, eventId: act.body.event.id, now: NOW + 3000 })).status, 409);
  const typed = scoreDb({ sales_category_weekly_targets: [{ id: id(41), business_id: B, vertical_key: BIG, week_start: '2027-02-08', measure: 'replied', target: 9, source: 'typed' }] });
  const kept = await actTargetsImport(typed, { businessId: B, userId: U, body: { csv }, now: NOW });
  assert.deepEqual([kept.body.written, kept.body.counts.kept_typed, (await typed.from('sales_category_weekly_targets').select('*').eq('measure', 'replied')).data[0].target], [2, 1, 9]);
});

test('the reader route body, the export (category = the channel name, then a vertical column) and the start date; a vertical-keyed target is read by nothing', async () => {
  await withInputs(async () => {
    const sb = scoreDb({ sales_category_weekly_targets: [{ id: id(42), business_id: B, vertical_key: BIG, week_start: '2027-01-18', measure: 'replied', target: 2, source: 'imported' }, stale(44, { week_start: '2027-01-18', measure: 'replied', target: 99, source: 'imported' })] });
    assert.equal((await loadCategoryScorecard(sb, B, { window: 'month', now: NOW })).status, 400);
    const r = await loadCategoryScorecard(sb, B, { window: 'ytd', now: NOW });
    assert.deepEqual([r.status, r.body.window, r.body.channels.length, r.body.measures.map(m => m.label), r.body.last_synced, r.body.channels[0].cells.replied.target], [200, 'ytd', 4, ['In sequence', 'Contacted', 'Replied', 'First meeting', 'Signed', 'Lives'], null, 2]);
    const a = await exportCategoryScorecard(sb, B, { window: 'ytd', now: NOW }), b = await exportCategoryScorecard(sb, B, { window: 'ytd', now: NOW + 5000 });
    const lines = a.body.csv.trim().split('\n');
    assert.equal(a.body.csv, b.body.csv, 'byte-stable');
    assert.equal(lines[0], EXPORT_HEADER.join(','));
    assert.deepEqual(EXPORT_HEADER.slice(0, 3), ['category', 'vertical', 'week_start']);
    assert.equal(lines.find(l => l.startsWith('Direct employers 500+,all,2027-01-18,replied')), 'Direct employers 500+,all,2027-01-18,replied,2,1,2,1,,');
    assert.equal(lines.find(l => l.startsWith('Direct employers 500+,Healthcare,2027-01-18,replied')), 'Direct employers 500+,Healthcare,2027-01-18,replied,,1,,1,,');
    assert.equal(lines.find(l => l.startsWith('Brokers & consultancies,all,2027-02-01,lives')), 'Brokers & consultancies,all,2027-02-01,lives,,400,,400,300,the plan');
    assert.ok(lines.find(l => l.startsWith('Uncategorised,No vertical,2027-02-01,contacted')));
    assert.deepEqual([lines[1].split(',')[0], lines[lines.length - 1].split(',')[0], lines.some(l => l.startsWith('Healthcare,') || l.includes(',99,'))], ['Direct employers 500+', 'Uncategorised', false]);
    assert.equal((await exportCategoryScorecard(sb, B, { window: 'week', now: NOW })).status, 400);
    assert.equal((await saveStart(sb, { businessId: B, userId: U, body: { value: '2027-01-05' } })).status, 400);
    const saved = await saveStart(sb, { businessId: B, userId: U, body: { value: '2026-12-14' } });
    assert.deepEqual([saved.status, (await sb.from('sales_settings').select('*')).data[0].category_scorecard_start, !!saved.body.event_id], [200, '2026-12-14', true]);
  });
});

test('Scout category_scorecard: read-only, one line per channel with its cells and verticals, the pill, one channel by a vertical’s code', async () => {
  const { salesTools } = await import('./scoutTools.js');
  const tool = salesTools.find(t => t.name === 'category_scorecard');
  assert.deepEqual([tool.pill.text, Object.keys(tool.input_schema.properties)], ['how is each category tracking', ['window', 'category']]);
  await withInputs(async () => {
    const sb = scoreDb({ sales_category_weekly_targets: [{ id: id(43), business_id: B, vertical_key: BIG, week_start: '2027-01-18', measure: 'replied', target: 2, source: 'imported' }] });
    const all = await tool.run(sb, { businessId: B, now: NOW }, { window: 'ytd' });
    assert.deepEqual([all.items.length, all.read], [5, 'category scorecard · ytd · 4 of 4 channels']);
    assert.match(all.items[0].text, /to date · week of 2027-02-08 · counts to date from 2027-01-04 · 0 of 1 channels with a target are green · Apollo lists not read yet · 1 companies sequenced in Apollo are not in Prospector/);
    assert.match(all.items[1].text, /^Direct employers 500\+ \(500\+\) · In sequence 1 · no target · Contacted 1 · no target · Replied 1 \/ 2 · gap · First meeting 1 · no target · Signed 1 · no target · Lives 1,200 · no target · 1 company · verticals: Healthcare 1, Retail 0$/);
    const one = await tool.run(sb, { businessId: B, now: NOW }, { category: 'brk' });
    assert.deepEqual([one.items.length, one.items[1].title, /Lives 0 \(to date 400\) · no target · modelled/.test(one.items[1].text)], [2, 'Brokers & consultancies', true]);
    assert.deepEqual((await sb.from('sales_category_scorecard_events').select('id')).data.length, 0);
  });
});

test('Stage 3: the Monday report by category - the closed week, the channels that carry a figure, the open week’s green count; the email prints the block', async () => {
  const sb = scoreDb({ sales_category_weekly_targets: [{ business_id: B, vertical_key: BIG, week_start: '2027-02-01', measure: 'signed', target: 1, source: 'imported' }] });
  const c = await withInputs(() => mondayCategories(sb, B, { inputs: null, week: '2027-02-01', today: '2027-02-10' }));
  assert.deepEqual([c.week_start, c.rows.map(r => r.channel_key), c.rows[0].cells.signed.actual, c.rows[0].cells.signed.target, c.rows[0].colour, c.summary, c.now], ['2027-02-01', [BIG, SMALL, BRK, UNCATEGORISED], 1, 1, 'green', { green: 1, with_target: 1, channels: 4 }, { green: 1, with_target: 1, channels: 4 }]);
  assert.ok(!('verticals' in c.rows[0]), 'no drawer rides the report');
  const base = { week_start: '2027-02-01', closed: true, target: null, has_target: false, gauges: [], measures: [], engines: [], meetings: 0, bottleneck: null, decision: null, red: [], tracks: null };
  const mail = buildMondayEmail({ ...base, categories: c }), none = buildMondayEmail({ ...base, categories: { error: 'x' } });
  assert.ok(mail.text.includes('BY CATEGORY\nDirect employers 500+: In sequence 0 · to date 1; Contacted 0 · to date 1; Replied 0 · to date 1; First meeting 0 · to date 1; Signed 1 / 1 · to date 1 / 1; Lives 1,200 · to date 1,200'), mail.text);
  assert.ok(mail.text.indexOf('BY CATEGORY') < mail.text.indexOf('ONE DECISION') && mail.html.includes('By category'));
  assert.deepEqual([mail.categories, none.categories, none.text.includes('BY CATEGORY')], [4, 0, false]);
  const start = await loadStart(sb, B);
  assert.deepEqual([start.status, Object.keys(start.body)], [200, ['value', 'plan_week', 'last']]);
});

// ── goals-loop-v1 Stage 2c (M1 / M2): a company in more than one channel ──────────────────────────────────────────────
const tag = (n, channel_key, over = {}) => ({ id: id(900 + n + Object.keys(over).length * 7 + channel_key.length), record_kind: 'opportunity', record_id: id(n), channel_key, source: 'typed', is_primary: false, removed: false, ...over });
test('M1 the membership list: a typed row adds a channel, a removed row takes the derived one off, the typed primary wins, a sub-channel rolls up to its parent once', () => {
  const C = channelTable([...CH, { key: 'ch_peos', name: 'PEOs', kind: 'partner', parent_key: BRK, sort: 3 }, { key: 'ch_old', name: 'Old', kind: 'partner', archived: true, sort: 4 }]);
  assert.deepEqual(channelsOf({ derived: BIG, rows: [] }, C), { own: [BIG], channels: [BIG], primary: BIG, families: 1 });
  assert.deepEqual(channelsOf({ derived: BIG, rows: [tag(1, BRK)] }, C), { own: [BIG, BRK], channels: [BIG, BRK], primary: BIG, families: 2 });
  assert.deepEqual(channelsOf({ derived: BIG, rows: [tag(1, BRK, { is_primary: true })] }, C).primary, BRK);
  assert.deepEqual(channelsOf({ derived: SMALL, rows: [tag(2, SMALL, { removed: true })] }, C), { own: [UNCATEGORISED], channels: [UNCATEGORISED], primary: UNCATEGORISED, families: 0 });
  assert.deepEqual(channelsOf({ derived: SMALL, rows: [tag(2, SMALL, { removed: true }), tag(2, 'ch_peos')] }, C), { own: ['ch_peos'], channels: ['ch_peos', BRK], primary: 'ch_peos', families: 1 });
  assert.deepEqual(channelsOf({ derived: BIG, rows: [tag(1, 'ch_old'), tag(1, 'ch_nowhere'), { ...tag(1, BRK), source: 'derived' }] }, C).own, [BIG], 'an archived or unknown channel, and a stored derived row, add nothing');
  assert.deepEqual([signingChannels(null, { primary: BIG }, C), signingChannels('ch_peos', { primary: BIG }, C), signingChannels('ch_old', { primary: BIG }, C), signingChannels(null, { primary: UNCATEGORISED }, C)], [[BIG], ['ch_peos', BRK], [BIG], [UNCATEGORISED]]);
  assert.deepEqual([inTwoLine(0), inTwoLine(1), inTwoLine(1200)], [null, '1 company counted in two channels', '1,200 companies counted in two channels']);
});

test('M2 counting: activity counts in EVERY channel the company is in; signed and lives count ONCE, under the signing’s channel', () => {
  const both = inputsOf({ memberships: [tag(1, BRK)] }), week = (inputs, w, c, m) => loadCategoryWeek(inputs, w)[c][m].value;
  assert.deepEqual(categoryFacts(both).list.find(f => f.name === 'Alpha Health').own, [BIG, BRK]);
  assert.deepEqual([week(both, '2027-01-18', BIG, 'replied'), week(both, '2027-01-18', BRK, 'replied'), week(both, '2027-01-25', BRK, 'first_meeting'), week(both, '2027-01-11', BRK, 'started')], [1, 1, 1, 1]);
  assert.deepEqual([week(both, '2027-02-01', BIG, 'signed'), week(both, '2027-02-01', BIG, 'lives'), week(both, '2027-02-01', BRK, 'signed'), week(both, '2027-02-01', BRK, 'lives')], [1, 1200, 1, 400], 'signed under its primary channel only: the broker row holds Broker One alone');
  const moved = inputsOf({ memberships: [tag(1, BRK)], signedIn: [{ id: id(1), signed_channel_key: BRK }] });
  assert.deepEqual([week(moved, '2027-02-01', BIG, 'signed'), week(moved, '2027-02-01', BIG, 'lives'), week(moved, '2027-02-01', BRK, 'signed'), week(moved, '2027-02-01', BRK, 'lives')], [0, 0, 2, 1600], 'the signing’s own channel takes it, once');
  const primary = inputsOf({ memberships: [tag(1, BRK, { is_primary: true })] });
  assert.deepEqual([categoryFacts(primary).list.find(f => f.name === 'Alpha Health').channel, week(primary, '2027-02-01', BIG, 'signed'), week(primary, '2027-02-01', BRK, 'signed')], [BRK, 0, 2]);
  const gone = inputsOf({ memberships: [tag(2, SMALL, { removed: true })] });
  assert.deepEqual([week(gone, '2027-02-08', SMALL, 'replied'), week(gone, '2027-02-08', UNCATEGORISED, 'replied')], [0, 1], 'a membership taken off: the company reports under Uncategorised');
});

test('M2 the total: each company once, and the page is told how many sit in two channels; a drawer line carries its channels', () => {
  const body = categoryBody({ inputs: inputsOf({ memberships: [tag(1, BRK)] }), window: 'ytd', today: '2027-02-10' }), of = k => body.channels.find(r => r.channel_key === k);
  assert.deepEqual([of(BIG).cells.replied.actual, of(SMALL).cells.replied.actual, of(BRK).cells.replied.actual, body.total.cells.replied.actual], [1, 1, 1, 2], 'the rows sum to 3; two companies replied');
  assert.deepEqual([body.total.cells.signed.actual, body.total.cells.lives.actual, body.total.in_two, body.total.note, body.total.companies], [3, 1200 + 50 + 400, 1, '1 company counted in two channels', 5]);
  const lines = of(BRK).verticals.flatMap(v => v.companies);
  assert.deepEqual(lines.map(c => [c.name, c.channels, c.primary]).sort(), [['Alpha Health', [BIG, BRK], BIG], ['Broker One', [BRK], BRK]]);
  assert.equal(of(BRK).companies, 2);
  const plain = categoryBody({ inputs: inputsOf(), window: 'ytd', today: '2027-02-10' });
  assert.deepEqual([plain.total.in_two, plain.total.note, plain.total.cells.replied.actual], [0, null, 2]);
});

test('M1 the derived memberships are stored: one row a record under its channel, never over a typed row, a stale one removed; a second pass writes nothing', async () => {
  const sb = fakeSupabase({ sales_company_channels: [
    { id: id(700), business_id: B, record_kind: 'opportunity', record_id: id(1), channel_key: BIG, source: 'typed', is_primary: true, removed: false },
    { id: id(701), business_id: B, record_kind: 'opportunity', record_id: id(2), channel_key: BIG, source: 'derived', is_primary: true, removed: false },
  ] });
  const stored = async () => (await sb.from('sales_company_channels').select('*')).data;
  const first = await syncDerivedChannels(sb, { businessId: B, inputs: inputsOf({ memberships: await stored() }), now: NOW });
  assert.deepEqual(first, { written: 3, removed: 1, kept_typed: 1 });
  assert.deepEqual((await stored()).map(r => [r.record_kind, r.record_id, r.channel_key, r.source, r.is_primary]).sort(), [
    ['opportunity', id(1), BIG, 'typed', true], ['opportunity', id(2), SMALL, 'derived', true], ['opportunity', id(4), SMALL, 'derived', true], ['partner', id(5), BRK, 'derived', true],
  ].sort());
  assert.deepEqual(await syncDerivedChannels(sb, { businessId: B, inputs: inputsOf({ memberships: await stored() }), now: NOW }), { written: 0, removed: 0, kept_typed: 1 });
});

test('goals-loop Stage 3: a sub-channel prints under its parent, a row carries its head fields, a typed week target says what the formula would be, the total says a closed week is the Monday write', () => {
  const SUB = 'ch_brokers_regional';
  const C = channelTable([{ key: SUB, name: 'Regional brokers', kind: 'partner', parent_key: BRK, sort: 0, status: 'proposed', lives_target: 900, share: 0.1, updated_at: 's1' }, ...CH.map((c, i) => ({ ...c, sort: i + 1 }))]);
  const targets = [{ vertical_key: SMALL, week_start: '2027-02-08', measure: 'contacted', target: 4, source: 'typed' }, { vertical_key: BIG, week_start: '2027-02-08', measure: 'contacted', target: 2, source: 'formula' }];
  const body = categoryBody({ inputs: inputsOf({ channels: C }), targets, today: '2027-02-10', formulaOf: (v, m, w) => (v === SMALL && m === 'contacted' && w === '2027-02-08' ? 6 : null) });
  assert.deepEqual(body.channels.map(r => [r.channel_key, r.parent_key]), [[BIG, null], [SMALL, null], [BRK, null], [SUB, BRK], [UNCATEGORISED, null]], 'the sub-channel sorts first by the owner’s order and still prints under its parent');
  const of = k => body.channels.find(r => r.channel_key === k);
  assert.deepEqual(of(SUB).head, { lives_target: 900, share: 0.1, owner_user_id: undefined, eoy_goal_count: undefined, eoy_goal_label: undefined, status: 'proposed', stamp: 's1' });
  assert.equal(of(UNCATEGORISED).head, undefined);
  assert.deepEqual([of(SMALL).cells.contacted.source, of(SMALL).cells.contacted.formula, of(BIG).cells.contacted.source, 'formula' in of(BIG).cells.contacted, of(BRK).cells.contacted.source], ['typed', 6, 'formula', false, undefined]);
  assert.equal(body.total.closed_note, 'closed week: rows are the Monday write', 'the Week window prints the to-date pair, which holds closed weeks');
  assert.equal(categoryBody({ inputs: inputsOf({ channels: C, start: null }), targets, today: '2027-02-10' }).total.closed_note, null, 'the open week alone is read live');
  assert.equal(categoryBody({ inputs: inputsOf({ channels: C }), targets, window: 'ytd', today: '2027-02-10' }).channels[1].cells.contacted.source, undefined, 'a summed window has no one cell to type');
});

test('goals-loop Stage 4, Me: only the channels the member owns - no Uncategorised row and no total; a sub-channel whose parent is off the page stands on its own', () => {
  const inputs = inputsOf({ channels: channelTable([{ ...CH[0], owner_user_id: U }, CH[1], { ...CH[2], owner_user_id: U, parent_key: SMALL }]) });
  const mine = categoryBody({ inputs, today: '2027-02-10', owner: U }), team = categoryBody({ inputs, today: '2027-02-10' }), nobody = categoryBody({ inputs, today: '2027-02-10', owner: id(999) });
  assert.deepEqual(mine.channels.map(r => [r.channel_key, r.parent_key]), [[BIG, null], [BRK, null]]);
  assert.deepEqual([mine.total, mine.scope.owner, mine.summary.channels], [null, U, 2]);
  assert.deepEqual(team.channels.map(r => [r.channel_key, r.parent_key]), [[BIG, null], [SMALL, null], [BRK, SMALL], [UNCATEGORISED, null]]);
  assert.deepEqual([team.scope.owner, !!team.total, nobody.channels], [null, true, []]);
});
