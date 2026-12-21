import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { STATE_KEY, MAX_CALLS, LOOKUP_CALLS, LOOKUPS_A_DAY, NAME_SLOTS, reduceAccount, tiersAgree, joinTiers, apolloOf, compareCounts, compareState, compareSummary, compareReads, runApolloCompare, saveCompareNames, cleanNames, namesSet, accountFields, resolveIds } from './apolloTierCompare.js';
import { visitorTracks, apolloCsv, APOLLO_CSV_COLUMNS } from './visitorTracks.js';

// qualification-score-v2 Stage 4b - the diff against Apollo's HL Tier over invented accounts: no Apollo call is made
// here (compareReads is swapped), the store is the in-memory one. The names and ids are invented too: the real ones
// are the workspace's data, typed by its owner and looked up once (rulings 1830 #3).
const B = randomUUID(), OPP = randomUUID();
const IDS = { lists: { A: 'list-a', B: 'list-b', C: 'list-c', NQ: 'list-nq' }, fields: { tier: 'f-tier', reason: 'f-reason', weeks: 'f-weeks', identified: 'f-identified', scored_on: 'f-scored' } };
const NAMES = { lists: { A: 'Alpha accounts', B: 'Beta accounts', C: 'Gamma accounts', NQ: 'Out accounts' }, fields: { tier: 'Grade', reason: 'Grade reason', weeks: 'Weeks active', identified: 'People seen', scored_on: 'Graded on' } };
const APOLLO_LISTS = [...Object.entries(IDS.lists).map(([k, id]) => ({ id, name: NAMES.lists[k] })), { id: 'another-list', name: 'Holiday radar' }];
const APOLLO_FIELDS = Object.entries(IDS.fields).map(([k, id]) => ({ id, name: NAMES.fields[k] }));
const F = IDS.fields, TIER_LISTS = IDS.lists;
const reduce = a => reduceAccount(a, IDS);
const acct = (id, name, list, { tier, reason = 'Visited 2 weeks', weeks = 2, identified = 1, ...extra } = {}) => ({ id, name, domain: `${name.toLowerCase().replace(/\W/g, '')}.example`, label_ids: list ? [TIER_LISTS[list], 'another-list'] : ['another-list'], typed_custom_fields: { [F.tier]: tier, [F.reason]: reason, [F.weeks]: weeks, [F.identified]: identified, [F.scored_on]: '2026-12-18T00:00:00Z' }, ...extra });
const item = (key, tier, extra = {}) => ({ key, name: key, tier, points: 0, parts: {}, reason: null, always_on: false, employees: null, record: null, ...extra });

test('an Apollo account is reduced to its ids, tier, the REVIEW bit and two counts; the tier is the HL Tier field, else the list; the reason text is never kept', () => {
  const a = reduce(acct('a1', 'Up Co', 'B', { tier: 'A – Hot', reason: 'REVIEW: emailed by Jordan (Jor) 555-010-9999', organization_id: 'o1' }));
  assert.deepEqual(a, { id: 'a1', organization_id: 'o1', name: 'Up Co', domain: 'upco.example', in_lists: 1, tier: 'A', review: true, weeks: 2, identified: 1, scored_on: '2026-12-18' });
  assert.ok(!/Jordan|555/.test(JSON.stringify(a)));
  assert.deepEqual(['B – Qualified', 'C – Watch', 'NQ', 'nq', '', null].map(tier => reduce(acct('x', 'X', 'C', { tier })).tier), ['B', 'C', 'NQ', 'NQ', 'C', 'C']);
  assert.deepEqual([reduce(acct('x', 'X', null)).in_lists, reduce(acct('x', 'X', null)).tier], [0, null]);
  assert.equal(reduce(acct('x', 'X', 'B', { reason: 'In a sequence; review later' })).review, false, 'REVIEW must open the reason');
});

test('agreeing = the same letter, or (ruling 2) our review track against an Apollo A / B whose reason opens REVIEW', () => {
  const ours = (tier, track = tier) => ({ tier, track });
  assert.equal(tiersAgree(ours('B'), { tier: 'B', review: false }), true);
  assert.equal(tiersAgree(ours('C', 'review'), { tier: 'B', review: true }), true);
  assert.equal(tiersAgree(ours('C', 'review'), { tier: 'A', review: true }), true);
  assert.equal(tiersAgree(ours('C', 'review'), { tier: 'B', review: false }), false);
  assert.equal(tiersAgree(ours('C', 'review'), { tier: 'NQ', review: true }), false);
  assert.equal(tiersAgree(ours('C'), { tier: 'B', review: true }), false, 'a plain C is not the review track');
  assert.equal(tiersAgree(ours('A'), { tier: 'B', review: true }), false);
});

test('the join: account id, else organization id, else the record\'s or the visit\'s domain, else the name; an account no company reaches is counted', () => {
  const accounts = [acct('a1', 'By Id', 'A', { tier: 'A' }), acct('a2', 'By Org', 'B', { tier: 'B', organization_id: 'o2' }), acct('a3', 'By Domain', 'C', { tier: 'C' }), acct('a4', 'Visit Domain Inc', 'C', { tier: 'C' }), acct('a5', 'By Name, Inc.', 'NQ', { tier: 'NQ' }), acct('a6', 'Nobody', 'NQ', { tier: 'NQ' })].map(reduce);
  const rec = (n, r) => [`employer:${n}`, r];
  const items = [item('id', 'A', { record: { type: 'employer', id: 1 } }), item('org', 'B', { record: { type: 'employer', id: 2 } }), item('dom', 'C', { record: { type: 'employer', id: 3 } }), item('visit', 'C'), item('by name', 'NQ', { name: 'By Name Inc' }), item('alone', 'NQ')];
  const j = joinTiers({ items, accounts, records: new Map([rec(1, { account_id: 'a1' }), rec(2, { org_id: 'o2' }), rec(3, { domain: 'https://www.bydomain.example/about' })]), domainOf: key => (key === 'visit' ? 'visitdomaininc.example' : null) });
  assert.deepEqual([...j.matched].map(([k, a]) => [k, a.id]), [['id', 'a1'], ['org', 'a2'], ['dom', 'a3'], ['visit', 'a4'], ['by name', 'a5']]);
  assert.equal(j.apollo_only, 1);
  assert.deepEqual(compareCounts([...items.slice(0, 5), item('rev', 'C', { always_on: true })], new Map([...j.matched, ['rev', { tier: 'B', review: true }]])), { matched: 6, agree: 6, differ: 0, differ_same_letter_only: 1 });
});

const visit = (n, key, name) => ({ id: `00000000-0000-4000-8000-0000000000${n}`, business_id: B, company_key: key, company_name: name, domain: `${key}.example`, pulled_on: '2026-12-17', seen_from: '2026-12-16', seen_to: '2026-12-17', first_visit: '2026-11-20', last_visit: '2026-12-16', visits_7d: 3, weekly: [{ week_start: '2026-12-11', count: 3 }], top_paths: [], matched_type: null, matched_id: null });
const qual = (key, name, tier, extra = {}) => ({ business_id: B, company_key: key, company_name: name, qual_tier: tier, qual_points: 2, qual_parts: { version: 'v2', company_key: key, repeat: { weeks: 3 }, people: { count: 1 } }, qual_reason: null, qual_always_on: false, qual_computed_at: '2026-12-17T15:00:00Z', archived_at: null, ...extra });
const SET = { names: NAMES, ids: IDS };
const seed = (filters = { visitor_people_history: { day: '2026-12-21', calls: 2 }, [STATE_KEY]: SET }) => ({
  sales_settings: [{ business_id: B, visitor_filters: filters }], business_members: [], profiles: [],
  web_visits: [visit('01', 'same', 'Same Co'), visit('02', 'differs', 'Differs Co'), visit('03', 'rev', 'Review Co'), visit('04', 'unlisted', 'Unlisted Co')],
  sales_company_scores: [], sales_visit_qualifications: [qual('same', 'Same Co', 'B'), qual('differs', 'Differs Co', 'C'), qual('rev', 'Review Co', 'C', { qual_always_on: true }), qual('unlisted', 'Unlisted Co', 'B')],
  sales_people: [], sales_opportunities: [{ id: OPP, business_id: B, organization: 'Same Co', domain: 'same.example', apollo_account_id: 'a1', apollo_org_id: null }], sales_targets: [], sales_goals: [], sales_prospect_state: [], partner_contacts: [], sales_sequenced_accounts: [], sales_mailbox_owners: [],
  sales_call_notes: [], sales_email_delivered: [], sales_email_messages: [], sales_email_activity: [], sales_week_goals: [], sales_partner_events: [], sales_outlook_messages: [], sales_outlook_mail: [], sales_calendar_events: [],
  sales_qualification_runs: [], sales_visitor_people_history: [],
});
const ACCOUNTS = [acct('a1', 'Same Co', 'B', { tier: 'B – Qualified' }), acct('a2', 'Differs Co', 'A', { tier: 'A – Hot', reason: 'Emailed (Jor) 555-010-9999', weeks: 5, identified: 3 }), acct('a3', 'Review Co', 'B', { tier: 'B – Qualified', reason: 'REVIEW: 7 weeks, no buyer' }), acct('a9', 'Elsewhere Co', 'NQ', { tier: 'NQ' })];
const NOW = Date.parse('2026-12-21T22:00:00Z');
function swap(pages, balances = [9925, 9925], fieldsError = null) {
  const real = { ...compareReads }, calls = [], asked = [];
  const spend = (ctx, what) => { if (ctx.callCounter.count >= ctx.callCounter.max) throw new Error(`cap reached before ${what}`); ctx.callCounter.count += 1; calls.push(what); };
  compareReads.balance = async ctx => { spend(ctx, 'balance'); return balances.shift(); };
  compareReads.lists = async ctx => { spend(ctx, 'lists'); return APOLLO_LISTS; };
  compareReads.fields = async ctx => { spend(ctx, 'fields'); if (fieldsError) throw new Error(fieldsError); return APOLLO_FIELDS; };
  compareReads.page = async (page, listIds, ctx) => { spend(ctx, `page ${page}`); asked.push(listIds); return { accounts: pages[page - 1] || [], pagination: { total_pages: pages.length } }; };
  return { calls, asked, restore: () => Object.assign(compareReads, real) };
}

test('the read: balance, the pages, balance; the tiers are kept by company key beside the day\'s call ledger, the people pull\'s own key stays; a second click the same day spends nothing', async () => {
  const s = fakeSupabase(seed());
  const io = swap([ACCOUNTS.slice(0, 2), ACCOUNTS.slice(2)]);
  try {
    const r = await runApolloCompare(s, { businessId: B, now: NOW });
    assert.deepEqual(io.calls, ['balance', 'page 1', 'page 2', 'balance']);
    assert.deepEqual([r.status, r.body.ran, r.body.calls, r.body.credits, r.body.read_on, r.body.scored_on, r.body.calls_left_today], [200, true, 4, 0, '2026-12-21', '2026-12-18', MAX_CALLS - 4]);
    assert.deepEqual(r.body.counts, { accounts: 4, companies: 4, matched: 3, agree: 2, differ: 1, differ_same_letter_only: 2, apollo_only: 1, credits: 0 });
    const kept = s.db.sales_settings[0].visitor_filters;
    assert.deepEqual(kept.visitor_people_history, { day: '2026-12-21', calls: 2 });
    assert.deepEqual([kept[STATE_KEY].day, kept[STATE_KEY].calls, kept[STATE_KEY].tiers], ['2026-12-21', 4, { same: 'B|0|2|1', differs: 'A|0|5|3', rev: 'B|1|2|1' }]);
    assert.deepEqual([kept[STATE_KEY].names, kept[STATE_KEY].ids, io.asked[0]], [NAMES, IDS, Object.values(IDS.lists)], 'the names and ids stay on file; the pages ask for the stored list ids');
    assert.ok(!/Jor|555|REVIEW:|Emailed/.test(JSON.stringify(kept)), 'no HL Reason text in the store');
    const again = await runApolloCompare(s, { businessId: B, now: NOW + 3600e3 });
    assert.deepEqual([again.body.ran, again.body.reason, io.calls.length], [false, 'Apollo’s tiers were already read today', 4]);

    const body = await visitorTracks(s, B);
    const rows = Object.fromEntries(body.groups.flatMap(g => g.rows).map(x => [x.company_key, x.apollo]));
    assert.deepEqual(rows, { same: { tier: 'B', review: false, weeks: 2, identified: 1, agrees: true }, differs: { tier: 'A', review: false, weeks: 5, identified: 3, agrees: false }, rev: { tier: 'B', review: true, weeks: 2, identified: 1, agrees: true }, unlisted: null });
    assert.deepEqual([body.apollo.read_on, body.apollo.matched, body.apollo.differ, body.apollo.max_calls, body.apollo.names_set, body.apollo.names, body.apollo.can_set_names, body.apollo.name_slots], ['2026-12-21', 3, 1, 7, true, NAMES, false, NAME_SLOTS]);
    assert.equal((await visitorTracks(s, B, { canSetNames: true })).apollo.can_set_names, true);
    const csv = apolloCsv(body).trim().split('\n');
    assert.equal(csv[0], APOLLO_CSV_COLUMNS.join(','));
    assert.deepEqual(csv.slice(1).sort(), ['Differs Co,C,C,2,3,1,A,no,5,3,no,2026-12-21', 'Review Co,Review,C,2,3,1,B,yes,2,1,yes,2026-12-21', 'Same Co,B,B,2,3,1,B,no,2,1,yes,2026-12-21', 'Unlisted Co,B,B,2,3,1,,,,,not in Apollo’s tier lists,']);
    assert.ok(!APOLLO_CSV_COLUMNS.some(c => /reason/i.test(c)), 'no HL Reason column');
  } finally { io.restore(); }
});

test('the read stops and stores no tier: a page-1 account outside the four lists, more pages than the cap admits; the spent calls still count, and a day with under 3 calls left makes none', async () => {
  const outside = fakeSupabase(seed());
  let io = swap([[ACCOUNTS[0], acct('zz', 'Stray Co', null)]]);
  try {
    const r = await runApolloCompare(outside, { businessId: B, now: NOW });
    assert.deepEqual([r.status, io.calls, /none of the four tier lists/.test(r.body.error)], [502, ['balance', 'page 1'], true]);
    const st = compareState(outside.db.sales_settings[0].visitor_filters);
    assert.deepEqual([st.day, st.calls, st.tiers, st.read_at], ['2026-12-21', 2, undefined, undefined]);
    assert.equal(compareSummary(st, NOW).calls_left_today, 5);
    assert.equal(compareSummary(st, NOW + 24 * 3600e3).calls_left_today, 7, 'a new LA day starts a new ledger');
  } finally { io.restore(); }

  const long = fakeSupabase(seed());
  io = swap(Array.from({ length: 7 }, () => [ACCOUNTS[0]]));
  try {
    const r = await runApolloCompare(long, { businessId: B, now: NOW });
    assert.deepEqual([r.status, io.calls.length, /7 pages/.test(r.body.error)], [502, 2, true]);
  } finally { io.restore(); }

  const spent = fakeSupabase(seed({ [STATE_KEY]: { ...SET, day: '2026-12-21', calls: 5, last_error: 'x' } }));
  io = swap([ACCOUNTS]);
  try {
    const r = await runApolloCompare(spent, { businessId: B, now: NOW });
    assert.deepEqual([r.body.ran, r.body.reason, io.calls.length], [false, 'Today’s 7 Apollo calls for this compare are spent', 0]);
  } finally { io.restore(); }
});

test('a company\'s Apollo side is read against the tier Prospector holds now; nothing stored = null', () => {
  const state = { tiers: { k: 'B|0|4|' } };
  assert.deepEqual(apolloOf(state, item('k', 'B')), { tier: 'B', review: false, weeks: 4, identified: null, agrees: true });
  assert.equal(apolloOf(state, item('k', 'A')).agrees, false);
  assert.equal(apolloOf(state, item('other', 'A')), null);
  assert.equal(apolloOf({}, item('k', 'A')), null);
});

const FOUND = { n: 9, of: 9, missing: [], fields_readable: true };
const typed = names => fakeSupabase(seed({ visitor_people_history: { day: '2026-12-21', calls: 2 }, [STATE_KEY]: { names } }));

test('no name typed, or names never looked up = the read refuses and spends nothing; nothing is seeded', async () => {
  const io = swap([ACCOUNTS]);
  try {
    const bare = fakeSupabase(seed({}));
    const r = await runApolloCompare(bare, { businessId: B, now: NOW });
    assert.deepEqual([r.status, r.body.ran, /names not set/.test(r.body.reason), r.body.names_set, r.body.ready], [200, false, true, false, false]);
    assert.equal(bare.db.sales_settings[0].visitor_filters[STATE_KEY], undefined, 'nothing is seeded');
    const part = await runApolloCompare(typed({ ...NAMES, fields: { ...NAMES.fields, reason: '' } }), { businessId: B, now: NOW });
    assert.equal(part.body.ran, false, 'eight of nine is not set');
    const old = await runApolloCompare(typed(NAMES), { businessId: B, now: NOW });
    assert.deepEqual([old.body.ran, /names not all found/.test(old.body.reason), old.body.names_set, old.body.ready, old.body.found, old.body.max_calls], [false, true, true, false, null, MAX_CALLS], 'the read never looks names up');
    assert.equal(io.calls.length, 0);
  } finally { io.restore(); }
});

test('rulings 1930 #2: saving the nine names looks them up at once (2 calls), says found 9 of 9 and keeps the ids; the read then spends its own 7 and no lookup', async () => {
  const s = typed({ ...NAMES, lists: { ...NAMES.lists, A: 'old' } });
  s.db.sales_settings[0].visitor_filters[STATE_KEY] = { ...SET, day: '2026-12-21', calls: 4, tiers: { same: 'B|0|2|1' } };
  const io = swap([ACCOUNTS.slice(0, 2), ACCOUNTS.slice(2)]);
  try {
    const body = { lists: { ...NAMES.lists, A: '  alpha ACCOUNTS  ' }, fields: NAMES.fields, stray: 'dropped' };
    const r = await saveCompareNames(s, { businessId: B, body, now: NOW });
    assert.deepEqual(io.calls, ['lists', 'fields']);
    assert.deepEqual([r.status, r.body.calls, r.body.found, r.body.ready, r.body.names.lists.A, Object.keys(r.body.names), r.body.lookup_calls, r.body.lookups_left_today], [200, LOOKUP_CALLS, FOUND, true, 'alpha ACCOUNTS', ['lists', 'fields'], 2, LOOKUPS_A_DAY - 1]);
    const kept = s.db.sales_settings[0].visitor_filters;
    assert.deepEqual([kept[STATE_KEY].ids, kept[STATE_KEY].lookup, kept[STATE_KEY].tiers, kept[STATE_KEY].calls, kept.visitor_people_history], [IDS, { day: '2026-12-21', saves: 1, calls: 2 }, { same: 'B|0|2|1' }, 4, { day: '2026-12-21', calls: 2 }], 'the stored read, its ledger and the people pull\'s key stay');
    assert.equal(r.body.calls_left_today, MAX_CALLS - 4, 'a lookup spends none of the read\'s calls');

    const next = NOW + 24 * 3600e3;
    const read = await runApolloCompare(s, { businessId: B, now: next });
    assert.deepEqual(io.calls.slice(2), ['balance', 'page 1', 'page 2', 'balance']);
    assert.deepEqual([read.body.ran, read.body.max_calls, read.body.calls_left_today, read.body.lookups_left_today, io.asked[0]], [true, MAX_CALLS, 3, LOOKUPS_A_DAY, Object.values(IDS.lists)]);
    const st = compareState(s.db.sales_settings[0].visitor_filters);
    assert.deepEqual([st.ids, st.found, st.names.lists.A], [IDS, FOUND, 'alpha ACCOUNTS'], 'a read keeps the names, the ids and the count');
  } finally { io.restore(); }
});

test('rulings 1930 #2: a typo costs 2 calls and names the one not found; the ids are dropped and the read stays off; the 4th save of a day is refused before any call', async () => {
  const s = fakeSupabase(seed());
  const io = swap([ACCOUNTS]);
  try {
    const wrong = { lists: { ...NAMES.lists, C: 'Gama accounts' }, fields: { ...NAMES.fields, weeks: 'Weaks active' } };
    const r = await saveCompareNames(s, { businessId: B, body: wrong, now: NOW });
    assert.deepEqual([r.status, io.calls, r.body.ready, r.body.found], [200, ['lists', 'fields'], false, { n: 7, of: 9, missing: ['Tier C list: Apollo has no account list named “Gama accounts”', 'Active weeks field: Apollo has no account field named “Weaks active”'], fields_readable: true }]);
    assert.equal(compareState(s.db.sales_settings[0].visitor_filters).ids, undefined);
    const read = await runApolloCompare(s, { businessId: B, now: NOW });
    assert.deepEqual([read.body.ran, /names not all found/.test(read.body.reason), io.calls.length], [false, true, 2]);

    assert.equal((await saveCompareNames(s, { businessId: B, body: wrong, now: NOW + 60e3 })).body.lookups_left_today, 1);
    const third = await saveCompareNames(s, { businessId: B, body: NAMES, now: NOW + 120e3 });
    assert.deepEqual([third.body.ready, third.body.found.n, third.body.lookups_left_today, io.calls.length], [true, 9, 0, 6]);
    const fourth = await saveCompareNames(s, { businessId: B, body: wrong, now: NOW + 180e3 });
    const st = compareState(s.db.sales_settings[0].visitor_filters);
    assert.deepEqual([fourth.status, /3 lookups .* are spent; the names were not saved/.test(fourth.body.error), io.calls.length, st.ids, st.names, st.lookup], [429, true, 6, IDS, NAMES, { day: '2026-12-21', saves: 3, calls: 6 }]);
    assert.equal((await saveCompareNames(s, { businessId: B, body: NAMES, now: NOW + 24 * 3600e3 })).body.lookups_left_today, LOOKUPS_A_DAY - 1, 'a new LA day starts a new lookup ledger');

    const blank = await saveCompareNames(s, { businessId: B, body: undefined, now: NOW });
    const after = compareState(s.db.sales_settings[0].visitor_filters);
    assert.deepEqual([blank.status, blank.body.names_set, blank.body.ready, blank.body.found, after.ids, io.calls.length, namesSet(cleanNames({})), namesSet(NAMES)], [200, false, false, null, undefined, 8, false, true], 'under nine names: saved, no call');
  } finally { io.restore(); }
});

test('rulings 1930: the fields cannot be read = the four lists alone; the read runs on list membership with no REVIEW bit, and the lists failing saves the names with no ids', async () => {
  const s = typed(NAMES);
  let io = swap([ACCOUNTS.slice(0, 3)], [9925, 9925], 'apollo GET /typed_custom_fields -> 403: forbidden');
  try {
    const r = await saveCompareNames(s, { businessId: B, body: NAMES, now: NOW });
    assert.deepEqual([r.status, io.calls, r.body.ready, r.body.found], [200, ['lists', 'fields'], true, { n: 4, of: 9, missing: [], fields_readable: false }]);
    assert.deepEqual(compareState(s.db.sales_settings[0].visitor_filters).ids, { lists: IDS.lists, fields: {} });
    const read = await runApolloCompare(s, { businessId: B, now: NOW });
    assert.deepEqual([read.status, read.body.ran, read.body.found.fields_readable, read.body.counts.matched, read.body.counts.agree], [200, true, false, 3, 1]);
    assert.deepEqual(compareState(s.db.sales_settings[0].visitor_filters).tiers, { same: 'B|0||', differs: 'A|0||', rev: 'B|0||' }, 'the tier is the list; review agreement is off');
    const off = await saveCompareNames(typed(NAMES), { businessId: B, body: { ...NAMES, lists: { ...NAMES.lists, NQ: 'Nope' } }, now: NOW });
    assert.deepEqual([off.body.ready, off.body.found.n, off.body.found.missing.length, off.body.found.fields_readable], [false, 3, 1, false], 'a list not found keeps the read off, fields or no fields');
  } finally { io.restore(); }

  const down = fakeSupabase(seed());
  io = swap([ACCOUNTS]);
  compareReads.lists = async ctx => { ctx.callCounter.count += 1; throw new Error('apollo GET /labels -> 403: forbidden'); };
  try {
    const r = await saveCompareNames(down, { businessId: B, body: NAMES, now: NOW });
    const st = compareState(down.db.sales_settings[0].visitor_filters);
    assert.deepEqual([r.status, /names were saved, but Apollo’s lists could not be read: apollo GET \/labels -> 403/.test(r.body.error), r.body.calls, io.calls.length, st.names, st.ids, st.found, st.lookup], [502, true, 1, 0, NAMES, undefined, undefined, { day: '2026-12-21', saves: 1, calls: 1 }]);
  } finally { io.restore(); }
});

test('the lookup: exact name with case ignored, account fields only, one hit each; two of a name or one name typed twice is not found', () => {
  const fields = accountFields({ typed_custom_fields: [...APOLLO_FIELDS.map(f => ({ ...f, modality: 'account' })), { id: 'c-tier', name: 'Grade', modality: 'contact' }, { name: 'no id' }] });
  assert.deepEqual(fields, APOLLO_FIELDS);
  assert.deepEqual(accountFields(APOLLO_FIELDS), APOLLO_FIELDS);
  assert.deepEqual(accountFields(null), []);
  const upper = { lists: Object.fromEntries(Object.entries(NAMES.lists).map(([k, v]) => [k, ` ${v.toUpperCase()} `])), fields: NAMES.fields };
  assert.deepEqual(resolveIds(upper, { lists: APOLLO_LISTS, fields }), { ids: IDS, found: FOUND });
  const miss = (names, src) => { const r = resolveIds(names, src); return [r.ids, r.found.n, r.found.missing]; };
  assert.deepEqual(miss(NAMES, { lists: [...APOLLO_LISTS, { id: 'dup', name: 'Beta accounts' }], fields }), [null, 8, ['Tier B list: Apollo has 2 account lists named “Beta accounts”']]);
  assert.deepEqual(miss(NAMES, { lists: APOLLO_LISTS, fields: fields.slice(1) }), [null, 8, ['Tier field: Apollo has no account field named “Grade”']]);
  assert.deepEqual(miss({ ...NAMES, lists: { ...NAMES.lists, B: NAMES.lists.A } }, { lists: APOLLO_LISTS, fields }), [null, 8, ['Tier B list: “Alpha accounts” is also typed for Tier A list']]);
  assert.deepEqual(resolveIds(NAMES, { lists: APOLLO_LISTS, fields: null }), { ids: { lists: IDS.lists, fields: {} }, found: { n: 4, of: 9, missing: [], fields_readable: false } });
});
