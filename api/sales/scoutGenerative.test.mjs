// The agenda tool and its read set (the window, whose it is, the caps), the agenda through the ask route as a planned
// tool with its sections, the never-invent guard on a synthesis answer, the Try phrasings by overlap, one ask counted,
// the SYSTEM wording. fakeSupabase + stubbed reads + a fake model that plans the agenda: 0 Claude, 0 Apollo, no writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { createRegistry } from '../scout/registry.js';
import { parseAsk, mergeVocab } from '../scout/retrieve.js';
import { tryChips } from '../scout/tools.js';
import { ask, askDeps, asksToday, SYSTEM, unsourcedNumbers, CALL_TYPE } from '../scout/ask.js';
import { fakeModel } from '../scout/testing/fakeModel.mjs';
import { salesTools, salesReads, agendaRead, AGENDA_CAPS } from './scoutTools.js';
import { VOCABULARY } from './scoutEntities.js';
import { hasPii } from './scrubText.js';

const B = 'aaaaaaaa-0000-4000-8000-000000000001';
const ANA = 'u-ana', BO = 'u-bo';
const TODAY = '2026-11-23'; // a Monday
const NOW = Date.parse('2026-11-23T18:00:00Z');
const auth = { user: { id: ANA, name: 'Ana' }, isPlatformOwner: false, roles: new Map([[B, 'member']]) };
const vocab = mergeVocab([VOCABULARY, { members: [{ id: ANA, name: 'Ana Member' }, { id: BO, name: 'Bo Member' }] }]);

// ── the reads the agenda imports, as the screens' own functions would answer
const todo = (id, text, due, owner = ANA, company = null, extra = {}) => ({ key: `todo:${id}`, kind: 'todo', id, text, due, overdue: !!due && due < TODAY, owner_user_id: owner, company, person: null, verb: 'next_steps', group: 'due', ...extra });
const CF = { type: 'employer', id: 'e1', name: 'Cloudflare' };
const ROWS = [
  todo('t1', 'Send Cloudflare the pilot terms', '2026-11-30', ANA, CF), todo('t2', 'Call the Hilton benefits lead', '2026-12-01', ANA), todo('t3', 'Draft the broker one-pager', '2026-12-01', BO),
  todo('t4', 'Chase the signed order form', '2026-11-18', ANA, CF), todo('t5', 'Update the pricing deck', '2026-11-25', ANA), todo('t6', 'No date on this one', null, ANA),
  todo('t7', 'Answer Dana about the rollout', '2026-12-03', ANA, CF, { group: 'reply' }),
];
const REVIEW = { key: 'review:n1', kind: 'review', id: 'n1', note_id: 'n1', text: 'Review the Seif call', call_date: '2026-11-20', group: 'due', owner_user_id: ANA };
const REPLY = { key: 'reply:prospect:p9', kind: 'reply', id: null, text: 'Reply to Lee Stone', company: { type: 'partner', id: 'g1', name: 'Marriott' }, person: { key: 'prospect:p9', name: 'Lee Stone' }, replied_at: '2026-11-21T10:00:00Z', reply_class: 'interested', group: 'reply', owner_user_id: ANA };
const viewFor = owner => {
  const mine = r => !owner || r.owner_user_id === owner;
  const rows = [...ROWS, REVIEW, REPLY].filter(mine);
  return { view: { groups: ['due', 'top', 'visited', 'reply', 'rest'].map(id => ({ id, rows: rows.filter(r => r.group === id) })), strip: [{ slot: 1, id: 'c1', todo_id: 't5', text: 'Update the pricing deck', company: null, due: '2026-11-25', status: 'open' }, { slot: 2, id: 'c2', todo_id: null, text: 'Book three partner calls', company: null, due: null, status: 'open' }],
    counts: { overdue: rows.filter(r => r.overdue).length }, today: TODAY } };
};
const top = (id, name, band, pin, next) => ({ type: 'employer', id, name, stage: 'contacted', owner: 'Ana', score: 80, band, rank: 1, groups: { heat: 30, fit: 20, impact: 20, recency: 10, pin: 0 }, why: { full: '900 employees · 6 page views this week' }, pin, next });
const TOP = [top('e1', 'Cloudflare', 'P1', { held: false, level: 1, days_left: 21 }, { text: 'Send the pilot terms', due: '2026-11-30' }), top('e2', 'Hilton', 'P2', { held: false, level: 1, days_left: 9 }, null), top('e3', 'Gusto', 'P1', null, null), top('e4', 'Zapier', 'P3', null, null)];
const metric = (key, name, group, source, unit, to_date, goal, nextGoal, extra = {}) => ({ key, name, group, source, unit, kind: 'flow', direction: 'up', this_week: { to_date, goal, progress: goal ? to_date / goal : null, pace: unit === 'count' ? to_date * 7 : null, delta: null, same_point_last_week: null }, last_week: null, series: [], next_week: { week_start: '2026-11-30', goal: nextGoal }, ...extra });
const WEEKLY = { week_start: '2026-11-23', elapsed: { days: 1 }, wording: {}, metrics: [metric('delivered', 'Delivered', 'Outbound', 'Apollo', 'count', 40, 400, 450), metric('replies', 'Replies', 'Outbound', 'Apollo', 'count', 2, null, 12), metric('human_open_rate', 'Human open rate', 'Outbound', 'Apollo', 'rate', 0.21, null, null), metric('total_in_sequence', 'In sequence', 'Outbound', 'Apollo', 'count', 300, 500, 500, { context: true })] };
const calls = [];
const stubReads = () => {
  calls.length = 0;
  salesReads.loadToday = async (sb, b, o = {}) => { calls.push(['today', o.filter?.owner || null, !!o.reviews]); return viewFor(o.filter?.owner || null); };
  salesReads.topTargets = async (sb, b, q) => { calls.push(['top', q.owner || null]); return { status: 200, body: { rows: TOP } }; };
  salesReads.loadWeekly = async (sb, b, o = {}) => { calls.push(['weekly', o.weeks]); return { status: 200, body: WEEKLY }; };
  salesReads.listScores = async () => ({ status: 200, body: { rows: [{ type: 'employer', id: 'e1', name: 'Cloudflare', score: 80, band: 'P1', touches: 3, last_touch_at: '2026-11-20T10:00:00Z', last_touch_channel: 'email', owner: 'Ana' }] } });
};
const ctx = () => ({ businessId: B, auth, today: TODAY, now: NOW, shared: {}, names: null, vocab, entities: [] });
const sb = () => fakeSupabase({ businesses: [{ id: B, name: 'Alpha', features: { goals_sales: true } }], business_members: [{ business_id: B, user_id: ANA, name: 'Ana Member', role: 'member' }, { business_id: B, user_id: BO, name: 'Bo Member', role: 'member' }], sales_call_notes: [{ id: 'n0', business_id: B, title: 'Hilton intro', call_date: '2026-11-19', text: 'Talked about the pilot.', accepted_at: '2026-11-19T20:00:00Z' }], business_anthropic_usage: [] });

const agenda = salesTools.find(t => t.name === 'agenda');
const NEXT_WEEK = { from: '2026-11-30', to: '2026-12-06' };

test('the time phrase a question carries is a hint with its dates: next week (Mon-Sun), this week, today, tomorrow, a weekday (today when today is that day); none when nothing is said', () => {
  const w = q => { const x = parseAsk(q, vocab, { today: TODAY }); return [x.since, x.until]; };
  assert.deepEqual(w("what's on the agenda for next week"), ['2026-11-30', '2026-12-06']);
  assert.deepEqual(w('what should I focus on this week'), ['2026-11-23', '2026-11-29']);
  assert.deepEqual(w('my plan for today'), ['2026-11-23', '2026-11-23']);
  assert.deepEqual(w('plan for tomorrow'), ['2026-11-24', '2026-11-24']);
  assert.deepEqual(w('my plan for Monday'), ['2026-11-23', '2026-11-23'], 'today is Monday');
  assert.deepEqual(w('my plan for thursday'), ['2026-11-26', '2026-11-26']);
  assert.deepEqual(w('catch me up'), [null, null]);
  assert.deepEqual(parseAsk('Bo plan for next week', vocab, { today: TODAY }).member, { id: BO, name: 'Bo' });
});

test('G1 + G5 + G6: the agenda is ONE request over three imported reads - replies owed, due by day in the window, the late ones, the undated ones, pinned + P1 with their next step, the five, this and next week\'s goals, calls to review; owner "me" is mine, "team" the team, a first name that member; no calendar read is said', async () => {
  stubReads();
  const run = args => agenda.run(sb(), ctx(), args);
  const r = await run({ owner: 'me', ...NEXT_WEEK });
  assert.deepEqual(calls, [['today', ANA, true], ['top', ANA], ['weekly', 2]], 'three reads, once each, the caller\'s own; two weeks of goals');
  assert.equal(r.read, 'agenda 2026-11-30 to 2026-12-06 (mine) · to-dos · top targets · weekly goals · no calendar read');
  const head = r.items[0];
  assert.equal(head.text, 'AGENDA · window: Mon 2026-11-30, Tue 2026-12-01, Wed 2026-12-02, Thu 2026-12-03, Fri 2026-12-04, Sat 2026-12-05, Sun 2026-12-06 · today is Mon 2026-11-23 · scope mine · open to-dos 6 · due in the window 3 · late, due before the window 2 · with no date 1 · 3 pinned or P1 companies · 1 calls waiting for review · 2 replies owed · no calendar read: meetings are not in this context');
  assert.equal(head.quiet, true);
  const by = g => r.items.filter(i => i.group === g);
  assert.deepEqual([...new Set(r.items.slice(1).map(i => i.group))], ['Replies owed', 'Due', 'Late', 'No date', 'Pinned and P1', "This week's five", 'Goals', 'Calls to review']);
  assert.deepEqual(by('Due').map(i => i.text), ['Send Cloudflare the pilot terms · open to-do · due Mon 2026-11-30 · mine · company Cloudflare', 'Call the Hilton benefits lead · open to-do · due Tue 2026-12-01 · mine', 'Answer Dana about the rollout · open to-do · due Thu 2026-12-03 · mine · company Cloudflare']);
  assert.deepEqual(by('Due')[0].row, { kind: 'task', id: 't1', text: 'Send Cloudflare the pilot terms', due: '2026-11-30', overdue: false, owner: 'mine', owner_user_id: ANA, link: { entity: 'employers', type: 'employer', id: 'e1', name: 'Cloudflare' }, verb: 'next_steps', steps: null });
  assert.deepEqual(by('Late').map(i => i.text), ['Update the pricing deck · open to-do · due Wed 2026-11-25 · mine', 'Chase the signed order form · open to-do · due Wed 2026-11-18, overdue · mine · company Cloudflare'], 'due before the window, the most recently due first');
  assert.deepEqual(by('No date').map(i => i.text), ['No date on this one · open to-do · no date · mine']);
  assert.deepEqual(by("This week's five").map(i => [i.entity, i.id]), [['todos', 't5'], ['agenda', 'five:c2']]);
  assert.deepEqual(by('Pinned and P1').map(i => i.title), ['Cloudflare', 'Hilton', 'Gusto']);
  assert.match(by('Pinned and P1')[0].text, / · next step: Send the pilot terms, due Mon 2026-11-30$/); assert.match(by('Pinned and P1')[2].text, / · no next step set$/);
  assert.deepEqual(by('Goals').map(i => i.text), [
    "Delivered (Outbound) · this week (Nov 23–29) to date: 40 · this week's goal 400, 10 % of it · on pace for about 280 by Sunday · next week's (Nov 30–Dec 6) goal 450",
    "Replies (Outbound) · this week (Nov 23–29) to date: 2 · no goal typed for this week · on pace for about 14 by Sunday · next week's (Nov 30–Dec 6) goal 12",
  ], 'only rows with a typed goal this week or next; a context row never');
  assert.deepEqual(by('Calls to review').map(i => i.text), ['Review the Seif call · call 2026-11-20 · unreviewed']);
  assert.deepEqual(by('Replies owed').map(i => [i.entity, i.title]), [['todos', 'Answer Dana about the rollout'], ['people', 'Lee Stone']]);
  assert.match(by('Replies owed')[1].text, /^Reply to Lee Stone · company Marriott · they replied 2026-11-21 · reply read as interested · no to-do answers it yet$/);
  for (const i of r.items) assert.ok(!hasPii(i.text), i.text);
  // with no dates the window is today and the 6 days after: a to-do already late is listed apart from the week's
  stubReads(); const week = await run({ owner: 'me' });
  assert.match(week.read, /^agenda 2026-11-23 to 2026-11-29 \(mine\)/);
  assert.deepEqual(week.items.filter(i => i.group === 'Due').map(i => i.id), ['t5']); assert.deepEqual(week.items.filter(i => i.group === 'Late').map(i => i.id), ['t4']);
  // G5
  stubReads(); const team = await run({ owner: 'team', ...NEXT_WEEK });
  assert.deepEqual(calls.map(c => c[1] ?? null), [null, null, 2]); assert.match(team.items[0].text, /scope the whole team/); assert.ok(team.items.some(i => i.id === 't3'), "Bo's to-do is in the team's week");
  stubReads(); const none = await run(NEXT_WEEK); assert.equal(calls[0][1], null, 'no owner is the team'); assert.match(none.read, /\(the whole team\)/);
  stubReads(); const bo = await run({ owner: 'Bo', ...NEXT_WEEK }); assert.deepEqual(calls[0], ['today', BO, true]); assert.match(bo.items[0].text, /scope Bo's/);
});

test('the agenda caps: what is listed is capped per group and the head line counts all of them', async () => {
  stubReads();
  assert.deepEqual(AGENDA_CAPS, { replies: 5, due: 10, late: 8, undated: 6, pins: 8, five: 5, calls: 3 });
  const many = Array.from({ length: 30 }, (_, i) => todo(`m${i}`, `Thing ${i}`, '2026-11-24'));
  salesReads.loadToday = async () => ({ view: { groups: [{ id: 'due', rows: many }, { id: 'reply', rows: [] }], strip: [], counts: { overdue: 0 } } });
  const capped = await agendaRead(sb(), ctx(), { from: TODAY, to: '2026-11-29', whose: ANA });
  assert.equal(capped.items.filter(i => i.group === 'Due').length, 10); assert.match(capped.head.text, / · open to-dos 30 · due in the window 30, the 10 first listed · /);
  const tight = await agendaRead(sb(), ctx(), { from: TODAY, to: '2026-11-29', whose: ANA, caps: { ...AGENDA_CAPS, due: 20 } });
  assert.equal(tight.items.filter(i => i.group === 'Due').length, 20); assert.match(tight.head.text, /due in the window 30, the 20 first listed/);
  assert.deepEqual(capped.counts, { todos: 30, due: 30, late: 0, undated: 0, five: 0, pins: 3, goals: 2, calls: 0, replies: 0 });
});

// ── through the ask route, with the sales tools registered on a stub registry
const registry = () => { const r = createRegistry(); r.register('sales', { appliesTo: b => !!b.features?.goals_sales, entities: [], openers: {}, tools: salesTools, vocabulary: VOCABULARY }); return r; };
const PLAN = [{ name: 'agenda', input: { owner: 'me', ...NEXT_WEEK } }];
const model = answer => (askDeps.callAnthropic = fakeModel({ plan: PLAN, answer, usage: { input_tokens: 2000, output_tokens: 200 } }));
const lab = (content, words) => (new RegExp(`\\[(r\\d+)\\] ${words}`).exec(content) || [])[1];

test('G1 + G3 + G6 through the route: the answer is the model\'s synthesis, the rows ride in their sections (Replies owed · Due · Late · No date · Pinned and P1 · This week\'s five · Goals · Calls to review) cited or not; every number traces; ONE answer call, one ask counted', async () => {
  stubReads();
  const db = sb();
  const fake = model(a => { const c = a.messages.at(-1).content; return `Monday: [${lab(c, 'Send Cloudflare the pilot terms')}] is the one dated item. Tuesday: [${lab(c, 'Call the Hilton benefits lead')}].\n\nGoals: Delivered is at 40 against 400 this week [${lab(c, 'Delivered \\(Outbound\\)')}], and next week's goal is 450. There are 2 late to-dos [r1].\n\nI'd push the pilot terms first: [${lab(c, 'Cloudflare · employer')}] is pinned with 21 d left. Meetings are not included: there is no calendar read.`; });
  const r = await ask(db, registry(), { auth, body: { q: "what's on the agenda for next week", scope: B }, now: NOW });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([fake.plans.length, fake.answers.length], [1, 1]); assert.equal(await asksToday(db, ANA, NOW), 1);
  assert.equal(fake.answers[0].callType, CALL_TYPE);
  assert.match(fake.plans[0].messages[0].content, /Time phrase "next week": 2026-11-30 to 2026-12-06\./);
  const content = fake.answers[0].messages.at(-1).content;
  assert.match(content, /SECTION Agenda · filters \{"owner":"me","from":"2026-11-30","to":"2026-12-06"\}\n\[r1\] AGENDA · window: Mon 2026-11-30/);
  assert.equal(r.body.context_stats.tools, 'agenda');
  assert.deepEqual(r.body.sections.map(s => [s.title, s.count]), [['Replies owed', 2], ['Due', 3], ['Late', 2], ['No date', 1], ['Pinned and P1', 3], ["This week's five", 2], ['Goals', 2], ['Calls to review', 1]]);
  const section = title => r.body.sections.find(s => s.title === title);
  assert.deepEqual(section('Due').rows.map(x => x.title), ['Send Cloudflare the pilot terms', 'Call the Hilton benefits lead', 'Answer Dana about the rollout']);
  assert.equal(section('Due').rows[0].row.kind, 'task'); assert.equal(section('Pinned and P1').rows[0].row.kind, 'company');
  assert.match(r.body.summary, /^Monday: Send Cloudflare the pilot terms is the one dated item\. Tuesday: Call the Hilton benefits lead\./);
  assert.match(r.body.summary, /I'd push the pilot terms first: Cloudflare is pinned with 21 d left\./);
  assert.match(r.body.summary, /Goals: Delivered is at 40 against 400 this week, and next week's goal is 450\. There are 2 late to-dos\./, 'a quiet row is cited without its title in the prose');
  assert.ok(!/Agenda window|· goal/.test(r.body.summary));
  assert.equal(r.body.read_line, 'Read: Agenda (15 rows)'); assert.ok(r.body.summary.endsWith(`\n\n${r.body.read_line}`) && r.body.answer_md.endsWith(`\n\n${r.body.read_line}`));
  assert.equal(r.body.unverified, undefined, 'a synthesis whose numbers are all in the context is clean'); assert.ok(!/Check:/.test(r.body.summary));
  assert.equal(r.body.try, undefined, 'a full answer offers no Try');
  // an invented number or date is named under the answer (the guard, on a synthesis)
  model(a => `Monday: [${lab(a.messages.at(-1).content, 'Send Cloudflare the pilot terms')}]. Delivered is at 40 of 400, up 37 % on last week, and Dec 17 is the deadline. I'd start with the 3 due items.`);
  const bad = await ask(db, registry(), { auth, body: { q: "what's on the agenda for next week", scope: B }, now: NOW });
  assert.deepEqual(bad.body.unverified, ['37 %', '17']);
  assert.ok(bad.body.summary.endsWith(`\n\nCheck: 37 %, 17 are not in what Scout read.\n\n${bad.body.read_line}`));
  askDeps.callAnthropic = null;
});

test('G3: the guard - a number must be written in the context or the question; a date\'s parts count; commas and leading zeros do not; a small bare count is the model\'s own counting', () => {
  const src = ['[r1] Delivered (Outbound) · this week (Nov 23–29) to date: 1,240 · goal 400, 35 % of it', '[r2] Send the terms · due Mon 2026-12-01 · score 80'];
  assert.deepEqual(unsourcedNumbers('Delivered is 1240 (35 %) against 400. Dec 1 is the day. Three items, 2 of them late, score 80.', src), []);
  assert.deepEqual(unsourcedNumbers('That is 310 % of goal, about $5,000, by Dec 7 or the 14th; 60 delivered.', src), ['310 %', '$5,000', '7', '14', '60']);
  assert.deepEqual(unsourcedNumbers('In 15 minutes', [...src, 'what can I do in 15 minutes']), [], 'the question counts');
  assert.deepEqual(unsourcedNumbers('', src), []);
});

test('G4: a thin answer carries up to three Try phrasings - the examples of the tools the planner did not pick, nearest the question by the words shared; a full answer and a question that shares no word carry none', async () => {
  stubReads();
  const db = sb();
  const tools = new Map([{ name: 'a', example: 'my top targets', description: 'The ranking of companies.' }, { name: 'b', example: 'who visited yesterday', description: 'Companies on the site.' }, { name: 'c', example: 'show me my open tasks', description: 'Open to-dos.' }, { name: 'weekly', example: 'how are we pacing this week', title: 'Weekly funnel', description: 'The week against its goals.' }, { name: 'quiet', description: 'No example, never offered: pacing.' }].map(t => [t.name, t]));
  assert.deepEqual(tryChips('is our pacing fine against the goals', tools), ['how are we pacing this week'], 'only a tool that shares a word');
  assert.deepEqual(tryChips('is our pacing this week near the top of the site', tools), ['how are we pacing this week', 'my top targets', 'who visited yesterday'], 'most shared words first, then the list order');
  assert.deepEqual(tryChips('is our pacing this week near the top of the site', tools, ['weekly']), ['my top targets', 'who visited yesterday'], 'never a tool already planned');
  assert.deepEqual(tryChips('zzz', tools), []);
  model('Nothing is due.');
  const q = 'what do we know about the plan and the tasks';
  const thin = await ask(db, registry(), { auth, body: { q, scope: B }, now: NOW });
  assert.equal(thin.body.context_stats.tools, 'agenda');
  assert.equal(thin.body.try.length, 3);
  assert.deepEqual(thin.body.try, tryChips(q, new Map(salesTools.map(t => [t.name, t])), ['agenda']));
  assert.ok(!thin.body.try.includes(agenda.example) && thin.body.try.every(e => salesTools.some(t => t.example === e)));
  askDeps.callAnthropic = null;
});

test('G2 + G3: SYSTEM - facts only from the context and cited, judgement is Scout\'s and marked; a missing part is said in one line and the rest answered, never a shrug; the agenda synthesis is asked for', () => {
  assert.ok(SYSTEM.includes('Every FACT (a record, a number, a date, a name) comes only from the CONTEXT lines in the user message and is cited; your reasoning, grouping, ordering and recommendations are yours: say them plainly, as judgement, not as fact.'));
  assert.ok(SYSTEM.includes('When the context does not hold a part of what was asked (a line says something is not on file, or a read could not be made), say that in ONE line, then answer from the rows that are there.'));
  assert.ok(SYSTEM.includes('A recommendation line starts with "I\'d" or "Suggestion:"'));
  assert.ok(SYSTEM.includes('When a context line starts with "AGENDA", answer with a synthesis'));
  assert.ok(!SYSTEM.includes('Answer ONLY from the CONTEXT') && !SYSTEM.includes('that nothing in it answers the question') && !SYSTEM.includes('No specific read matched'));
  assert.ok(SYSTEM.includes('Never invent a record, a number, a date or a contact detail.'), 'the never-invent line stays');
});
