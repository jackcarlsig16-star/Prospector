// node --test api/sales/campaigns.test.mjs
// campaign-tracking-v1 Stage 1: a campaign's vertical by itself (majority / tie / under half / its name / none) and its
// kind; the industry rules in the shared table; status from the last send and Apollo's flag; a campaign is filed only
// for a sequence a workspace mailbox sent; a typed field wins over every later sync and null gives it back; undo; the
// numbers are the funnel's own reads narrowed to the sequence; each rule fires on a fixture and names its numbers, "too
// few" under the base; Plan it goes through applyTodo; no address in any output; no threshold typed into the copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { accountFunnel, funnelRollup } from './accountFunnel.js';
import { deriveCampaign, sendFacts, statusOf, campaignMetrics, verticalFacts, recommendations, briefText, campaignWords, rateText, servesLine, verdictOf, verdictLine, bucketScores, evidenceOf, RATE_PARTIAL, VERDICT_WORD, BONUSES_NOT_SET, DEFAULT_THRESHOLDS, RULE_WORD, MAX_RECOMMENDATIONS, PARTIAL_NOTE } from './campaignMath.js';
import { CAMPAIGN_MARKS, syncCampaigns, listCampaigns, getCampaign, updateCampaign, undoCampaignEvent, archiveCampaign, loadRecommendations, planRecommendation, saveThresholds, loadThresholds, planCampaigns, companyCampaigns, campaignsThisWeek, campaignSnapshot, forgetCampaigns, campaignReads, UNNAMED } from './campaignRoutes.js';
import { knownAudienceWords } from '../../src/constants/funnelWords.js';
import { buildWeeklyEmail } from './teamEmails/weeklyEmail.js';
import { OPENERS } from './scoutEntities.js';
import { salesReads, salesTools } from './scoutTools.js';
import { verticalOf, industryVertical, naicsVertical, nameVertical, headcountBand, VERTICALS, PLAN_VERTICALS, VERTICAL_WORD } from '../../src/constants/verticals.js';
import { BUCKETS, bucketForName, ENGINES } from '../../src/constants/buckets.js';
import { engineOf } from './engineMath.js';
import { listMeetingSources, planMeetingSource, actMeetingSource, undoMeetingSourceEvent, meetingReads } from './meetingSources.js';
import { verticalForSequenceName, cohortForSequenceName } from './cohort.js';

const B = '00000000-0000-4000-8000-0000000000b1';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const JACK = id(901), CY = id(902), VIC = id(903);
const NOV20 = Date.parse('2026-11-20T20:00:00Z');
const box = n => [n, 'hl.test'].join('@');
const O1 = id(1), O2 = id(2), O3 = id(3), O4 = id(4), G1 = id(21);
const co = (vertical, kind = 'employer') => ({ vertical, kind });

test('K2 the vertical by itself: a majority of the companies, never a tie, never under half; then the name; then none - and the kind at four in five', () => {
  const d = (name, companies) => { const r = deriveCampaign({ name, companies }); return [r.vertical, r.vertical_via, r.vertical_why, r.kind]; };
  assert.deepEqual(d('V2 Fintech', [co('hospitality'), co('hospitality'), co(null)]), ['hospitality', 'majority', '2 of 3 companies', 'employer']);
  assert.deepEqual(d('x', [co('hospitality'), co(null)]), ['hospitality', 'majority', '1 of 2 companies', 'employer'], 'exactly half is a majority');
  assert.deepEqual(d('x', [co('hospitality'), co('government')]), [null, null, 'Hospitality is 1 of 2 companies, under half', 'employer'].map((v, i) => (i === 2 ? d('x', [co('hospitality'), co('government')])[2] : v)), 'a tie names no vertical');
  assert.equal(deriveCampaign({ name: 'x', companies: [co('hospitality'), co('government')] }).vertical, null);
  assert.deepEqual(d('Q1 push', [co('peo_platforms'), co(null), co(null)]), [null, null, 'PEO · platforms is 1 of 3 companies, under half', 'employer']);
  assert.deepEqual(d('JustWorks PEO quick', [co('hospitality'), co(null), co(null)]).slice(0, 3), ['peo_platforms', 'name', 'its name'], 'under half: the name decides');
  assert.deepEqual(d('Credit Union CFOs', []), ['wealth_banks_credit_unions', 'name', 'its name', null]);
  assert.deepEqual(d('V2 Retail', [co(null), co(null)]), ['retail', 'name', 'its name', 'employer'], 'K1: retail is a row now, so the name files it');
  assert.deepEqual(d('Q4 push', [co(null), co(null)]), [null, null, 'no company of it has a vertical', 'employer']);
  assert.deepEqual([verticalForSequenceName('Hotel / Motels A/B'), verticalForSequenceName('Trade union outreach'), verticalForSequenceName('Realtors West'), verticalForSequenceName('Government HR'), verticalForSequenceName('SaaS HCOL'), cohortForSequenceName('SaaS HCOL')],
    ['hospitality', 'membership', 'real_estate', 'government', 'tech', 'SaaS']);
  const kind = list => deriveCampaign({ name: '', companies: list }).kind;
  assert.deepEqual([kind([...Array(4).fill(co(null)), co(null, 'partner')]), kind([...Array(3).fill(co(null)), co(null, 'partner')]), kind([co(null, 'partner'), co(null, 'other')]), kind([co(null, 'other')])], ['employer', 'mixed', 'partner', null], 'a company with no record counts as neither');
});

test('K1 the industry rule is kind-aware: the same string lands on the employer’s row or the partner’s; whole string, any case; a typed vertical still wins; a partner is read by its category first, then its industry', () => {
  const v = industry => verticalOf({ kind: 'employer', industry }).vertical;
  assert.deepEqual(['hospitality', 'Leisure, Travel & Tourism', 'real estate', 'Commercial Real Estate', 'banking', 'financial services', 'investment management', 'capital markets', 'government administration', 'public safety', 'management consulting', 'staffing and recruiting', 'Staffing & Recruiting', 'nonprofit organization management', 'religious institutions', 'philanthropy'].map(v),
    ['hospitality', 'hospitality', 'real_estate', 'real_estate', 'financial_services', 'financial_services', 'wealth_banks_credit_unions', 'wealth_banks_credit_unions', 'government', 'government', 'brokers_consultants', 'peo_platforms', 'peo_platforms', 'membership', 'membership', 'membership']);
  const pv = industry => verticalOf({ kind: 'partner', industry }).vertical;
  assert.deepEqual(['Insurance', 'Banking', 'Financial Services', 'Human Resources', 'Computer Software', 'Retail'].map(v), ['financial_services', 'financial_services', 'financial_services', 'brokers_consultants', 'tech', 'retail'], 'an employer');
  assert.deepEqual(['Insurance', 'Banking', 'Financial Services', 'Human Resources', 'Computer Software', 'Retail'].map(pv), ['brokers_consultants', 'wealth_banks_credit_unions', 'wealth_banks_credit_unions', 'brokers_consultants', null, null], 'a partner: the employer-only rows never take one');
  assert.deepEqual(['Health, Wellness & Fitness', 'sports', 'Supermarkets', 'apparel and fashion', 'Hospital & Health Care', 'individual & family services', 'Information Technology & Services', 'telecommunications', 'Aviation & Aerospace', 'mechanical or industrial engineering', 'Oil & Energy'].map(v),
    ['fitness', 'fitness', 'retail', 'retail', 'healthcare', 'healthcare', 'tech', 'tech', 'manufacturing', 'manufacturing', 'manufacturing']);
  assert.deepEqual(['investment banking', 'real estate investment', 'higher education', '', null].map(v), [null, null, null, null, null]);
  assert.deepEqual(verticalOf({ kind: 'employer', industry: 'banking' }), { vertical: 'financial_services', via: 'industry' });
  assert.deepEqual([verticalOf({ kind: 'partner', industry: 'banking', category: '3. Benefits Brokers' }), verticalOf({ kind: 'partner', industry: 'banking', category: 'Current Partners (active)' })], [{ vertical: 'brokers_consultants', via: 'category' }, { vertical: 'wealth_banks_credit_unions', via: 'industry' }], 'the category first');
  assert.deepEqual(verticalOf({ kind: 'employer', industry: 'banking', override: 'government' }), { vertical: 'government', via: 'typed' });
  assert.deepEqual(verticalOf({ kind: 'employer', industry: 'higher education', cohortText: 'Hotels West' }), { vertical: 'hospitality', via: 'cohort' });
  assert.deepEqual(verticalOf({ kind: 'other', industry: 'banking' }), { vertical: null, via: null });
  assert.deepEqual([industryVertical('Financial  Services', 'employer'), industryVertical('Financial  Services', 'partner'), industryVertical('Financial Services'), industryVertical('financial services & more', 'employer'), industryVertical(undefined)], ['financial_services', 'wealth_banks_credit_unions', null, null, null], 'the whole string, not a part of it; with no kind, only the rules both kinds share');
  // NAICS: the longest prefix a row lists, by kind
  const nv = (code, kind) => naicsVertical(code, kind);
  assert.deepEqual([nv('721110', 'employer'), nv('445110', 'employer'), nv('452', 'employer'), nv('621111', 'employer'), nv('511210', 'employer'), nv('541511', 'employer'), nv('541110', 'employer'), nv('541110', 'partner'), nv('522110', 'employer'), nv('522110', 'partner'), nv('336411', 'employer'), nv('921', 'employer'), nv('531210', 'partner'), nv('531210', 'employer'), nv('611310', 'employer'), nv('713940', 'employer'), nv('813', 'employer'), nv('445110', 'partner'), nv('23', 'employer'), nv('484110', 'employer'), nv('23', 'partner'), nv('11', 'employer'), nv('', 'employer'), nv(null, 'employer')],
    ['hospitality', 'retail', 'retail', 'healthcare', 'tech', 'tech', 'general', 'brokers_consultants', 'financial_services', 'wealth_banks_credit_unions', 'manufacturing', 'government', 'real_estate', null, 'general', 'general', 'general', null, 'general', 'general', null, null, null, null]);
  // the words a name carries, by kind; the table's order decides a tie
  const kw = (name, kind = 'employer') => nameVertical(name, kind);
  assert.deepEqual([kw('Fitness Employers / Gyms'), kw('V2 Retail'), kw('Hospital systems West'), kw('V2 Disability Services'), kw('Human Services orgs'), kw('SaaS HCOL (A)'), kw('VP Total Rewards – Tech – Affordability Opener'), kw('V2 Fintech'), kw('Bank HR leaders'), kw('Bank HR leaders', 'partner'), kw('Aerospace & Manufacturing'), kw('Car Rental & Dealerships'), kw('Wireless / Cell Phone Companies'), kw('Hotel / Motels A/B'), kw('Credit Union CFOs'), kw('Rental Rewards'), kw('Hospitality groups'), kw('')],
    ['fitness', 'retail', 'healthcare', 'healthcare', 'healthcare', 'tech', 'tech', 'financial_services', 'financial_services', 'wealth_banks_credit_unions', 'manufacturing', 'general', 'general', 'hospitality', 'wealth_banks_credit_unions', null, 'hospitality', null]);
  assert.deepEqual([VERTICALS.length, PLAN_VERTICALS.includes('general'), PLAN_VERTICALS.length, VERTICAL_WORD.financial_services, [50, 100, 499, 500, 4999, 5000, 0, null].map(headcountBand)], [16, false, 15, 'Financial services', ['under_100', '100_499', '100_499', '500_4999', '500_4999', '5000_plus', null, null]], 'mid-market is a headcount band, never a vertical');
});

test('ruling 4 status and the send facts: live inside the window, paused while Apollo says active, done otherwise; the owner is the member behind the mailbox that sent most', () => {
  const s = (last, apollo, liveDays = 14) => statusOf({ last_sent_on: last, apollo, today: '2026-11-20', liveDays });
  assert.deepEqual([s('2026-11-06', null), s('2026-11-05', { active: true }), s('2026-11-05', { active: true, archived: true }), s('2026-11-05', { active: false }), s('2026-11-05', null), s(null, { active: true }), s('2026-11-05', { active: false }, 30)], ['live', 'paused', 'done', 'done', 'done', 'paused', 'live']);
  const owners = new Map([[box('jack'), JACK], [box('cy'), CY]]);
  const f = sendFacts({ owners, daily: [{ day: '2026-11-03', mailbox: box('cy'), delivered: 2 }, { day: '2026-11-02', mailbox: box('jack'), delivered: 5, hard_bounced: 1 }, { day: '2026-11-09', mailbox: 'x.other.test', delivered: 9 }, { day: '2026-11-12', mailbox: box('jack'), delivered: 0 }] });
  assert.deepEqual(f, { started_on: '2026-11-02', last_sent_on: '2026-11-09', owner_user_id: JACK, own: true, senders: 2, sender_user_ids: [JACK, CY], unmapped_mailboxes: 1 });
  assert.equal(sendFacts({ owners, daily: [{ day: '2026-11-09', mailbox: 'x.other.test', delivered: 9 }] }).own, false);
});

// ── a workspace: three of its own sequences (one before Oct 26) and one from the shared org's other side ──────────────
const d = (m, c, a, day, seq, step, mailbox = box('jack')) => ({ apollo_message_id: m, contact_id: c, account_id: a, mailbox, delivered_at: `${day}T17:00:00Z`, delivered_day: day, sequence_id: seq, step });
const rows = () => ({
  opportunities: [
    { id: O1, organization: 'Hotel A', apollo_account_id: 'a1', domain: 'hotela.test', stage: 'contacted', client_status: null, employees: 1000, apollo_firmographics: { industry: 'hospitality' } },
    { id: O2, organization: 'Bank B', apollo_account_id: 'a2', domain: 'bankb.test', stage: 'contacted', client_status: null, employees: 5000, apollo_firmographics: { industry: 'banking' } },
    { id: O3, organization: 'Plain C', apollo_account_id: 'a3', domain: 'plainc.test', stage: 'contacted', client_status: null, employees: null, apollo_firmographics: null },
    { id: O4, organization: 'Hotel D', apollo_account_id: 'a4', domain: 'hoteld.test', stage: 'contacted', client_status: null, employees: 200, apollo_firmographics: { industry: 'Hotels' } },
  ],
  targets: [], partners: [{ id: G1, name: 'Broker Co', category: 'Benefits Brokers', employees: 40, reach_employees: 9000 }],
  prospects: [{ contact_id: 'c7', company: 'Zeta Corp', opportunity_id: null, goal_id: null, status: 'new', updated_at: '2026-10-12T15:00:00Z' }], partnerContacts: [], sequenced: [],
  mailboxes: [{ mailbox_email: box('jack'), user_id: JACK }, { mailbox_email: box('cy'), user_id: CY }],
  delivered: [d('m1', 'c1', 'a1', '2026-11-02', 'S1', 1), d('m2', 'c1', 'a1', '2026-11-05', 'S1', 2), d('m3', 'c4', 'a4', '2026-11-03', 'S1', 1), d('m4', 'c3', 'a3', '2026-11-04', 'S1', 1),
    d('m5', 'c2', 'a2', '2026-11-10', 'S2', 1, box('cy')), d('m6', 'c5', 'a3', '2026-11-11', 'S2', 1, box('cy')), d('m9', 'c9', 'a9', '2026-11-12', 'S9', 1, 'brad.other.test')],
  messages: [{ apollo_message_id: 'm0', contact_id: 'c7', delivered_at: '2026-10-12T15:00:00Z', replied: false, reply_class: null, sequence_id: 'S0', step: 1 },
    { apollo_message_id: 'm2', contact_id: 'c1', delivered_at: '2026-11-05T17:00:00Z', replied: true, reply_class: 'follow_up_question', replied_at: '2026-11-06T10:00:00Z', sequence_id: 'S1', step: 2 }],
  replies: [{ apollo_message_id: 'm2', contact_id: 'c1', reply_class: 'follow_up_question', replied_at: '2026-11-06T10:00:00Z', sequence_id: 'S1' }],
  events: [{ id: id(300), apollo_message_id: 'm1', contact_id: 'c1', event: 'open', occurred_at: '2026-11-02T21:00:00Z', user_agent: 'Mozilla/5.0', tracking_service: null }],
  visits: [['Hotel A', O1, '2026-11-06'], ['Hotel A', O1, '2026-11-16'], ['Hotel D', O4, '2026-11-04'], ['Bank B', O2, '2026-11-01']].map(([name, rid, day], i) => ({ id: id(100 + i), company_key: name.toLowerCase(), company_name: name, pulled_on: day, seen_from: day, seen_to: day, matched_type: 'employer', matched_id: rid, last_visit: day, visits_7d: 2, unique_visitors_7d: 1 })),
  runs: [], people: [], calEvents: [], checks: [], todos: [], oppEvents: [], partnerEvents: [], outlook: [], notes: [],
});
const DAILY = [['2026-11-02', 'S1', 1, 1], ['2026-11-03', 'S1', 1, 1], ['2026-11-04', 'S1', 1, 1], ['2026-11-05', 'S1', 2, 1], ['2026-11-10', 'S2', 1, 1, 'cy'], ['2026-11-11', 'S2', 1, 1, 'cy'], ['2026-10-12', 'S0', 1, 5], ['2026-10-19', 'S0', 2, 3]]
  .map(([day, sequence_id, step, delivered, who = 'jack']) => ({ business_id: B, day, mailbox: box(who), sequence_id, step, delivered, hard_bounced: 0, spam_blocked: 0, opened: 0, replied: 0 }));
const SNAPSHOT = [{ id: 'S1', name: 'Hotels 5-Step', active: true, archived: false }, { id: 'S2', name: 'V2 Fintech', active: false, archived: false }, { id: 'S0', name: 'Retail (A)', active: false, archived: false }, { id: 'S9', name: 'The other side', active: true }, { id: 'SX', name: 'Never sent', active: true }];
const db = (extra = {}) => fakeSupabase({
  sales_email_daily_counts: [...DAILY, { business_id: B, day: '2026-11-12', mailbox: 'brad.other.test', sequence_id: 'S9', step: 1, delivered: 1, hard_bounced: 0, spam_blocked: 0, opened: 0, replied: 0 }],
  sales_raw_snapshots: [{ business_id: B, entity: 'sequences', captured_at: '2026-11-20T10:00:00Z', payload: SNAPSHOT }],
  sales_campaigns: [], sales_campaign_events: [], sales_settings: [{ business_id: B, campaign_live_days: null, campaign_min_people: null, campaign_quiet_days: null, campaign_audience_pct: null }],
  sales_plan_goals: [{ id: id(50), business_id: B, name: 'Meetings', measure_kind: 'funnel', archived_at: null }, { id: id(51), business_id: B, name: 'The sentence', measure_kind: null, archived_at: null }],
  business_members: [{ business_id: B, user_id: JACK, role: 'owner', name: 'Jack Zz', email: box('jack'), created_at: '2026-09-01T00:00:00Z' }, { business_id: B, user_id: CY, role: 'member', name: 'Cyrus Yy', email: box('cyrus'), created_at: '2026-09-02T00:00:00Z' }, { business_id: B, user_id: VIC, role: 'viewer', name: 'Vic Ww', email: box('vic'), created_at: '2026-09-03T00:00:00Z' }],
  profiles: [{ id: JACK, display_name: 'Jack Zz', email: box('jack') }, { id: CY, display_name: 'Cyrus Yy', email: box('cyrus') }, { id: VIC, display_name: 'Vic Ww', email: box('vic') }],
  sales_week_goals: [], sales_todo_events: [], sales_week_report: [], ...extra,
});
const stub = (plan = []) => { campaignReads.rows = async () => rows(); campaignReads.plan = async (_sb, _b, { year }) => ({ status: 200, body: { goals: year === 2026 ? plan : [] } }); };
const as = (userId, now = NOV20) => ({ businessId: B, userId, now });
const noAddress = (value, what) => assert.ok(!/@/.test(JSON.stringify(value)), `${what} holds an address`);

test('K3 the numbers are the funnel’s own, narrowed to the sequence: the same companies, the same steps, the first touch is the campaign’s first email', () => {
  const r = rows(), all = accountFunnel(r), mine = accountFunnel(r, { sequence: 'S1' });
  assert.deepEqual(mine.map(c => [c.name, c.first_touch, c.people_emailed, c.visited_after_touch, c.returned, c.replied]), [['Hotel A', '2026-11-02', 1, true, true, true], ['Hotel D', '2026-11-03', 1, true, false, false], ['Plain C', '2026-11-04', 1, false, false, false]]);
  assert.deepEqual(accountFunnel(r, { sequence: 'S2' }).map(c => [c.name, c.first_touch, c.visited_after_touch, c.inbound_before]), [['Bank B', '2026-11-10', false, true], ['Plain C', '2026-11-11', false, false]], 'a visit before the campaign reached it is not "after"; Plain C opens again on this campaign’s own first email');
  assert.equal(all.find(c => c.name === 'Plain C').first_touch, '2026-11-04', 'the whole funnel is untouched by the narrowing');
  assert.deepEqual(accountFunnel(r, { sequence: 'nope' }), []);
  // a meeting on the calendar before the first email does not open the campaign's clock, and still counts as a meeting only after it
  const cal = { ...r, calEvents: [{ id: 'e1', graph_id: 'g1', ical_uid: 'u1', external_domains: ['hoteld.test'], start_at: '2026-10-20T18:00:00Z', is_cancelled: false }, { id: 'e2', graph_id: 'g2', ical_uid: 'u2', external_domains: ['hotela.test'], start_at: '2026-11-12T18:00:00Z', is_cancelled: false }] };
  assert.deepEqual(accountFunnel(cal, { sequence: 'S1' }).map(c => [c.name, c.first_touch, c.meeting]), [['Hotel A', '2026-11-02', true], ['Hotel D', '2026-11-03', false], ['Plain C', '2026-11-04', false]]);
  const daily = DAILY.filter(x => x.sequence_id === 'S1');
  const m = campaignMetrics({ rows: r, sequence: 'S1', steps: { delivered: 4, steps: [{ step: 1 }, { step: 2 }] }, daily, today: '2026-11-20' });
  const R = funnelRollup(mine);
  assert.deepEqual([m.metrics.accounts, m.metrics.people, m.metrics.delivered, m.metrics.messages_held, m.metrics.human_opens, m.metrics.replies, m.metrics.visited, m.metrics.returned, m.metrics.replied_companies, m.metrics.audience.sum, m.metrics.audience.unknown, m.metrics.visited_one_step, m.metrics.partial],
    [3, 3, 4, 4, { n: 1, of: 4 }, { n: 1, of: 3 }, { n: 2, of: 3 }, { n: 1, of: 3 }, { n: 1, of: 3 }, 1200, 1, 1, false]);
  assert.deepEqual([m.metrics.accounts, m.metrics.visited.n, m.metrics.audience], [R.approached, R.steps.find(s => s.key === 'visited').n, R.audience], 'read off the roll-up, not counted again');
  assert.deepEqual([m.shape, m.weekly], [{ steps: 2, days_between_steps: 3, step_gaps_read: 1 }, [{ week_start: '2026-11-02', delivered: 4, replied: 0 }]]);
  const old = campaignMetrics({ rows: r, sequence: 'S0', steps: { delivered: 8, steps: [{ step: 1 }, { step: 2 }] }, daily: DAILY.filter(x => x.sequence_id === 'S0'), today: '2026-11-20' });
  assert.deepEqual([old.metrics.partial, old.metrics.delivered, old.metrics.messages_held, old.metrics.people, old.metrics.accounts, old.companies[0].name], [true, 8, 1, 1, 1, 'Zeta Corp'], 'before Oct 26: delivered is the daily count, the people are the ones a kept message names');
  assert.match(PARTIAL_NOTE, /^Partial history before Oct 26/);
});

test('K1 the sync files a campaign for every sequence a workspace mailbox sent - named from the stored snapshot, filed to its vertical, never for the shared org’s other side; a second run changes nothing', async () => {
  stub();
  const sb = db();
  const first = await syncCampaigns(sb, { businessId: B, now: NOV20 });
  assert.deepEqual([first.created.map(c => [c.name, c.vertical, c.vertical_via, c.vertical_why, c.kind, c.status, c.started_on, c.last_sent_on, c.companies]), first.updated, first.unchanged, first.not_ours], [[
    ['Retail (A)', 'retail', 'name', 'its name', null, 'done', '2026-10-12', '2026-10-19', 1],
    ['Hotels 5-Step', 'hospitality', 'majority', '2 of 3 companies', 'employer', 'paused', '2026-11-02', '2026-11-05', 3],
    ['V2 Fintech', 'financial_services', 'majority', '1 of 2 companies', 'employer', 'live', '2026-11-10', '2026-11-11', 2],
    ['Never sent', null, null, 'no company of it has a vertical', null, 'draft', null, null, 0],
  ], [], 0, 1]);
  assert.deepEqual([first.drafts, first.created.map(c => [c.bucket_code, c.engine, c.verdict])], [1, [[null, 'outbound', 'too_small'], [null, 'outbound', 'too_small'], [null, 'outbound', 'too_small'], [null, 'outbound', 'draft']]], 'K5: the sequence the snapshot lists with no send is filed as a draft; every row carries its engine and its verdict');
  assert.deepEqual(sb.db.sales_campaigns.map(c => [c.sequence_id, c.owner_user_id, c.vertical_typed, c.archived_at ?? null]), [['S0', JACK, false, null], ['S1', JACK, false, null], ['S2', CY, false, null], ['SX', null, false, null]]);
  assert.deepEqual(sb.db.sales_campaign_events.map(e => [e.kind, e.by_user, e.after.companies]), [['create', null, 1], ['create', null, 3], ['create', null, 2], ['create', null, 0]]);
  const again = await syncCampaigns(sb, { businessId: B, now: NOV20 });
  assert.deepEqual([again.created.length, again.updated.length, again.unchanged, sb.db.sales_campaigns.length, sb.db.sales_campaign_events.length], [0, 0, 4, 4, 4]);
  // a sequence the snapshot no longer names still files, and says so
  campaignReads.rows = async () => ({ ...rows(), delivered: [...rows().delivered, d('m20', 'c1', 'a1', '2026-11-18', 'S7', 1)] });
  assert.deepEqual((await syncCampaigns(sb, { businessId: B, now: NOV20 })).created.map(c => [c.name, c.status]), [[UNNAMED, 'live']]);
});

test('sync-memory-v1 Stage 1: handed the run’s memory log, the sync marks rows · daily · metrics · write in that order, every sequence derived before the first write, and files exactly what it files without one', async () => {
  stub();
  const plain = db(), marked = db(), seen = [];
  const without = await syncCampaigns(plain, { businessId: B, now: NOV20 });
  const memory = { mark: step => seen.push([step, marked.db.sales_campaigns.length]) };
  const withLog = await syncCampaigns(marked, { businessId: B, now: NOV20, memory });
  assert.deepEqual(seen, [['campaigns_rows', 0], ['campaigns_daily', 0], ['campaigns_metrics', 0], ['campaigns_write', 4]]);
  assert.deepEqual(seen.map(s => s[0]), CAMPAIGN_MARKS);
  const bare = o => JSON.parse(JSON.stringify(o).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'id'));
  const filed = sb => sb.db.sales_campaigns.map(({ id: _i, created_at: _c, recorded_at: _r, ...c }) => c);
  assert.deepEqual([bare(withLog), filed(marked), marked.db.sales_campaign_events.map(e => [e.kind, e.after])], [bare(without), filed(plain), plain.db.sales_campaign_events.map(e => [e.kind, e.after])]);
});

test('a typed field wins over every later sync; null gives it back to the derivation; one event per field; undo puts back what it replaced and refuses once the field has moved', async () => {
  stub();
  const sb = db();
  await syncCampaigns(sb, { businessId: B, now: NOV20 });
  const row = seq => sb.db.sales_campaigns.find(c => c.sequence_id === seq);
  const put = (seq, body, who = CY) => updateCampaign(sb, { ...as(who), id: row(seq).id, body });
  const typed = await put('S0', { vertical: 'membership', kind: 'partner', angle: '  Rent   reporting  ', status: 'paused', owner_user_id: CY, goal_id: id(50), note: 'From the offsite' });
  assert.deepEqual([typed.status, typed.body.events.map(e => e.kind).sort(), [row('S0').vertical, row('S0').vertical_via, row('S0').vertical_typed, row('S0').kind, row('S0').kind_typed, row('S0').angle, row('S0').status, row('S0').status_typed, row('S0').owner_user_id, row('S0').owner_typed, row('S0').goal_id]],
    [200, ['angle', 'goal', 'kind', 'note', 'owner', 'status', 'vertical'], ['membership', 'typed', true, 'partner', true, 'Rent reporting', 'paused', true, CY, true, id(50)]]);
  // Apollo renames it and its companies change: the name follows, the typed fields do not
  sb.db.sales_raw_snapshots[0].payload = SNAPSHOT.map(s => (s.id === 'S0' ? { ...s, name: 'Retail (A) v2', active: true } : s));
  const synced = await syncCampaigns(sb, { businessId: B, now: NOV20 });
  assert.deepEqual([synced.updated.map(u => [u.name, u.changed]), [row('S0').name, row('S0').vertical, row('S0').kind, row('S0').status, row('S0').owner_user_id]], [[['Retail (A) v2', ['name']]], ['Retail (A) v2', 'membership', 'partner', 'paused', CY]]);
  // null hands each field back and reads it again now
  const back = await put('S0', { vertical: null, kind: null, status: null, owner_user_id: null });
  assert.deepEqual([back.status, [row('S0').vertical, row('S0').vertical_via, row('S0').vertical_typed, row('S0').kind, row('S0').kind_typed, row('S0').status, row('S0').status_typed, row('S0').owner_user_id, row('S0').owner_typed]], [200, ['retail', 'name', false, null, false, 'paused', false, JACK, false]]);
  assert.equal((await put('S0', { angle: 'Rent reporting' })).body.unchanged, true);
  for (const [body, why] of [[{ vertical: 'crypto' }, 'an unknown vertical'], [{ kind: 'other' }, 'an unknown kind'], [{ status: 'asleep' }, 'an unknown status'], [{ owner_user_id: VIC }, 'a Viewer owns nothing'], [{ angle: 'x'.repeat(141) }, 'a long angle'],
    [{ note: `write to ${box('seif')}` }, 'an address in a note'], [{ goal_id: id(51) }, 'the vision line is not a goal'], [{ goal_id: id(999) }, 'a goal that is not there'], [{ name: 'Mine' }, 'the name is Apollo’s']]) assert.equal((await put('S1', body)).status, 400, why);
  assert.equal((await put('S1', { angle: 'x', expect_updated_at: '2020-01-01T00:00:00Z' })).status, 409);
  // undo
  const a = await put('S1', { vertical: 'government' }), ev = a.body.events[0];
  assert.deepEqual([row('S1').vertical, row('S1').vertical_typed], ['government', true]);
  const undone = await undoCampaignEvent(sb, { ...as(CY), eventId: ev.id });
  assert.deepEqual([undone.status, row('S1').vertical, row('S1').vertical_via, row('S1').vertical_typed, undone.body.event.kind, (await undoCampaignEvent(sb, { ...as(CY), eventId: ev.id })).status], [200, 'hospitality', 'majority', false, 'undo', 409]);
  const b1 = await put('S1', { angle: 'First' }); await put('S1', { angle: 'Second' });
  assert.deepEqual([(await undoCampaignEvent(sb, { ...as(CY), eventId: b1.body.events[0].id })).status, row('S1').angle], [409, 'Second'], 'the field moved again: nothing is undone');
  const create = sb.db.sales_campaign_events.find(e => e.kind === 'create');
  assert.deepEqual([(await undoCampaignEvent(sb, { ...as(CY), eventId: create.id })).status, (await undoCampaignEvent(sb, { ...as(CY), eventId: id(777) })).status], [409, 404]);
  // archive never deletes; an archived campaign takes no typed change
  const gone = await archiveCampaign(sb, { ...as(CY), id: row('S2').id });
  assert.deepEqual([gone.status, !!row('S2').archived_at, (await put('S2', { angle: 'x' })).status, (await archiveCampaign(sb, { ...as(CY), id: row('S2').id })).status, (await archiveCampaign(sb, { ...as(CY), id: row('S2').id, restore: true })).status, row('S2').archived_at], [200, true, 404, 409, 200, null]);
  assert.equal(sb.db.sales_campaigns.length, 4);
});

test('the routes: the list carries each campaign’s numbers with their bases and a status read again from the last send; one campaign carries its steps, its accounts and its events; no address anywhere', async () => {
  stub();
  const sb = db();
  await syncCampaigns(sb, { businessId: B, now: NOV20 });
  const list = (await listCampaigns(sb, B, { now: NOV20 })).body;
  assert.deepEqual(list.campaigns.map(c => [c.name, c.vertical_word, c.kind, c.owner.name, c.status, c.partial, c.metrics.accounts, c.metrics.people, c.metrics.delivered, c.metrics.replies, c.metrics.visited]), [
    ['V2 Fintech', 'Financial services', 'employer', 'Cyrus', 'live', false, 2, 2, 2, { n: 0, of: 2 }, { n: 0, of: 2 }],
    ['Hotels 5-Step', 'Hospitality', 'employer', 'Jack', 'paused', false, 3, 3, 4, { n: 1, of: 3 }, { n: 2, of: 3 }],
    ['Retail (A)', 'Retail', null, 'Jack', 'done', true, 1, 1, 8, { n: 0, of: 1 }, { n: 0, of: 1 }]]);
  assert.deepEqual([list.thresholds.live_days, list.thresholds.min_people, list.thresholds.set, list.today], [14, 50, {}, '2026-11-20']);
  // three weeks on, nobody has synced: V2 Fintech is no longer live, and the list says so
  assert.equal((await listCampaigns(sb, B, { now: Date.parse('2026-12-11T20:00:00Z') })).body.campaigns.find(c => c.name === 'V2 Fintech').status, 'done');
  const s1 = sb.db.sales_campaigns.find(c => c.sequence_id === 'S1');
  const one = (await getCampaign(sb, B, { id: s1.id, now: NOV20 })).body;
  assert.deepEqual([one.campaign.name, one.steps.map(s => [s.step, s.delivered]), one.accounts.map(a => [a.name, a.visited, a.returned, a.replied, a.employees]), one.weekly, one.events.map(e => [e.kind, e.by]), one.partial_note, one.senders],
    ['Hotels 5-Step', [[1, 3], [2, 1]], [['Hotel A', true, true, true, 1000], ['Hotel D', true, false, false, 200], ['Plain C', false, false, false, null]], [{ week_start: '2026-11-02', delivered: 4, replied: 0 }], [['create', 'The sync']], null, ['Jack']]);
  const old = (await getCampaign(sb, B, { id: sb.db.sales_campaigns.find(c => c.sequence_id === 'S0').id, now: NOV20 })).body;
  assert.equal(old.partial_note, PARTIAL_NOTE);
  assert.deepEqual([(await getCampaign(sb, B, { id: id(999) })).status, (await getCampaign(sb, B, { id: 'x' })).status], [404, 404]);
  noAddress(list, 'the list'); noAddress(one, 'one campaign'); noAddress(old, 'a partial campaign');
});

// ── K5: each rule on a fixture, with the numbers it names ────────────────────────────────────────────────────────────
const judged = c => ({ ...c, verdict: verdictOf({ partial: !!c.metrics.partial, people: c.metrics.people, replies: c.metrics.replies.n }, DEFAULT_THRESHOLDS) });
const camp = (name, over = {}) => judged({ id: name, name, vertical: null, status: 'done', last_sent_on: '2026-09-01', goal_id: null, angle: null, shape: { steps: 5, days_between_steps: 3 },
  metrics: { people: 10, accounts: 8, replies: { n: 0, of: 10 }, visited: { n: 0, of: 8 }, visited_one_step: 0 }, ...over });
const sized = (sum, unknown = 0) => ({ sum, companies: (sum ? 1 : 0) + unknown, known: sum ? 1 : 0, unknown });
const vfact = (vertical, word, { audience = 0, size_unknown = 0, reach = 0, ...over } = {}) => ({ vertical, word, companies: 0, approached: 0, untouched: 0, ...over, audience: sized(audience, size_unknown), partner_reach: sized(reach) });
const SEVEN = (over = {}) => [vfact('hospitality', 'Hospitality', over.hospitality), vfact('real_estate', 'Real estate', over.real_estate), vfact('wealth_banks_credit_unions', 'Wealth · banks · credit unions', over.wealth_banks_credit_unions), vfact('government', 'Government', over.government),
  vfact('brokers_consultants', 'Brokers · consultants', over.brokers_consultants), vfact('peo_platforms', 'PEO · platforms', over.peo_platforms), vfact('membership', 'Membership', over.membership)];
const T = DEFAULT_THRESHOLDS, TODAY = '2026-11-20';

test('K5 R1-R5 each fire on a fixture and say why in counts with their bases; "too few" under the base; the thresholds are the settings’, never typed into the words', () => {
  const lines = [{ id: 'L1', name: 'Meetings with target accounts', vertical: null, parent_id: null, status: 'on_pace', measure: { kind: 'funnel' } }, { id: 'L2', name: 'Brokers', vertical: 'brokers_consultants', parent_id: 'L1', status: 'on_pace', measure: { kind: 'funnel' } }];
  // R1: a vertical at or above the median audience with no live campaign
  const verticals = SEVEN({ brokers_consultants: { companies: 41, audience: 190000, size_unknown: 3, untouched: 30 }, hospitality: { companies: 9, audience: 5000 }, peo_platforms: { companies: 4, audience: 800 }, government: { companies: 2, audience: 700 } });
  const r1 = recommendations({ campaigns: [camp('Hotels', { vertical: 'hospitality', status: 'live', last_sent_on: '2026-11-18' }), camp('Brokers Oct', { vertical: 'brokers_consultants', last_sent_on: '2026-10-08' })], verticals, lines, thresholds: T, today: TODAY });
  assert.deepEqual(r1.filter(r => r.rule === 'R1').map(r => [r.rank, r.suggestion, r.serves.name, r.numbers.employees, r.numbers.cuts.employees]), [[1, 'A campaign for Brokers · consultants', 'Brokers', 190000, 700], [2, 'A campaign for PEO · platforms', 'Meetings with target accounts', 800, 700], [3, 'A campaign for Government', 'Meetings with target accounts', 700, 700]]);
  assert.deepEqual(r1[0].numbers, { companies: 41, employees: 190000, employees_unknown: 3, reach: 0, reach_unknown: 0, cuts: { employees: 700, reach: 0 }, last_sent_on: '2026-10-08' });
  assert.equal(r1[0].why, 'Because Brokers · consultants has 41 known companies - 190,000 employees · 3 unknown - employees at or above the 50th percentile of the 7 verticals (700) - and no campaign there has sent since Oct 2026. Live means a send in the last 14 days.');
  // Stage 1 ruling 5: a vertical that holds partners and employers says reach and employees as two numbers, never one sum
  const both = recommendations({ campaigns: [], verticals: SEVEN({ peo_platforms: { companies: 42, audience: 800, reach: 6930794 }, hospitality: { companies: 9, audience: 900, reach: 400 }, government: { companies: 2, audience: 700, reach: 500 }, membership: { companies: 3, audience: 600, reach: 300 }, real_estate: { companies: 4, reach: 350 } }), lines, thresholds: T, today: TODAY }).filter(r => r.rule === 'R1');
  assert.deepEqual([both.map(r => r.vertical), both[0].why, both[0].numbers.reach, both[0].numbers.employees, both[0].numbers.cuts], [['peo_platforms', 'hospitality', 'government', 'membership', 'real_estate'],
    'Because PEO · platforms has 42 known companies - reach 6,930,794 (partners) · employees 800 - reach at or above the 50th percentile of the 7 verticals (350) and employees at or above the 50th percentile of the 7 verticals (600) - and no campaign has been filed to it. Live means a send in the last 14 days.', 6930794, 800, { employees: 600, reach: 350 }]);
  assert.match(both[3].why, /^Because Membership has 3 known companies - reach 300 \(partners\) · employees 600 - employees at or above the 50th percentile of the 7 verticals \(600\) - and/, 'a unit under its cut is not named');
  assert.match(both[4].why, /^Because Real estate has 4 known companies - reach 350 \(partners\) - reach at or above the 50th percentile of the 7 verticals \(350\) - and/, 'reach alone qualifies when its cut is above zero');
  // Stage 2 choice 1: a unit whose median is 0 is no cut - not tested, not named; a vertical never qualifies on it
  const zero = recommendations({ campaigns: [], verticals: SEVEN({ peo_platforms: { companies: 42, audience: 800, reach: 6930794 }, government: { companies: 2, audience: 700 }, hospitality: { companies: 2, audience: 900 }, membership: { companies: 2, audience: 600 }, real_estate: { companies: 4, reach: 350 } }), lines, thresholds: T, today: TODAY }).filter(r => r.rule === 'R1');
  assert.deepEqual([zero.map(r => r.vertical), zero.every(r => !/reach at or above|\(0\)/.test(r.why)), zero[1].numbers.cuts], [['hospitality', 'peo_platforms', 'government', 'membership'], true, { employees: 600, reach: 0 }]);
  assert.deepEqual(recommendations({ campaigns: [], verticals: SEVEN({ real_estate: { companies: 4, reach: 350 }, government: { companies: 2, audience: 700 } }), lines, thresholds: T, today: TODAY }).filter(r => r.rule === 'R1'), [], 'both medians are 0: R1 says nothing');
  assert.ok(!/7,?731,?594|6,?931,?594/.test(JSON.stringify(both)), 'reach and employees are never added');
  assert.ok(!r1.some(r => r.rule === 'R1' && r.vertical === 'hospitality'), 'a vertical with a live campaign is left alone');
  assert.ok(!r1.some(r => r.rule === 'R1' && ['real_estate', 'membership', 'wealth_banks_credit_unions'].includes(r.vertical)), 'the median itself is in (Government, 700); a vertical with no known audience is never suggested');
  const strict = recommendations({ campaigns: [], verticals, lines, thresholds: { ...T, audience_pct: 100, live_days: 7 }, today: TODAY }).filter(r => r.rule === 'R1');
  assert.deepEqual([strict.map(r => r.vertical), /100th percentile of the 7 verticals \(190,000\)/.test(strict[0].why), /no campaign has been filed to it\. Live means a send in the last 7 days\.$/.test(strict[0].why)], [['brokers_consultants'], true, true]);
  // R2: a plan line behind pace that no live campaign serves
  const behind = [{ id: 'L1', name: 'Meetings with target accounts', vertical: null, parent_id: null, status: 'behind', to_date: 2, target: 31, expected: 6.4, measure: { kind: 'funnel' } }, { id: 'L3', name: 'Hospitality', vertical: 'hospitality', parent_id: 'L1', status: 'behind', to_date: 0, target: 10, expected: 2, measure: { kind: 'funnel' } }];
  const r2 = recommendations({ campaigns: [camp('Hotels', { vertical: 'hospitality', status: 'live', last_sent_on: '2026-11-18' })], verticals: SEVEN(), lines: behind, thresholds: T, today: TODAY }).filter(r => r.rule === 'R2');
  assert.deepEqual(r2, [], 'a live campaign in the line’s vertical serves it, and any live campaign serves the company-wide line');
  const r2b = recommendations({ campaigns: [camp('Linked', { status: 'live', vertical: 'government', last_sent_on: '2026-11-18', goal_id: 'L9' })], verticals: SEVEN(), lines: [behind[1], { ...behind[1], id: 'L9', name: 'Decks', vertical: 'membership' }], thresholds: T, today: TODAY }).filter(r => r.rule === 'R2');
  assert.deepEqual(r2b.map(r => [r.serves.name, r.why]), [['Hospitality', 'Because “Hospitality” is behind pace - 0 of 10 to date where pace says 2 - and none of the 1 live campaign counts toward it.']], 'a campaign linked to a line serves it whatever its vertical');
  // R3: the best shape by reply rate over the base; under the base it says too few
  const few = recommendations({ campaigns: [camp('Small', { metrics: { people: 32, accounts: 32, replies: { n: 9, of: 32 }, visited: { n: 9, of: 32 }, visited_one_step: 0 } })], verticals: SEVEN(), lines, thresholds: T, today: TODAY }).filter(r => r.rule === 'R3');
  assert.deepEqual([few.length, few[0].too_few, few[0].why, few[0].numbers], [1, true, 'Too few to rely on: the largest campaign reached 32 people, and a rate is read from 50 people or more.', { largest: 32, min_people: 50, partial_held: 0 }]);
  const big = [camp('Fintech', { metrics: { people: 285, accounts: 185, replies: { n: 3, of: 285 }, visited: { n: 20, of: 185 }, visited_one_step: 0 } }), camp('Car Rental', { angle: 'Retention', metrics: { people: 234, accounts: 34, replies: { n: 5, of: 234 }, visited: { n: 2, of: 34 }, visited_one_step: 0 } }), camp('Small', { metrics: { people: 12, accounts: 12, replies: { n: 6, of: 12 }, visited: { n: 6, of: 12 }, visited_one_step: 0 } })];
  const r3 = recommendations({ campaigns: big, verticals: SEVEN({ real_estate: { untouched: 14 }, membership: { untouched: 3 } }), lines, thresholds: T, today: TODAY }).find(r => r.rule === 'R3');
  assert.deepEqual([r3.suggestion, r3.why, r3.numbers.by, r3.vertical], ['Repeat the shape of “Car Rental” in Real estate', 'Because 5 of 234 people replied - the best of 2 campaigns that read Scale (5 steps, 3 days between steps); Real estate has the most known companies not yet approached, 14.', 'reply', 'real_estate']);
  assert.equal(recommendations({ campaigns: big, verticals: SEVEN(), lines, thresholds: { ...T, min_people: 300 }, today: TODAY }).find(r => r.rule === 'R3').too_few, true, 'the base is the setting');
  assert.equal(recommendations({ campaigns: big, verticals: SEVEN(), lines, thresholds: { ...T, min_people: 10 }, today: TODAY }).find(r => r.rule === 'R3').suggestion, 'Repeat the shape of “Car Rental”', 'K4: a campaign that is Too small is never the shape to repeat, whatever its rate');
  // A-3: a campaign with partial history is read on held rows - a whole-history Scale leads it; alone, it is the shape, labelled
  const withOld = [...big, judged(camp('Old gyms', { metrics: { partial: true, people: 107, accounts: 39, replies: { n: 40, of: 107 }, visited: { n: 9, of: 39 }, visited_one_step: 0 } }))];
  const r3old = recommendations({ campaigns: withOld, verticals: SEVEN(), lines, thresholds: T, today: TODAY }).find(r => r.rule === 'R3');
  assert.deepEqual([r3old.suggestion, r3old.numbers.partial_held, r3old.numbers.held, r3old.why.endsWith(' 1 campaign with partial history is read on held rows: the people held are the ones who answered, so its rate is not comparable.')], ['Repeat the shape of “Car Rental”', 1, false, true]);
  const onlyOld = recommendations({ campaigns: [withOld[withOld.length - 1]], verticals: SEVEN(), lines, thresholds: T, today: TODAY }).find(r => r.rule === 'R3');
  assert.deepEqual([onlyOld.suggestion, onlyOld.numbers.held, onlyOld.why.startsWith('Because 40 of 107 people held replied (on held rows) - the best of 1 campaign that reads Scale')], ['Repeat the shape of “Old gyms”', true, true]);
  const silent = recommendations({ campaigns: big.map(c => judged({ ...c, metrics: { ...c.metrics, replies: { n: 0, of: c.metrics.people }, visited: { n: 0, of: c.metrics.accounts } } })), verticals: SEVEN({ real_estate: { untouched: 14 } }), lines, thresholds: T, today: TODAY }).find(r => r.rule === 'R3');
  assert.deepEqual([silent.no_signal, silent.vertical, silent.why], [true, null, 'Because none of the 2 campaigns that reached 50 people or more reads Scale: 1 reply per hundred contacts, from 100 contacts up.']);
  const noReply = recommendations({ campaigns: big.map(c => judged({ ...c, metrics: { ...c.metrics, replies: { n: 0, of: c.metrics.people } } })), verticals: SEVEN(), lines, thresholds: T, today: TODAY }).find(r => r.rule === 'R3');
  assert.deepEqual([noReply.no_signal, noReply.suggestion], [true, 'No campaign shape to repeat yet'], 'visits alone never make a shape to repeat: the verdict reads replies');
  // R4: approached, and quiet past the setting
  const r4 = recommendations({ campaigns: [camp('PEO Sept', { vertical: 'peo_platforms', last_sent_on: '2026-09-10' }), camp('Gov Nov', { vertical: 'government', last_sent_on: '2026-11-01' })], verticals: SEVEN({ peo_platforms: { approached: 21 }, government: { approached: 4 }, membership: { approached: 1 } }), lines, thresholds: T, today: TODAY }).filter(r => r.rule === 'R4');
  assert.deepEqual(r4.map(r => [r.suggestion, r.why]), [['Go back to PEO · platforms', 'Because 21 companies in PEO · platforms have been approached and its last campaign sent on 2026-09-10, more than 60 days ago.'], ['Go back to Membership', 'Because 1 company in Membership has been approached and no campaign is filed to it (quiet is 60 days without a send).']]);
  assert.deepEqual(recommendations({ campaigns: [camp('PEO Sept', { vertical: 'peo_platforms', last_sent_on: '2026-09-10' })], verticals: SEVEN({ peo_platforms: { approached: 21 } }), lines, thresholds: { ...T, quiet_days: 90 }, today: TODAY }).filter(r => r.rule === 'R4'), []);
  // R5: visited after a campaign that has stopped, and were sent one step only
  const r5 = recommendations({ campaigns: [camp('Fitness', { status: 'done', metrics: { people: 20, accounts: 12, replies: { n: 0, of: 20 }, visited: { n: 7, of: 12 }, visited_one_step: 4 } }), camp('Live one', { status: 'live', last_sent_on: '2026-11-19', metrics: { people: 20, accounts: 12, replies: { n: 0, of: 20 }, visited: { n: 5, of: 12 }, visited_one_step: 5 } })], verticals: SEVEN(), lines, thresholds: T, today: TODAY }).filter(r => r.rule === 'R5');
  assert.deepEqual(r5.map(r => [r.suggestion, r.why, r.numbers]), [['A follow-up campaign to 4 companies from “Fitness”', 'Because 4 of the 7 companies that visited after “Fitness” were sent one step only, and that campaign is done.', { campaign_id: 'Fitness', companies: 4, visited: 7 }]]);
  // rank order R1..R5, never more than five, every row names its rule, never "predict"
  const many = recommendations({ campaigns: [camp('Fitness', { status: 'done', metrics: { people: 60, accounts: 12, replies: { n: 1, of: 60 }, visited: { n: 7, of: 12 }, visited_one_step: 4 } })], verticals: SEVEN({ hospitality: { companies: 5, audience: 900, approached: 3 }, government: { companies: 5, audience: 800 }, membership: { companies: 5, audience: 700 }, real_estate: { companies: 1, audience: 600 }, peo_platforms: { approached: 2 } }), lines: behind, thresholds: T, today: TODAY });
  assert.deepEqual([many.length, many.map(r => r.rule), many.map(r => r.rank), many.every(r => r.rule_word === RULE_WORD[r.rule] && /^(Because|Too few)/.test(r.why) && !/predict|forecast|likely/i.test(r.why + r.suggestion))], [MAX_RECOMMENDATIONS, ['R1', 'R1', 'R1', 'R1', 'R2'], [1, 2, 3, 4, 5], true]);
  assert.deepEqual(recommendations({ campaigns: [], verticals: SEVEN(), lines: [], thresholds: T, today: TODAY }), [], 'nothing known, nothing suggested');
  const brief = briefText(r3, { verticals: SEVEN({ real_estate: { companies: 20, audience: 4000, size_unknown: 2, approached: 6, untouched: 14 } }), campaigns: big });
  assert.deepEqual(brief.split('\n').filter(Boolean), ['Campaign brief - Repeat the shape of “Car Rental” in Real estate', `Why (rule R3: ${RULE_WORD.R3}): ${r3.why}`, 'Plan line it would serve: Meetings with target accounts',
    'Real estate as Prospector knows it: 20 companies · 4,000 employees · 2 unknown · 6 approached · 14 not yet approached', 'The shape to start from - “Car Rental”: 5 steps · 3 days between steps · angle: Retention · 234 people · 5 replies · 2 of 34 companies visited after',
    'Ask: draft the sequence (steps, timing, one angle) for this audience. Every number above is counted, not estimated.']);
  noAddress([r1, r2b, r3, r4, r5, many, brief], 'a recommendation');
  // no threshold is typed into the words: every number in a template comes from the settings or a count
  const src = fs.readFileSync(new URL('./campaignMath.js', import.meta.url), 'utf8');
  const strings = [...src.matchAll(/`(?:[^`\\]|\\.)*`/g)].map(m => m[0].replace(/\$\{[^}]*\}/g, '')).filter(s => /\d/.test(s));
  assert.deepEqual(strings.filter(s => !/^`\$?T12:00:00Z`$|T12:00:00Z|T00:00:00Z/.test(s)), [], 'a digit inside a sentence');
  assert.ok(!/@/.test(src) && !/anthropic|claude-|proxy\/anthropic/i.test(src), 'no address, no model');
});

test('the rules over the routes: the verticals as the records and the Funnel know them, the brief on every row, Plan it = one to-do on the plan line through applyTodo; the thresholds are the owner’s and empty is the default', async () => {
  const line = { id: id(50), name: 'Meetings', level: 'company', vertical: null, parent_id: null, status: 'behind', to_date: 0, target: 31, expected: 4, measure: { kind: 'funnel', key: 'meeting' } };
  stub([line, { ...line, id: id(52), level: 'quarter', name: 'Q4' }]);
  // 15 verticals and three companies with a size: the cut is read at the 90th percentile here so one vertical clears it
  const sb = db({ sales_settings: [{ business_id: B, campaign_audience_pct: 90 }] });
  await syncCampaigns(sb, { businessId: B, now: NOV20 });
  const facts = verticalFacts({ records: new Map([['employer:1', { kind: 'employer', vertical: 'hospitality' }], ['employer:2', { kind: 'employer', vertical: 'hospitality' }], ['partner:9', { kind: 'partner', vertical: 'brokers_consultants' }]]), sizes: new Map([['employer:1', 100], ['partner:9', 9000]]), companies: [{ key: 'employer:1', aliases: ['employer:1'], vertical: 'hospitality' }] });
  assert.deepEqual(facts.filter(v => v.companies).map(v => [v.vertical, v.companies, v.audience.sum, v.audience.unknown, v.partner_reach.sum, v.approached, v.untouched]), [['hospitality', 2, 100, 1, 0, 1, 1], ['brokers_consultants', 1, 0, 0, 9000, 0, 1]]);
  const r = await loadRecommendations(sb, B, { now: NOV20 });
  assert.deepEqual(r.verticals.filter(v => v.companies).map(v => [v.word, v.companies, v.audience.sum, v.partner_reach.sum, v.approached, v.untouched]), [['Hospitality', 2, 1200, 0, 2, 0], ['Brokers · consultants', 1, 0, 9000, 0, 1], ['Financial services', 1, 5000, 0, 1, 0]]);
  assert.deepEqual(r.recommendations.map(x => [x.rule, x.vertical, x.serves?.name ?? null]), [['R1', 'hospitality', 'Meetings'], ['R3', null, null], ['R5', 'hospitality', 'Meetings']]);
  assert.match(r.recommendations[0].why, /employees at or above the 90th percentile of the 15 verticals \(1,200\) - and no campaign there has sent since Nov 2026\./, 'reach is not named: its cut is 0 (one partner holds all of it)');
  assert.deepEqual([r.verticals.length, r.verticals.some(v => v.vertical === 'general'), r.drafts.map(x => [x.name, x.status, x.verdict_word, x.steps])], [15, false, [['Never sent', 'draft', 'Draft', null]]]);
  assert.ok(r.recommendations.every(x => x.brief.startsWith('Campaign brief - ') && x.brief.includes(x.why)) && r.recommendations.find(x => x.rule === 'R3').too_few);
  assert.ok(!r.recommendations.some(x => x.rule === 'R2'), 'V2 Fintech is live and the company-wide line is a funnel line: it is served');
  noAddress(r.recommendations, 'the recommendations');
  const planned = await planRecommendation(sb, { ...as(CY), body: { rule: 'R1', vertical: 'hospitality' } });
  assert.deepEqual([planned.status, planned.body.todo.text, planned.body.todo.link_type, planned.body.todo.link_id, sb.db.sales_week_goals.map(t => [t.kind, t.status, t.owner_user_id, t.origin, t.week_start, t.due_date]), sb.db.sales_todo_events.map(e => [e.kind, e.origin, e.actor_user_id])],
    [201, 'Plan a campaign: A campaign for Hospitality', 'plan_goal', id(50), [['todo', 'open', CY, 'plan', '2026-11-16', '2026-11-20']], [['create', 'plan', CY]]]);
  assert.deepEqual([(await planRecommendation(sb, { ...as(CY), body: { rule: 'R1', vertical: 'government' } })).status, (await planRecommendation(sb, { ...as(CY), body: { rule: 'R3' } })).status, sb.db.sales_week_goals.length, sb.db.sales_campaigns.length], [409, 400, 1, 4], 'a row that is not on the list plans nothing; nothing is created in Apollo or in the campaigns');
  // thresholds
  const NONE = { proven: null, untested: null, too_little: null, keep_testing: null, not_working: null };
  assert.deepEqual(await loadThresholds(sb, B), { ...DEFAULT_THRESHOLDS, audience_pct: 90, set: { audience_pct: 90 }, bonuses: NONE, attribution_days: 30 });
  assert.deepEqual([DEFAULT_THRESHOLDS.verdict_min_contacts, DEFAULT_THRESHOLDS.verdict_replies_per_100, DEFAULT_THRESHOLDS.verdict_stop_contacts, DEFAULT_THRESHOLDS.visitor_window_days, DEFAULT_THRESHOLDS.visitor_untouched_days], [100, 1, 300, 7, 2], 'the plan’s own figures');
  const saved = await saveThresholds(sb, { businessId: B, body: { live_days: 30, min_people: 2, verdict_min_contacts: 2 } });
  assert.deepEqual([saved.status, saved.body.thresholds], [200, { ...DEFAULT_THRESHOLDS, live_days: 30, min_people: 2, verdict_min_contacts: 2, audience_pct: 90, set: { live_days: 30, min_people: 2, audience_pct: 90, verdict_min_contacts: 2 }, bonuses: NONE, attribution_days: 30 }]);
  const after = await loadRecommendations(sb, B, { now: NOV20 });
  assert.deepEqual([after.campaigns.find(c => c.name === 'Hotels 5-Step').status, after.recommendations.find(x => x.rule === 'R3').too_few ?? false, after.recommendations.find(x => x.rule === 'R3').numbers.campaign_id === sb.db.sales_campaigns.find(c => c.sequence_id === 'S1').id], ['live', false, true], 'the settings move the reading: a 30-day window makes Hotels live, a base of 2 contacts reads its 1 reply of 3 as Scale');
  assert.deepEqual(after.campaigns.map(c => [c.name, c.verdict, c.verdict_line]), [['V2 Fintech', 'keep_testing', '0 replies of 2 contacts - Keep testing'], ['Hotels 5-Step', 'scale', '1 reply of 3 contacts - Scale'], ['Retail (A)', 'too_small', 'Too small · 0 of 1 held']]);
  assert.deepEqual([(await saveThresholds(sb, { businessId: B, body: { live_days: null } })).body.thresholds.live_days, (await saveThresholds(sb, { businessId: B, body: { live_days: 0 } })).status, (await saveThresholds(sb, { businessId: B, body: { min_people: 2.5 } })).status, (await saveThresholds(sb, { businessId: B, body: { tolerance: 3 } })).status, (await saveThresholds(sb, { businessId: B, body: {} })).status], [14, 400, 400, 400, 400]);
  // the one decimal threshold, and the five bonuses: no default, a whole number inside the range, R6 silent until all five
  assert.deepEqual([(await saveThresholds(sb, { businessId: B, body: { verdict_replies_per_100: 2.5 } })).body.thresholds.verdict_replies_per_100, (await saveThresholds(sb, { businessId: B, body: { verdict_replies_per_100: 0 } })).status, (await saveThresholds(sb, { businessId: B, body: { bonus_proven: 500 } })).status, (await saveThresholds(sb, { businessId: B, body: { bonus_proven: 2.5 } })).status], [2.5, 400, 400, 400]);
  const four = await saveThresholds(sb, { businessId: B, body: { bonus_proven: 25, bonus_untested: 15, bonus_too_little: 10, bonus_keep_testing: 5 } });
  assert.deepEqual([four.body.thresholds.bonuses, (await loadRecommendations(sb, B, { now: NOV20 })).buckets], [{ proven: 25, untested: 15, too_little: 10, keep_testing: 5, not_working: null }, { set: false, note: BONUSES_NOT_SET, rows: [] }]);
  assert.deepEqual((await saveThresholds(sb, { businessId: B, body: { bonus_not_working: -10 } })).body.thresholds.bonuses.not_working, -10);
  assert.deepEqual((await loadRecommendations(sb, B, { now: NOV20 })).buckets, { set: true, note: null, rows: [] }, 'all five typed, and no vertical line is split under a company goal here');
});

// ── Stage 2: the Stage 1 rulings in words, and the reads the screens, Scout and the emails share ─────────────────────
test('rulings 3 and 5 in words: a whole campaign’s count stands beside its base, a partial one prints "rate not comparable · partial history" and "n answered of ? delivered"; the audience is employees and reach as two numbers, one when single-kind', () => {
  const size = (sum, companies, unknown = 0) => ({ sum, companies, known: companies - unknown, unknown });
  const m = over => ({ partial: false, people: 285, human_opens: { n: 44, of: 376 }, human_clicks: { n: 2, of: 376 }, replies: { n: 3, of: 285 }, visited: { n: 9, of: 185 }, returned: { n: 1, of: 185 }, meetings: { n: 0, of: 185 }, audience: size(1500, 185, 180), partner_reach: size(0, 0), ...over });
  const whole = campaignWords(m());
  assert.deepEqual([whole.replies, rateText(whole.human_opens), rateText(whole.visited), whole.partial_base, whole.audience], [{ n: 3, base: 'of 285 people', note: null }, '44 of 376 delivered', '9 of 185 companies', null, '1,500 employees · 180 unknown']);
  const old = campaignWords(m({ partial: true, people: 107, replies: { n: 4, of: 107 }, human_opens: { n: 128, of: 175 } }));
  assert.deepEqual([old.replies, rateText(old.replies), rateText(old.human_opens), old.partial_base], [{ n: 4, base: null, note: RATE_PARTIAL }, '4 · rate not comparable · partial history', '128 · rate not comparable · partial history', '107 answered of ? delivered']);
  assert.ok(!/107\b.*\bof 107|4 of 107/.test(JSON.stringify(old)), 'never the inflated rate');
  assert.deepEqual([knownAudienceWords({ audience: size(800, 3), partner_reach: size(6930794, 39, 33) }), knownAudienceWords({ audience: size(0, 0), partner_reach: size(9000, 1) }), knownAudienceWords({ audience: size(0, 0), partner_reach: size(0, 0) })],
    ['reach 6,930,794 (partners) · 33 unknown · employees 800', 'reach 9,000 (partners)', '—']);
  // which campaigns move a plan line: linked first; by rule only a live one nobody linked, on a funnel line, in its vertical
  const line = { id: 'L1', vertical: null, measure: { kind: 'funnel' } }, hosp = { id: 'L2', vertical: 'hospitality', measure: { kind: 'funnel' } }, score = { id: 'L3', vertical: null, measure: { kind: 'scorecard' } };
  const c = over => ({ goal_id: null, status: 'live', vertical: null, ...over });
  assert.deepEqual([servesLine(c(), line), servesLine(c({ status: 'done' }), line), servesLine(c({ status: 'done', goal_id: 'L1' }), line), servesLine(c(), hosp), servesLine(c({ vertical: 'hospitality' }), hosp), servesLine(c({ goal_id: 'L2' }), line), servesLine(c(), score), servesLine(c({ goal_id: 'L3' }), score)],
    ['rule', null, 'linked', null, 'rule', null, null, 'linked']);
});

test('Stage 2 reads: the list carries the words and this week; the plan band’s campaigns and suggestions per goal; a company’s campaigns by the Funnel’s join; the weekly email’s rows; the snapshot’s list - no address anywhere', async () => {
  const top = { id: id(50), year: 2026, name: 'Meetings', level: 'company', vertical: null, vertical_word: null, parent_id: null, status: 'on_pace', measure: { kind: 'funnel', key: 'meeting' } };
  const hotels = { ...top, id: id(53), name: 'Funnel · meetings', vertical: 'hospitality', vertical_word: 'Hospitality', parent_id: id(50) };
  stub([top, hotels]);
  const sb = db({ sales_plan_goals: [{ id: id(50), business_id: B, name: 'Meetings', measure_kind: 'funnel', archived_at: null }, { id: id(53), business_id: B, name: 'Funnel · meetings', measure_kind: 'funnel', archived_at: null }] });
  await syncCampaigns(sb, { businessId: B, now: NOV20 });
  const list = (await listCampaigns(sb, B, { now: NOV20 })).body.campaigns;
  assert.deepEqual(list.map(c => [c.name, c.words.replies, c.words.partial_base, c.words.audience, c.this_week]), [
    ['V2 Fintech', { n: 0, base: 'of 2 people', note: null }, null, '5,000 employees · 1 unknown', { week_start: '2026-11-16', delivered: 0, replies: 0 }],
    ['Hotels 5-Step', { n: 1, base: 'of 3 people', note: null }, null, '1,200 employees · 1 unknown', { week_start: '2026-11-16', delivered: 0, replies: 0 }],
    ['Retail (A)', { n: 0, base: null, note: RATE_PARTIAL }, '1 answered of ? delivered', '0 employees · 1 unknown', { week_start: '2026-11-16', delivered: 0, replies: 0 }]]);
  // the week of Nov 9: V2 Fintech delivered 2
  const week = await campaignsThisWeek(sb, B, { now: Date.parse('2026-11-13T20:00:00Z') });
  assert.deepEqual(week, { week_start: '2026-11-09', engine: null, live: 2, delivered: 2, replies: 0, rows: [{ name: 'V2 Fintech', vertical_word: 'Financial services', engine: 'outbound', engine_word: 'Outbound', delivered: 2, replies: 0 }, { name: 'Hotels 5-Step', vertical_word: 'Hospitality', engine: 'outbound', engine_word: 'Outbound', delivered: 0, replies: 0 }],
    by_engine: [{ engine: 'outbound', word: 'Outbound', live: 2, delivered: 2 }], delivery: { delivered: 2, hard_bounced: 0, spam_blocked: 0, words: '0 hard bounces · 0 spam-blocked of 2 delivered' } });
  assert.deepEqual([(await campaignsThisWeek(sb, B, { engine: 'visitor', now: Date.parse('2026-11-13T20:00:00Z') })).live, (await planCampaigns(sb, B, { year: 2026, engine: 'telepathy', now: NOV20 })).status], [0, 400], 'engine= narrows the weekly group and the plan band');
  // the plan band: V2 Fintech is live and unlinked -> the company-wide line by rule; Hotels (paused) only once a member links it to the vertical line under it
  const s1 = sb.db.sales_campaigns.find(c => c.sequence_id === 'S1');
  const before = (await planCampaigns(sb, B, { year: 2026, now: NOV20 })).body;
  assert.deepEqual([Object.keys(before.by_goal), before.by_goal[id(50)].campaigns.map(c => [c.name, c.via, c.line, c.delivered, c.replies.n, c.meetings.n])], [[id(50)], [['V2 Fintech', 'rule', null, 2, 0, 0]]]);
  await updateCampaign(sb, { ...as(CY), id: s1.id, body: { goal_id: id(53) } });
  const band = (await planCampaigns(sb, B, { year: 2026, now: NOV20 })).body.by_goal[id(50)];
  assert.deepEqual(band.campaigns.map(c => [c.name, c.via, c.line?.name ?? null]), [['V2 Fintech', 'rule', null], ['Hotels 5-Step', 'linked', 'Hospitality']]);
  assert.ok(band.recommendations.length > 0 && band.recommendations.every(r => [id(50), id(53)].includes(r.serves.id)), 'only the suggestions that would serve this line or one under it');
  assert.deepEqual((await planCampaigns(sb, B, { year: 2027, now: NOV20 })).body.by_goal, {});
  // a company's campaigns: Plain C (a3) was in two of them; the board behind it is kept for ten minutes and dropped by a write
  forgetCampaigns();
  const mine = await companyCampaigns(sb, B, { type: 'employer', id: O3, now: NOV20 });
  assert.deepEqual([mine.status, mine.body.campaigns.map(c => [c.name, c.status, c.first_email_on, c.last_email_on, c.people_emailed])], [200, [['V2 Fintech', 'live', '2026-11-11', '2026-11-11', 1], ['Hotels 5-Step', 'paused', '2026-11-04', '2026-11-04', 1]]]);
  assert.deepEqual([(await companyCampaigns(sb, B, { type: 'employer', id: id(777), now: NOV20 })).body.campaigns, (await companyCampaigns(sb, B, { type: 'person', id: O3 })).status, (await companyCampaigns(sb, B, { type: 'employer', id: 'x' })).status], [[], 400, 400]);
  campaignReads.rows = async () => { throw new Error('not read again'); };
  assert.equal((await companyCampaigns(sb, B, { type: 'employer', id: O1, now: NOV20 + 60e3 })).body.campaigns.length, 1, 'a second company inside the window reads nothing new');
  await assert.rejects(companyCampaigns(sb, B, { type: 'employer', id: O1, now: NOV20 + 11 * 60e3 }), /not read again/, 'past the window it reads again');
  stub([top, hotels]);
  const snap = await campaignSnapshot(sb, B, { now: NOV20 });
  assert.deepEqual(snap.map(c => [c.name, c.vertical_word, c.status, c.partial, c.accounts, c.people, c.delivered, c.replies, c.visited, c.employees, c.partner_reach]), [['V2 Fintech', 'Financial services', 'live', false, 2, 2, 2, 0, 0, 5000, 0], ['Hotels 5-Step', 'Hospitality', 'paused', false, 3, 3, 4, 1, 2, 1200, 0], ['Retail (A)', 'Retail', 'done', true, 1, 1, 8, 0, 0, 0, 0]]);
  campaignReads.rows = async () => { throw new Error('down'); };
  assert.deepEqual([await campaignsThisWeek(sb, B, { now: NOV20 }), await campaignSnapshot(sb, B, { now: NOV20 })], [null, null], 'a failure costs the email and the snapshot nothing');
  noAddress([list, week, before, band, mine, snap], 'a Stage 2 read');
});

test('K7 the weekly funnel email: one row group "Campaigns live · n" with this week’s delivered and replies per campaign, in the HTML and the text; without the read the email is as before', () => {
  const weekly = { week_start: '2026-11-09', today: '2026-11-13', metrics: [], groups: [], weeks: ['2026-11-02', '2026-11-09'], elapsed: { days: 5 }, wording: { pace: 'Pace.', week: 'Week.' } };
  const campaigns = { week_start: '2026-11-09', live: 2, delivered: 87, replies: 1, rows: [{ name: 'V2 Fintech', vertical_word: null, delivered: 80, replies: 1 }, { name: 'Hotels <5-Step>', vertical_word: 'Hospitality', delivered: 7, replies: 0 }] };
  const mail = buildWeeklyEmail(weekly, { campaigns }), plain = buildWeeklyEmail(weekly);
  assert.deepEqual([mail.campaign_rows, plain.campaign_rows, /Campaigns live/.test(plain.html + plain.text)], [2, null, false]);
  assert.ok(mail.html.includes('Campaigns live · 2') && mail.html.includes('87 delivered this week · 1 reply') && mail.html.includes('Hotels &lt;5-Step&gt;') && mail.html.includes('unclassified') && mail.html.includes('view=campaigns'));
  assert.deepEqual(mail.text.split('\n').filter(l => /CAMPAIGNS LIVE|V2 Fintech|Hotels/.test(l)), ['CAMPAIGNS LIVE · 2 · 87 delivered this week · 1 reply', 'V2 Fintech · unclassified · 80 delivered · 1 reply', 'Hotels <5-Step> · Hospitality · 7 delivered · 0 replies']);
  assert.ok(buildWeeklyEmail(weekly, { campaigns: { ...campaigns, live: 0, delivered: 0, replies: 0, rows: [] } }).text.includes('No campaign has sent inside the live window.'));
  noAddress([mail.html, mail.text], 'the weekly email');
});

test('K4e Scout: the campaigns tool reads the campaign list - status live = the running ones, a name = that campaign, sort replies = ranked by the count; a partial campaign carries its words, never a rate; campaign_results ranks every campaign', async () => {
  stub();
  const sb = db();
  await syncCampaigns(sb, { businessId: B, now: NOV20 });
  salesReads.listCampaigns = (...a) => listCampaigns(...a);
  const tool = salesTools.find(t => t.name === 'campaigns');
  const ctx = { businessId: B, business: null, auth: { user: { id: 'u1' } }, today: '2026-11-20', now: NOV20, shared: {}, names: null, vocab: { sources: {}, members: [] }, entities: [] };
  const run = args => tool.run(sb, ctx, args);
  const running = await run({ status: 'live' });
  assert.deepEqual([running.items.map(i => i.title), running.read, /3 filed · 1 live · 1 paused · 1 done · 1 draft not sent · 1 with partial history · live = a send in the last 14 days/.test(running.items[0].text)], [['Campaigns', 'V2 Fintech', 'How a campaign is read'], 'campaigns · 3 campaigns · 1 match · 1 shown', true]);
  const named = await run({ name: 'Hotels' });
  assert.deepEqual(named.items.map(i => i.title).slice(1, -1), ['Hotels 5-Step']);
  assert.match(named.items[1].text, /^campaign · Hotels 5-Step · paused · Hospitality · employer · owner Jack · first send 2026-11-02 · last send 2026-11-05 · 3 companies · 3 people · delivered 4 · human opens 1 of 4 delivered · replies 1 of 3 people · visited after 2 of 3 companies · meetings 0 of 3 companies · audience 1,200 employees · 1 unknown · verdict: 1 reply of 3 contacts - Too small · 2 steps, 3 days between$/);
  const most = await run({ sort: 'replies' });
  assert.deepEqual([most.items.map(i => i.title).slice(1, -1), most.read, / ranked by replies, a count$/.test(most.items[0].text)], [['Hotels 5-Step', 'Retail (A)', 'V2 Fintech'], 'campaigns · 3 campaigns · 3 match · 3 shown', true]);
  const old = most.items.find(i => i.title === 'Retail (A)').text;
  assert.ok(old.includes('replies 0 · visited after 0 · meetings 0 · rate not comparable · partial history (1 answered of ? delivered)') && !/replies 0 of/.test(old) && old.split('rate not comparable').length === 2, 'D1: a partial campaign says so once');
  assert.match((await run({ name: 'Zebra' })).items[0].text, /no campaign is named like "Zebra"/);
  assert.ok(most.items.every(i => i.entity === 'campaign') && typeof OPENERS.campaign === 'function');
  const results = await salesTools.find(t => t.name === 'campaign_results').run(sb, ctx, { by: 'replies' });
  assert.deepEqual([results.read, results.total, results.items.map(i => i.title), results.items.slice(1).map(i => i.text.split(' · ')[0])], ['campaign results by replies · 3 campaigns · 3 shown', 3, ['Campaign results', 'Hotels 5-Step', 'Retail (A)', 'V2 Fintech'], ['result #1 by replies', 'result #2 by replies', 'result #3 by replies']]);
  assert.equal(results.items[0].text, 'campaign results as of 2026-11-20 · 3 campaigns that have sent · ranked by replies, a count · no angle is on file for any of the 3 campaigns, so a result can be read by campaign and not by angle · 1 with partial history print no rate');
  assert.ok(results.items[1].text.includes('replies 1 of 3 people') && results.items[2].text.includes('rate not comparable'));
  noAddress([running, named, most, results], 'a Scout campaign row');
});

// ── Stage 2b.1: bucket codes, the engine, the verdict, drafts, R6, a meeting's source ─────────────────────────────────
test('K2 a bucket code at the head of a name files the campaign before any other rule: 16 codes, bracketed or bare; a bare code with no hyphen only in capitals; the code names the kind and the engine too', () => {
  assert.deepEqual([BUCKETS.length, new Set(BUCKETS.map(b => b.code)).size, BUCKETS.every(b => ENGINES.includes(b.engine) && ['employer', 'partner'].includes(b.kind) && (b.vertical === null || VERTICALS.includes(b.vertical))), BUCKETS.filter(b => !b.vertical).map(b => b.code)], [16, 16, true, ['INB-VIS', 'INT-NEW']]);
  const code = name => bucketForName(name)?.code ?? null;
  assert.deepEqual(['[EMP-FIT] Gyms West', '[emp-fit] gyms', 'EMP-FIT Gyms', 'emp-fit: gyms', 'EMP-FIT – Gyms', 'FS-BANK', '[RE] Agents', '[re] agents', 'RE Agents West', 'GOV HR leaders', 'Re-engage old leads', 're engagement', 'Gov Wellness — 20-Min Ask', 'EMP-FITNESS x', '[EMP-FIT gyms', 'EMP-FIT] gyms', 'HomeLover 5-Step - Fitness', 'V2 EMP-FIT gyms', '', null].map(code),
    ['EMP-FIT', 'EMP-FIT', 'EMP-FIT', 'EMP-FIT', 'EMP-FIT', 'FS-BANK', 'RE', 'RE', 'RE', 'GOV', null, null, null, null, null, null, null, null, null, null]);
  const d = (name, companies = []) => { const r = deriveCampaign({ name, companies }); return [r.bucket_code, r.vertical, r.vertical_via, r.vertical_why, r.kind, r.engine]; };
  // the code beats a majority that says otherwise, and beats the words of the name
  assert.deepEqual(d('[EMP-FIT] Retail stores', [co('retail'), co('retail'), co('retail')]), ['EMP-FIT', 'fitness', 'code', 'its name starts with EMP-FIT', 'employer', 'outbound']);
  assert.deepEqual(d('PRT-BRK Brokers Q1', [co(null), co(null)]), ['PRT-BRK', 'brokers_consultants', 'code', 'its name starts with PRT-BRK', 'partner', 'partner']);
  assert.deepEqual(d('[PRT-RR] Rental Rewards'), ['PRT-RR', 'rental_rewards', 'code', 'its name starts with PRT-RR', 'partner', 'partner']);
  // INB-VIS and INT-NEW name no vertical: the accounts decide, then the name; the kind and the engine are still the code's
  assert.deepEqual(d('INB-VIS warm visitors', [co('tech'), co('tech'), co(null)]), ['INB-VIS', 'tech', 'majority', '2 of 3 companies', 'employer', 'visitor']);
  assert.deepEqual(d('[INT-NEW] new benefits leaders - retail', [co(null)]), ['INT-NEW', 'retail', 'name', 'its name', 'employer', 'outbound']);
  assert.deepEqual(d('INB-VIS warm visitors'), ['INB-VIS', null, null, 'no company of it has a vertical', 'employer', 'visitor']);
  // no code: the majority, then the name by the campaign's kind, then none; every sequence is outbound
  assert.deepEqual(d('Bank HR leaders', [co(null, 'partner'), co(null, 'partner')]), [null, 'wealth_banks_credit_unions', 'name', 'its name', 'partner', 'outbound']);
  assert.deepEqual(d('Bank HR leaders', [co(null), co(null)]), [null, 'financial_services', 'name', 'its name', 'employer', 'outbound']);
  assert.deepEqual(d('HomeLover 5-Step - Rental Rewards'), [null, null, null, 'no company of it has a vertical', null, 'outbound']);
});

test('K2 over the sync: a renamed sequence files by its code on the next sync; a typed vertical still wins over the code; the row stores the code and the rule that fired', async () => {
  stub();
  const sb = db();
  await syncCampaigns(sb, { businessId: B, now: NOV20 });
  const row = seq => sb.db.sales_campaigns.find(c => c.sequence_id === seq);
  assert.deepEqual([row('S1').bucket_code ?? null, row('S1').vertical, row('S1').vertical_via, row('S1').engine], [null, 'hospitality', 'majority', 'outbound']);
  await updateCampaign(sb, { ...as(CY), id: row('S2').id, body: { vertical: 'government' } });
  sb.db.sales_raw_snapshots[0].payload = SNAPSHOT.map(x => (x.id === 'S1' ? { ...x, name: '[EMP-FIT] Hotels 5-Step' } : x.id === 'S2' ? { ...x, name: 'EMP-RET V2 Fintech' } : x.id === 'SX' ? { ...x, name: '[PRT-BRK] Brokers first test' } : x));
  const synced = await syncCampaigns(sb, { businessId: B, now: NOV20 });
  assert.deepEqual(synced.updated.map(u => [u.name, [...u.changed].sort(), u.vertical, u.vertical_via, u.vertical_why]), [
    ['[EMP-FIT] Hotels 5-Step', ['bucket_code', 'name', 'vertical', 'vertical_via'], 'fitness', 'code', 'its name starts with EMP-FIT'],
    ['EMP-RET V2 Fintech', ['bucket_code', 'name'], 'government', 'typed', 'its name starts with EMP-RET'],
    ['[PRT-BRK] Brokers first test', ['bucket_code', 'engine', 'kind', 'name', 'vertical', 'vertical_via'], 'brokers_consultants', 'code', 'its name starts with PRT-BRK']]);
  assert.deepEqual([[row('S1').bucket_code, row('S1').vertical, row('S1').vertical_via, row('S1').kind], [row('S2').bucket_code, row('S2').vertical, row('S2').vertical_via, row('S2').vertical_typed], [row('SX').bucket_code, row('SX').status, row('SX').kind, row('SX').engine, row('SX').verdict]],
    [['EMP-FIT', 'fitness', 'code', 'employer'], ['EMP-RET', 'government', 'typed', true], ['PRT-BRK', 'draft', 'partner', 'partner', 'draft']]);
  assert.deepEqual(sb.db.sales_campaign_events.filter(e => e.kind === 'sync').map(e => e.after.bucket_code), ['EMP-FIT', 'EMP-RET', 'PRT-BRK']);
  // handing the vertical back reads the code
  await updateCampaign(sb, { ...as(CY), id: row('S2').id, body: { vertical: null } });
  assert.deepEqual([row('S2').vertical, row('S2').vertical_via, row('S2').vertical_typed], ['retail', 'code', false]);
  const list = (await listCampaigns(sb, B, { now: NOV20 })).body;
  assert.deepEqual([list.campaigns.map(c => [c.name, c.bucket_code, c.engine, c.engine_word]), list.drafts.map(c => [c.name, c.bucket_code, c.vertical_word, c.kind, c.engine_word, c.verdict, c.verdict_line, c.active_in_apollo])],
    [[['EMP-RET V2 Fintech', 'EMP-RET', 'outbound', 'Outbound'], ['[EMP-FIT] Hotels 5-Step', 'EMP-FIT', 'outbound', 'Outbound'], ['Retail (A)', null, 'outbound', 'Outbound']], [['[PRT-BRK] Brokers first test', 'PRT-BRK', 'Brokers · consultants', 'partner', 'Partner', 'draft', 'No send yet - Draft', true]]]);
  noAddress(list, 'the list with its drafts');
});

test('K5 drafts: a sequence the snapshot lists with no send is filed as a draft - no number, no place in a rate or a median; its first send makes it a campaign on the next sync; R1 and R2 say a draft exists; one draft reads as itself', async () => {
  stub();
  const sb = db({ sales_settings: [{ business_id: B, campaign_audience_pct: 90 }] });
  sb.db.sales_raw_snapshots[0].payload = [...SNAPSHOT.filter(x => x.id !== 'SX'), { id: 'SX', name: 'Hotel groups - first test', active: false, archived: false, num_steps: 4, created_at: '2026-11-12T10:00:00Z' }];
  const first = await syncCampaigns(sb, { businessId: B, now: NOV20 });
  const draftRow = sb.db.sales_campaigns.find(c => c.sequence_id === 'SX');
  assert.deepEqual([first.drafts, draftRow.status, draftRow.vertical, draftRow.vertical_via, draftRow.started_on ?? null, draftRow.owner_user_id ?? null, draftRow.verdict], [1, 'draft', 'hospitality', 'name', null, null, 'draft']);
  const list = (await listCampaigns(sb, B, { now: NOV20 })).body;
  assert.deepEqual([list.campaigns.length, list.campaigns.some(c => c.status === 'draft'), list.drafts.map(x => [x.name, x.vertical_word, x.steps, x.built_on, x.active_in_apollo, 'metrics' in x])], [3, false, [['Hotel groups - first test', 'Hospitality', 4, '2026-11-12', false, false]]]);
  const one = (await getCampaign(sb, B, { id: draftRow.id, now: NOV20 })).body;
  assert.deepEqual([one.draft, one.campaign.status, one.accounts, one.steps, one.senders, one.events.map(e => e.kind)], [true, 'draft', [], [], [], ['create']]);
  const r = await loadRecommendations(sb, B, { now: NOV20 });
  const r1 = r.recommendations.find(x => x.rule === 'R1');
  assert.deepEqual([r1.vertical, r1.draft?.name, r1.why.endsWith(' A draft exists: “Hotel groups - first test”.'), r.campaigns.length, r.drafts.length], ['hospitality', 'Hotel groups - first test', true, 3, 1]);
  stub([{ id: id(50), year: 2026, name: 'Meetings', level: 'company', vertical: null, parent_id: null, status: 'on_pace', measure: { kind: 'funnel', key: 'meeting' } }]);
  const planned = await planRecommendation(sb, { ...as(CY), body: { rule: 'R1', vertical: 'hospitality' } });
  assert.equal(planned.body.todo.text, 'Plan a campaign: A campaign for Hospitality - the draft “Hotel groups - first test” is built');
  // the draft sends: the next sync makes it a campaign with dates, an owner and a verdict
  campaignReads.rows = async () => ({ ...rows(), delivered: [...rows().delivered, d('m30', 'c1', 'a1', '2026-11-19', 'SX', 1)] });
  sb.db.sales_email_daily_counts.push({ business_id: B, day: '2026-11-19', mailbox: box('jack'), sequence_id: 'SX', step: 1, delivered: 1, hard_bounced: 0, spam_blocked: 0, opened: 0, replied: 0 });
  const sent = await syncCampaigns(sb, { businessId: B, now: NOV20 });
  const now = sb.db.sales_campaigns.find(c => c.sequence_id === 'SX');
  assert.deepEqual([sent.drafts, sent.created.length, now.id === draftRow.id, now.status, now.started_on, now.owner_user_id, now.verdict, now.vertical, now.vertical_via], [0, 0, true, 'live', '2026-11-19', JACK, 'too_small', 'hospitality', 'majority']);
  assert.deepEqual([(await listCampaigns(sb, B, { now: NOV20 })).body.drafts.length, (await listCampaigns(sb, B, { now: NOV20 })).body.campaigns.length], [0, 4]);
});

test('K3a the engine, in order: typed, a partner referral, a visit before our first touch, a first email, else none; the funnel says it per company and whether the first email was a sequence step', () => {
  assert.deepEqual([engineOf({ typed: 'referral', sourceKinds: ['partner_referral'], inboundBefore: true, firstKind: 'email' }), engineOf({ sourceKinds: ['website', 'partner_referral'], inboundBefore: true, firstKind: 'email' }), engineOf({ sourceKinds: ['website'], inboundBefore: true, firstKind: 'email' }),
    engineOf({ firstKind: 'email' }), engineOf({ firstKind: 'call' }), engineOf({ firstKind: 'meeting' }), engineOf({ typed: 'direct', firstKind: 'call' }), engineOf()],
    [{ engine: 'referral', via: 'typed' }, { engine: 'partner', via: 'source' }, { engine: 'visitor', via: 'visit' }, { engine: 'outbound', via: 'email' }, { engine: null, via: null }, { engine: null, via: null }, { engine: null, via: null }, { engine: null, via: null }]);
  const base = rows();
  const mine = { ...base, opportunities: base.opportunities.map(o => (o.id === O4 ? { ...o, source_kind: 'partner_referral' } : o.id === O3 ? { ...o, engine: 'network', engine_typed: true, source_kind: 'partner_referral' } : o.id === O1 ? { ...o, engine: 'visitor', engine_typed: false } : o)) };
  const by = Object.fromEntries(accountFunnel(mine).map(c => [c.name, [c.engine, c.engine_via, c.first_touch_kind, c.first_touch_sequence]]));
  assert.deepEqual(by, { 'Bank B': ['visitor', 'visit', 'email', true], 'Hotel A': ['outbound', 'email', 'email', true], 'Hotel D': ['partner', 'source', 'email', true], 'Plain C': ['network', 'typed', 'email', true], 'Zeta Corp': ['outbound', 'email', 'email', true] },
    'Bank B was on the site on Nov 1, before its first email on Nov 10; a stored engine nobody typed (Hotel A) is not read back - the derivation is');
  // an email of ours that is not an Apollo step, and a first touch that is a call
  const other = { ...base, delivered: base.delivered.filter(x => x.account_id !== 'a1'), messages: base.messages.filter(m => m.contact_id !== 'c1'), replies: [], outlook: [{ graph_id: 'g1', internet_message_id: 'i1', user_id: JACK, occurred_at: '2026-11-01T17:00:00Z', external_domains: ['hotela.test'] }],
    partners: base.partners, partnerEvents: [{ id: id(70), goal_id: G1, event: 'touch', at: '2026-11-03T18:00:00Z', touch_type: 'call', by_user: JACK, meta: null }] };
  const f = Object.fromEntries(accountFunnel(other).map(c => [c.name, [c.engine, c.first_touch_kind, c.first_touch_sequence]]));
  assert.deepEqual([f['Hotel A'], f['Broker Co']], [['outbound', 'email', false], [null, 'call', null]]);
});

test('K4 the verdict, counted in contacts with the settings’ numbers: draft, partial history, too small, scale, stop or rewrite, keep testing - each with its line', () => {
  const T2 = DEFAULT_THRESHOLDS, v = (people, replies, over = {}) => verdictOf({ people, replies, ...over }, T2);
  assert.deepEqual([v(99, 50), v(100, 1), v(100, 0), v(107, 4), v(285, 0), v(299, 2), v(300, 2), v(300, 3), v(1460, 1), v(107, 4, { partial: true }), v(0, 0, { draft: true }), v(500, 9, { draft: true, partial: true })],
    ['too_small', 'scale', 'keep_testing', 'scale', 'keep_testing', 'keep_testing', 'stop_or_rewrite', 'scale', 'stop_or_rewrite', 'scale', 'draft', 'draft']);
  // the settings move every boundary
  const typed = { ...T2, verdict_min_contacts: 50, verdict_replies_per_100: 2.5, verdict_stop_contacts: 200 };
  assert.deepEqual([verdictOf({ people: 60, replies: 1 }, typed), verdictOf({ people: 80, replies: 2 }, typed), verdictOf({ people: 200, replies: 4 }, typed), verdictOf({ people: 40, replies: 9 }, typed)], ['keep_testing', 'scale', 'stop_or_rewrite', 'too_small']);
  assert.deepEqual([verdictLine('scale', { people: 107, replies: 4 }), verdictLine('too_small', { people: 1, replies: 1 }), verdictLine('scale', { people: 107, replies: 4, partial: true }), verdictLine('draft'), Object.keys(VERDICT_WORD).length],
    ['4 replies of 107 contacts - Scale', '1 reply of 1 contact - Too small', 'Scale · 4 of 107 held', 'No send yet - Draft', 6]);
});

test('K6 R6: share points from the line’s target against its parent’s plus the owner’s bonus for what the bucket has shown; silent until all five bonuses are typed; a draft makes it "Launch a first test"', () => {
  const lines = [{ id: 'L0', name: 'Covered lives', vertical: null, parent_id: null, target: 20000 }, { id: 'L1', name: 'Fitness lives', vertical: 'fitness', parent_id: 'L0', target: 10000 }, { id: 'L2', name: 'Retail lives', vertical: 'retail', parent_id: 'L0', target: 5000 },
    { id: 'L3', name: 'Hospitality lives', vertical: 'hospitality', parent_id: 'L0', target: 3000 }, { id: 'L4', name: 'Tech lives', vertical: 'tech', parent_id: 'L0', target: 1500 }, { id: 'L5', name: 'Healthcare lives', vertical: 'healthcare', parent_id: 'L0', target: 500 },
    { id: 'L6', name: 'No target', vertical: 'government', parent_id: 'L0', target: null }, { id: 'L7', name: 'A quarter', vertical: null, parent_id: 'L0', target: 5000 }, { id: 'L8', name: 'Under a vertical line', vertical: 'fitness', parent_id: 'L1', target: 100 }];
  const c = (vertical, verdict) => ({ vertical, verdict });
  const campaigns = [c('fitness', 'scale'), c('fitness', 'stop_or_rewrite'), c('retail', 'stop_or_rewrite'), c('retail', 'keep_testing'), c('hospitality', 'too_small'), c('hospitality', 'partial_history'), c('tech', 'keep_testing'), c('tech', 'too_small')];
  const drafts = [{ id: 'd1', name: 'Hospitals first test', vertical: 'healthcare' }, { id: 'd2', name: 'Gyms v2', vertical: 'fitness' }];
  assert.deepEqual([evidenceOf(['scale', 'stop_or_rewrite']), evidenceOf(['stop_or_rewrite', 'keep_testing']), evidenceOf(['keep_testing', 'too_small']), evidenceOf(['too_small', 'partial_history']), evidenceOf([])], ['proven', 'not_working', 'keep_testing', 'too_little', 'untested']);
  const BONUS = { proven: 25, untested: 15, too_little: 10, keep_testing: 5, not_working: -10 };
  for (const missing of Object.keys(BONUS)) assert.deepEqual(bucketScores({ lines, campaigns, drafts, bonuses: { ...BONUS, [missing]: null } }), { set: false, note: BONUSES_NOT_SET, rows: [] }, `silent without ${missing}`);
  assert.deepEqual(bucketScores({ lines, campaigns, drafts }), { set: false, note: BONUSES_NOT_SET, rows: [] });
  const r6 = bucketScores({ lines, campaigns, drafts, bonuses: BONUS });
  assert.deepEqual(r6.rows.map(r => [r.rank, r.vertical, r.share, r.bonus, r.evidence, r.score, r.why, r.suggestion, r.serves.name]), [
    [1, 'fitness', 50, 25, 'proven', 75, '50 share + 25 proven = 75', 'Launch a first test: “Gyms v2”', 'Fitness lives'],
    [2, 'hospitality', 15, 10, 'too_little', 25, '15 share + 10 too little data = 25', 'Build a campaign for Hospitality', 'Hospitality lives'],
    [3, 'healthcare', 3, 15, 'untested', 18, '3 share + 15 untested = 18', 'Launch a first test: “Hospitals first test”', 'Healthcare lives'],
    [4, 'retail', 25, -10, 'not_working', 15, '25 share + -10 not working = 15', 'Build a campaign for Retail', 'Retail lives'],
    [5, 'tech', 8, 5, 'keep_testing', 13, '8 share + 5 keep testing = 13', 'Build a campaign for Tech', 'Tech lives']]);
  assert.ok(r6.set && r6.rows.every(r => r.rule === 'R6' && r.parent.name === 'Covered lives'), 'a line with no target, a line with no vertical and a line under a vertical line score nothing');
});

test('K3c a meeting’s source: listed with its company and the derived engine; plan says what would change and writes nothing; act writes one row and one event and refuses a stale stamp; clear hands it back; undo puts back what it replaced', async () => {
  const base = rows();
  meetingReads.rows = async () => ({ ...base, opportunities: base.opportunities.map(o => (o.id === O1 ? { ...o, stage: 'meeting' } : o)),
    calEvents: [{ id: id(80), graph_id: 'g-80', ical_uid: 'ical-80', external_domains: ['bankb.test'], start_at: '2026-11-13T18:00:00Z', is_cancelled: false }, { id: id(81), graph_id: 'g-81', ical_uid: 'ical-80', external_domains: ['bankb.test'], start_at: '2026-11-13T18:00:00Z', is_cancelled: false }, { id: id(82), graph_id: 'g-82', ical_uid: null, external_domains: ['hoteld.test'], start_at: '2026-11-14T18:00:00Z', is_cancelled: true }],
    partnerEvents: [{ id: id(70), goal_id: G1, event: 'touch', at: '2026-11-03T18:00:00Z', touch_type: 'meeting', by_user: JACK, meta: null }] });
  const sb = db({ sales_meeting_sources: [], sales_meeting_source_events: [] });
  const list = (await listMeetingSources(sb, B)).body;
  assert.deepEqual(list.meetings.map(m => [m.company.name, m.meeting_table, m.meeting_id, m.where, m.day, m.derived, m.source, m.typed, m.says]), [
    ['Bank B', 'microsoft_events', 'ical-80', 'calendar meeting', '2026-11-13', 'visitor', 'visitor', false, 'source: visitor · derived'],
    ['Broker Co', 'sales_partner_events', id(70), 'logged meeting', '2026-11-03', null, null, false, 'source: none derived'],
    ['Hotel A', 'sales_opportunities', O1, 'stage at Meeting or later', null, 'outbound', 'outbound', false, 'source: outbound · derived']], 'one meeting on two calendars counts once; a cancelled one never');
  assert.deepEqual(list.by_source, { visitor: 1, outbound: 1, partner: 0, friends_family: 0, network: 0, referral: 0, none: 1 });
  const body = { meeting_table: 'microsoft_events', meeting_id: 'ical-80', source: 'referral' };
  const plan = await planMeetingSource(sb, { businessId: B, body });
  assert.deepEqual([plan.status, plan.body.from, plan.body.to, plan.body.unchanged, plan.body.confirm, sb.db.sales_meeting_sources.length, sb.db.sales_meeting_source_events.length],
    [200, { source: 'visitor', typed: false, says: 'source: visitor · derived' }, { source: 'referral', typed: true, says: 'typed: referral' }, false, { ...body, expect: null }, 0, 0]);
  const act = await actMeetingSource(sb, { ...as(CY), body: plan.body.confirm });
  assert.deepEqual([act.status, act.body.source.source, act.body.source.says, act.body.event.kind, sb.db.sales_meeting_sources.map(r => [r.meeting_table, r.meeting_id, r.source, r.typed_by]), sb.db.sales_meeting_source_events.map(e => [e.kind, e.before.source, e.after.source, e.by_user])],
    [200, 'referral', 'typed: referral', 'set', [['microsoft_events', 'ical-80', 'referral', CY]], [['set', null, 'referral', CY]]]);
  const after = (await listMeetingSources(sb, B)).body;
  assert.deepEqual([after.meetings[0].source, after.meetings[0].typed, after.meetings[0].says, after.meetings[0].typed_by, after.meetings[0].derived, after.by_source.referral, after.by_source.visitor], ['referral', true, 'typed: referral', 'Cyrus', 'visitor', 1, 0]);
  // the stamp the first plan returned is stale now; the same value again changes nothing
  assert.deepEqual([(await actMeetingSource(sb, { ...as(CY), body: { ...body, source: 'network', expect: null } })).status, (await actMeetingSource(sb, { ...as(CY), body: { ...body, expect: act.body.source.stamp } })).body.unchanged, sb.db.sales_meeting_source_events.length], [409, true, 1]);
  // refusals
  for (const [bad, status] of [[{ ...body, source: 'direct' }, 400], [{ ...body, meeting_table: 'sales_goals' }, 400], [{ ...body, meeting_id: '' }, 400], [{ ...body, meeting_id: 'ical-nope' }, 404], [{ meeting_table: 'microsoft_events', meeting_id: 'g-82', source: 'referral' }, 404]])
    assert.equal((await planMeetingSource(sb, { businessId: B, body: bad })).status, status, JSON.stringify(bad));
  assert.equal((await actMeetingSource(sb, { ...as(CY), body })).status, 400, 'act needs the stamp plan returned');
  // undo puts the derived source back; a second undo is refused
  const undone = await undoMeetingSourceEvent(sb, { ...as(CY), eventId: act.body.event.id, now: NOV20 + 5000 });
  assert.deepEqual([undone.status, undone.body.source.source, undone.body.event.kind, (await listMeetingSources(sb, B)).body.meetings[0].says, sb.db.sales_meeting_sources.length, (await undoMeetingSourceEvent(sb, { ...as(CY), eventId: act.body.event.id })).status, (await undoMeetingSourceEvent(sb, { ...as(CY), eventId: undone.body.event.id })).status, (await undoMeetingSourceEvent(sb, { ...as(CY), eventId: 'x' })).status],
    [200, null, 'undo', 'source: visitor · derived', 1, 409, 409, 404], 'the row stays, its source empty: nothing is deleted');
  // type again, then clear = back to derived, one 'clear' event; an undo of a change that was typed over is refused
  const p2 = (await planMeetingSource(sb, { businessId: B, body: { ...body, source: 'partner' } })).body.confirm;
  const a2 = await actMeetingSource(sb, { ...as(JACK), body: p2, now: NOV20 + 10000 });
  const cleared = await actMeetingSource(sb, { ...as(JACK), body: { ...body, source: null, expect: a2.body.source.stamp }, now: NOV20 + 20000 });
  assert.deepEqual([a2.body.source.source, cleared.body.event.kind, cleared.body.source.source, cleared.body.source.says, (await undoMeetingSourceEvent(sb, { ...as(JACK), eventId: a2.body.event.id })).status], ['partner', 'clear', null, 'source: visitor · derived', 409]);
  noAddress([list, plan.body, act.body, after, undone.body], 'a meeting source');
});

test('Stage 2b: no address, no model and no threshold typed into a sentence in the new files', () => {
  for (const file of ['./engineMath.js', './meetingSources.js', '../../src/constants/buckets.js', '../../src/constants/verticals.js']) {
    const src = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(!/@/.test(src) && !/anthropic|claude-|proxy\/anthropic/i.test(src), `${file}: an address or a model`);
    const strings = [...src.matchAll(/`(?:[^`\\]|\\.)*`/g)].map(m => m[0].replace(/\$\{[^}]*\}/g, '')).filter(x => /\d/.test(x));
    assert.deepEqual(strings, [], `${file}: a digit inside a sentence`);
  }
  const math = fs.readFileSync(new URL('./campaignMath.js', import.meta.url), 'utf8');
  assert.ok(!/people < \d|>= \d{2,}|< \d{2,}/.test(math.replace(/DEFAULT_THRESHOLDS = \{[^}]*\}/, '').replace(/THRESHOLD_RANGE = \{[^}]*\}/, '').replace(/BONUS_RANGE = \[[^\]]*\]/, '')), 'a verdict or rule boundary typed as a number');
});

// ── archived-sequences-v1 D2 / D3 ─────────────────────────────────────────────────────────────────────────────────────
test('archived-sequences D2/D3: a sequence archived in Apollo sets archived_at with one event and keeps its status; it leaves the list for the "Archived in Apollo" rows; back in Apollo, it is restored with one event', async () => {
  stub();
  const sb = db(), row = seq => sb.db.sales_campaigns.find(c => c.sequence_id === seq), shelf = async () => (await listCampaigns(sb, B, { now: NOV20 })).body;
  const snap = over => { sb.db.sales_raw_snapshots[0].payload = SNAPSHOT.map(x => (x.id in over ? { ...x, ...over[x.id] } : x)).filter(x => !x.gone); };
  await syncCampaigns(sb, { businessId: B, now: NOV20 });
  const before = { status: row('S1').status, n: (await shelf()).campaigns.length, events: sb.db.sales_campaign_events.length };
  assert.deepEqual([before.status, (await shelf()).archived_in_apollo], ['paused', []]);

  snap({ S1: { archived: true }, SX: { archived: true } });
  const first = await syncCampaigns(sb, { businessId: B, now: NOV20 + 60e3 });
  assert.deepEqual(first.archived.map(a => a.name).sort(), ['Hotels 5-Step', 'Never sent']);
  assert.deepEqual([row('S1').archived_at, row('S1').status, row('SX').status], [new Date(NOV20 + 60e3).toISOString(), 'paused', 'draft'], 'the status stays what it was');
  const made = sb.db.sales_campaign_events.slice(before.events);
  assert.deepEqual(made.map(e => [e.kind, e.by_user, e.after]).sort(), [['archive', null, { archived_at: row('S1').archived_at, source: 'apollo' }], ['archive', null, { archived_at: row('SX').archived_at, source: 'apollo' }]].sort());
  const list = await shelf();
  assert.deepEqual([list.campaigns.length, list.campaigns.some(c => c.name === 'Hotels 5-Step'), list.drafts.some(x => x.name === 'Never sent')], [before.n - 1, false, false], 'in no live count');
  assert.deepEqual(list.archived_in_apollo.map(a => [a.name, a.status, a.last_sent_on, a.archived_on]), [['Hotels 5-Step', 'paused', '2026-11-05', '2026-11-20'], ['Never sent', 'draft', null, '2026-11-20']]);
  const one = (await getCampaign(sb, B, { id: row('S1').id, now: NOV20 })).body;
  assert.deepEqual([one.campaign.archived_in_apollo, one.campaign.status, one.campaign.metrics.people > 0, one.accounts.length], [true, 'paused', true, 3], 'its history reads by sequence id as before');

  const again = await syncCampaigns(sb, { businessId: B, now: NOV20 + 120e3 });
  assert.deepEqual([again.archived, again.restored, sb.db.sales_campaign_events.length], [[], [], before.events + 2], 'a second run writes nothing');

  snap({ S1: { gone: true }, SX: { archived: true } });
  const failed = await syncCampaigns(sb, { businessId: B, now: NOV20 + 180e3 });
  assert.deepEqual([failed.restored, !!row('S1').archived_at], [[], true], 'D4: a sequence in neither set (the archived read failed) stays as it is');

  snap({ SX: { archived: true } });
  const back = await syncCampaigns(sb, { businessId: B, now: NOV20 + 240e3 });
  assert.deepEqual([back.restored.map(a => a.name), row('S1').archived_at, row('S1').status, !!row('SX').archived_at], [['Hotels 5-Step'], null, 'paused', true]);
  const last = sb.db.sales_campaign_events.at(-1);
  assert.deepEqual([last.kind, last.by_user, last.before.archived_at != null, last.after], ['restore', null, true, { archived_at: null, source: 'apollo' }]);
  assert.deepEqual((await shelf()).archived_in_apollo.map(a => a.name), ['Never sent']);
});

test('archived-sequences D2: a campaign a member archived is not the sync’s to restore and is not listed as archived in Apollo; a new archived sequence is filed and archived in one run', async () => {
  stub();
  const sb = db(), row = seq => sb.db.sales_campaigns.find(c => c.sequence_id === seq);
  await syncCampaigns(sb, { businessId: B, now: NOV20 });
  assert.equal((await archiveCampaign(sb, { ...as(JACK), id: row('S2').id })).status, 200);
  const typed = row('S2').archived_at;
  const next = await syncCampaigns(sb, { businessId: B, now: NOV20 + 60e3 });
  assert.deepEqual([next.restored, next.archived, row('S2').archived_at], [[], [], typed]);
  const list = (await listCampaigns(sb, B, { now: NOV20 })).body;
  assert.deepEqual([list.archived_in_apollo, list.campaigns.some(c => c.name === 'V2 Fintech')], [[], false]);
  assert.equal((await getCampaign(sb, B, { id: row('S2').id, now: NOV20 })).body.campaign.archived_in_apollo, false);

  const fresh = db({ sales_raw_snapshots: [{ business_id: B, entity: 'sequences', captured_at: '2026-11-20T10:00:00Z', payload: SNAPSHOT.map(x => (x.id === 'S1' ? { ...x, archived: true } : x)) }] });
  const first = await syncCampaigns(fresh, { businessId: B, now: NOV20 });
  const s1 = fresh.db.sales_campaigns.find(c => c.sequence_id === 'S1');
  assert.deepEqual([first.created.some(c => c.id === s1.id), first.archived.map(a => a.id), !!s1.archived_at, fresh.db.sales_campaign_events.filter(e => e.campaign_id === s1.id).map(e => e.kind)], [true, [s1.id], true, ['create', 'archive']]);
});
