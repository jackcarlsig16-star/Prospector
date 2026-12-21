// node --test api/sales/scoutTools.test.mjs
// scout-v4 Stage 1, the sales module's tools on a fixture (fakeSupabase + the reads swapped; 0 Claude, 0 Apollo, no
// live row): the list is the one drafted in Stage 0 (ruling 5); "touched" has ONE definition - touches.js's
// per-company roll-up, which the account funnel and every tool call (rulings 1, 2): a promoted target's mail counts
// under its employer, same-name records are one company, "never emailed" = no outreach touch; every tool's trim; the
// filters and the negatives (never emailed, not touched since, no next step, pinned only, partner category, band,
// source, owner, limit, sort); the four composed joins; the agenda's late and undated to-dos listed (audit #1, #12);
// the brief's finished to-do (F6) and page-view wording (F9). Invented people and companies.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { salesTools, salesReads, touchWords, categoriesAsked, fillPeople, agendaRead, AGENDA_CAPS, TOP_TARGETS_RULE } from './scoutTools.js';
import { touchRollup, companySummary, companyTouches, touchIndex, loadTouchRows, summarize } from './touches.js';
import { accountFunnel } from './accountFunnel.js';
import { briefLines } from './companyBrief.js';
import { whyLine } from './topTargets.js';
import { hasPii } from './scrubText.js';
import { runTool, toolsInScope, TOOL_LINES, LINE_MAX } from '../scout/tools.js';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const B = '00000000-0000-4000-8000-0000000000b1';
const u = n => `${n}0000000-0000-4000-8000-00000000000${n}`;
const UJ = u('a'), UC = u('c');
const NOW = Date.parse('2026-12-14T18:00:00Z'), TODAY = '2026-12-14';
const row = r => ({ business_id: B, ...r });
const E_FLOW = 'e-flow', T_FLOW = 't-flow', E_HAR = 'e-harbor', E_MAP = 'e-maple', P_BIR = 'p-birch', P_ALD = 'p-alder', P_PIN = 'p-pine', P_LAR = 'p-larch', P_MET = 'p-metro', T_MET = 't-metro';
const mail = (id, domain, at) => row({ graph_id: id, internet_message_id: id, user_id: UJ, occurred_at: at, external_domains: [domain], direction: 'sent', subject: `Re: ${id}` });
const seed = () => fakeSupabase({
  business_members: [row({ user_id: UJ, name: 'Jack Zed' }), row({ user_id: UC, name: 'Cyrus Yew' })],
  // Flow Corp was promoted from a target: the employer holds no domain and no touch, its old target row holds the mail
  sales_opportunities: [row({ id: E_FLOW, organization: 'Flow Corp', domain: null, archived_at: null }), row({ id: E_HAR, organization: 'Harbor Hotels', domain: 'harbor.test', archived_at: null }), row({ id: E_MAP, organization: 'Maple Stores', domain: null, archived_at: null })],
  sales_targets: [row({ id: T_FLOW, name: 'Flow Corp', employer_id: E_FLOW, domain: 'flow.test' }), row({ id: T_MET, name: 'Metro Life', employer_id: null, domain: 'metro.test' })],
  sales_goals: [
    row({ id: P_BIR, goal_type: 'partnership', name: 'Birch Brokers', category: '4. Mid-Market Benefits Brokers', pipeline_status: 'not_started', owner_user_id: UC, archived_at: null, last_touch_at: null }),
    row({ id: P_ALD, goal_type: 'partnership', name: 'Alder Group', category: '4. Mid-Market Benefits Brokers', pipeline_status: 'not_started', owner_user_id: UC, archived_at: null, last_touch_at: null }),
    row({ id: P_PIN, goal_type: 'partnership', name: 'Pine PEO', category: '2. PEOs', pipeline_status: 'in_sequence', owner_user_id: UJ, archived_at: null, last_touch_at: null }),
    row({ id: P_LAR, goal_type: 'partnership', name: 'Larch Benefits', category: '5. Enterprise Benefits Consultants', pipeline_status: 'not_started', owner_user_id: null, archived_at: null, last_touch_at: null }),
    row({ id: P_MET, goal_type: 'partnership', name: 'Metro Life', category: '1. Carriers', pipeline_status: 'replied', owner_user_id: UJ, archived_at: null, last_touch_at: null }),
  ],
  sales_partner_events: [row({ id: 'ev1', goal_id: P_BIR, event: 'note', at: '2026-11-05T17:00:00Z', touch_type: null, by_user: UC, meta: {} }), row({ id: 'ev2', goal_id: P_PIN, event: 'touch', at: '2026-12-01T17:00:00Z', touch_type: 'call', by_user: UJ, meta: {} }), row({ id: 'ev3', goal_id: P_MET, event: 'touch', at: '2026-11-10T17:00:00Z', touch_type: 'email', by_user: UJ, meta: {} })],
  microsoft_messages: [mail('m1', 'flow.test', '2026-10-27T16:00:00Z'), mail('m2', 'flow.test', '2026-11-10T16:00:00Z'), mail('m3', 'flow.test', '2026-11-24T16:00:00Z'), mail('m4', 'harbor.test', '2026-12-02T16:00:00Z'), mail('m5', 'harbor.test', '2026-12-09T16:00:00Z'), mail('m6', 'metro.test', '2026-11-09T16:00:00Z'), mail('m7', 'metro.test', '2026-11-08T16:00:00Z')],
  sales_prospect_state: [], partner_contacts: [], sales_sequenced_accounts: [], sales_mailbox_owners: [], sales_email_delivered: [], sales_email_messages: [], sales_email_activity: [], sales_week_goals: [], web_visits: [],
  sales_call_notes: [
    row({ id: 'n1', title: 'Impromptu sync', call_date: '2026-12-10', accepted_at: null, text: 'Sam and Jo agreed the plan. VIEW RECORDING https://fathom.video/share/abc123 here.', extract: { decisions: [{ text: 'Shift most time to booking meetings' }, { company: 'Harbor Hotels', text: 'Send the pilot terms' }], waiting_on: [{ who: 'Harbor Hotels', text: 'their headcount', due_date: '2026-12-18' }], ideas: [{ kind: 'marketing', text: 'A monthly newsletter' }] } }),
    row({ id: 'n2', title: 'Harbor intro', call_date: '2026-11-04', accepted_at: '2026-11-05T00:00:00Z', text: 'Harbor wants perks.', extract: { decisions: [], waiting_on: [], ideas: [{ kind: 'product', text: 'A perks calculator', company: 'Harbor Hotels' }] } }),
  ],
});

// The reads the tools wrap, as the routes shape them - small, and recording what they were asked.
const asked = [];
const pin = days_left => ({ held: false, level: 1, days_left, at: '2026-12-01T00:00:00Z', reason: 'Hot' });
const top = (type, id, name, owner_user_id, owner, extra = {}) => ({ type, id, name, owner_user_id, owner, score: 60, band: 'P1', stage: 'contacted', why: { full: '5,000+ employees · 4 page views this week' }, groups: { heat: 10, fit: 25, impact: 10, recency: 0, pin: 15 }, pin: null, next: null, pin_expired: null, ...extra });
const TOP = [top('employer', E_FLOW, 'Flow Corp', UJ, 'Jack Zed', { pin: pin(12) }), top('employer', E_HAR, 'Harbor Hotels', UJ, 'Jack Zed', { pin: pin(20), next: { text: 'Send the pilot terms', due: '2026-12-16' } }), top('employer', E_MAP, 'Maple Stores', UJ, 'Jack Zed', { pin: pin(3) }),
  top('partner', P_BIR, 'Birch Brokers', UC, 'Cyrus Yew', { pin_expired: { until: '2026-12-12', reason: 'Hot' } }), top('partner', P_PIN, 'Pine PEO', UJ, 'Jack Zed', { band: 'P2', score: 40 })];
const score = (type, id, name, extra = {}) => ({ type, id, name, score: 50, band: 'P2', rank: 1, source_label: 'upside', co_owner_name: null, stage: 'target', owner: 'Jack Zed', owner_user_id: UJ, visits_7d: 0, due: null, touches: 99, last_touch_at: '2020-01-01T00:00:00Z', ...extra });
const SCORES = [score('employer', E_FLOW, 'Flow Corp', { rank: 1, visits_7d: 4 }), score('employer', E_HAR, 'Harbor Hotels', { rank: 2, due: 'week' }), score('employer', E_MAP, 'Maple Stores', { rank: 3 }), score('partner', P_BIR, 'Birch Brokers', { rank: 4 }), score('partner', P_ALD, 'Alder Group', { rank: 5 }), score('partner', P_LAR, 'Larch Benefits', { rank: 6 })];
const LIVE = [score('partner', P_PIN, 'Pine PEO', { rank: undefined, stage: 'live' })];
const figures = (this_week, identified = 0) => ({ this_week, since_start: this_week * 4, start: '2026-10-16', active_weeks: 3, weeks_total: 9, identified, always_on: false });
const visitor = (company, type, id, score_, band, views, extra = {}) => ({ company, company_key: company.toLowerCase(), type, id, visit_id: `v-${company}`, score: score_, band, figures: figures(views), pages: 2, paths: ['/', '/pricing'], titles: [], is_new: false, stage: type ? 'target' : null, owner: type ? 'Jack' : 'Unassigned', not_counted: false, ...extra });
const VISITORS = [visitor('Flow Corp', 'employer', E_FLOW, 55, 'P2', 6), visitor('Harbor Hotels', 'employer', E_HAR, 70, 'P1', 9), visitor('Maple Stores', 'employer', E_MAP, 30, 'P3', 2), visitor('Captive Soft', null, null, 62, 'P1', 35, { is_new: true }), visitor('Noise Inc', null, null, 5, 'P4', 1, { not_counted: true })];
const person = (key, name, heat, heat_band, extra = {}) => ({ key, name, title: 'Head of People', company: { type: 'employer', id: E_HAR, name: 'Harbor Hotels', stage: 'contacted' }, source: 'Apollo', emails: { sent: 3, opened: 2, clicked: 0, replied: 0 }, heat, heat_band, last_email: { at: '2026-12-05T00:00:00Z', what: 'opened' }, visits: null, identified_at: null, buyer: true, owner_user_id: UJ, snooze_until: null, ...extra });
const PEOPLE = [person('prospect:p1', 'Dana Mayer', 80, 'hot', { emails: { sent: 4, opened: 3, clicked: 2, replied: 1 } }), person('prospect:p2', 'Lee Olsen', 30, 'warm', { visits: { visits_7d: 36, last_visit: '2026-12-12', seen_to: '2026-12-12', top_page: '/pricing' }, company: { type: 'employer', id: E_FLOW, name: 'Flow Corp', stage: 'target' }, owner_user_id: UC }),
  person('prospect:p3', 'Kim Park', 22, 'warm', { identified_at: '2026-12-11', emails: { sent: 1, opened: 0, clicked: 1, replied: 0 } }), person('prospect:p4', 'Old Cold', 2, 'cold'), person('prospect:p5', 'Asleep Now', 90, 'hot', { snooze_until: '2026-12-31' })];
const todo = (id, text, due_date, owner_user_id, extra = {}) => ({ id, text, due_date, owner_user_id, status: 'open', link_type: null, link_id: null, steps: [], created_at: '2026-11-01T00:00:00Z', ...extra });
const TODOS = [todo('d1', 'Send Harbor the pilot terms', '2026-12-14', UJ, { link_type: 'employer', link_id: E_HAR }), todo('d2', 'Ask Flow Corp for headcount', '2026-12-16', UJ), todo('d3', 'Old follow-up from October', '2026-10-08', UJ), todo('d4', 'Late call back', '2026-12-10', UJ),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => todo(`c${i}`, `Cyrus undated to-do ${i}`, null, UC))];
const todayRow = t => ({ kind: 'todo', id: t.id, text: t.text, due: t.due_date, overdue: !!t.due_date && t.due_date < TODAY, owner_user_id: t.owner_user_id, company: t.link_id ? { type: 'employer', id: E_HAR, name: 'Harbor Hotels' } : null, verb: 'next_steps' });
const campaign = (id, name, replies, opens, angle = null) => ({ id, name, status: 'done', vertical_word: 'Fitness', kind: 'employer', owner: { name: 'Jack' }, started_on: '2026-08-28', last_sent_on: `2026-11-${10 + replies}`, metrics: { accounts: 39, people: 107, delivered: 700 + replies, replies: { n: replies }, human_opens: { n: opens }, visited: { n: 0 }, meetings: { n: 0 } }, partial: true, words: { human_opens: { n: opens }, replies: { n: replies, note: 'rate not comparable' }, visited: { n: 0 }, meetings: { n: 0 }, audience: '65,942 employees', partial_base: 'partial history' }, verdict_line: replies > 2 ? 'Scale' : 'Hold', shape: { steps: 5, days_between_steps: 4 }, angle, goal: null });
const CAMPAIGNS = [campaign('k1', 'Fitness Employers', 4, 128), campaign('k2', 'Hotel Groups', 1, 300), campaign('k3', 'Broker Intro', 0, 12)];
Object.assign(salesReads, {
  topTargets: async (sb, b, query, opts) => { asked.push(['topTargets', query, opts]); const rows = TOP.filter(x => (!query.owner || x.owner_user_id === query.owner) && (!query.pinned || x.pin)).slice(0, Number(query.limit) || 50).map((x, i) => ({ ...x, rank: i + 1 })); return { status: 200, body: { rows, n: rows.length, total: rows.length, pinned: rows.filter(x => x.pin).length } }; },
  listScores: async (sb, b, query) => { asked.push(['listScores', query]); const keep = x => (query.segment === 'partners' ? x.type === 'partner' : query.segment === 'employers' ? x.type === 'employer' : true) && (!query.owner || x.owner_user_id === query.owner); return { status: 200, body: { rows: SCORES.filter(keep), live: LIVE.filter(keep), counts: { shown: SCORES.filter(keep).length } } }; },
  loadVisitorMetrics: async () => ({ settings: { week_days: 7 }, footnote: () => 'Page views, not people.' }),
  loadVisitorData: async (sb, b, { window }) => { asked.push(['loadVisitorData', window]); return VISITORS.map(v => ({ ...v })); },
  peopleActivity: async (sb, b, q) => { asked.push(['peopleActivity', q]); return { status: 200, body: { rows: PEOPLE } }; },
  personDetail: async () => ({ status: 200, body: { timeline: [{ kind: 'sent', step: 1, at: '2026-12-01T00:00:00Z', subject: 'Housing perk' }, { kind: 'open', automated: true, at: '2026-12-01T00:01:00Z' }], notes: 'Met at the summit' } }),
  openTodosFor: async (sb, b, userId) => { asked.push(['openTodosFor', userId]); const rows = TODOS.filter(t => !userId || t.owner_user_id === userId); return { rows, total: rows.length }; },
  loadToday: async (sb, b, q = {}) => { asked.push(['loadToday', q.filter || null]); const mine = TODOS.filter(t => !q.filter?.owner || t.owner_user_id === q.filter.owner); return { view: { groups: [{ id: 'reply', rows: [{ kind: 'reply', person: { key: 'prospect:p1', name: 'Dana Mayer' }, text: 'Reply to Dana Mayer', company: { name: 'Harbor Hotels' }, replied_at: '2026-12-07T00:00:00Z', reply_class: 'follow_up_question' }] }, { id: 'todo', rows: [...mine.map(todayRow), { kind: 'review', note_id: 'n1', text: 'Impromptu sync', call_date: '2026-12-10' }] }], strip: [], counts: { overdue: mine.filter(t => t.due_date && t.due_date < TODAY).length } } }; },
  loadWeekly: async (sb, b, q) => { asked.push(['loadWeekly', q]); return { status: 200, body: { week_start: '2026-12-14', elapsed: { days: 1 }, metrics: [] } }; },
  companyBrief: async (sb, { type, id }) => ({ status: 200, body: { company: { type, id, name: id === E_FLOW ? 'Flow Corp' : 'Harbor Hotels', owner_user_id: UJ, owner: 'Jack Zed' }, score: { score: 70, band: 'P1' }, next_step: 'Make the first touch',
    lines: [{ kind: 'company', text: 'Harbor Hotels · employer · stage contacted · owner Jack Zed' }, { kind: 'visit', text: '13 page views in 7 days' }, { kind: 'person', text: 'Dana Mayer — Head of People' }, { kind: 'task', text: 'Open to-do: Send the pilot terms · due Dec 16' }, { kind: 'touch', text: 'Never touched' }, { kind: 'done', text: 'done Nov 22: Write the referrer with follow-up text' }, { kind: 'touch', text: 'Asked about pricing on the call' }] } }),
  listCalls: async (sb, { query }) => { asked.push(['listCalls', query]); const calls = [{ id: 'n1', title: 'Impromptu sync', call_date: '2026-12-10', record: null, status: 'unreviewed', member: { id: UJ, name: 'Jack' }, attendees: { total: 3, external: 1 }, duration_seconds: 1860, source: 'Fathom' }, { id: 'n2', title: 'Harbor intro', call_date: '2026-11-04', record: { type: 'employer', id: E_HAR, name: 'Harbor Hotels' }, status: 'reviewed', reviewed_at: '2026-11-05T00:00:00Z', member: { id: UC, name: 'Cyrus' }, attendees: { total: 0, external: 0 }, duration_seconds: null, source: 'pasted' }]; return { calls, counts: { calls: 2, unreviewed: 1, no_company: 1 } }; },
  recordCallIds: async (sb, b, type, id) => (id === E_HAR ? ['n2'] : []),
  listCampaigns: async () => ({ status: 200, body: { today: TODAY, campaigns: CAMPAIGNS, drafts: [{ id: 'dr1', name: 'Unsent draft', vertical_word: null, engine_word: 'outbound', steps: 3, built_on: '2026-12-01', active_in_apollo: false }], thresholds: { live_days: 14 }, partial_note: 'Partial history prints no rate.' } }),
  loadPulse: async () => ({ sent: { total: 900, delivered: 880 }, opens: 120, label: 'December' }),
  sourcesFunnel: async () => ({ status: 200, body: { totals: { companies: 12, meetings: 2 }, by_rep: [{ key: 'brad', label: 'Brad', companies: 9 }], by_partner: [] } }),
  attention: async () => ({ sources: [{ id: 'sync', label: 'Sync', status: 'ok', text: 'ran today' }], counts: { stale: 0 } }),
  listClients: async () => ({ body: { totals: { clients: 1 }, clients: [{ id: 'cl1', name: 'Equity Bank', client_status: 'signed', covered_lives: 1200, launch_date: '2026-10-15', referred_by: { name: 'Brad' }, owner: 'Jack' }] } }),
});

const sb = seed();
const auth = { user: { id: UJ, name: 'Jack Zed' }, isPlatformOwner: true, roles: new Map() };
const names = { find: t => (/captive soft/i.test(t) ? { type: 'visitor', name: 'Captive Soft', seen: 'on the site 3 days, last Dec 12', add: { company_key: 'captive soft' } } : null), near: t => (/harbr/i.test(t) ? [{ entity: 'employers', id: E_HAR, name: 'Harbor Hotels' }] : []) };
const ENTITIES = [{ entity: 'employers', label: 'Employers', async search(s, { businessId, q, limit }) { const { data } = await s.from('sales_opportunities').select('id, organization').eq('business_id', businessId).ilike('organization', `%${q}%`).limit(limit); return data.map(r => ({ id: r.id, title: r.organization, text: `${r.organization} · employer` })); } }];
const TOOLS = toolsInScope([{ b: { id: B, name: 'Alpha' }, m: { tools: salesTools, entities: ENTITIES } }]);
const run = async (name, args = {}) => { const shared = {}; const r = await runTool(sb, TOOLS.get(name), args, { auth, today: TODAY, now: NOW, names, vocab: { sources: { brad: 'upside', upside: 'upside', website: 'website' }, members: [] }, sharedFor: () => shared }); return { ...r, lines: r.items.map(x => x.item.text), rows: r.items.map(x => x.item).filter(i => !i.quiet) }; };
const lineOf = (r, name) => r.lines.find(l => l.startsWith(`${name} ·`) || l.includes(` · ${name} ·`)) || null;

test('ruling 5: the tools are the 27 drafted in Stage 0, targets_suggest (targets-suggest-v1 T3) and category_scorecard (category-scorecard-v1 Stage 2), word for word - name, description and schema are all the planner model sees', () => {
  const drafted = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', 'audits', 'scout-v4-stage0-tools.json'), 'utf8'));
  assert.equal(salesTools.length, 29);
  assert.deepEqual(salesTools.map(({ name, description, input_schema }) => ({ name, description, input_schema })), drafted);
  assert.ok(salesTools.every(t => typeof t.run === 'function' && t.title && t.example));
  // no tool is a write: nothing here names a writer, and no tool is a verb
  const src = fs.readFileSync(path.join(HERE, 'scoutTools.js'), 'utf8');
  for (const w of ['.insert(', '.update(', '.upsert(', '.delete(', 'scoutVerbs', 'salesWrites', 'applyPartnerSignal', 'applyTodo']) assert.ok(!src.includes(w), w);
});

test('ruling 1: the per-company roll-up - a promoted target\'s touches count under its employer, same-name records are one company and count once; ruling 2: "never emailed" = no outreach touch', async () => {
  const rows = await loadTouchRows(sb, B), roll = touchRollup(rows), of = r => companySummary(roll.of(r));
  // per record, the employer reads never touched: the mail sits on its old target row
  assert.equal(summarize(touchIndex(rows).get(`employer:${E_FLOW}`) || null).count, 0);
  const flow = of({ type: 'employer', id: E_FLOW });
  assert.deepEqual([flow.count, flow.outreach, flow.last.at, flow.last.kind, flow.records], [3, 3, '2026-11-24T16:00:00Z', 'email', 1]);
  assert.deepEqual(of({ type: 'target', id: T_FLOW }), flow); assert.deepEqual(of({ name: 'flow corp' }), flow);
  const metro = of({ type: 'partner', id: P_MET });
  assert.deepEqual([metro.count, metro.outreach, metro.records, metro.last.at], [3, 3, 2, '2026-11-10T17:00:00Z']);
  assert.deepEqual(of({ type: 'target', id: T_MET }), metro);
  // a note is a touch of ours and not outreach: touched, and never emailed
  const birch = of({ type: 'partner', id: P_BIR });
  assert.deepEqual([birch.count, birch.outreach, birch.last_outreach], [1, 0, null]);
  assert.deepEqual([of({ type: 'employer', id: E_MAP }).count, of({ name: 'Nobody Known' }).count, of({}).count], [0, 0, 0]);
  assert.equal(touchWords(flow, NOW), '3 touches of ours · last touch 2026-11-24 email, 20 d ago · outreach (email, call, meeting, LinkedIn) 3, the last on 2026-11-24');
  assert.equal(touchWords(birch, NOW), '1 touch of ours · last touch 2026-11-05 note, 39 d ago · no outreach: never emailed, called or met');
  assert.equal(touchWords(metro, NOW), '3 touches of ours on 2 records of this company · last touch 2026-11-10 email, 34 d ago · outreach (email, call, meeting, LinkedIn) 3, the last on 2026-11-10');
  assert.equal(touchWords(of({ type: 'employer', id: E_MAP }), NOW), 'never touched');
  assert.ok(!hasPii(touchWords(flow, NOW)) && !hasPii(touchWords(metro, NOW)));
  // the account funnel reads the same fold: Flow Corp is one approached company, its employer leading
  const funnel = accountFunnel(rows);
  const f = funnel.find(c => c.name === 'Flow Corp');
  assert.deepEqual([f.type, f.id, f.touches, f.first_touch_kind, funnel.filter(c => /flow corp|metro life/i.test(c.name)).length], ['employer', E_FLOW, 3, 'email', 2]);
  assert.equal((await companyTouches(sb, B))({ type: 'employer', id: E_FLOW }).count, 3);
});

test('guard: "touched" has one definition - the fold lives in touches.js alone, the funnel and the tools call it, and no Scout tool reads a stored per-record touch field', () => {
  const read = f => fs.readFileSync(path.join(HERE, f), 'utf8');
  const sources = fs.readdirSync(HERE).filter(f => f.endsWith('.js') && !f.includes('.test.')).map(f => [f, read(f)]);
  for (const name of ['export function companyFold(', 'export function touchRollup(', 'export function companySummary(', 'export async function companyTouches(']) assert.deepEqual(sources.filter(([, s]) => s.includes(name)).map(([f]) => f), ['touches.js'], name);
  // a target folds into its employer in ONE place
  assert.deepEqual(sources.filter(([, s]) => /`employer:\$\{t\??\.employer_id\}`/.test(s)).map(([f]) => f), ['touches.js']);
  const funnel = read('accountFunnel.js');
  assert.ok(funnel.includes('touchRollup(rows)') && funnel.includes("import { touchRollup, meetingIndex, OUTREACH_KINDS } from './touches.js'"));
  assert.ok(!/touchIndex\(|const canon\s*=|normName\(name\) \|\| key/.test(funnel));
  const tools = read('scoutTools.js');
  assert.ok(tools.includes("import { companyTouches, TOUCH_KIND_WORD } from './touches.js'"));
  for (const stored of ['last_touch_at', 'last_touch_channel', 'days_since_touch', 'c.last_touch', 'x.touches', 'touchesFor(', 'touchIndex(', 'never_touched']) assert.ok(!tools.includes(stored), `scoutTools.js reads ${stored}`);
  // every tool whose lines say touched reads the roll-up
  for (const t of ['top_targets', 'scores', 'visitors', 'visitors_not_emailed', 'pins_gone_quiet', 'partners_by_category_untouched', 'company_brief']) assert.ok(new RegExp(`tool\\('${t}'[\\s\\S]{0,2600}?(touchReader|visitorsTool|companyRead)\\(`).test(tools), `${t} reads the roll-up`);
});

test('every tool that can run on this fixture returns lines inside the trim: at most 40, each 700 chars at most, none holding an address or a phone shape, a read line of words', async () => {
  const CALLS = { agenda: { owner: 'me' }, top_targets: {}, find_company: { name: 'Harbor Hotels' }, company_brief: { name: 'Harbor Hotels' }, person: { name: 'Dana Mayer' }, people: {}, open_todos: {}, visitors: {}, scores: {}, email_pulse: {}, campaigns: {}, sources_funnel: {}, attention: {}, clients: {}, calls_log: {}, call_notes: {}, search_records: { q: 'harbor' }, visitors_not_emailed: {}, pins_gone_quiet: {}, partners_by_category_untouched: { category: 'benefits brokers' }, campaign_results: {} };
  // the seven tools whose lines are their route's own numbers are proven on those routes' fixtures
  const ELSEWHERE = { weekly_funnel: 'weeklyMetrics.test.mjs', targets_gauges: 'weeklyTargetsStage2.test.mjs', targets_suggest: 'targetsSuggest.test.mjs', category_scorecard: 'categoryScorecard.test.mjs', plan: 'plan.test.mjs', account_funnel: 'accountFunnel.test.mjs', email_to_site: 'scoutEntities.test.mjs', company_context: 'companyContext.test.mjs' };
  assert.deepEqual([...Object.keys(CALLS), ...Object.keys(ELSEWHERE)].sort(), salesTools.map(t => t.name).sort());
  for (const [name, file] of Object.entries(ELSEWHERE)) assert.ok(fs.readFileSync(path.join(HERE, file), 'utf8').includes(`'${name}'`), `${file} runs ${name}`);
  for (const [name, args] of Object.entries(CALLS)) {
    const r = await run(name, args);
    assert.equal(r.needs_more?.reason === 'could not be read', false, `${name} threw`);
    assert.ok(r.lines.length > 0 && r.lines.length <= TOOL_LINES, `${name}: ${r.lines.length} lines`);
    assert.ok(r.lines.every(l => l.length <= LINE_MAX && !hasPii(l) && !/https?:/.test(l)), name);
    assert.equal(r.dropped_pii, 0, `${name} dropped a line`);
    assert.ok(r.read && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(r.read), `${name}: ${r.read}`);
  }
});

test('top_targets: the one ranking with the next step and the company\'s touches on every row; owner, limit, pinned_only, no_next_step, not_touched_since and company narrow it', async () => {
  const all = await run('top_targets');
  assert.deepEqual(all.rows.map(i => i.title), ['Flow Corp', 'Harbor Hotels', 'Maple Stores', 'Birch Brokers', 'Pine PEO']);
  assert.equal(lineOf(all, 'Flow Corp'), 'Flow Corp · employer · top target #1 · score 60 P1 · why: 5,000+ employees · 4 page views this week · bars: heat 10 · fit 25 · impact 10 · recency 0 · pin 15 · pinned · 12 d left · owner Jack Zed · no next step set · 3 touches of ours · last touch 2026-11-24 email, 20 d ago · outreach (email, call, meeting, LinkedIn) 3, the last on 2026-11-24');
  assert.ok(lineOf(all, 'Harbor Hotels').includes('next step: Send the pilot terms, due Wed 2026-12-16 · 2 touches of ours · last touch 2026-12-09 email, 5 d ago'));
  assert.ok(lineOf(all, 'Maple Stores').endsWith('no next step set · never touched'));
  assert.deepEqual((await run('top_targets', { owner: 'Cyrus' })).rows.map(i => i.title), ['Birch Brokers']);
  assert.deepEqual(asked.filter(a => a[0] === 'topTargets').at(-1)[1], { owner: UC, limit: 1000 });
  assert.deepEqual((await run('top_targets', { owner: 'me', limit: 2 })).rows.map(i => i.title), ['Flow Corp', 'Harbor Hotels']);
  assert.deepEqual((await run('top_targets', { pinned_only: true })).rows.map(i => i.title), ['Flow Corp', 'Harbor Hotels', 'Maple Stores']);
  assert.deepEqual((await run('top_targets', { no_next_step: true, pinned_only: true })).rows.map(i => i.title), ['Flow Corp', 'Maple Stores']);
  // not touched in 14 days: Flow Corp (20 d) and the never-touched one; Harbor (5 d) and Pine (13 d) are out
  assert.deepEqual((await run('top_targets', { not_touched_since: 14 })).rows.map(i => i.title), ['Flow Corp', 'Maple Stores', 'Birch Brokers']);
  assert.deepEqual((await run('top_targets', { company: 'harbor' })).rows.map(i => i.title), ['Harbor Hotels']);
  assert.ok(TOP_TARGETS_RULE.includes('page views this week') && !/visits/.test(TOP_TARGETS_RULE));
  // TODO line 3: the Top targets why line says page views
  assert.equal(whyLine({ employees: 6000, stage: 'target', components: { visits: { inputs: { visits_7d: 4 } } } }), '5,000+ employees · 4 page views this week');
});

test('scores: the general list with each company\'s touches from the roll-up (never the stored per-record field); segment, band, owner and source reach the read; partner_category, never_emailed, not_touched_since, touched_since, no_next_step and longest_untouched are applied here; a live partner is in the list', async () => {
  const all = await run('scores', { limit: 40 });
  assert.deepEqual(all.rows.map(i => i.title), ['Flow Corp', 'Harbor Hotels', 'Maple Stores', 'Birch Brokers', 'Alder Group', 'Larch Benefits', 'Pine PEO']);
  assert.equal(lineOf(all, 'Flow Corp'), 'Flow Corp · employer · score 50 P2 · rank 1 · source upside · stage target · owner Jack Zed · 3 touches of ours · last touch 2026-11-24 email, 20 d ago · outreach (email, call, meeting, LinkedIn) 3, the last on 2026-11-24 · 4 page views 7 d · no next step set');
  assert.ok(lineOf(all, 'Pine PEO').startsWith('Pine PEO · partner · live partner · score 50 P2 · source upside'));
  assert.ok(all.lines.every(l => !l.includes('99 touches') && !l.includes('2020-01-01')));
  await run('scores', { segment: 'employers', band: 'P1', owner: 'Cyrus', source: 'Brad', sort: 'newest' });
  assert.deepEqual(asked.filter(a => a[0] === 'listScores').at(-1)[1], { segment: 'employers', band: 'P1', source: 'upside', owner: UC, sort: 'newest' });
  const odd = await run('scores', { source: 'carrier pigeon' });
  assert.equal(asked.filter(a => a[0] === 'listScores').at(-1)[1].source, '');
  assert.equal(odd.lines[0], 'companies · no source is called "carrier pigeon": not filtered by source');
  const brokers = await run('scores', { partner_category: 'benefits brokers' });
  assert.equal(asked.filter(a => a[0] === 'listScores').at(-1)[1].segment, 'partners');
  assert.equal(brokers.lines[0], 'companies · partner categories read: 4. Mid-Market Benefits Brokers');
  assert.deepEqual(brokers.rows.map(i => i.title), ['Birch Brokers', 'Alder Group']);
  assert.ok(lineOf(brokers, 'Birch Brokers').includes('category 4. Mid-Market Benefits Brokers'));
  assert.deepEqual((await run('scores', { never_emailed: true })).rows.map(i => i.title), ['Maple Stores', 'Birch Brokers', 'Alder Group', 'Larch Benefits']);
  assert.deepEqual((await run('scores', { not_touched_since: 30 })).rows.map(i => i.title), ['Maple Stores', 'Birch Brokers', 'Alder Group', 'Larch Benefits']);
  assert.deepEqual((await run('scores', { touched_since: '2026-12-01' })).rows.map(i => i.title), ['Harbor Hotels', 'Pine PEO']);
  assert.deepEqual((await run('scores', { no_next_step: true, segment: 'employers' })).rows.map(i => i.title), ['Flow Corp', 'Maple Stores']);
  assert.deepEqual((await run('scores', { sort: 'longest_untouched', limit: 5 })).rows.map(i => i.title), ['Alder Group', 'Larch Benefits', 'Maple Stores', 'Birch Brokers', 'Flow Corp']);
  assert.deepEqual((await run('scores', { partner_category: 'zebra farms' })).lines, ['companies · no partner category matches "zebra farms"']);
});

test('JOIN visitors_not_emailed (and visitors.never_emailed): the visitor rows x the roll-up - a company we emailed is out whatever its stage says, one with no record is matched by name; the head line counts both sides', async () => {
  const r = await run('visitors_not_emailed', { window_days: 7 });
  assert.equal(r.lines[0], 'website visitors 2026-12-07 to 2026-12-13 · 4 visiting companies · 2 of them we have emailed, called or met · 2 never emailed, called or met · this list is the never-reached ones: 2 · ordered by intent score · Page views, not people.');
  assert.deepEqual(r.rows.map(i => i.title), ['Captive Soft', 'Maple Stores']);
  assert.equal(lineOf(r, 'Captive Soft'), 'Captive Soft · P1 score 62 · Page views: 35 this week · 140 since Oct 16 · active 3 of 9 weeks · identified people: 0 · 2 pages (/, /pricing) · new to the site · not in Prospector yet · never touched');
  assert.deepEqual(asked.filter(a => a[0] === 'loadVisitorData').at(-1)[1], { date: TODAY, days: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'], first: '2026-12-07', last: '2026-12-13' });
  assert.deepEqual((await run('visitors', { never_emailed: true })).rows.map(i => i.title), ['Captive Soft', 'Maple Stores']);
  const all = await run('visitors');
  assert.deepEqual(all.rows.map(i => i.title), ['Harbor Hotels', 'Captive Soft', 'Flow Corp', 'Maple Stores']);
  // Flow Corp's row says touched: the stage ("target") is not the fact, the roll-up is
  assert.ok(lineOf(all, 'Flow Corp').endsWith('in Prospector as employer · target · owner Jack · 3 touches of ours · last touch 2026-11-24 email, 20 d ago · outreach (email, call, meeting, LinkedIn) 3, the last on 2026-11-24'));
  assert.ok(!all.lines[0].includes('this list is'));
  assert.deepEqual((await run('visitors', { band: 'P1' })).rows.map(i => i.title), ['Harbor Hotels', 'Captive Soft']);
  assert.deepEqual((await run('visitors', { in_prospector: false })).rows.map(i => i.title), ['Captive Soft']);
  assert.deepEqual((await run('visitors', { in_prospector: true, sort: 'page_views', limit: 2 })).rows.map(i => i.title), ['Harbor Hotels', 'Flow Corp']);
  assert.deepEqual((await run('visitors', { sort: 'newest', limit: 1 })).rows.map(i => i.title), ['Captive Soft']);
  assert.deepEqual((await run('visitors_not_emailed', { band: 'P3', window_days: 1 })).rows.map(i => i.title), ['Maple Stores']);
  assert.equal(asked.filter(a => a[0] === 'loadVisitorData').at(-1)[1].first, '2026-12-13');
});

test('JOIN pins_gone_quiet: a member\'s pins x the roll-up - never touched first, then longest since a touch; a pin touched inside the window is named as not quiet; a pin that ran out is said apart', async () => {
  const r = await run('pins_gone_quiet', { owner: 'me' });
  assert.equal(r.lines[0], 'pinned companies (mine): 3 · quiet = no touch of ours in 7 days or more: 2 · never touched: 1 · touched within 7 days, so not quiet: Harbor Hotels · ordered never touched first, then longest since the last touch');
  assert.deepEqual(r.rows.map(i => i.title), ['Maple Stores', 'Flow Corp']);
  assert.ok(lineOf(r, 'Maple Stores').startsWith('Maple Stores · never touched · Maple Stores · employer · top target #3'));
  assert.ok(lineOf(r, 'Flow Corp').startsWith('Flow Corp · quiet 20 days · Flow Corp · employer') && lineOf(r, 'Flow Corp').includes('pinned · 12 d left'));
  assert.deepEqual((await run('pins_gone_quiet', { owner: 'me', quiet_days: 3 })).rows.map(i => i.title), ['Maple Stores', 'Flow Corp', 'Harbor Hotels']);
  assert.deepEqual((await run('pins_gone_quiet', { owner: 'me', quiet_days: 30 })).rows.map(i => i.title), ['Maple Stores']);
  const cy = await run('pins_gone_quiet', { owner: 'Cyrus' });
  assert.equal(cy.lines[0], "pinned companies (Cyrus's): 0 · quiet = no touch of ours in 7 days or more: 0 · never touched: 0 · none was touched in that time · 1 more had a pin that ran out and are no longer pinned: Birch Brokers (last touch 39 d ago) · ordered never touched first, then longest since the last touch");
  assert.deepEqual((await run('pins_gone_quiet', { limit: 1 })).rows.map(i => i.title), ['Maple Stores']);
});

test('JOIN partners_by_category_untouched: the partners of the category asked x the roll-up - never touched first; not_touched_since narrows; the head line says no city is on file and names the categories when none matches', async () => {
  assert.deepEqual(categoriesAsked('benefits brokers', ['4. Mid-Market Benefits Brokers', '5. Enterprise Benefits Consultants', '2. PEOs']), ['4. Mid-Market Benefits Brokers']);
  assert.deepEqual(categoriesAsked('benefits', ['4. Mid-Market Benefits Brokers', '5. Enterprise Benefits Consultants', '2. PEOs']), ['4. Mid-Market Benefits Brokers', '5. Enterprise Benefits Consultants']);
  assert.deepEqual(categoriesAsked('PEO partners', ['4. Mid-Market Benefits Brokers', '2. PEOs']), ['2. PEOs']);
  const r = await run('partners_by_category_untouched', { category: 'benefits brokers in Chicago' });
  // "Chicago" matches no category word: the two words that do still find the category
  assert.equal(r.lines[0], 'partner categories read for "benefits brokers in Chicago": 4. Mid-Market Benefits Brokers · 2 partners in it · never touched: 1 · ordered never touched first, then longest since the last touch · no city or location is on file for any company, so a place cannot be filtered');
  assert.deepEqual(r.rows.map(i => i.title), ['Alder Group', 'Birch Brokers']);
  assert.equal(lineOf(r, 'Alder Group'), 'Alder Group · partner · category 4. Mid-Market Benefits Brokers · stage not started · owner Cyrus · never touched');
  assert.ok(lineOf(r, 'Birch Brokers').endsWith('1 touch of ours · last touch 2026-11-05 note, 39 d ago · no outreach: never emailed, called or met'));
  assert.deepEqual((await run('partners_by_category_untouched', { category: 'brokers', not_touched_since: 60 })).rows.map(i => i.title), ['Alder Group']);
  assert.deepEqual((await run('partners_by_category_untouched', { category: 'peos', not_touched_since: 7 })).rows.map(i => i.title), ['Pine PEO']);
  const none = await run('partners_by_category_untouched', { category: 'zebra farms' });
  assert.ok(none.lines[0].startsWith('no partner category matches "zebra farms" · categories on file: 1. Carriers; 2. PEOs; 4. Mid-Market Benefits Brokers; 5. Enterprise Benefits Consultants · 0 partners'));
  assert.deepEqual((await run('partners_by_category_untouched', {})).needs_more, { reason: 'category is required' });
});

test('JOIN campaign_results: campaigns ranked by the result asked, the verdict on each line, and ONE line that says no angle is on file (by campaign, not by angle); campaigns filters by name, status and sort', async () => {
  const r = await run('campaign_results');
  assert.equal(r.lines[0], 'campaign results as of 2026-12-14 · 3 campaigns that have sent · ranked by replies, a count · no angle is on file for any of the 3 campaigns, so a result can be read by campaign and not by angle · 3 with partial history print no rate');
  assert.deepEqual(r.rows.map(i => i.title), ['Fitness Employers', 'Hotel Groups', 'Broker Intro']);
  assert.ok(r.lines[1].startsWith('result #1 by replies · Fitness Employers · done · Fitness') && r.lines[1].includes('replies 4') && r.lines[1].includes('verdict: Scale'));
  assert.deepEqual((await run('campaign_results', { by: 'human_opens', limit: 1 })).rows.map(i => i.title), ['Hotel Groups']);
  CAMPAIGNS[2].angle = 'Housing as a perk';
  assert.ok((await run('campaign_results')).lines[0].includes('an angle is on file for 1 of 3 campaigns'));
  CAMPAIGNS[2].angle = null;
  const list = await run('campaigns', { sort: 'replies', limit: 2 });
  assert.ok(list.lines[0].startsWith('campaigns as of 2026-12-14 · 3 filed · 0 live · 0 paused · 3 done · 1 draft not sent') && list.lines[0].includes('ranked by replies, a count'));
  assert.deepEqual(list.rows.map(i => i.title), ['Campaigns', 'Fitness Employers', 'Hotel Groups', 'How a campaign is read']);
  assert.deepEqual((await run('campaigns', { name: 'hotel' })).rows.map(i => i.title).slice(1, -1), ['Hotel Groups']);
  assert.deepEqual((await run('campaigns', {})).rows.map(i => i.title).slice(1, -1), ['Fitness Employers', 'Hotel Groups', 'Broker Intro']); // newest send first
  assert.deepEqual((await run('campaigns', { status: 'live' })).rows.map(i => i.title), ['Campaigns', 'How a campaign is read']);
  const drafts = await run('campaigns', { status: 'draft' });
  assert.ok(drafts.lines[0].startsWith('drafts as of 2026-12-14 · 1 built, not sent') && drafts.lines[1].startsWith('draft · Unsent draft · built, not sent'));
});

test('agenda: late and undated to-dos are LISTED, not only counted (audit #1, #12); the window, the owner and the goals read of two weeks; replies owed lead', async () => {
  const mine = await run('agenda', { owner: 'me', from: TODAY, to: TODAY });
  assert.equal(mine.lines[0], 'AGENDA · window: Mon 2026-12-14 · today is Mon 2026-12-14 · scope mine · open to-dos 4 · due in the window 1 · late, due before the window 2 · with no date 0 · 3 pinned or P1 companies · 1 calls waiting for review · 1 replies owed · no calendar read: meetings are not in this context');
  const groups = g => mine.items.map(x => x.item).filter(i => i.group === g).map(i => i.title);
  assert.deepEqual(groups('Replies owed'), ['Dana Mayer']);
  assert.deepEqual(groups('Due'), ['Send Harbor the pilot terms']);
  assert.deepEqual(groups('Late'), ['Late call back', 'Old follow-up from October']); // the most recently due first
  assert.ok(mine.lines.includes('Old follow-up from October · open to-do · due Thu 2026-10-08, overdue · mine'));
  assert.deepEqual(asked.filter(a => a[0] === 'loadToday').at(-1)[1], { owner: UJ });
  assert.equal(asked.filter(a => a[0] === 'loadWeekly').at(-1)[1].weeks, 2);
  assert.equal(mine.read, 'agenda 2026-12-14 to 2026-12-14 (mine) · to-dos · top targets · weekly goals · no calendar read');
  // Cyrus's eight to-dos have no date: the agenda used to say "0 to-dos"
  const cy = await run('agenda', { owner: 'Cyrus' });
  assert.ok(cy.lines[0].includes("scope Cyrus's · open to-dos 8 · due in the window 0 · late, due before the window 0 · with no date 8, the 6 listed"));
  assert.equal(cy.items.map(x => x.item).filter(i => i.group === 'No date').length, AGENDA_CAPS.undated);
  // on Cyrus's agenda his to-dos are named as his, never "another owner" (the battery's #12 read them as not his)
  assert.ok(cy.lines.includes('Cyrus undated to-do 1 · open to-do · no date · owner Cyrus'));
  assert.ok(cy.lines[0].includes('window: Mon 2026-12-14, Tue 2026-12-15, Wed 2026-12-16, Thu 2026-12-17, Fri 2026-12-18, Sat 2026-12-19, Sun 2026-12-20'));
  const team = await run('agenda', { from: '2026-12-21', to: '2026-12-27' });
  assert.ok(team.lines[0].includes('scope the whole team · open to-dos 12 · due in the window 0 · late, due before the window 4'));
  assert.deepEqual(asked.filter(a => a[0] === 'loadToday').at(-1)[1], {});
  const direct = await agendaRead(sb, { businessId: B, auth, today: TODAY, now: NOW }, { from: TODAY, to: TODAY, whose: UJ });
  assert.deepEqual(direct.counts, { todos: 4, due: 1, late: 2, undated: 0, five: 0, pins: 3, goals: 0, calls: 1, replies: 1 });
});

test('company_brief: the roll-up is the one touch line (the brief\'s own per-record "Never touched" is left out), a finished to-do is said as finished (F6), an open one as open; a name nothing carries and a visitor-only name say so; find_company names its follow-up', async () => {
  const r = await run('company_brief', { name: 'Flow Corp' });
  assert.equal(r.lines[0], 'Flow Corp · employer · intent 70 P1 · next: Make the first touch');
  assert.equal(r.lines[1], "Flow Corp · touches, the company's roll-up: 3 touches of ours · last touch 2026-11-24 email, 20 d ago · outreach (email, call, meeting, LinkedIn) 3, the last on 2026-11-24");
  assert.ok(!r.lines.some(l => l.includes('Never touched')));
  assert.ok(r.lines.includes('Flow Corp · finished to-do, done Nov 22: Write the referrer with follow-up text'));
  assert.ok(r.lines.includes('Flow Corp · open to-do: Send the pilot terms · due Dec 16'));
  assert.ok(r.lines.includes('Flow Corp · touch: Asked about pricing on the call') && r.lines.includes('Flow Corp · visit: 13 page views in 7 days'));
  assert.deepEqual([r.brief.entity, r.brief.id, r.owner.name, r.owner.user_id], ['employers', E_FLOW, 'Jack', UJ]);
  assert.deepEqual(r.brief.grid.find(g => g.label === 'Touches').value, '3 touches of ours · last touch 2026-11-24 email, 20 d ago · outreach (email, call, meeting, LinkedIn) 3, the last on 2026-11-24');
  // the brief's lines themselves: a finished to-do is its own kind with its day
  const lines = briefLines({ type: 'employer', name: 'Harbor Hotels', detail: { recent: [{ event: 'todo_done', at: '2026-11-22T10:00:00Z', text: 'Done: Write the referrer' }, { event: 'touch', touch_type: 'call', at: '2026-11-20T10:00:00Z' }] } });
  assert.deepEqual(lines.filter(l => ['done', 'touch'].includes(l.kind)).map(l => [l.kind, l.text]), [['touch', 'Never touched'], ['done', 'done Nov 22: Write the referrer'], ['touch', 'call Nov 20']]);
  const gone = await run('company_brief', { name: 'Harbr Hotls' });
  assert.deepEqual(gone.lines, ['No record named Harbr Hotls in Prospector · near names on file: Harbor Hotels']);
  assert.deepEqual(gone.missing, { reason: 'No record named Harbr Hotls in Prospector', did_you_mean: true, candidates: [{ key: `employers:${E_HAR}`, entity: 'employers', id: E_HAR, title: 'Harbor Hotels' }] });
  const seen = await run('company_brief', { name: 'Captive Soft' });
  assert.deepEqual([seen.missing.reason, seen.missing.add], ['No record named Captive Soft in Prospector · on the site 3 days, last Dec 12', { company_key: 'captive soft', name: 'Captive Soft' }]);
  const found = await run('find_company', { name: 'harbor hotels' });
  assert.deepEqual(found.needs_more, { reason: 'Harbor Hotels is on file as employer', next: 'company_brief' });
  assert.equal((await run('find_company', { name: 'Nobody Known' })).missing.reason, 'No record named Nobody Known in Prospector');
  // a person's name where a company was expected is that person's brief (D9); the person tool says when nobody is
  const person_ = await run('company_brief', { name: 'Dana Mayer' });
  assert.ok(person_.lines[0].startsWith('Dana Mayer · Head of People · Harbor Hotels (contacted) · Apollo · 4 sent · 3 opened · 2 clicked · 1 replied · heat 80 hot'));
  assert.deepEqual(person_.lines.slice(1), ['Dana Mayer · sent step 1 · 2026-12-01 · Housing perk', 'Dana Mayer · note: Met at the summit']);
  assert.equal((await run('person', { name: 'No Body' })).missing.reason, 'No person named No Body in Prospector');
});

test('people: by heat with a head line that counts the bands; heat with a count fills from the next band and says so; engaged, visiting_only, company and owner narrow it; a snoozed person is hidden; the line says page views (F9)', async () => {
  const r = await run('people');
  assert.equal(r.lines[0], 'people by heat, window all time · 4 match: 1 hot · 2 warm · 1 cold');
  assert.deepEqual(r.rows.map(i => i.title), ['Dana Mayer', 'Lee Olsen', 'Kim Park', 'Old Cold']);
  assert.ok(lineOf(r, 'Lee Olsen').includes('heat 30 warm') && lineOf(r, 'Lee Olsen').includes('company 36 page views 7 d · last 2026-12-12'));
  assert.ok(r.lines.every(l => !/\bvisits\b/.test(l)));
  assert.ok(r.read.includes('1 snoozed hidden'));
  const hot = await run('people', { heat: 'hot', limit: 3 });
  assert.equal(hot.lines[0], 'people by heat, window all time · 4 match: 1 hot · 2 warm · 1 cold · asked for hot: 3 people · 1 hot · 2 warm to make 3');
  assert.deepEqual([hot.rows.map(i => i.title), hot.fill.text], [['Dana Mayer', 'Lee Olsen', 'Kim Park'], '3 people · 1 hot · 2 warm to make 3']);
  assert.deepEqual((await run('people', { heat: 'warm' })).rows.map(i => i.title), ['Lee Olsen', 'Kim Park']);
  assert.deepEqual(fillPeople(PEOPLE.slice(0, 4), 'hot', 9).fill.text, '4 people · 1 hot · 2 warm · 1 cold to make 4 (9 asked - that is every one on file)');
  assert.equal(fillPeople(PEOPLE.slice(0, 4), null, 2).fill, null);
  assert.deepEqual((await run('people', { engaged: 'clicked' })).rows.map(i => i.title), ['Dana Mayer', 'Kim Park']);
  assert.deepEqual((await run('people', { engaged: 'replied' })).rows.map(i => i.title), ['Dana Mayer']);
  const visiting = await run('people', { visiting_only: true });
  assert.deepEqual(visiting.rows.map(i => i.title), ['Lee Olsen', 'Kim Park']);
  assert.equal(asked.filter(a => a[0] === 'peopleActivity').at(-1)[1].window, '7');
  assert.deepEqual((await run('people', { company: 'flow' })).rows.map(i => i.title), ['Lee Olsen']);
  assert.deepEqual((await run('people', { owner: 'Cyrus', window: '30' })).rows.map(i => i.title), ['Lee Olsen']);
  assert.equal(asked.filter(a => a[0] === 'peopleActivity').at(-1)[1].window, '30');
});

test('open_todos: by the rule (overdue first, then due soonest, then undated) with the owner, the due filter, the company and the limit; calls_log and call_notes read the log and the notes (a link never rides along, F8)', async () => {
  const mine = await run('open_todos', { owner: 'me' });
  assert.equal(mine.lines[0], 'open to-dos (mine) · 4 open · 2 overdue · 0 with no date');
  assert.deepEqual(mine.rows.map(i => i.title), ['Old follow-up from October', 'Late call back', 'Send Harbor the pilot terms', 'Ask Flow Corp for headcount']);
  assert.equal(mine.lines[3], 'Send Harbor the pilot terms · open to-do · due 2026-12-14 · mine · company Harbor Hotels');
  assert.deepEqual(asked.filter(a => a[0] === 'openTodosFor').at(-1), ['openTodosFor', UJ]);
  assert.deepEqual((await run('open_todos', { owner: 'me', due: 'overdue' })).rows.map(i => i.title), ['Old follow-up from October', 'Late call back']);
  assert.deepEqual((await run('open_todos', { owner: 'me', due: 'today' })).rows.map(i => i.title), ['Send Harbor the pilot terms']);
  assert.deepEqual((await run('open_todos', { due: 'this_week' })).rows.map(i => i.title), ['Send Harbor the pilot terms', 'Ask Flow Corp for headcount']);
  const undated = await run('open_todos', { owner: 'Cyrus', due: 'undated', limit: 3 });
  assert.deepEqual([undated.rows.length, undated.total, undated.lines[0]], [3, 8, "open to-dos (Cyrus's) · 8 open · 0 overdue · 8 with no date · asked: undated, 8 match"]);
  assert.deepEqual((await run('open_todos', { company: 'Harbor Hotels' })).rows.map(i => i.title), ['Send Harbor the pilot terms']);
  assert.deepEqual((await run('open_todos', { company: 'flow corp' })).rows.map(i => i.title), ['Ask Flow Corp for headcount']);
  assert.equal((await run('open_todos', { owner: 'Nobody' })).lines[0].startsWith('open to-dos (the whole team (no member is named "Nobody")) · 12 open'), true);
  const log = await run('calls_log', { owner: 'Cyrus', unreviewed_only: true, since: '2026-11-01', company: 'Harbor Hotels' });
  assert.deepEqual(asked.filter(a => a[0] === 'listCalls').at(-1)[1], { who: 'team', unreviewed: true, since: '2026-11-01', until: null, record: `employer:${E_HAR}`, q: '' });
  assert.deepEqual(log.rows.map(i => i.title), ['Harbor intro']);
  assert.ok(log.lines[0].includes('titles and status only: call_notes reads what was said'));
  const notes = await run('call_notes', { term: 'Sam', limit: 1 });
  assert.deepEqual(notes.lines, ['Impromptu sync · 2026-12-10 · unreviewed · Sam and Jo agreed the plan. VIEW RECORDING here.', 'Impromptu sync · 2026-12-10 · decision (unreviewed): Shift most time to booking meetings', 'Impromptu sync · 2026-12-10 · decision (unreviewed): Harbor Hotels: Send the pilot terms', 'Impromptu sync · 2026-12-10 · waiting on Harbor Hotels (unreviewed): their headcount · due 2026-12-18']);
  assert.equal(notes.read, 'call notes matching "Sam" · 1 · 1 unreviewed · 2 decisions · 1 waiting on them');
  // a company's linked notes come first; with no term the newest notes are read
  assert.deepEqual((await run('call_notes', { term: 'Harbor Hotels', limit: 1 })).rows.map(i => i.title)[0], 'Harbor intro');
  assert.deepEqual([...new Set((await run('call_notes', {})).rows.map(i => i.title))], ['Impromptu sync', 'Harbor intro']);
  assert.deepEqual((await run('call_notes', { part: 'decisions', limit: 1 })).lines, ['Impromptu sync · 2026-12-10 · unreviewed · 2 decisions · 1 waiting on them', 'Impromptu sync · 2026-12-10 · decision (unreviewed): Shift most time to booking meetings', 'Impromptu sync · 2026-12-10 · decision (unreviewed): Harbor Hotels: Send the pilot terms']);
  assert.deepEqual((await run('call_notes', { part: 'ideas', since: '2026-11-01' })).lines, ['idea (marketing) (unreviewed): A monthly newsletter · from Impromptu sync 2026-12-10', 'idea (product): A perks calculator · about Harbor Hotels · from Harbor intro 2026-11-04']);
  assert.deepEqual((await run('call_notes', { part: 'ideas' })).lines.length, 1); // the last 30 days by default
});
