// category-scorecard-v1 Stage 2 - node --test api/sales/categoryScorecard.test.mjs
// The widened accounts pull, the Apollo list read, the category reader, the Monday second pass, the targets import and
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
  exportCategoryScorecard, loadCategoryScorecard, saveStart, mondayCategories, loadStart,
} from './categoryScorecard.js';
import { buildMondayEmail } from './teamEmails/mondayEmail.js';
import { verticalTable, DEFAULT_VERTICALS } from '../../src/constants/verticals.js';
import { SCORECARD_DEFAULTS } from '../../src/utils/weeklyTargets.js';
import { mondaysOfMonth, readCategoryTargetsCsv, CATEGORY_MEASURES, EXPORT_HEADER, UNCATEGORISED } from '../../src/utils/categoryScorecard.js';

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
  { key: 'healthcare', label: 'Healthcare', short_code: 'HLT', kind: 'employer', apollo_label_ids: ['L-HLT'] },
  { key: 'retail', label: 'Retail', short_code: 'RET', kind: 'employer', apollo_label_ids: ['L-RET'] },
  { key: 'brokers_consultants', label: 'Brokers & consultants', short_code: 'BRK', kind: 'partner', apollo_label_ids: ['L-BRK'], lives_via_channel: 400 },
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
  const sb = listDb(), swap = listReads.labels;
  listReads.labels = async ctx => { ctx.callCounter.count += 1; return LABELS; };
  try {
    const ctx = { callCounter: { count: 18, max: 50 }, endpointCounts: {} };
    assert.equal(await listsRanToday(sb, B, NOW), false);
    const dry = await runListRead(sb, { businessId: B, accounts: ACCOUNTS, ctx: { callCounter: { count: 0, max: 5 }, endpointCounts: {} }, apply: false, now: NOW });
    assert.deepEqual([dry.applied, dry.ledger.written, (await sb.from('sales_flow_events').select('id')).data.length, (await sb.from('sales_category_scorecard_events').select('id')).data.length], [false, 2, 0, 0]);
    const r = await runListRead(sb, { businessId: B, accounts: ACCOUNTS, ctx, pull: { pages: 18, total_pages: 18, truncated: false }, now: NOW });
    const d = r.ledger;
    assert.deepEqual([d.pages, d.accounts, d.matched, d.matched_by, d.written, d.kept_typed, d.two_lists, d.not_in_prospector, d.org_ids_stored, d.labels_calls, d.main_counter], [18, 3, 3, { account_id: 2, domain: 1, name: 0 }, 2, 1, 0, 0, 1, 1, 19]);
    assert.match(r.line, /^Read 2027-02-10 · 5 lists · 3 matched · 2 written$/);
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
  } finally { listReads.labels = swap; forgetVerticals(sb, B); }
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
    rows, companies, stageLog: [], settings: SCORECARD_DEFAULTS, start: '2027-01-04', start_from: 'plan',
    sequencedFirst: [{ account_id: 'acc-1', name: 'Alpha Health', first_sequenced_at: '2027-01-12T17:00:00Z' }, { account_id: 'acc-2', name: 'Beta Shops', first_sequenced_at: '2027-02-08T17:00:00Z' }, { account_id: 'acc-zz', name: 'Not In Prospector', first_sequenced_at: '2027-02-08T17:00:00Z' }],
    livePartners: [{ id: id(5), name: 'Broker One', pipeline_status: 'live' }], liveMoves: [{ id: id(80), goal_id: id(5), at: '2027-02-04T18:00:00Z', to_status: 'live' }, { id: id(81), goal_id: id(5), at: '2027-02-09T18:00:00Z', to_status: 'live' }],
    ...over,
  };
}

test('first event once: a company counts in the week of its FIRST reply, meeting, sequence email and signature, and never again', () => {
  const inputs = inputsOf(), facts = categoryFacts(inputs);
  const alpha = facts.list.find(f => f.name === 'Alpha Health');
  assert.deepEqual(alpha.days, { contacted: '2027-01-12', started: '2027-01-12', replied: '2027-01-20', first_meeting: '2027-01-28', signed: '2027-02-03' });
  assert.equal(categoryFacts(inputs), facts, 'one computation per read set');
  const week = (w, v, m) => loadCategoryWeek(inputs, w)[v][m].value;
  assert.deepEqual(['2027-01-18', '2027-02-01'].map(w => week(w, 'healthcare', 'replied')), [1, 0], 'the second reply (Feb 4) is not a second count');
  assert.deepEqual(['2027-01-25', '2027-02-01'].map(w => week(w, 'healthcare', 'first_meeting')), [1, 0]);
  assert.deepEqual([week('2027-02-01', 'healthcare', 'signed'), week('2027-02-01', 'healthcare', 'lives')], [1, 1200]);
  assert.deepEqual([week('2027-02-08', 'retail', 'started'), week('2027-02-08', 'retail', 'contacted'), week('2027-02-08', 'retail', 'replied'), week('2027-01-25', 'retail', 'replied')], [1, 1, 1, 0], 'a LinkedIn reply counts; an out-of-office does not');
  assert.deepEqual([week('2027-02-01', 'retail', 'signed'), week('2027-02-01', 'retail', 'lives')], [1, 50], 'a signed employer the funnel never approached still signs, on its own record’s vertical');
});

test('partners and the uncategorised row: Live counts on the day it was first set with modelled lives; no vertical = uncategorised; no record = no row at all', () => {
  const inputs = inputsOf(), facts = categoryFacts(inputs);
  const w = loadCategoryWeek(inputs, '2027-02-01');
  assert.deepEqual([w.brokers_consultants.signed.value, w.brokers_consultants.lives.value, w.brokers_consultants.lives.detail], [1, 400, { signed: 1, modelled: 1, lives_unknown: 0 }]);
  assert.equal(loadCategoryWeek(inputs, '2027-02-08').brokers_consultants.signed.value, 0);
  assert.deepEqual([w[UNCATEGORISED].contacted.value, w[UNCATEGORISED].replied.value, w[UNCATEGORISED].contacted.detail.companies], [1, 0, ['No Vertical Co']]);
  assert.deepEqual(facts.gaps, { sequenced_not_in_prospector: 1, approached_with_no_record: 1, live_partner_with_no_date: 0 });
  assert.ok(!facts.list.some(f => f.name === 'Ghost Co' || f.name === 'Not In Prospector'));
  assert.deepEqual(Object.keys(w), ['healthcare', 'retail', 'brokers_consultants', 'peo_platforms', 'tech', UNCATEGORISED]);
});

test('the body: week / to date / 12 months off one reader; the to-date boundary is the start week; no target = grey words; a closed week reads its stored row', () => {
  const inputs = inputsOf();
  const targets = [['healthcare', '2027-01-04', 'replied', 1], ['healthcare', '2027-01-18', 'replied', 1], ['healthcare', '2026-12-28', 'replied', 5], ['retail', '2027-02-08', 'contacted', 4]].map(([vertical_key, week_start, measure, target]) => ({ vertical_key, week_start, measure, target, source: 'imported' }));
  const actuals = [{ vertical_key: 'healthcare', week_start: '2027-01-25', measure: 'first_meeting', value: 3, source: 'typed' }, { vertical_key: 'retail', week_start: '2027-02-08', measure: 'contacted', value: 9, source: 'read' }];
  const body = w => categoryBody({ inputs, targets, actuals, window: w, today: '2027-02-10' });
  const week = body('week'), ytd = body('ytd'), year = body('12m');
  const cell = (b, v, m) => b.rows.find(r => r.vertical_key === v).cells[m];
  assert.deepEqual(week.rows.map(r => r.vertical_key), ['healthcare', 'retail', 'brokers_consultants', UNCATEGORISED]);
  assert.deepEqual([cell(week, 'healthcare', 'replied').actual, cell(week, 'healthcare', 'replied').to_date, cell(week, 'healthcare', 'replied').colour], [0, { actual: 1, target: 2 }, 'amber'], 'the Dec 28 target sits before the start week and is not in the to-date pair');
  assert.deepEqual([cell(ytd, 'healthcare', 'replied').actual, cell(ytd, 'healthcare', 'replied').target, cell(year, 'healthcare', 'replied').target], [1, 2, 7]);
  assert.deepEqual([cell(ytd, 'healthcare', 'first_meeting').actual, cell(week, 'retail', 'contacted').actual, cell(week, 'retail', 'contacted').colour], [3, 1, 'red'], 'typed stands; a read row of an open week does not');
  assert.deepEqual([cell(week, 'healthcare', 'signed').colour, cell(week, 'healthcare', 'signed').text, cell(week, 'brokers_consultants', 'lives').modelled], ['grey', 'no target', true]);
  assert.deepEqual([week.summary, week.start, week.started, week.rows[3].label, week.rows[3].by_kind, week.rows[0].no_list, week.rows[0].lists], [{ green: 0, with_target: 2, categories: 4 }, '2027-01-04', true, 'Uncategorised', { employer: 1, partner: 0, other: 0 }, false, []]);
  assert.deepEqual(week.rows[0].companies.map(c => [c.name, c.stage, c.stage_day]), [['Alpha Health', 'signed', '2027-02-03']]);
  const notYet = categoryBody({ inputs: inputsOf({ start: '2027-03-01' }), targets, actuals, window: 'ytd', today: '2027-02-10' });
  assert.deepEqual([notYet.started, notYet.rows[0].cells.replied.to_date, notYet.rows[0].cells.replied.actual], [false, null, 0]);
});

test('Stage 3: a drawer line carries its record owner and stored tier; the body can stand on a closed week', () => {
  const inputs = inputsOf({ qualItems: [{ key: `employer:${id(1)}`, tier: 'A' }, { key: 'beta shops', tier: 'C' }] });
  const body = categoryBody({ inputs, today: '2027-02-10', owners: new Map([[`employer:${id(1)}`, U]]) });
  assert.deepEqual(body.rows[0].companies.map(c => [c.name, c.owner_user_id, c.tier]), [['Alpha Health', U, 'A']]);
  assert.deepEqual(body.rows[1].companies.map(c => [c.name, c.owner_user_id, c.tier]).sort(), [['Beta Shops', null, 'C'], ['Quiet Signed Co', null, null]], 'a visiting company’s tier is stored under its normalised name');
  const closed = categoryBody({ inputs, today: '2027-02-10', week: '2027-02-01' });
  assert.deepEqual([closed.week_start, closed.rows[0].cells.signed.actual, body.rows[0].cells.signed.actual, closed.rows[0].cells.signed.to_date.actual], ['2027-02-01', 1, 0, 1]);
});

// ── the Monday second pass, the import, the export ─────────────────────────────────────────────────────────────────
const scoreDb = (extra = {}) => fakeSupabase({
  sales_verticals: VROWS.map((v, i) => ({ id: id(900 + i), business_id: B, rules_json: {}, sort: i, archived_at: null, code_source: 'standard', apollo_label_names: [], lives_via_channel: null, lives_basis: null, ...v })),
  sales_category_weekly_targets: [], sales_category_weekly_actuals: [], sales_category_scorecard_events: [], sales_settings: [{ business_id: B, category_scorecard_start: null }], sales_settings_events: [], ...extra,
}, { now: () => NOW });
const withInputs = async run => { const swap = categoryReads.inputs; categoryReads.inputs = async () => inputsOf(); try { return await run(); } finally { categoryReads.inputs = swap; } };

test('Monday second pass: one read row per vertical x measure of the closed week, idempotent, never over a typed row; by hand it asks before replacing', async () => {
  await withInputs(async () => {
    const sb = scoreDb({ sales_category_weekly_actuals: [{ id: id(40), business_id: B, vertical_key: 'healthcare', week_start: '2027-02-01', measure: 'signed', value: 7, source: 'typed', typed_by: U }] });
    const open = await writeCategoryActuals(sb, { businessId: B, weekStart: '2027-02-08', now: NOW });
    assert.deepEqual([open.status, /still open/.test(open.body.error)], [400, true]);
    const r = await writeCategoryActuals(sb, { businessId: B, now: NOW });
    assert.deepEqual([r.status, r.body.week_start, r.body.verticals, r.body.written, r.body.kept_typed], [200, '2027-02-01', 6, 6 * CATEGORY_MEASURES.length - 1, 1]);
    const rows = (await sb.from('sales_category_weekly_actuals').select('*')).data;
    const of = (v, m) => rows.find(x => x.vertical_key === v && x.measure === m);
    assert.deepEqual([rows.length, of('healthcare', 'signed').value, of('healthcare', 'signed').source, of('healthcare', 'lives').value, of('retail', 'signed').value, of('tech', 'replied').value, of(UNCATEGORISED, 'contacted').value], [36, 7, 'typed', 1200, 1, 0, 1]);
    const again = await writeCategoryActuals(sb, { businessId: B, now: NOW });
    assert.deepEqual([again.body.written, (await sb.from('sales_category_weekly_actuals').select('id')).data.length, (await sb.from('sales_category_scorecard_events').select('kind')).data.map(e => e.kind)], [35, 36, ['write_actuals', 'write_actuals']]);
    const hand = await writeCategoryActuals(sb, { businessId: B, origin: 'manual', userId: U, now: NOW });
    assert.deepEqual([hand.status, hand.body.code, hand.body.rows, hand.body.typed], [409, 'confirm', 36, 1]);
    assert.equal((await writeCategoryActuals(sb, { businessId: B, origin: 'manual', userId: U, confirm: true, now: NOW })).status, 200);
  });
});

test('the targets file: a month is split evenly over its Mondays (4 and 5), a week row stands over the split, an unknown category is unmapped', () => {
  assert.deepEqual([mondaysOfMonth('2027-02'), mondaysOfMonth('2027-03'), mondaysOfMonth('2027-13')], [['2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22'], ['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29'], []]);
  const read = readCategoryTargetsCsv('Category,Month,Week_start,Measure,Target,Lives_via_channel\nHLT,2027-03,,replied,10,\nhealthcare,2027-02,,First meeting,6,\nHealthcare,,2027-02-08,first_meeting,5,\nBrokers & consultants,,2027-02-01,signed,1,450\nPE firms,,2027-02-01,signed,2,\n', VROWS);
  assert.deepEqual(read.rows.filter(r => r.measure === 'replied').map(r => [r.week_start, r.target, r.detail.of]), mondaysOfMonth('2027-03').map(w => [w, 2, 5]));
  assert.deepEqual(read.rows.filter(r => r.measure === 'first_meeting').map(r => [r.week_start, r.target, r.detail?.split || null]), [['2027-02-01', 1.5, 'month'], ['2027-02-08', 5, null], ['2027-02-15', 1.5, 'month'], ['2027-02-22', 1.5, 'month']]);
  assert.deepEqual([read.unmapped, read.lives, read.rows.length, read.file_rows], [['PE firms'], [{ vertical_key: 'brokers_consultants', lives_via_channel: 450 }], 10, 5]);
  assert.match(readCategoryTargetsCsv('category,week_start,measure,target\nHLT,2027-02-02,replied,1\n', VROWS).error, /Row 2: week_start must be a Monday/);
  assert.match(readCategoryTargetsCsv('category,week_start,measure,target\nHLT,2027-02-01,replied,1\nHLT,2027-02-01,replied,2\n', VROWS).error, /Row 3 repeats/);
  assert.match(readCategoryTargetsCsv('category,measure,target\nHLT,replied,1\n', VROWS).error, /week_start or a month column/);
});

test('targets import: plan lists 3 and writes 0; act writes 3 and one event; Undo removes 3; a typed row is never replaced', async () => {
  const sb = scoreDb();
  const csv = 'category,week_start,measure,target,lives_via_channel\nHLT,2027-02-08,replied,4,\nRET,2027-02-08,contacted,12,\nBRK,2027-02-08,signed,1,450\nNorthwind,2027-02-08,signed,1,\n';
  const plan = await planTargetsImport(sb, { businessId: B, body: { csv } });
  assert.deepEqual([plan.status, plan.body.writes, plan.body.applied, plan.body.unmapped, plan.body.line, (await sb.from('sales_category_weekly_targets').select('id')).data.length], [200, 3, false, ['Northwind'], '3 rows · 3 new · 0 changed · 0 unchanged · 1 unmapped', 0]);
  assert.equal((await actTargetsImport(sb, { businessId: B, userId: U, body: { csv, expect: 2 }, now: NOW })).status, 409);
  const act = await actTargetsImport(sb, { businessId: B, userId: U, body: { csv, filename: 'fixture.csv', expect: 3 }, now: NOW });
  const stored = (await sb.from('sales_category_weekly_targets').select('*')).data;
  assert.deepEqual([act.status, act.body.written, stored.length, stored.every(r => r.source === 'imported' && r.detail.file === 'fixture.csv'), (await sb.from('sales_verticals').select('*').eq('key', 'brokers_consultants')).data[0].lives_via_channel], [200, 3, 3, true, 450]);
  forgetVerticals(sb, B);
  const same = await actTargetsImport(sb, { businessId: B, userId: U, body: { csv }, now: NOW + 1000 });
  assert.deepEqual([same.body.applied, same.body.counts.unchanged], [false, 3]);
  assert.equal((await undoTargetsImport(sb, { businessId: B, userId: U, eventId: id(1), now: NOW })).status, 409);
  const undo = await undoTargetsImport(sb, { businessId: B, userId: U, eventId: act.body.event.id, now: NOW + 2000 });
  assert.deepEqual([undo.status, undo.body.removed, (await sb.from('sales_category_weekly_targets').select('id')).data.length, (await sb.from('sales_verticals').select('*').eq('key', 'brokers_consultants')).data[0].lives_via_channel, (await sb.from('sales_category_scorecard_events').select('kind')).data.map(e => e.kind)], [200, 3, 0, 400, ['import_targets', 'undo']]);
  assert.equal((await undoTargetsImport(sb, { businessId: B, userId: U, eventId: act.body.event.id, now: NOW + 3000 })).status, 409);
  forgetVerticals(sb, B);
  const typed = scoreDb({ sales_category_weekly_targets: [{ id: id(41), business_id: B, vertical_key: 'healthcare', week_start: '2027-02-08', measure: 'replied', target: 9, source: 'typed' }] });
  const kept = await actTargetsImport(typed, { businessId: B, userId: U, body: { csv }, now: NOW });
  assert.deepEqual([kept.body.written, kept.body.counts.kept_typed, (await typed.from('sales_category_weekly_targets').select('*').eq('measure', 'replied')).data[0].target], [2, 1, 9]);
  forgetVerticals(typed, B);
});

test('the reader route body, the export and the start date', async () => {
  await withInputs(async () => {
    const sb = scoreDb({ sales_category_weekly_targets: [{ id: id(42), business_id: B, vertical_key: 'healthcare', week_start: '2027-01-18', measure: 'replied', target: 2, source: 'imported' }] });
    assert.equal((await loadCategoryScorecard(sb, B, { window: 'month', now: NOW })).status, 400);
    const r = await loadCategoryScorecard(sb, B, { window: 'ytd', now: NOW });
    assert.deepEqual([r.status, r.body.window, r.body.rows.length, r.body.measures.map(m => m.label), r.body.last_synced], [200, 'ytd', 4, ['In sequence', 'Contacted', 'Replied', 'First meeting', 'Signed', 'Lives'], null]);
    const a = await exportCategoryScorecard(sb, B, { window: 'ytd', now: NOW }), b = await exportCategoryScorecard(sb, B, { window: 'ytd', now: NOW + 5000 });
    const lines = a.body.csv.trim().split('\n');
    assert.equal(a.body.csv, b.body.csv, 'byte-stable');
    assert.equal(lines[0], EXPORT_HEADER.join(','));
    assert.equal(lines.find(l => l.startsWith('Healthcare,2027-01-18,replied')), 'Healthcare,2027-01-18,replied,2,1,2,1,,');
    assert.deepEqual([lines[1].split(',')[0], lines[lines.length - 1].split(',')[0]], ['Healthcare', 'Uncategorised']);
    assert.equal((await exportCategoryScorecard(sb, B, { window: 'week', now: NOW })).status, 400);
    assert.equal((await saveStart(sb, { businessId: B, userId: U, body: { value: '2027-01-05' } })).status, 400);
    const saved = await saveStart(sb, { businessId: B, userId: U, body: { value: '2026-12-14' } });
    assert.deepEqual([saved.status, (await sb.from('sales_settings').select('*')).data[0].category_scorecard_start, !!saved.body.event_id], [200, '2026-12-14', true]);
  });
});

test('Scout category_scorecard: read-only, one line per category with its cells, the pill, one category by its code', async () => {
  const { salesTools } = await import('./scoutTools.js');
  const tool = salesTools.find(t => t.name === 'category_scorecard');
  assert.deepEqual([tool.pill.text, Object.keys(tool.input_schema.properties)], ['how is each category tracking', ['window', 'category']]);
  await withInputs(async () => {
    const sb = scoreDb({ sales_category_weekly_targets: [{ id: id(43), business_id: B, vertical_key: 'healthcare', week_start: '2027-01-18', measure: 'replied', target: 2, source: 'imported' }] });
    const all = await tool.run(sb, { businessId: B, now: NOW }, { window: 'ytd' });
    assert.deepEqual([all.items.length, all.read], [5, 'category scorecard · ytd · 4 of 4 categories']);
    assert.match(all.items[0].text, /to date · week of 2027-02-08 · counts to date from 2027-01-04 · 0 of 1 categories with a target are green · Apollo lists not read yet · 1 companies sequenced in Apollo are not in Prospector/);
    assert.match(all.items[1].text, /^Healthcare · In sequence 1 · no target · Contacted 1 · no target · Replied 1 \/ 2 · gap · First meeting 1 · no target · Signed 1 · no target · Lives 1,200 · no target · 1 company$/);
    const one = await tool.run(sb, { businessId: B, now: NOW }, { category: 'brk' });
    assert.deepEqual([one.items.length, one.items[1].title, /Lives 0 \(to date 400\) · no target · modelled/.test(one.items[1].text)], [2, 'Brokers & consultants', true]);
    assert.deepEqual((await sb.from('sales_category_scorecard_events').select('id')).data.length, 0);
  });
});

test('Stage 3: the Monday report by category - the closed week, the rows that carry a figure, the open week’s green count; the email prints the block', async () => {
  const sb = scoreDb({ sales_category_weekly_targets: [{ business_id: B, vertical_key: 'healthcare', week_start: '2027-02-01', measure: 'signed', target: 1, source: 'imported' }] });
  const c = await withInputs(() => mondayCategories(sb, B, { inputs: null, week: '2027-02-01', today: '2027-02-10' }));
  assert.deepEqual([c.week_start, c.rows.map(r => r.vertical_key), c.rows[0].cells.signed.actual, c.rows[0].cells.signed.target, c.rows[0].colour, c.summary, c.now], ['2027-02-01', ['healthcare', 'retail', 'brokers_consultants', UNCATEGORISED], 1, 1, 'green', { green: 1, with_target: 1, categories: 4 }, { green: 1, with_target: 1, categories: 4 }]);
  assert.ok(!('companies' in c.rows[0]), 'no drawer rides the report');
  const base = { week_start: '2027-02-01', closed: true, target: null, has_target: false, gauges: [], measures: [], engines: [], meetings: 0, bottleneck: null, decision: null, red: [], tracks: null };
  const mail = buildMondayEmail({ ...base, categories: c }), none = buildMondayEmail({ ...base, categories: { error: 'x' } });
  assert.ok(mail.text.includes('BY CATEGORY\nHealthcare: In sequence 0 · to date 1; Contacted 0 · to date 1; Replied 0 · to date 1; First meeting 0 · to date 1; Signed 1 / 1 · to date 1 / 1; Lives 1,200 · to date 1,200'), mail.text);
  assert.ok(mail.text.indexOf('BY CATEGORY') < mail.text.indexOf('ONE DECISION') && mail.html.includes('By category'));
  assert.deepEqual([mail.categories, none.categories, none.text.includes('BY CATEGORY')], [4, 0, false]);
  const start = await loadStart(sb, B);
  assert.deepEqual([start.status, Object.keys(start.body)], [200, ['value', 'plan_week', 'last']]);
});
