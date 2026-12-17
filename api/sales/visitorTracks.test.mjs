// node --test api/sales/visitorTracks.test.mjs  (react-scripts' Jest only runs src/)
// qualification-score-v2 Stage 3 - the track a stored tier reads as, the Web visitors groups (order, sort, cannot place
// inside NQ), a company's people history, the tier moves read from the history, the daily email's tier news and the
// Monday report's tracks block. In-memory Supabase; 0 network, 0 Apollo, 0 Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { TRACKS, trackOf, ofRun, itemTrack, trackFlag, cannotPlace, byScore, sizeBandWord, trackSummary, trackLine } from '../../src/utils/visitorTracks.js';
import { trackRow, groupTracks, visitorTracks, trackPeople, tierMoves, businessDaysBetween } from './visitorTracks.js';
import { loadVisitorMetrics } from './visitorMetrics.js';
import { loadTierNews, tierNewsBlock, noHistoryLine } from './teamEmails/tierNews.js';
import { dayWindowFor, buildVisitorEmail } from './teamEmails/visitorEmail.js';
import { buildMondayEmail } from './teamEmails/mondayEmail.js';
import { loadTracks } from './mondayReport.js';
import { rankVisiting } from './topVisiting.js';
import { partnerVisitors } from './funnelInOut.js';

const B = randomUUID(), OPP = randomUUID(), U = randomUUID();
const item = (key, tier, extra = {}) => ({ key, name: key, tier, points: 0, parts: {}, reason: null, always_on: false, employees: null, record: null, ...extra });

test('the track of a stored tier: review = the always-on flag on C, partner = NQ by the partner rules, cannot place stays inside NQ; the pill is review or partner only', () => {
  assert.deepEqual(TRACKS, ['A', 'review', 'B', 'C', 'partner', 'NQ']);
  assert.equal(itemTrack(item('a', 'A', { always_on: true })), 'A', 'a buyer seen: never review');
  assert.equal(itemTrack(item('r', 'C', { always_on: true })), 'review');
  assert.equal(itemTrack(item('b', 'B')), 'B');
  assert.equal(itemTrack(item('c', 'C')), 'C');
  assert.equal(itemTrack(item('p', 'NQ', { reason: 'partner_kind' })), 'partner');
  assert.equal(itemTrack(item('n', 'NQ', { reason: 'non_us' })), 'NQ');
  assert.equal(itemTrack(null), null);
  assert.equal(trackOf(ofRun({ tier: 'C', flags: { review: true } })), 'review');
  assert.equal(trackOf(ofRun({ tier: 'NQ', flags: { partner_track: true } })), 'partner');
  assert.deepEqual(['A', 'C', 'NQ'].map(t => trackFlag(item('x', t))), [null, null, null]);
  assert.deepEqual([trackFlag(item('r', 'C', { always_on: true })), trackFlag(item('p', 'NQ', { reason: 'partner_kind' }))], ['review', 'partner']);
  assert.deepEqual(['size_unknown', 'country_unknown', 'under_20', null].map(reason => cannotPlace(item('x', 'NQ', { reason }))), [true, true, false, false]);
});

test('the size band: the score band from a headcount on file, else Apollo\'s band, else unknown; the order inside a track = score, employees, name', () => {
  assert.deepEqual([12, 20, 499, 500, 1000, 4999, 5000].map(employees => sizeBandWord({ employees })), ['Under 20', '20–499', '20–499', '500–999', '1,000–4,999', '1,000–4,999', '5,000+']);
  assert.deepEqual([sizeBandWord({ band: '500_10k' }), sizeBandWord({ band: '10k_plus' }), sizeBandWord({}), sizeBandWord(null)], ['500–10,000', '10,000+', 'unknown', 'unknown']);
  const rows = [{ name: 'Low', score: 2, employees: 9000 }, { name: 'Big', score: 5, employees: 8000 }, { name: 'Small', score: 5, employees: 600 }, { name: 'Alpha', score: 5, employees: null }, { name: 'Beta', score: 5, employees: null }];
  assert.deepEqual([...rows].sort(byScore).map(r => r.name), ['Big', 'Small', 'Alpha', 'Beta', 'Low']);
});

test('the summary: companies and real lives per track (a band is never lives); cannot place is counted inside NQ with its lives left out', () => {
  const s = trackSummary([
    item('a1', 'A', { employees: 6000 }), item('a2', 'A'), item('r', 'C', { always_on: true, employees: 900 }), item('b', 'B', { employees: 300 }),
    item('p', 'NQ', { reason: 'partner_kind', employees: 50000 }), item('n', 'NQ', { reason: 'under_20', employees: 12 }), item('u', 'NQ', { reason: 'size_unknown' }), item('u2', 'NQ', { reason: 'country_unknown', employees: 700 }),
  ]);
  assert.deepEqual(s.rows.map(r => [r.track, r.companies, r.lives, r.known]), [['A', 2, 6000, 1], ['review', 1, 900, 1], ['B', 1, 300, 1], ['C', 0, 0, 0], ['partner', 1, 50000, 1], ['NQ', 3, 12, 1]]);
  assert.deepEqual([s.cannot_place, s.companies], [2, 8]);
  assert.equal(trackLine(s.rows[0]), 'A · Sales-ready: 2 companies · 6K lives (1 of 2 with headcount)');
  assert.equal(trackLine(s.rows[3]), 'C · Watch: 0 companies · 0 lives');
  assert.equal(trackLine({ word: 'B · Employee-led interest', companies: 1, lives: 0, known: 0 }), 'B · Employee-led interest: 1 company · lives unknown');
});

test('a row and the groups: the eleven columns\' values from the stored parts; groups in track order, each by score then employees, cannot place last inside NQ', () => {
  const parts = { size: { points: 3, employees: 6200, band: '500_10k' }, repeat: { points: 2, weeks: 5 }, people: { points: 1, count: 2 }, decider: { points: 1, titles: [] }, buyer_titles: [], influencer_titles: ['Global Total Rewards Expert'], why: 'Sales-ready: influencer seen', intent_level: 'INFLUENCER_SEEN', override_note: null };
  const r = trackRow(item('cloud', 'A', { name: 'Cloud Co', points: 7, parts, record: { type: 'employer', id: OPP } }), {
    pulls: [{ last_visit: '2026-12-10', pulled_on: '2026-12-11' }, { last_visit: null, pulled_on: '2026-12-15' }], figures: { since_start: 41, active_weeks: 6 },
    touch: { count: 3, last: { at: '2026-12-12T18:00:00Z', kind: 'email', by: U } }, nameOf: new Map([[U, 'Casey']]),
  });
  assert.deepEqual([r.track, r.name, r.size_band, r.employees, r.active_weeks, r.last_seen, r.page_views, r.identified, r.score], ['A', 'Cloud Co', '5,000+', 6200, 5, '2026-12-15', 41, 2, 7]);
  assert.deepEqual([r.buyer_titles, r.influencer_titles, r.points, r.record], [[], ['Global Total Rewards Expert'], { fit: 3, weeks: 2, people: 1, role: 1 }, { type: 'employer', id: OPP }]);
  assert.deepEqual(r.touches, { count: 3, at: '2026-12-12T18:00:00Z', what: 'email', by: 'Casey' });
  const bare = trackRow(item('bare', 'NQ', { reason: 'size_unknown' }));
  assert.deepEqual([bare.track, bare.cannot_place, bare.size_band, bare.employees, bare.last_seen, bare.touches.count], ['NQ', true, 'unknown', null, null, 0]);
  const mk = (name, track, score, employees = null, cannot_place = false) => ({ name, track, score, employees, cannot_place });
  const g = groupTracks([mk('nq-unknown', 'NQ', 9, null, true), mk('nq', 'NQ', 0), mk('b2', 'B', 4, 100), mk('b1', 'B', 4, 900), mk('a', 'A', 3), mk('rev', 'review', 2), mk('part', 'partner', 0), mk('b0', 'B', 6)]);
  assert.deepEqual(g.map(x => [x.track, x.rows.map(r => r.name)]), [['A', ['a']], ['review', ['rev']], ['B', ['b0', 'b1', 'b2']], ['C', []], ['partner', ['part']], ['NQ', ['nq', 'nq-unknown']]]);
});

const run = (company_key, run_at, tier, flags = {}) => ({ id: randomUUID(), business_id: B, company_key, run_at, tier, flags, version: 'v2' });
// LA days: Dec 15 (Tue), Dec 16 (Wed), Dec 17 (Thu). 16:00Z = 08:00 LA.
const RUNS = [
  run('up', '2026-12-15T16:00:00Z', 'C'), run('up', '2026-12-16T15:00:00Z', 'C'), run('up', '2026-12-16T23:00:00Z', 'A'), run('up', '2026-12-17T15:00:00Z', 'A'),
  run('steady', '2026-12-15T16:00:00Z', 'A'), run('steady', '2026-12-16T15:00:00Z', 'A'), run('steady', '2026-12-17T15:00:00Z', 'A'),
  run('down', '2026-12-16T15:00:00Z', 'B'), run('down', '2026-12-17T15:00:00Z', 'C', { review: true }),
  run('fresh', '2026-12-17T15:00:00Z', 'B'),
  run('partner', '2026-12-16T15:00:00Z', 'C'), run('partner', '2026-12-17T15:00:00Z', 'NQ', { partner_track: true }),
];

test('tier moves: before = the earliest row on the from day (else the latest before it), after = the latest row; a mover later that day is a move, a new company comes from null; no row on or before the from day = no history, no move', () => {
  const m = tierMoves(RUNS, { fromDay: '2026-12-16' });
  assert.equal(m.has_history, true);
  assert.equal(m.starts, '2026-12-15');
  assert.deepEqual(m.moves.map(x => [x.company_key, x.from, x.to]).sort(), [['down', 'B', 'review'], ['fresh', null, 'B'], ['partner', 'C', 'partner'], ['up', 'C', 'A']]);
  assert.deepEqual([m.now.get('up'), m.now.get('steady').since], [{ track: 'A', since: '2026-12-16T23:00:00Z' }, '2026-12-15T16:00:00Z'], 'since = the first row of the current run of one track');
  assert.deepEqual(tierMoves(RUNS, { fromDay: '2026-12-16', toDay: '2026-12-16' }).moves.map(x => [x.company_key, x.to]), [['up', 'A']], 'toDay closes the window');
  const late = tierMoves(RUNS.filter(r => r.run_at > '2026-12-17'), { fromDay: '2026-12-16' });
  assert.deepEqual([late.has_history, late.starts, late.moves], [false, '2026-12-17', []]);
  assert.deepEqual([businessDaysBetween('2026-12-16', '2026-12-17'), businessDaysBetween('2026-12-16', '2026-12-18'), businessDaysBetween('2026-12-18', '2026-12-21'), businessDaysBetween('2026-12-17', '2026-12-17')], [1, 2, 1, 0], 'a weekend adds no business day');
});

const visit = (n, key, name, extra = {}) => ({ id: `00000000-0000-4000-8000-0000000000${n}`, business_id: B, company_key: key, company_name: name, domain: `${key}.example`, pulled_on: '2026-12-17', seen_from: '2026-12-16', seen_to: '2026-12-17', first_visit: '2026-11-20', last_visit: '2026-12-16', visits_7d: 3, unique_visitors_7d: 9, weekly: [{ week_start: '2026-12-11', count: 3 }], top_paths: [], matched_type: null, matched_id: null, ...extra });
const qual = (key, name, tier, parts = {}, extra = {}) => ({ business_id: B, company_key: key, company_name: name, qual_tier: tier, qual_points: parts.points ?? 0, qual_parts: { version: 'v2', company_key: key, ...parts }, qual_reason: null, qual_always_on: false, qual_computed_at: '2026-12-17T15:00:00Z', archived_at: null, ...extra });
const seed = (extra = {}) => ({
  sales_settings: [{ business_id: B, visitor_filters: null }], business_members: [{ business_id: B, user_id: U, role: 'owner', email: 'casey@example.test', created_at: '2026-01-01' }], profiles: [{ id: U, email: 'casey@example.test', display_name: 'Casey Owner' }],
  web_visits: [visit('01', 'up', 'Up Co', { matched_type: 'employer', matched_id: OPP }), visit('02', 'steady', 'Steady Co'), visit('03', 'down', 'Down Co'), visit('04', 'fresh', 'Fresh Co'), visit('05', 'partner', 'Partner Co'), visit('06', 'lost', 'Lost Co')],
  sales_company_scores: [{ business_id: B, company_type: 'employer', company_id: OPP, components: { meta: { name: 'Up Co' } }, duplicate_of: null, qual_tier: 'A', qual_points: 6, qual_parts: { version: 'v2', company_key: 'up', size: { points: 2, employees: 1200, band: null }, repeat: { points: 1, weeks: 2 }, people: { points: 0, count: 1 }, decider: { points: 3, titles: ['Chief People Officer'] }, buyer_titles: ['Chief People Officer'], influencer_titles: [] }, qual_reason: 'Sales-ready', qual_always_on: false, qual_computed_at: '2026-12-17T15:00:00Z' }],
  sales_visit_qualifications: [
    qual('steady', 'Steady Co', 'A', { points: 4, buyer_titles: [], influencer_titles: ['Chief Financial Officer'] }, { qual_points: 4 }), qual('down', 'Down Co', 'C', {}, { qual_always_on: true }), qual('fresh', 'Fresh Co', 'B', {}, { qual_points: 3 }),
    qual('partner', 'Partner Co', 'NQ', { gate_reason: 'partner_kind' }), qual('lost', 'Lost Co', 'NQ', { gate_reason: 'size_unknown', cannot_place: true }),
  ],
  sales_people: [], sales_opportunities: [{ id: OPP, business_id: B, organization: 'Up Co' }], sales_targets: [], sales_goals: [], sales_prospect_state: [], partner_contacts: [], sales_sequenced_accounts: [], sales_mailbox_owners: [],
  sales_call_notes: [], sales_email_delivered: [], sales_email_messages: [], sales_email_activity: [], sales_week_goals: [], sales_partner_events: [], sales_outlook_messages: [], sales_outlook_mail: [], sales_calendar_events: [],
  sales_qualification_runs: RUNS,
  sales_visitor_people_history: [
    { id: 'h1', business_id: B, company_key: 'up', first_name: 'Jordan', last_name_initial: 'V', title: 'Chief People Officer', role_class: 'BUYER_HR', first_seen: '2026-12-10', last_seen: '2026-12-16', seen_runs: 3, source: 'apollo', archived_at: null },
    { id: 'h2', business_id: B, company_key: 'up', first_name: 'Sam', last_name_initial: null, title: 'Analyst', role_class: 'EMPLOYEE', first_seen: '2026-12-01', last_seen: '2026-12-01', seen_runs: 1, source: 'typed', archived_at: null },
    { id: 'h3', business_id: B, company_key: 'up', first_name: 'Gone', last_name_initial: 'X', title: 'CEO', role_class: 'EXEC', first_seen: '2026-12-01', last_seen: '2026-12-01', seen_runs: 1, source: 'apollo', archived_at: '2026-12-02T00:00:00Z' },
    { id: 'h4', business_id: B, company_key: 'steady', first_name: 'Other', last_name_initial: 'P', title: 'CFO', role_class: 'EXEC', first_seen: '2026-12-01', last_seen: '2026-12-01', seen_runs: 1, source: 'apollo', archived_at: null },
  ],
  ...extra,
});

test('GET goals/visits/tracks: every company with a stored tier in its group with the counts; the record rides the row; nothing is written', async () => {
  const s = fakeSupabase(seed());
  const before = JSON.stringify(s.db);
  const body = await visitorTracks(s, B);
  assert.deepEqual(body.groups.map(g => [g.track, g.rows.map(r => r.name)]), [['A', ['Up Co', 'Steady Co']], ['review', ['Down Co']], ['B', ['Fresh Co']], ['C', []], ['partner', ['Partner Co']], ['NQ', ['Lost Co']]]);
  const up = body.groups[0].rows[0];
  assert.deepEqual([up.score, up.employees, up.size_band, up.active_weeks, up.last_seen, up.identified, up.buyer_titles, up.record], [6, 1200, '1,000–4,999', 2, '2026-12-16', 1, ['Chief People Officer'], { type: 'employer', id: OPP }]);
  assert.deepEqual([body.groups[5].rows[0].cannot_place, body.groups[0].rows[1].record], [true, null]);
  assert.deepEqual([body.summary.companies, body.summary.cannot_place, body.summary.rows[0].lives, body.tiers_as_of], [6, 1, 1200, '2026-12-17T15:00:00Z']);
  assert.deepEqual(Object.fromEntries(Object.keys(JSON.parse(before)).map(k => [k, s.db[k]])), JSON.parse(before), 'read-only: every seeded table as it was');
  assert.ok(!/@|example\.test/.test(JSON.stringify(body)), 'no address in the body');
});

test('GET goals/visits/tracks/people: one company\'s live history rows, newest seen first - a first name, an initial, a title, the class; an archived person and another company\'s stay out', async () => {
  const r = await trackPeople(fakeSupabase(seed()), B, 'up');
  assert.deepEqual(r.people.map(p => [p.first_name, p.last_name_initial, p.title, p.role_class, p.source]), [['Jordan', 'V', 'Chief People Officer', 'BUYER_HR', 'apollo'], ['Sam', null, 'Analyst', 'EMPLOYEE', 'typed']]);
  assert.deepEqual(Object.keys(r.people[0]).sort(), ['first_name', 'first_seen', 'id', 'last_name_initial', 'last_seen', 'role_class', 'seen_runs', 'source', 'title']);
  assert.deepEqual((await trackPeople(fakeSupabase(seed()), randomUUID(), 'up')).people, [], 'another workspace reads nothing');
});

test('the daily email\'s tier news: NEW A with the buyer title, NEW B, and A with no touch for more than 1 business day (none of ours since it became A); titles only', async () => {
  const s = fakeSupabase(seed());
  const w = dayWindowFor('2026-12-17'); // Thu: covers Wed Dec 16
  const news = await loadTierNews(s, B, { window: w, metrics: await loadVisitorMetrics(s, B) });
  assert.deepEqual([news.has_history, news.from_day], [true, '2026-12-16']);
  assert.deepEqual(news.new_a.map(r => [r.company, r.title_kind, r.title, r.was, r.type]), [['Up Co', 'Buyer', 'Chief People Officer', 'C', 'employer']]);
  assert.deepEqual(news.new_b.map(r => [r.company, r.was, r.title]), [['Fresh Co', null, null]]);
  assert.deepEqual(news.a_untouched.map(r => [r.company, r.days, r.title_kind]), [['Steady Co', 2, 'Influencer']], 'A since Tue Dec 15 = 2 business days by Thu; Up Co became A on Wed = 1, not yet');
  const block = tierNewsBlock(news, { url: r => `https://x.test/${r.company_key}` });
  assert.deepEqual([block.new_a, block.new_b, block.a_untouched], [1, 1, 1]);
  assert.match(block.text, /^NEW A SINCE DEC 16 · 1\n1\. Up Co — Buyer: Chief People Officer · was C · https:\/\/x\.test\/up\nNEW B SINCE DEC 16 · 1\n1\. Fresh Co — no buyer or influencer title on file · first visit · https:\/\/x\.test\/fresh\nA WITH NO TOUCH FOR MORE THAN 1 BUSINESS DAY · 1\n1\. Steady Co — Influencer: Chief Financial Officer · A since Dec 15 · https:\/\/x\.test\/steady$/);
  assert.match(block.html, /New A since Dec 16 · 1<\/div>/);
  assert.ok(!/Jordan|Sam|@/.test(block.html + block.text), 'no person\'s name, no address');
  const mail = buildVisitorEmail([], { date: '2026-12-17', tierNews: news, metrics: { footnote: 'note', settings: undefined } });
  assert.deepEqual([mail.new_a, mail.new_b, mail.a_untouched], [1, 1, 1]);
  assert.ok(mail.text.indexOf('NEW A SINCE DEC 16') > 0 && mail.text.indexOf('NEW A SINCE DEC 16') < mail.text.indexOf('NEW YESTERDAY'), 'above the day\'s lists');
  assert.equal(tierNewsBlock(null, { url: () => '' }), null);
  // The history begins after the last email's day: nothing to compare, and the email says so.
  const young = fakeSupabase(seed({ sales_qualification_runs: RUNS.filter(r => r.run_at > '2026-12-17') }));
  const first = await loadTierNews(young, B, { window: w, metrics: await loadVisitorMetrics(young, B) });
  assert.deepEqual([first.has_history, tierNewsBlock(first, { url: () => 'u' }).new_a], [false, 0]);
  assert.equal(noHistoryLine(first), 'The tier history starts Dec 17: new A and new B are listed once a run on or before Dec 16 is on file.');
  assert.ok(tierNewsBlock(first, { url: () => 'u' }).text.startsWith(noHistoryLine(first)));
});

test('the Monday report\'s tracks: counts and lives per track as stored, cannot place named apart, the moves since the week\'s Monday; the email prints the block in html and text', async () => {
  const s = fakeSupabase(seed());
  const metrics = await loadVisitorMetrics(s, B);
  const t = await loadTracks(s, B, { qualItems: [...metrics.qual.values()], weekStart: '2026-12-14', today: '2026-12-17' });
  assert.deepEqual(t.rows.map(r => [r.track, r.companies]), [['A', 2], ['review', 1], ['B', 1], ['C', 0], ['partner', 1], ['NQ', 1]]);
  assert.deepEqual([t.cannot_place, t.has_history, t.as_of], [1, false, '2026-12-17'], 'the history starts Tue Dec 15: nothing on or before Mon Dec 14');
  const next = await loadTracks(s, B, { qualItems: [...metrics.qual.values()], weekStart: '2026-12-14', today: '2026-12-17' }).then(x => ({ ...x, has_history: true, moves: [{ company: 'Up Co', from: 'C', to: 'A' }, { company: 'Fresh Co', from: null, to: 'B' }] }));
  const base = { week_start: '2026-12-14', closed: true, target: null, has_target: false, gauges: [], measures: [], engines: [], meetings: 0, bottleneck: null, decision: null, red: [] };
  const mail = buildMondayEmail({ ...base, tracks: next });
  assert.match(mail.text, /WEB VISITORS BY TRACK\nA · Sales-ready: 2 companies · 1K lives \(1 of 2 with headcount\)\nReview · always-on: 1 company · lives unknown\n[\s\S]*Cannot place \(inside Not qualified\): 1 company · lives unknown\n\nTRACK MOVES SINCE DEC 14\nUp Co: C → A\nFresh Co: first visit → B\n/);
  assert.match(mail.html, /Web visitors by track · as of Dec 17<\/div>/);
  assert.deepEqual([mail.tracks, mail.moves], [6, 2]);
  const quiet = buildMondayEmail({ ...base, tracks: t });
  assert.match(quiet.text, /TRACK MOVES SINCE DEC 14\nThe tier history starts Dec 15: moves are listed once it reaches back to Dec 14\./);
  assert.equal(buildMondayEmail({ ...base, tracks: { error: 'x' } }).tracks, 0, 'a failed read prints no block');
  assert.equal(buildMondayEmail(base).tracks, 0);
});

test('Top visiting and the funnel carry the flag: review on a counted company; the partner-track companies the count leaves out are tallied for the pill', () => {
  const items = [item('down', 'C', { always_on: true }), item('up', 'A'), item('partner', 'NQ', { reason: 'partner_kind' })];
  const visits = seed().web_visits;
  const r = rankVisiting({ rows: { visits }, qualItems: items, visitorSettings: undefined }, '2026-12-14');
  assert.deepEqual(r.picked.filter(p => ['up', 'down'].includes(p.company_key)).map(p => [p.company_key, p.flag]).sort(), [['down', 'review'], ['up', null]]);
  assert.ok(!r.picked.some(p => p.company_key === 'partner'), 'a partner-track company is not a visiting company');
  assert.deepEqual(partnerVisitors({ rows: { visits }, qualItems: items }).map(list => list[0].company_key), ['partner']);
});
