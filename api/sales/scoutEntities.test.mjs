// The sales module's Scout readers on fakeSupabase: every entity's search (names, titles and text only - never an
// address), the openers (D2), the Outlook gate, the glossary's words from the data (D7), and the tools (scout-v4) each
// called with its arguments: the read it makes through the salesReads seam and the lines it hands the context pack.
// 0 Claude, 0 Apollo, no writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { hasPii } from './scrubText.js';
import { createRegistry } from '../scout/registry.js';
import { prepare, buildPack } from '../scout/retrieve.js';
import { runTool } from '../scout/tools.js';
import { ENTITIES, glossary, register } from './scoutEntities.js';
import { salesReads, salesTools, findCompany } from './scoutTools.js';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const u = n => `${n}0000000-0000-4000-8000-000000000000`;
const auth = { user: { id: u('a'), name: 'Ana' }, isPlatformOwner: false, roles: new Map([[A, 'member']]) };
const seed = () => fakeSupabase({
  businesses: [{ id: A, name: 'Alpha', features: { goals_sales: true } }],
  business_members: [{ business_id: A, user_id: u('a'), name: 'Ana Member', role: 'member', created_at: '2026-10-01T00:00:00Z' }],
  sales_settings: [{ business_id: A, buyer_titles: ['Head of People', 'VP Benefits'], score_weights: null }],
  sales_goals: [{ id: u('1'), business_id: A, goal_type: 'partnership', name: 'Hilton Partners', company_domain: 'hilton.example', notes: 'Met Brad; call ana@example.com next', category: 'Hospitality', pipeline_status: 'in_sequence', owner_user_id: u('a'), archived_at: null, updated_at: '2026-11-05T00:00:00Z' },
    { id: u('2'), business_id: A, goal_type: 'partnership', name: 'Archived Co', company_domain: null, notes: 'hilton', category: null, pipeline_status: 'paused', archived_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z' }],
  sales_opportunities: [{ id: u('3'), business_id: A, organization: 'Hilton', stage: 'contacted', cohort: 'Hotels', notes: null, owner: 'Cyrus', client_status: null, domain: 'hilton.com', archived_at: null, updated_at: '2026-11-04T00:00:00Z' },
    { id: u('4'), business_id: A, organization: 'Equifax', stage: 'launched', cohort: 'Finance', notes: 'signed', owner: 'Jack', client_status: 'launched', covered_lives: 1200, launch_date: '2026-10-15', domain: 'equifax.com', archived_at: null, updated_at: '2026-11-01T00:00:00Z' }],
  sales_targets: [{ id: u('5'), business_id: A, name: 'Mission Lane', status: 'candidate', kind: 'company', evidence: 'Visited pricing twice', research_notes: null, co_owner_name: 'Brad Pitt', owner_team: 'upside', updated_at: '2026-11-03T00:00:00Z' }],
  sales_week_goals: [{ id: u('6'), business_id: A, kind: 'todo', text: 'Call Hilton about the pilot', status: 'open', due_date: '2026-11-07', owner_user_id: u('a'), week_start: '2026-11-02', updated_at: '2026-11-05T00:00:00Z', created_at: '2026-11-05T00:00:00Z' },
    { id: u('7'), business_id: A, kind: 'todo', text: 'Send Equifax the deck', status: 'done', due_date: null, owner_user_id: u('b'), week_start: '2026-10-26', updated_at: '2026-10-28T00:00:00Z', created_at: '2026-10-27T00:00:00Z' }],
  sales_week_goal_steps: [],
  sales_call_notes: [{ id: u('8'), business_id: A, title: 'Equifax kickoff', call_date: '2026-10-28', text: 'They want a pilot in Q1. Reach Sam at 312-555-0100.' }, { id: u('9'), business_id: A, title: 'Hilton intro', call_date: '2026-11-04', text: 'Hilton wants wellness perks.' }],
  sales_insights: [{ id: u('c'), business_id: A, kind: 'track', text: 'Track pilot start dates', why: 'Hilton asked twice', status: 'open', created_at: '2026-11-01T00:00:00Z' }],
  business_intel_entries: [{ id: u('d'), business_id: A, source: 'call_log', content: 'Hilton prefers quarterly reviews', created_at: '2026-10-30T00:00:00Z' }],
  accounts: [{ id: u('e'), business_id: A, data: { name: 'Hilton Grand', web: 'hiltongrand.example', notes: 'legacy account' }, updated_at: '2026-09-01T00:00:00Z' }],
  sales_prospect_state: [{ business_id: A, contact_id: 'c1', name: 'Pat Hilton', title: 'Head of People', company: 'Marriott', email: 'pat@example.com' }],
  sales_people: [{ id: u('f'), business_id: A, name: 'Sam Visitor', title: 'VP Benefits', company_name: 'Hilton', source_kind: 'web_visit', archived_at: null }],
  partner_contacts: [{ id: u('b'), business_id: A, name: 'Lee Partner', title: 'Director', email: 'lee@example.com' }],
  microsoft_messages: [{ business_id: A, graph_id: 'g1', subject: 'Hilton pilot pricing follow up', direction: 'received', occurred_at: '2026-11-03T15:00:00Z', external_domains: ['hilton.com'], mailbox_email: 'me@example.com' }],
  microsoft_events: [{ business_id: A, graph_id: 'e1', subject: 'Hilton pilot kickoff call', start_at: '2026-11-10T17:00:00Z', external_domains: ['hilton.com'] }],
  sales_company_scores: [], business_anthropic_usage: [],
});
const by = entity => ENTITIES.find(e => e.entity === entity);
const ctx = (sb, q, limit = 8) => ({ businessId: A, q, words: q.toLowerCase().split(/\s+/), limit, today: '2026-11-06' });
const tool = name => salesTools.find(t => t.name === name);
const toolCtx = (today, now = Date.parse(`${today}T20:00:00Z`)) => ({ businessId: A, business: { id: A, name: 'Alpha' }, auth, today, now, shared: {}, names: null, vocab: { sources: {}, members: [] }, entities: ENTITIES });
// The planned calls as the ask runs them: each tool through core's runTool, the results as one context pack.
const NOW = Date.parse('2026-11-06T20:00:00Z');
async function pack(sb, reg, calls) {
  const pre = await prepare(sb, reg, { auth, scope: A, now: NOW }), shared = {};
  const base = { auth, today: pre.today, now: NOW, names: pre.names, vocab: pre.vocab, sharedFor: () => shared };
  const results = [];
  for (const [name, input] of calls) results.push(await runTool(sb, pre.tools.get(name), input, base));
  return buildPack(results, reg);
}

test('entities: every search hits by name / title / text, skips archived rows, never carries an address, and opens the right place', async () => {
  const sb = seed();
  const partners = await by('partners').search(sb, ctx(sb, 'hilt'));
  assert.deepEqual(partners.map(p => p.title), ['Hilton Partners']);
  assert.ok(!/@/.test(JSON.stringify(partners)));
  assert.deepEqual(by('partners').open(u('1')), { page: 'sales', params: { tab: 'pipeline', view: 'companies', open: `partner-${u('1')}` } });
  const employers = await by('employers').search(sb, ctx(sb, 'hotels'));
  assert.deepEqual(employers.map(e => e.title), ['Hilton']);
  assert.deepEqual(by('employers').open(u('3')).params.open, `employer-${u('3')}`);
  assert.deepEqual((await by('targets').search(sb, ctx(sb, 'pricing'))).map(t => t.title), ['Mission Lane']);
  const clients = await by('clients').search(sb, ctx(sb, 'equi'));
  assert.equal(clients[0].subtitle, 'client · launched');
  assert.deepEqual(by('clients').open(u('4')).params, { tab: 'pipeline', view: 'clients', open: `employer-${u('4')}` });
  const people = await by('people').search(sb, ctx(sb, 'hilton'));
  assert.deepEqual(people.map(p => p.id).sort(), ['person:' + u('f'), 'prospect:c1'].sort());
  assert.ok(!/@/.test(JSON.stringify(people)));
  assert.deepEqual(by('people').open('prospect:c1').params, { tab: 'pipeline', view: 'people', open: 'person:prospect:c1' });
  const todos = await by('todos').search(sb, ctx(sb, 'equifax'));
  assert.equal(todos[0].subtitle, 'done');
  assert.deepEqual(by('todos').open(u('7')).params, { tab: 'actions', open: `todo:${u('7')}` });
  const notes = await by('call_notes').search(sb, ctx(sb, 'pilot'));
  assert.equal(notes[0].title, 'Equifax kickoff');
  assert.ok(!/312-555/.test(JSON.stringify(notes)) && by('call_notes').open(u('8')).inline === true);
  assert.equal((await by('insights').search(sb, ctx(sb, 'asked twice')))[0].subtitle, 'track · open');
  assert.equal((await by('intel').search(sb, ctx(sb, 'quarterly')))[0].subtitle, 'call_log');
  assert.deepEqual((await by('accounts').search(sb, ctx(sb, 'grand'))).map(a => a.title), ['Hilton Grand']);
  assert.deepEqual(by('accounts').open(u('e')), { page: 'accounts', params: { account: u('e') } });
  // Outlook: subject + date + domain only, and only on 3+ words.
  const outlook = by('outlook');
  assert.equal(outlook.gate({ words: ['hilton', 'pilot'] }), false);
  assert.equal(outlook.gate({ words: ['hilton', 'pilot', 'pricing'] }), true);
  const mail = await outlook.search(sb, ctx(sb, 'hilton pilot'));
  assert.deepEqual(mail.map(m => m.subtitle), ['email received · 2026-11-03 · hilton.com', 'meeting · 2026-11-10 · hilton.com']);
  assert.ok(!/me@/.test(JSON.stringify(mail)));
});

test('glossary (D7): band thresholds, heat rule, stages, source labels, the rep from the data (Brad -> Upside), members and buyer titles', async () => {
  const g = await glossary(seed(), { businessId: A });
  assert.match(g.lines[0], /P1 = Hot \(score ≥ 60\)/);
  assert.match(g.lines[1], /hot = score ≥ 40/);
  assert.match(g.lines[2], /Partner stages: Not started, Researching/);
  assert.match(g.lines[3], /upside = Brad \/ Upside/);
  assert.match(g.lines[3], /Reps: Brad refers through Upside/);
  assert.match(g.lines[4], /Members: Ana Member \(member/);
  assert.match(g.lines[5], /Buyer titles: Head of People, VP Benefits/);
  assert.equal(g.vocabulary.sources.brad, 'upside');
  assert.equal(g.vocabulary.sources.upside, 'upside');
  assert.equal(g.vocabulary.sources['partner referral'], 'partner_referral');
  assert.equal(g.vocabulary.sources.website, undefined);
});

test('each tool calls its read with its arguments: open_todos (me) -> openTodos for the asker, scores (targets, P1, source brad) -> goals/scores band P1 source upside, visitors (1 day) -> the visitor loader, company_brief + call_notes (Equifax, since) -> the brief + the notes query; a company by name resolves exact first', async () => {
  const sb = seed();
  sb.db.sales_partner_events = [{ id: u('7'), business_id: A, goal_id: u('1'), event: 'touch', touch_type: 'call', at: '2026-11-04T18:00:00Z', by_user: u('a'), meta: {} }];
  const calls = [];
  const stub = (name, out) => async (...a) => { calls.push([name, a]); return out; };
  salesReads.openTodosFor = stub('openTodosFor', { rows: [{ id: u('6'), text: 'Call Hilton about the pilot', due_date: '2026-11-07', owner_user_id: u('a'), created_at: '2026-11-05', steps: [] }], total: 1 });
  salesReads.loadToday = async () => ({ view: { groups: [] } });
  const scored = [{ type: 'target', id: u('5'), name: 'Mission Lane', score: 72, band: 'P1', rank: 1, source_label: 'upside', co_owner_name: 'Brad Pitt', stage: 'candidate', owner: null }];
  salesReads.listScores = stub('listScores', { status: 200, body: { rows: scored, counts: { shown: 1 } } });
  salesReads.loadVisitorMetrics = async () => ({ settings: { week_days: 7 }, footnote: () => 'Page views, not people. Tracking started Oct 16.' });
  salesReads.loadVisitorData = stub('loadVisitorData', [{ company: 'Hilton', type: 'employer', id: u('3'), visit_id: 'v1', score: 61, band: 'P1', figures: { this_week: 7, since_start: 20, start: '2026-10-16', active_weeks: 3, weeks_total: 8, identified: 1, always_on: false }, not_counted: null, pages: 2, paths: ['/pricing'], titles: ['VP Benefits'], is_new: false, stage: 'contacted', owner: 'Cyrus', last_touch: null }, { company: 'Newco', type: null, id: null, visit_id: 'v2', score: 12, band: 'P4', figures: { this_week: 1, since_start: 1, start: '2026-10-16', active_weeks: 1, weeks_total: 8, identified: 0, always_on: false }, not_counted: null, pages: 1, paths: ['/'], titles: [], is_new: true, stage: null, owner: 'Unassigned' }]);
  salesReads.companyBrief = stub('companyBrief', { status: 200, body: { company: { type: 'employer', id: u('4'), name: 'Equifax' }, score: { score: 55, band: 'P2' }, next_step: 'Send agreement', lines: [{ ref: 'B1', kind: 'company', text: 'Equifax · employer · stage launched' }, { ref: 'B2', kind: 'touch', text: 'Last touch: 3 days ago' }] } });
  const reg = createRegistry(); await register(reg);
  reg.modules[0].glossary = async () => ({ lines: [], vocabulary: { sources: { brad: 'upside' } } });
  const item = (c, id) => [...c.items.values()].find(i => i.id === id);
  const lineOf = (c, id) => c.lines.find(l => l.startsWith(`[${[...c.items.entries()].find(([, i]) => i.id === id)[0]}] `)).replace(/^\[r\d+\] /, '');

  const t = await pack(sb, reg, [['open_todos', { owner: 'me' }]]);
  assert.deepEqual(calls.at(-1)[0], 'openTodosFor'); assert.equal(calls.at(-1)[1][2], u('a'));
  assert.ok(lineOf(t, u('6')).startsWith('Call Hilton about the pilot · open to-do · due 2026-11-07 · mine'));
  assert.equal(item(t, 'todos:read').quiet, true, 'the head line is a fact to cite, never a row');
  assert.deepEqual(item(t, u('6')).open.params, { tab: 'actions', open: `todo:${u('6')}` });
  assert.deepEqual(t.stats.reads, ['open to-dos (1 open, mine) · 1 of 1']);

  const h = await pack(sb, reg, [['scores', { segment: 'targets', band: 'P1', source: 'brad' }]]);
  assert.equal(calls.at(-1)[0], 'listScores');
  assert.deepEqual(calls.at(-1)[1][2], { segment: 'targets', band: 'P1', source: 'upside', owner: '', sort: 'rank' });
  assert.equal(h.lines[0], 'SECTION Companies · filters {"segment":"targets","band":"P1","source":"brad"}');
  assert.match(h.lines[1], /^\[r1\] Mission Lane · target · score 72 P1 · rank 1 · source upside \(Brad Pitt\) · stage candidate · unassigned · never touched · no next step set$/);
  assert.equal(h.items.get('r1').entity, 'targets'); assert.equal(h.items.get('r1').score, 72);
  assert.deepEqual(h.stats.reads, [`scores {"segment":"targets","band":"P1","source":"upside","owner":"","sort":"rank"} · 1 ranked · 1 match · 1 shown`]);
  // Stage 3 finding: a date with a count right after it read as one phone-shaped run and was blanked; the date of the
  // last touch must survive the scrub (a kind word stands between the date and the days).
  scored.push({ type: 'partner', id: u('1'), name: 'Hilton Partners', score: 40, band: 'P2', rank: 2, stage: 'in_sequence', owner: 'Ana' });
  const touched = await pack(sb, reg, [['scores', { segment: 'partners' }]]);
  assert.match(lineOf(touched, u('1')), /1 touch of ours · last touch 2026-11-04 call, 2 d ago · outreach \(email, call, meeting, LinkedIn\) 1, the last on 2026-11-04/);
  assert.ok(!touched.pack.includes('[number removed]')); assert.equal(touched.stats.dropped_pii, 0);

  const v = await pack(sb, reg, [['visitors', { window_days: 1 }]]);
  assert.equal(calls.at(-1)[0], 'loadVisitorData');
  assert.deepEqual(calls.at(-1)[1][2].window.days, ['2026-11-05']);
  // Stage 3 re-run: a read that names a date keeps it clear of the count, so it never reads as a phone number on screen.
  assert.equal(v.stats.reads[0], 'visitors 2026-11-05 to 2026-11-05 · 2 visiting companies · 2 match · 2 shown'); assert.ok(v.stats.reads.every(r => !hasPii(r)));
  assert.equal(lineOf(v, 'visitors:window'), 'website visitors 2026-11-05 to 2026-11-05 · 2 visiting companies · 0 of them we have emailed, called or met · 2 never emailed, called or met · ordered by intent score · Page views, not people. Tracking started Oct 16.');
  assert.match(lineOf(v, u('3')), /^Hilton · P1 score 61 · Page views: 7 this week · 20 since Oct 16 · active 3 of 8 weeks · identified people: 1 · 2 pages \(\/pricing\) · titles: VP Benefits · returning · in Prospector as employer · contacted · owner Cyrus · never touched$/);
  assert.equal(item(v, 'v2').entity, 'visitor'); assert.match(lineOf(v, 'v2'), /^Newco · .* · new to the site · not in Prospector yet · never touched$/);

  const n = await pack(sb, reg, [['company_brief', { name: 'Equifax' }], ['call_notes', { term: 'Equifax', since: '2026-10-26' }]]);
  const brief = calls.findLast(c => c[0] === 'companyBrief');
  assert.deepEqual(brief[1][1], { businessId: A, type: 'employer', id: u('4') });
  const said = n.lines.map(l => l.replace(/^\[r\d+\] /, ''));
  assert.ok(said.includes('Equifax · employer · intent 55 P2 · next: Send agreement'));
  assert.ok(said.includes('Equifax · company: Equifax · employer · stage launched'));
  assert.ok(said.includes("Equifax · touches, the company's roll-up: never touched") && !n.pack.includes('Last touch: 3 days ago'), 'the roll-up is the one touch count');
  assert.ok(n.lines.some(l => /^\[r\d+\] Equifax kickoff · 2026-10-28/.test(l)) && !n.pack.includes('312-555') && [...n.items.values()].some(i => i.entity === 'call_notes' && i.id === u('8')));
  assert.deepEqual(n.stats.reads, ['brief of employer Equifax', 'call notes since 2026-10-26 matching "Equifax" · 1 · 1 unreviewed · 0 decisions · 0 waiting on them']);
  assert.deepEqual(n.parts[0].brief.grid.slice(0, 2), [{ label: 'Record', value: 'employer · stage launched' }, { label: 'Owner', value: 'Unassigned' }]);
  assert.equal((await findCompany(sb, A, 'hilton')).type, 'employer');
  assert.equal((await findCompany(sb, A, 'Hilton Partners')).type, 'partner');
  assert.equal(await findCompany(sb, A, 'Nobody Inc'), null);
});

test('scout-v2 Stage 3: rows only a tool returns (visitor / pulse / funnel / attention) still open their nearest list, inline', async () => {
  const reg = createRegistry();
  await register(reg);
  assert.deepEqual(reg.openerFor('visitor')('v1'), { page: 'sales', params: { tab: 'pipeline', view: 'companies', channel: 'website_visit' }, inline: true });
  assert.deepEqual(reg.openerFor('pulse')('x'), { page: 'sales', params: { tab: 'dashboard', view: 'analytics' }, inline: true });
  assert.deepEqual(reg.openerFor('funnel')('x'), { page: 'sales', params: { tab: 'dashboard', view: 'sources' }, inline: true });
  assert.deepEqual(reg.openerFor('attention')('x'), { page: 'sales', params: { tab: 'actions' }, inline: true });
  // company-context-v1 Stage 2: a context row opens Settings › Company context on that row; the summary item opens the page
  assert.deepEqual(reg.openerFor('context')('context:0b0e7c1a-1111-4222-8333-444455556666'), { page: 'sales', params: { tab: 'settings', view: 'company-context', open: 'context:0b0e7c1a-1111-4222-8333-444455556666' }, inline: true });
  assert.deepEqual(reg.openerFor('context')('context:all'), { page: 'sales', params: { tab: 'settings', view: 'company-context' }, inline: true });
  assert.equal(reg.openerFor('nothing'), null);
  assert.deepEqual(reg.openerFor('employers')('e1'), { page: 'sales', params: { tab: 'pipeline', view: 'companies', open: 'employer-e1' } });
});

test('scout-v2 Stage 3 re-run: a call note rides at 600 chars in the call_notes read, for 3 notes or the tool\'s most (10)', async () => {
  const long = 'Pilot scope and the next steps. '.repeat(40);
  const sb = fakeSupabase({ sales_call_notes: Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, business_id: A, title: `Note ${i}`, call_date: '2026-11-03', text: long, accepted_at: '2026-11-03T20:00:00Z' })) });
  for (const limit of [3, 10]) {
    const r = await tool('call_notes').run(sb, toolCtx('2026-11-06'), { limit });
    const notes = r.items.filter(i => !/not read yet/.test(i.text));
    assert.equal(notes.length, limit); assert.equal(r.total, limit);
    for (const note of notes) { const body = note.text.split(' · ').slice(2).join(' · '); assert.ok(body.length <= 600 && body.length > 560, `${limit} notes -> ${body.length} chars`); }
  }
});

// FIX scout-ask-routing-v1
test('A2: people { visiting_only } lists people whose company visited or who were identified in the window, hottest first, with the heat band as a filter; engaged filters by the flag; every tool declares an example', async () => {
  assert.ok(salesTools.every(t => typeof t.example === 'string' && t.example.length > 5));
  const today = '2026-11-09';
  const person = (key, name, co, heat, heat_band, extra = {}) => ({ key, name, title: 'VP', company: co ? { name: co, stage: 'contacted' } : null, source: 'Apollo sequence', emails: { sent: 1, opened: 1, clicked: 0, replied: 0 }, heat, heat_band, last_email: null, visits: null, identified_at: null, buyer: false, ...extra });
  const rows = [
    person('prospect:a', 'Ann Hot', 'Cloudflare', 46, 'hot', { visits: { visits_7d: 1, last_visit: '2026-11-07', seen_to: '2026-11-08' } }),
    person('person:b', 'Bo Identified', 'Berklee', 17, 'warm', { identified_at: '2026-11-08' }),
    person('prospect:c', 'Cy Replied', 'Solidcore', 108, 'warm', { emails: { sent: 1, opened: 4, clicked: 0, replied: 1 } }),
    person('prospect:d', 'Di Warm', 'Hilton', 12, 'warm', { visits: { visits_7d: 10, last_visit: '2026-11-06', seen_to: '2026-11-08' } }),
    person('person:e', 'Ed Old', 'Acme', 5, 'cold', { identified_at: '2026-10-01' }),
  ];
  const calls = [];
  salesReads.peopleActivity = async (sb, businessId, opts) => { calls.push(opts); return { status: 200, body: { rows } }; };
  const c = toolCtx(today);
  const run = args => tool('people').run(null, c, args);
  const listed = r => r.items.filter(i => !i.quiet);
  const all = await run({ visiting_only: true });
  assert.deepEqual(calls.at(-1), { window: '7', now: c.now });
  assert.equal(all.read, 'people by heat (window 7) · 3 of 3');
  assert.equal(all.items[0].text, 'people by heat, window 7 days · only people whose company was on the site or who were identified there · 3 match: 1 hot · 2 warm · 0 cold');
  assert.deepEqual(listed(all).map(i => i.title), ['Ann Hot', 'Bo Identified', 'Di Warm'], 'visited or identified in the window, by heat, every band; the replied-only and the old identified stay out');
  assert.match(listed(all)[0].text, /^Ann Hot · VP · Cloudflare \(contacted\) · Apollo sequence · 1 sent · 1 opened · 0 clicked · 0 replied · heat 46 hot · company 1 page views 7 d · last 2026-11-07$/);
  assert.match(listed(all)[1].text, /identified on the site 2026-11-08$/);
  const warm = await run({ visiting_only: true, heat: 'warm' });
  assert.deepEqual(listed(warm).map(i => i.title), ['Bo Identified', 'Di Warm']);
  await run({ visiting_only: true, window: '30' });
  assert.deepEqual(calls.at(-1), { window: '30', now: c.now });
  // without visiting_only the read is everyone, all time; "replied" filters by the flag, never by a word
  const replied = await run({ engaged: 'replied' });
  assert.deepEqual(calls.at(-1), { window: 'all', now: c.now });
  assert.deepEqual(listed(replied).map(i => i.title), ['Cy Replied']);
});

test('email-funnel-v1 F7: email_to_site reads the funnel route alone and the items carry the route\'s numbers to the digit; email_pulse reads the pulse and sources_funnel the sources; the glossary carries the two definitions', async () => {
  const sb = seed();
  const calls = [];
  const stub = (name, out) => async (...a) => { calls.push([name, a]); return out; };
  const w = (key, from, to) => ({ key, from, to, delivered: 56, human_opens: 3, human_clicks: 1, companies_visited: 2, people_identified: 1, replies: 0, meetings: 1, people_emailed: 56, companies_emailed: 27, companies_no_record: 20, company_rate: { n: 2, d: 27, rate: 2 / 27 }, person_rate: { n: 1, d: 56, rate: 1 / 56 }, companies_visited_names: ['Hilton', 'Equifax'] });
  const body = { status: 200, body: { today: '2026-11-06', since: '2026-10-26', ready: true, wording: { company: 'Company rate: c.', person: 'Person rate: p.', cohort: 'of emails sent that day/week, so far', since: 'The funnel starts Oct 26, the first day website visits were tracked.' }, windows: { yesterday: w('yesterday', '2026-11-05', '2026-11-05'), '7d': w('7d', '2026-10-31', '2026-11-06'), '30d': w('30d', '2026-10-08', '2026-11-06') } } };
  salesReads.loadFunnel = stub('loadFunnel', body);
  salesReads.loadPulse = stub('loadPulse', { delivered: 1 });
  salesReads.sourcesFunnel = stub('sourcesFunnel', { status: 200, body: { totals: { targets: 1 }, by_rep: [], by_partner: [] } });
  const reg = createRegistry(); await register(reg);
  const c = await pack(sb, reg, [['email_to_site', {}]]);
  assert.deepEqual(calls.map(x => x[0]), ['loadFunnel']);
  assert.deepEqual(calls[0][1][2].windows, ['yesterday', '7d', '30d']);
  assert.equal(c.stats.reads[0], 'email to site · yesterday, 7 d, 30 d');
  assert.equal(c.lines[0], 'SECTION Email to site');
  assert.match(c.lines[1], /^\[r1\] email to site yesterday \(2026-11-05 → 2026-11-05\) · company rate 7\.4 % = 2 of 27 companies emailed visited the site in the window \(20 without a record\) · person rate 1\.8 % = 1 of 56 people emailed were identified on the site · of 56 emails delivered, so far: 3 human opens · 1 clicks · 0 replies · 1 meetings booked · visited: Hilton, Equifax/);
  assert.match(c.lines[4], /^\[r4\] Company rate: c\. Person rate: p\. The funnel starts Oct 26/);
  assert.equal(c.lines.length, 5); assert.equal(c.stats.dropped_pii, 0);
  assert.ok(c.lines.every(l => !hasPii(l)));
  calls.length = 0;
  const pulse = await pack(sb, reg, [['email_pulse', { period: 'month' }]]);
  assert.deepEqual(calls.map(x => x[0]), ['loadPulse']); assert.deepEqual(calls[0][1][2], { period: 'month' });
  assert.equal(pulse.lines[1], '[r1] pulse month · delivered = 1');
  calls.length = 0;
  const sources = await pack(sb, reg, [['sources_funnel', {}]]);
  assert.deepEqual(calls.map(x => x[0]), ['sourcesFunnel']);
  assert.equal(sources.lines[1], '[r1] funnel totals · targets 1');
  const g = await glossary(sb, { businessId: A });
  const line = g.lines.find(l => l.startsWith('Email → site'));
  assert.ok(line && line.includes('Company rate:') && line.includes('Person rate:') && line.includes('of emails sent that day/week, so far') && line.includes('The funnel starts Oct 26'));
  assert.equal(reg.modules[0].tools.find(t => t.name === 'email_to_site').example, "what's our email to site rate");
});

test('todo-events-v1 choice 6: Scout search leaves out an open to-do while it is snoozed (the one rule) and finds it again after', async () => {
  const sb = seed();
  const find = async today => (await by('todos').search(sb, { ...ctx(sb, 'hilton'), today })).map(t => t.id);
  assert.deepEqual(await find('2026-11-06'), [u('6')]);
  sb.db.sales_week_goals.find(g => g.id === u('6')).snooze_until = '2026-11-13';
  assert.deepEqual(await find('2026-11-06'), []);
  assert.deepEqual(await find('2026-11-13'), [u('6')]);
});
