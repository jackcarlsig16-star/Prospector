// node --test api/sales/qualification.test.mjs  (react-scripts' Jest only runs src/)
// qualification-score-v1 Stage 1 - the pure framework (gate, points, tiers, always-on), the rules row, the summary and
// the CSV, plus the recompute pass over invented companies. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeWeeks, companyFigures } from '../../src/utils/visitorMetrics.js';
import { qualify, deciderTest, isAlwaysOn, mergeRules, qualSummary, qualCsv, DEFAULT_RULES } from './qualification.js';
import { qualifyBook } from './qualificationRun.js';
import { LENDING_NAME, nameVertical } from '../../src/constants/verticals.js';
import { toVisit } from './visitRules.js';
import { loadQualItems } from './qualificationRun.js';
import { publicRow, parseFilters, filterScoreRows } from './scoresRoutes.js';
import { parseTopQuery, tierFirst } from './topTargets.js';
import { fakeSupabase } from './testing/fakeSupabase.mjs';

const NOW = Date.parse('2026-12-02T20:00:00Z');
const DAYS_AGO = n => new Date(NOW - n * 864e5).toISOString();
// One pull row whose grid has a visit in each given bucket start (Friday anchors, like the Dec 2 pull).
const row = (starts, pulled_on = '2026-12-02', counts = {}) => ({ pulled_on, weekly: starts.map(w => ({ week_start: w, count: counts[w] ?? 3 })) });
const WEEKS7 = ['2026-10-16', '2026-10-23', '2026-10-30', '2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27'];
const base = (over = {}) => ({ name: 'Harbor Lane Foods', kind: 'employer', vertical: null, owner_team: null, employees: 2400, size_band: null, hq_country: 'United States', place_known: true, visits: [row(['2026-11-20'])], people: [], ...over });
const q = (over, rules, opts = {}) => qualify(base(over), rules, { now: NOW, ...opts });

test('gate: every reason, first failing wins', () => {
  assert.equal(q({ hq_country: 'Canada' }).gate.reason, 'non_us');
  assert.equal(q({ hq_country: 'Canada', kind: 'partner' }).gate.reason, 'non_us');
  assert.equal(q({ kind: 'partner' }).gate.reason, 'partner_kind');
  for (const v of ['real_estate', 'brokers_consultants', 'peo_platforms']) assert.equal(q({ vertical: v }).gate.reason, 'partner_kind', v);
  assert.equal(q({ name: 'Rocket Mortgage' }).gate.reason, 'partner_kind');
  assert.equal(q({ name: 'Acme Lending Group' }).gate.reason, 'partner_kind');
  assert.equal(q({ owner_team: 'upside' }).gate.reason, 'upside');
  assert.equal(q({ owner_team: 'both' }).gate.reason, 'upside');
  assert.equal(q({ employees: 320 }).gate.reason, 'under_500');
  assert.equal(q({ employees: null, size_band: null, place_known: true }).gate.reason, 'under_500', 'US place known, not in a 500+ band');
  assert.equal(q({ employees: null, size_band: null, hq_country: null, place_known: false }).gate.reason, 'size_unknown');
  assert.equal(q({ employees: 800, hq_country: null, place_known: false }).gate.reason, 'country_unknown');
  assert.equal(q({ employees: null, hq_country: null, size_band: '500_10k', place_known: false }).gate.reason, null, 'a US band search returning it = US');
  assert.equal(q({}).gate.reason, null);
});

test('banks and credit unions are NOT excluded; lenders are', () => {
  for (const name of ['First National Bank', 'Navy Federal Credit Union', 'Chase Bank']) {
    assert.equal(LENDING_NAME.test(name), false, name);
    const r = q({ name, vertical: nameVertical(name, 'employer') });
    assert.notEqual(r.gate.reason, 'partner_kind', name);
  }
  for (const name of ['Rocket Mortgage', 'Acme Lenders', 'Summit Lending']) assert.equal(LENDING_NAME.test(name), true, name);
});

// rulings 1410 #1 / #2: the named Dec 2 cases, with the inputs each one actually carries in Prospector.
const SEEDED = mergeRules({ version: 1, gate: { excluded_name_words: ['mortgage', 'lending', 'lender'], excluded_verticals: ['real_estate', 'brokers_consultants', 'peo_platforms'] } });
const named = over => q({ size_band: '500_10k', employees: null, ...over }, SEEDED);
test('partner track: name OR Apollo industry OR stored vertical OR partner record; an employer vertical never overrides', () => {
  const out = {
    'Coldwell Banker (no record, NAICS 531210)': named({ name: 'Coldwell Banker', kind: null, naics: '531210' }),
    'CENTURY 21® (industry real estate)': named({ name: 'CENTURY 21®', industry: 'real estate' }),
    'Compass (industry real estate)': named({ name: 'Compass', industry: 'real estate', naics: '72231' }),
    'Prime Residential (no industry, NAICS 531110)': named({ name: 'Prime Residential', naics: '531110' }),
    'Embrace Home Loans (no record)': named({ name: 'Embrace Home Loans', kind: null }),
    'CA Association of REALTORS® (stored vertical general)': named({ name: 'CALIFORNIA ASSOCIATION OF REALTORS®', vertical: 'general', industry: 'real estate' }),
    'Acme Realty': named({ name: 'Acme Realty Group', vertical: 'general' }),
    'Commercial Real Estate industry': named({ name: 'Harbor Lane Holdings', industry: 'Commercial Real Estate' }),
    'MetLife (Partners record)': named({ name: 'MetLife', kind: 'partner', industry: 'insurance' }),
  };
  for (const [label, r] of Object.entries(out)) assert.equal(r.gate.reason, 'partner_kind', label);
  // The record's name words beat its stored employer vertical.
  assert.equal(named({ name: 'CALIFORNIA ASSOCIATION OF REALTORS®', vertical: 'general' }).gate.reason, 'partner_kind');
});

test('not partner track: insurers as employers, a homebuilder by primary NAICS, banks; Upside / joint stays NQ', () => {
  for (const [label, over] of [
    ['MetLife employer record, Insurance industry', { name: 'MetLife', kind: 'employer', industry: 'insurance' }],
    ['American Family Insurance employer record', { name: 'American Family Insurance', kind: 'employer', industry: 'Insurance' }],
    ['RxBenefits (no rule)', { name: 'RxBenefits, Inc.', industry: 'insurance' }],
    ['K. Hovnanian (primary NAICS 236117, no industry)', { name: 'K. Hovnanian® Homes', vertical: 'general', naics: '236117' }],
    ['Herman Ostrow School of Dentistry of USC (no rule)', { name: 'Herman Ostrow School of Dentistry of USC', vertical: 'general', industry: 'higher education' }],
    ['a car rental by NAICS 532', { name: 'Harbor Lane Rentals', naics: '532111' }],
    ['a stored industry wins over a real-estate NAICS', { name: 'Harbor Lane Foods', industry: 'food production', naics: '531210' }],
    ['First National Bank', { name: 'First National Bank', industry: 'banking' }],
  ]) assert.equal(named(over).gate.reason, null, label);
  assert.equal(named({ name: "Macy's", owner_team: 'upside' }).gate.reason, 'upside');
  assert.equal(named({ name: 'Driscolls', owner_team: 'both' }).gate.reason, 'upside');
});

test('the recompute carries the record industry and the visit primary NAICS into the gate', () => {
  const visits = [{ company_key: 'coldwell banker', company_name: 'Coldwell Banker', pulled_on: '2026-12-02', hq_country: 'United States', size_band: '10k_plus', naics_codes: ['531210'], weekly: row(['2026-11-20']).weekly },
    { company_key: 'compass', company_name: 'Compass', pulled_on: '2026-12-02', hq_country: 'United States', size_band: '500_10k', naics_codes: ['72231', '531210'], weekly: row(['2026-11-20']).weekly }];
  const book = qualifyBook({ inputs: [{ type: 'target', id: 't1', name: 'Compass', kind: 'employer', vertical: null, industry: 'real estate', employees: null, people: [], visit: { company_key: 'compass' } }], visits, settings: { qualification_rules: SEEDED }, version: 'v1', now: NOW });
  assert.equal(book.columns({ type: 'target', id: 't1' }).qual_reason, 'partner_kind');
  assert.equal(book.summary.nq_reasons.partner_kind, 2);
});

test('size: 500-10,000 = 1, over 10,000 = 2; the record beats the band; a band alone scores', () => {
  assert.equal(q({ employees: 500 }).parts.size.points, 1);
  assert.equal(q({ employees: 10000 }).parts.size.points, 1);
  assert.equal(q({ employees: 10001 }).parts.size.points, 2);
  assert.equal(q({ employees: null, size_band: '10k_plus' }).parts.size.points, 2);
  assert.equal(q({ employees: null, size_band: '500_10k' }).parts.size.points, 1);
  assert.equal(q({ employees: 2400, size_band: '10k_plus' }).parts.size.points, 1, 'record wins');
});

test('repeat counts weeks, never page views; shifted anchors count once', () => {
  assert.equal(q({ visits: [row(['2026-11-20'], '2026-12-02', { '2026-11-20': 40 })] }).parts.repeat.points, 1, '40 views in one week = 1');
  assert.equal(q({ visits: [row(['2026-11-13', '2026-11-20'])] }).parts.repeat.points, 2);
  assert.equal(q({ visits: [row(['2026-11-06', '2026-11-13', '2026-11-20'])] }).parts.repeat.points, 3);
  assert.equal(q({ visits: [row(WEEKS7)] }).parts.repeat.points, 3, '3+ caps at 3');
  // The same visit week seen by a Thursday-anchored pull (Dec 1) and a Friday-anchored one (Dec 2).
  const weeks = (visits, start) => q({ visits }, DEFAULT_RULES, start ? { start } : {}).parts.repeat.weeks;
  assert.equal(weeks([row(['2026-11-26'], '2026-12-01'), row(['2026-11-27'], '2026-12-02')]), 1);
  assert.equal(weeks([row(['2026-11-19'], '2026-11-25'), row(['2026-11-27'], '2026-12-02')]), 2);
  assert.equal(weeks([row(['2026-09-04', '2026-10-02'])]), 0, 'before tracking began');
  assert.equal(weeks([row(['2026-10-14'])]), 1, 'a bucket that runs into Oct 16 counts');
  // F3: ONE active-weeks count - the number the email prints (visitorMetrics) is the number the repeat points read.
  const pulls = [{ ...row(['2026-10-11', '2026-11-12', '2026-11-19'], '2026-11-24'), first_visit: '2026-10-16', last_visit: '2026-11-23' }, row(['2026-11-20', '2026-11-27'], '2026-12-02')];
  for (const start of ['2026-10-16', '2026-11-20']) {
    assert.equal(weeks(pulls, start), activeWeeks(pulls, start));
    assert.equal(weeks(pulls, start), companyFigures(pulls, { start }).active_weeks);
  }
  assert.deepEqual([weeks(pulls, '2026-10-16'), weeks(pulls, '2026-11-20')], [4, 2]);
});

test('people: +1 only at 2+ identified, inside the window', () => {
  assert.equal(q({ people: [{ title: 'Nurse', created_at: DAYS_AGO(3) }] }).parts.people.points, 0);
  assert.equal(q({ people: [{ title: 'Nurse', created_at: DAYS_AGO(3) }, { title: 'Analyst', created_at: DAYS_AGO(5) }] }).parts.people.points, 1);
  assert.equal(q({ people: [{ title: 'Nurse', created_at: DAYS_AGO(3) }, { title: 'Analyst', created_at: DAYS_AGO(120) }] }).parts.people.points, 0);
});

test('decider needs senior AND family; assistants and partnerships are not deciders', () => {
  const d = deciderTest(DEFAULT_RULES);
  for (const t of ['VP People', 'CFO', 'Chief Financial Officer', 'Human Resources Director', 'CHRO', 'Head of Total Rewards', 'SVP, Corporate Development', 'Chief Strategy Officer', 'Vice President Human Resources'])
    assert.equal(d(t), true, t);
  for (const t of ['HR Coordinator', 'Nurse', 'Benefits Manager', 'EA to CFO, COO, CTO & Office Manager', 'Executive Assistant to the CHRO', 'Director of Strategic Partnerships', 'HR Intern', 'Director of Engineering', 'Admin, Human Resources', ''])
    assert.equal(d(t), false, t);
});

test('the Kaiser case: one nurse never lifts a big company to A or B on its own', () => {
  const r = q({ employees: 300000, visits: [row(['2026-11-27'])], people: [{ title: 'Registered Nurse', created_at: DAYS_AGO(2) }] });
  assert.equal(r.points, 3);
  assert.equal(r.tier, 'C');
});

test('tiers: 6-7 A · 4-5 B · 2-3 C · 0-1 NQ low_intent', () => {
  const two = [{ title: 'VP People', created_at: DAYS_AGO(1) }, { title: 'Analyst', created_at: DAYS_AGO(1) }];
  assert.equal(q({ employees: 20000, visits: [row(WEEKS7.slice(0, 3))], people: two }).tier, 'A'); // 2+3+1+1 = 7
  assert.equal(q({ employees: 20000, visits: [row(WEEKS7.slice(0, 3))], people: two.slice(1) }).points, 5);
  assert.equal(q({ employees: 20000, visits: [row(WEEKS7.slice(0, 3))], people: two.slice(1) }).tier, 'B');
  assert.equal(q({ employees: 2000, visits: [row(WEEKS7.slice(0, 1))] }).tier, 'C'); // 1+1
  const low = q({ employees: 2000, visits: [row([])] });
  assert.equal(low.points, 1);
  assert.equal(low.tier, 'NQ');
  assert.equal(low.gate.reason, 'low_intent');
});

test('always-on: every week since tracking + a recent pull + no decider; a decider clears it; the company keeps its points', () => {
  const r = q({ visits: [row(WEEKS7)] });
  assert.equal(r.always_on, true);
  assert.equal(r.tier, 'B');
  assert.equal(q({ visits: [row(WEEKS7)], people: [{ title: 'CFO', created_at: DAYS_AGO(1) }] }).always_on, false);
  assert.equal(q({ visits: [row(WEEKS7, '2026-12-02', { '2026-11-06': 0 })] }).always_on, false, 'a week without a visit');
  assert.equal(isAlwaysOn([row(WEEKS7, '2026-11-20')], DEFAULT_RULES, NOW), false, 'no pull in the last 7 days');
});

test('the rules row overrides the defaults, partial rows keep the rest', () => {
  const rules = mergeRules({ tiers: { A: 7 }, points: { size: { large_over: 50000 } }, decider: { exclude: ['coordinator'] } });
  assert.equal(rules.tiers.B, 4);
  assert.equal(rules.points.people.min, 2);
  assert.equal(q({ employees: 20000 }, rules).parts.size.points, 1);
  const two = [{ title: 'VP People', created_at: DAYS_AGO(1) }, { title: 'Analyst', created_at: DAYS_AGO(1) }];
  assert.equal(q({ employees: 20000, visits: [row(WEEKS7.slice(0, 3))], people: two }, mergeRules({ tiers: { A: 7 } })).tier, 'A');
  assert.equal(q({ employees: 20000, visits: [row(WEEKS7.slice(0, 2))], people: two }, mergeRules({ tiers: { A: 7 } })).tier, 'B');
  assert.equal(deciderTest(rules)('Executive Assistant to the CFO'), true, 'exclude list replaced');
  assert.equal(mergeRules(null), DEFAULT_RULES);
});

test('summary: lives sum real headcounts only and say how many are known', () => {
  const s = qualSummary([
    { tier: 'A', employees: 20000 }, { tier: 'A', employees: null }, { tier: 'B', employees: 3000 },
    { tier: 'NQ', reason: 'non_us', employees: 900 }, { tier: 'NQ', reason: 'low_intent', employees: null, always_on: true },
  ]);
  assert.deepEqual(s.tiers.A, { companies: 2, lives: 20000, known: 1 });
  assert.deepEqual(s.qualified, { companies: 3, lives: 23000, known: 2 });
  assert.equal(s.nq_reasons.non_us, 1);
  assert.equal(s.nq_reasons.low_intent, 1);
  assert.equal(s.always_on, 1);
});

test('CSV: the parts, titles only - no name, address or phone number', () => {
  const r = q({ people: [{ title: 'VP People', created_at: DAYS_AGO(1) }, { title: 'Nurse', created_at: DAYS_AGO(1) }] });
  const csv = qualCsv([{ name: 'Harbor Lane Foods', tier: r.tier, points: r.points, parts: r.parts, reason: r.gate.reason, always_on: r.always_on },
    { name: 'Gulf Coast Co', tier: 'NQ', points: 0, parts: q({ hq_country: 'Mexico' }).parts, reason: 'non_us', always_on: false }]);
  const lines = csv.trim().split('\n');
  assert.match(lines[0], /^Company,Tier,Points,Size,Repeat,Identified \(points\),Decider,Gate reason,Always-on/);
  assert.match(lines[1], /^Harbor Lane Foods,B · Qualified,4,1,1,1,1,,,2400,,1,2,VP People$/);
  assert.match(lines[2], /HQ outside the US/);
  assert.equal(/@/.test(csv), false);
  assert.equal(/\d{7,}/.test(csv.replace(/\D+/g, ' ').replace(/ /g, '')) && /\(\d{3}\)|\d{3}[-. ]\d{3}[-. ]\d{4}/.test(csv), false);
});

test('the recompute pass: a record is scored from its visit rows, a company with no record lands in the sibling set', () => {
  const visits = [
    { company_key: 'harbor lane foods', company_name: 'Harbor Lane Foods', pulled_on: '2026-12-02', weekly: [{ week_start: '2026-11-20', count: 2 }], hq_country: 'United States', size_band: '10k_plus' },
    { company_key: 'tiny co', company_name: 'Tiny Co', pulled_on: '2026-12-01', weekly: [{ week_start: '2026-11-20', count: 1 }], hq_country: 'United States', size_band: null },
    { company_key: 'maple outfitters', company_name: 'Maple Outfitters Partners', pulled_on: '2026-12-02', weekly: [{ week_start: '2026-11-27', count: 1 }], hq_country: null, size_band: null },
  ];
  const inputs = [
    { type: 'target', id: 't1', name: 'Harbor Lane Foods', kind: 'employer', vertical: null, owner_team: null, employees: null, visit: visits[0], people: [] },
    { type: 'employer', id: 'e1', name: 'Quiet Records Inc', kind: 'employer', employees: 5000, visit: null, people: [] },
  ];
  const book = qualifyBook({ inputs, visits, settings: null, version: 'v1', now: NOW });
  const cols = book.columns(inputs[0]);
  assert.equal(cols.qual_points, 3); // band 10k+ = 2, one week = 1
  assert.equal(cols.qual_tier, 'C');
  assert.equal(cols.qual_parts.company_key, 'harbor lane foods');
  assert.equal(book.columns(inputs[1]).qual_tier, null, 'no visit = not scored');
  assert.equal(book.summary.companies, 3);
  assert.equal(book.summary.nq_reasons.under_500, 1);
  assert.equal(book.summary.nq_reasons.size_unknown, 1, 'Maple Outfitters: no place, no band');
});

test('the pull stores Apollo\'s HQ place and the size band; phones never ride along', () => {
  const v = toVisit({ name: 'Harbor Lane Foods', primary_domain: 'harborlane.example', organization_country: 'United States', organization_city: 'Tampa', organization_state: 'Florida', phone: 'PHONE-MARKER' }, '10k_plus');
  assert.equal(v.hq_country, 'United States');
  assert.equal(v.hq_city, 'Tampa');
  assert.equal(v.size_band, '10k_plus');
  assert.equal(v.us_500, true);
  assert.equal(JSON.stringify(v).includes('PHONE-MARKER'), false);
  const old = toVisit({ name: 'Legacy Co' }, true);
  assert.equal(old.us_500, true);
  assert.equal(old.size_band, null);
  assert.equal(old.hq_country, null);
});

// Stage 2: the readers and the screens' server side.
const B = 'b-qual';
const scoreRowOf = (id, name, tier, points, extra = {}) => ({ business_id: B, company_type: 'target', company_id: id, score: 40, band: 'P3', components: { meta: { name } }, closed: false, flagged_out: false, duplicate_of: null,
  qual_tier: tier, qual_points: points, qual_reason: tier === 'NQ' ? 'under_500' : null, qual_always_on: false, qual_parts: { why: `why ${name}`, company_key: name.toLowerCase(), size: { points: 1, employees: 2000 } }, qual_computed_at: '2026-12-02T20:00:00Z', ...extra });

test('readers: one item per company - records first, a live sibling only when no record claims its key, archived siblings never', async () => {
  const sb = fakeSupabase({
    sales_company_scores: [scoreRowOf('t1', 'Harbor Lane', 'A', 6), scoreRowOf('t2', 'Harbor Lane', 'B', 4, { company_type: 'employer' }), scoreRowOf('t3', 'Quiet Co', 'NQ', 1, { duplicate_of: 'x' }), scoreRowOf('t4', 'Unscored', null, null)],
    sales_visit_qualifications: [
      { business_id: B, company_key: 'gulf co', company_name: 'Gulf Co', qual_tier: 'C', qual_points: 2, qual_parts: {}, qual_reason: null, qual_always_on: true, qual_computed_at: '2026-12-02T20:00:00Z', archived_at: null },
      { business_id: B, company_key: 'harbor lane', company_name: 'Harbor Lane', qual_tier: 'NQ', qual_points: 0, qual_parts: {}, qual_reason: 'size_unknown', qual_always_on: false, qual_computed_at: '2026-12-01T20:00:00Z', archived_at: null },
      { business_id: B, company_key: 'old co', company_name: 'Old Co', qual_tier: 'A', qual_points: 7, qual_parts: {}, qual_reason: null, qual_always_on: false, qual_computed_at: '2026-11-01T20:00:00Z', archived_at: '2026-11-02T00:00:00Z' },
    ],
  });
  const items = await loadQualItems(sb, B);
  assert.deepEqual(items.map(i => `${i.name} ${i.tier}`).sort(), ['Gulf Co C', 'Harbor Lane A']);
  const s = qualSummary(items);
  assert.equal(s.qualified.companies, 1);
  assert.equal(s.always_on, 1);
});

test('score rows carry the tier; the Map filter and Top targets filter and sort by it', () => {
  const row = publicRow(scoreRowOf('t1', 'Harbor Lane', 'B', 5), null);
  assert.deepEqual(row.qual, { tier: 'B', points: 5, reason: null, always_on: false, why: 'why Harbor Lane', active_weeks: null });
  assert.equal(publicRow(scoreRowOf('t4', 'Unscored', null, null), null).qual, null);
  assert.equal(parseFilters({ tier: 'A' }).tier, 'A');
  assert.equal(parseFilters({ tier: 'Z' }).tier, '');
  const rows = [{ name: 'a', qual: { tier: 'A' } }, { name: 'b', qual: { tier: 'C' } }, { name: 'c', qual: null }];
  assert.deepEqual(filterScoreRows(rows, { ...parseFilters({ tier: 'C' }), fit: [] }).map(r => r.name), ['b']);
  assert.equal(parseTopQuery({ tier: 'NQ', sort: 'tier' }).tier, 'NQ');
  assert.equal(parseTopQuery({ sort: 'x' }).sort, 'rank');
  const top = [{ name: 'none', score: 90, qual: null }, { name: 'c4', score: 10, qual: { tier: 'C', points: 3 } }, { name: 'a6', score: 20, qual: { tier: 'A', points: 6 } }, { name: 'a7', score: 5, qual: { tier: 'A', points: 7 } }];
  assert.deepEqual([...top].sort(tierFirst).map(r => r.name), ['a7', 'a6', 'c4', 'none']);
});
