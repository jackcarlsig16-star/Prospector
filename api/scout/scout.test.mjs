// Core Scout on fakeSupabase with a stub module (the registry names no workspace): scoping on search and on the tools
// an ask may run, the hasPii drop + count, the tool-line and pack caps, the hints a question gives the planner, ref
// resolution, the plan call + the answer call with their usage rows, the daily cap. The planner is a fake model: each
// test says which tools it picks. 0 Claude, 0 Apollo, no writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from '../sales/testing/fakeSupabase.mjs';
import { createRegistry, scopedBusinesses } from './registry.js';
import { parseAsk, mergeVocab, prepare, buildPack, PACK_MAX } from './retrieve.js';
import { runTool, TOOL_LINES } from './tools.js';
import { PLAN_CALL_TYPE } from './plan.js';
import { search, PER_GROUP, TOTAL } from './search.js';
import { ask, askDeps, resolveRefs, DAILY_CAP, MAX_TOKENS, CALL_TYPE, SYSTEM, LIST_MAX } from './ask.js';
import { fakeModel } from './testing/fakeModel.mjs';
import { MODELS } from '../../src/config/models.js';

const A = 'aaaaaaaa-0000-4000-8000-000000000001', B = 'bbbbbbbb-0000-4000-8000-000000000002', C = 'cccccccc-0000-4000-8000-000000000003';
const member = { user: { id: 'u-ana', name: 'Ana' }, isPlatformOwner: false, roles: new Map([[A, 'member']]) };
const owner = { user: { id: 'u-jack', name: 'Jack' }, isPlatformOwner: true, roles: new Map() };
const businesses = [{ id: A, name: 'Alpha', features: { goals_sales: true } }, { id: B, name: 'Beta', features: { goals_sales: true } }, { id: C, name: 'Gamma', features: { other_module: true } }];
// The item a pack made of a record / the [rN] label of the line in the prompt that carries a text / a pack's record lines.
const byRec = (ctx, ref) => [...ctx.items.values()].find(i => `${i.entity}:${i.id}` === ref);
const records = ctx => ctx.lines.filter(l => l.startsWith('['));
const labelIn = (content, text) => (new RegExp(`\\[(r\\d+)\\] ${text}`).exec(content) || [])[1];
const thing = (business_id, i, extra = {}) => ({ id: `t-${business_id.slice(0, 1)}-${i}`, business_id, name: `Thing ${i} of ${business_id.slice(0, 1)}`, note: `note ${i}`, updated_at: `2026-11-0${(i % 5) + 1}T10:00:00Z`, ...extra });

// A stub module: one entity over a `things` table and one tool that lists them.
function stubModule(flag = 'goals_sales', entity = 'things') {
  return {
    appliesTo: b => !!b.features?.[flag],
    vocabulary: { entities: { [entity]: ['thing', 'things'] }, bands: { hot: 'P1' }, sources: { brad: 'upside' } },
    entities: [{ entity, label: 'Things', open: id => ({ page: 'sales', params: { tab: 'pipeline', open: `thing-${id}` } }),
      async search(sb, { businessId, q, limit }) { const { data } = await sb.from('things').select('id, name, note, updated_at').eq('business_id', businessId).or(`name.ilike.%${q}%,note.ilike.%${q}%`).limit(limit); return data.map(r => ({ id: r.id, title: r.name, subtitle: r.note, date: r.updated_at.slice(0, 10), text: `${r.name} · ${r.note}` })); } }],
    tools: [{ name: 'list_things', title: 'Things', example: 'list the things', description: 'Every thing in the workspace.', input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
      async run(sb, { businessId }) { const { data } = await sb.from('things').select('id, name, note').eq('business_id', businessId); return { read: 'things list', items: data.map(r => ({ entity, id: r.id, title: r.name, text: `${r.name} · ${r.note}` })) }; } }],
    glossary: async (sb, { business }) => ({ lines: [`Band words for ${business.name}`], vocabulary: { sources: { brad: 'upside' } } }),
  };
}
const registryWith = (...mods) => { const r = createRegistry(); mods.forEach(([n, m]) => r.register(n, m)); return r; };
const LIST = [{ name: 'list_things', input: {} }];
// What the answer call would be given: the planned tools run over the workspaces in scope, then packed.
async function packOf(sb, reg, { auth, scope, calls = LIST }) {
  const pre = await prepare(sb, reg, { auth, scope });
  const shared = new Map();
  const base = { auth, today: pre.today, now: Date.now(), names: pre.names, vocab: pre.vocab, sharedFor: id => shared.get(id) || shared.set(id, {}).get(id) };
  const results = [];
  for (const c of calls) results.push(await runTool(sb, pre.tools.get(c.name), c.input, base, { many: pre.many }));
  return { pre, results, ...buildPack(results, reg, { many: pre.many }) };
}
const seed = (extra = {}) => fakeSupabase({ businesses, things: [...Array.from({ length: 5 }, (_, i) => thing(A, i)), ...Array.from({ length: 5 }, (_, i) => thing(B, i))], business_anthropic_usage: [], ...extra });

test('scoping: a member of A sees 0 rows from B on search and in a tool\'s rows; scope B is refused; the platform owner sees both with workspace tags', async () => {
  const sb = seed(), reg = registryWith(['stub', stubModule()]);
  const s = await search(sb, reg, { auth: member, q: 'thing', scope: 'all' });
  assert.equal(s.groups.length, 1);
  assert.ok(s.groups[0].items.every(i => i.workspace_id === A && i.workspace_name === 'Alpha'));
  assert.equal(s.groups[0].items.filter(i => i.id.startsWith('t-b')).length, 0);
  await assert.rejects(() => search(sb, reg, { auth: member, q: 'thing', scope: B }), /not in that workspace/);
  await assert.rejects(() => prepare(sb, reg, { auth: member, scope: B }), /not in that workspace/);
  const c = await packOf(sb, reg, { auth: member, scope: 'all' });
  assert.ok(records(c).length === 5 && records(c).every(l => / of a/.test(l)) && !c.pack.includes('workspace'));
  assert.deepEqual([c.pre.many, c.pre.businesses.map(b => b.name), [...c.pre.tools.keys()]], [false, ['Alpha'], ['list_things']]);
  const o = await search(sb, reg, { auth: owner, q: 'thing', scope: 'all' });
  assert.deepEqual([...new Set(o.groups[0].items.map(i => i.workspace_name))].sort(), ['Alpha', 'Beta']);
  const oc = await packOf(sb, reg, { auth: owner, scope: 'all' });
  assert.equal(records(oc).length, 10);
  assert.ok(records(oc).some(l => l.endsWith(' · workspace Alpha')) && records(oc).some(l => l.endsWith(' · workspace Beta')));
  assert.deepEqual(oc.pre.per.map(p => p.b.name), ['Alpha', 'Beta'], 'the tool runs in the workspaces its module applies to');
  assert.deepEqual(oc.stats.reads, ['Alpha: things list + Beta: things list']);
  const scoped = await scopedBusinesses(sb, owner, 'all');
  assert.equal(scoped.length, 3);
  // The module applies by its own flag: a workspace on another module's flag gets no entities from a goals_sales module.
  assert.equal(reg.entitiesFor(scoped.find(b => b.id === C)).length, 0);
});

test('search: at most 8 per group and 40 in all, ordered by the registry, with openers; under 2 chars returns nothing', async () => {
  const groups = Array.from({ length: 6 }, (_, g) => [`m${g}`, stubModule('goals_sales', `kind${g}`)]);
  const sb = seed({ things: Array.from({ length: 50 }, (_, i) => thing(A, i)) });
  const s = await search(sb, registryWith(...groups), { auth: member, q: 'thing', scope: A });
  assert.equal(s.groups.length, 6);
  assert.ok(s.groups.every(g => g.items.length <= PER_GROUP));
  assert.equal(s.groups.reduce((n, g) => n + g.items.length, 0), TOTAL);
  assert.equal(s.groups[0].entity, 'kind0');
  assert.deepEqual(s.groups[0].items[0].open, { page: 'sales', params: { tab: 'pipeline', open: `thing-${s.groups[0].items[0].id}` } });
  assert.deepEqual((await search(sb, registryWith(...groups), { auth: member, q: 't', scope: A })).groups, []);
});

test('context: a line that trips hasPii is dropped and counted; a tool gives at most 40 lines and the pack stays under the cap, both counting what they cut; items carry openers', async () => {
  const many = Array.from({ length: 200 }, (_, i) => thing(A, i, { note: `a long note ${'x'.repeat(400)} ${i}` }));
  many[3].note = 'DM @ana on Slack';
  many[4].note = 'ping @sam first';
  many[5].note = 'call ana at ana@example.com or 312-555-0100';
  const sb = seed({ things: many });
  const c = await packOf(sb, registryWith(['stub', stubModule()]), { auth: member, scope: A });
  assert.equal(c.stats.dropped_pii, 2);
  assert.ok(!c.pack.includes('@') && !c.pack.includes('312-555') && c.pack.includes('[email removed]') && c.pack.includes('[number removed]'));
  assert.equal(c.results[0].items.length, TOOL_LINES);
  assert.ok(c.stats.chars <= PACK_MAX && c.pack.length <= PACK_MAX);
  assert.ok(c.stats.truncated > 0 && records(c).length + c.stats.truncated === TOOL_LINES && TOOL_LINES + c.results[0].cut + 2 === 200);
  assert.equal(c.lines[0], 'SECTION Things');
  assert.equal(c.lines.at(-1), `(${c.stats.truncated + c.results[0].cut} more rows of this read did not fit and are not shown)`);
  assert.deepEqual(c.stats.rows_by_entity, { things: records(c).length });
  assert.deepEqual(c.stats.reads, ['things list']);
  assert.deepEqual([c.stats.tools, c.parts[0].labels.length], ['list_things', records(c).length]);
  const first = byRec(c, 'things:t-a-0');
  assert.ok(records(c).every(l => /^\[r\d+\] /.test(l)) && c.lines.every(l => !l.includes('t-a-')));
  assert.deepEqual(first.open, { page: 'sales', params: { tab: 'pipeline', open: 'thing-t-a-0' } });
  assert.equal(first.workspace_name, 'Alpha');
  // A module with entities and no tool of its own still has one read to plan: the text search over its entities.
  const bare = stubModule(); bare.tools = [];
  const f = await packOf(sb, registryWith(['stub', bare]), { auth: member, scope: A, calls: [{ name: 'search_records', input: { q: 'thing 7' } }] });
  assert.deepEqual([...f.pre.tools.keys()], ['search_records']);
  assert.deepEqual(f.stats.reads, ['search "thing 7" · things 8']);
  assert.equal(f.lines[0], 'SECTION Search · filters {"q":"thing 7"}');
});

test('hints: "my open tasks", "notes from last week about Equifax", "who visited yesterday", a member\'s first name and a quoted name read as dates, names and "mine" - never as a read', async () => {
  const { VOCABULARY } = await import('../sales/scoutEntities.js');
  const vocab = mergeVocab([VOCABULARY, { sources: { brad: 'upside' }, members: [{ id: 'u-bo', name: 'Bo Member' }] }, { members: [{ id: 'u-bo', name: 'Bo Member' }] }]);
  assert.equal(vocab.sources.brad, 'upside'); assert.deepEqual(vocab.members, [{ id: 'u-bo', name: 'Bo Member' }]);
  const names = { find: t => (t.toLowerCase() === 'equifax' ? { type: 'employer', entity: 'employers', id: 'e1', name: 'Equifax' } : null), near: () => [] };
  const today = '2026-11-06';
  const a = parseAsk('show me my open tasks', vocab, { today, names });
  assert.deepEqual([a.mine, a.since, a.company, a.member], [true, null, [], null]);
  const b = parseAsk('notes from last week about equifax', vocab, { today, names });
  assert.deepEqual([b.since, b.until, b.since_kind, b.company, b.known.Equifax.id], ['2026-10-26', '2026-11-01', 'last week', ['Equifax'], 'e1']);
  assert.deepEqual(parseAsk('hot targets Brad referred, sorted by score', vocab, { today, names }).company, []);
  const d = parseAsk('who visited yesterday and are they in Prospector', vocab, { today, names });
  assert.deepEqual([d.since, d.until, d.since_kind], ['2026-11-05', '2026-11-05', 'yesterday']);
  const e = parseAsk('which partners did I touch this week', vocab, { today, names });
  assert.deepEqual([e.mine, e.since], [true, '2026-11-02']);
  assert.equal(parseAsk("I've got a hotel question about personal plans", vocab, { today, names }).mine, true, 'apostrophes go');
  const q = parseAsk('what do my notes say about "Mission Lane"', vocab, { today });
  assert.deepEqual([q.company, q.known['Mission Lane'].type], [['Mission Lane'], 'typed']);
  assert.deepEqual(parseAsk("bo's plan for Monday", vocab, { today, names }).member, { id: 'u-bo', name: 'Bo' });
  assert.deepEqual(Object.keys(a).sort(), ['company', 'known', 'member', 'mine', 'q', 'since', 'since_kind', 'until']);
});

test('hints: "show me" is not "mine"', () => {
  assert.equal(parseAsk('show me Mission Lane', mergeVocab([]), { today: '2026-11-06' }).mine, false);
});

test('refs: [rN] labels map back to their records - [r12] is record 12, never [r1] - one item each; a label standing in for a name becomes it, a label after the name just goes; unknown labels dropped', () => {
  const items = new Map(Array.from({ length: 12 }, (_, i) => [`r${i + 1}`, { entity: 'things', id: `id-${i + 1}`, title: `Thing ${i + 1}` }]));
  const r = resolveRefs('First [r12], then [r1] and [r2], again [r12]; not [r99] or [r1x].', items);
  assert.equal(r.answer_md, 'First Thing 12, then Thing 1 and Thing 2, again Thing 12; not or [r1x].');
  assert.deepEqual(r.items.map(i => i.id), ['id-12', 'id-1', 'id-2']);
  const named = resolveRefs('Thing 3 [r3] is late and Thing 4 [r4] is not.', items);
  assert.equal(named.answer_md, 'Thing 3 is late and Thing 4 is not.');
  assert.deepEqual(named.items.map(i => i.id), ['id-3', 'id-4']);
  const quiet = resolveRefs('One is late [r1].', new Map([['r1', { entity: 'things', id: 'head', title: 'Window', quiet: true }]]));
  assert.equal(quiet.answer_md, 'One is late.', 'a quiet item is cited, never printed');
});

test('ask: a plan call (FAST, the tools, tool_choice any, scout_plan) then one answer call with the server prompt, STANDARD, 1200 tokens, thinking off, callType scout_ask -> a usage row each, the plan beside the answer\'s; refs resolved; the glossary rides along; the Read line is the server\'s; 429 at the daily cap of answers; an answer with an address is withheld', async () => {
  const sb = seed(), reg = registryWith(['stub', stubModule()]);
  const cite = (...names) => args => { const c = args.messages.at(-1).content; return names.map(n => `[${labelIn(c, n)}]`); };
  let fake = askDeps.callAnthropic = fakeModel({ plan: LIST, usage: { input_tokens: 900, output_tokens: 120 }, answer: args => { const [one, zero] = cite('Thing 1 of a', 'Thing 0 of a')(args); return `Your things, newest first — ${one} then ${zero} and [r999].`; } });
  const r = await ask(sb, reg, { auth: member, body: { q: 'show me things', scope: A, thread: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] } });
  assert.equal(r.status, 200);
  assert.deepEqual([fake.calls.length, fake.plans.length, fake.answers.length], [2, 1, 1]);
  const plan = fake.plans[0], answer = fake.answers[0];
  assert.deepEqual([plan.callType, plan.model, plan.thinking, plan.tool_choice, plan.tools.map(t => t.name), plan.businessId, plan.userId], [PLAN_CALL_TYPE, MODELS.FAST, false, { type: 'any' }, ['list_things'], A, 'u-ana']);
  assert.ok(plan.messages[0].content.endsWith('Question: show me things') && plan.system[0].text.includes('Band words for Alpha'));
  assert.equal(answer.callType, CALL_TYPE); assert.equal(answer.max_tokens, MAX_TOKENS); assert.equal(answer.thinking, false); assert.equal(answer.model, MODELS.STANDARD);
  assert.equal(answer.businessId, A); assert.equal(answer.userId, 'u-ana'); assert.equal(answer.tools, undefined);
  assert.ok(answer.system.startsWith(SYSTEM) && answer.system.includes('Band words for Alpha'));
  assert.equal(answer.messages.length, 3);
  assert.ok(answer.messages[2].content.includes('CONTEXT (6 lines)') && answer.messages[2].content.includes('SECTION Things\n') && /\[r\d+\] Thing 0 of a · note 0/.test(answer.messages[2].content) && !answer.messages[2].content.includes('t-a-0') && answer.system.includes('like "Hilton [r3] is at contacted"'));
  assert.deepEqual(sb.db.business_anthropic_usage.map(u => u.call_type), ['scout_plan', 'scout_ask']);
  assert.deepEqual([sb.db.business_anthropic_usage[1].plan_json, sb.db.business_anthropic_usage[1].tools_run], [[{ round: 1, tool: 'list_things', args: {} }], ['list_things']]);
  assert.equal(r.body.read_line, 'Read: Things (5 rows)');
  assert.equal(r.body.answer_md, 'Your things, newest first - Thing 1 of a then Thing 0 of a and.\n\nRead: Things (5 rows)');
  assert.deepEqual(r.body.items.map(i => i.id), ['t-a-1', 't-a-0']);
  assert.equal(r.body.items[0].open.params.open, 'thing-t-a-1');
  assert.deepEqual(r.body.sections.map(x => [x.title, x.count, x.total, x.rows.map(i => i.id)]), [['Things', 2, 5, ['t-a-1', 't-a-0']]], 'one section per planned tool, holding what the answer cited');
  assert.deepEqual([r.body.usage.input_tokens, r.body.usage.plan.input_tokens, r.body.usage.answer.input_tokens, r.body.usage.plan_calls], [1800, 900, 900, 1]); assert.equal(typeof r.body.usage.cost_usd, 'number');
  assert.deepEqual(r.body.context_stats.reads, ['things list']);
  assert.deepEqual([r.body.context_stats.tools, r.body.context_stats.plan, r.body.context_stats.workspaces], ['list_things', [{ round: 1, tool: 'list_things', args: {} }], ['Alpha']]);
  assert.equal(r.body.cap.used, 1);
  // Scope all for a member: a null businessId on both usage rows, only A's rows in the context.
  const all = await ask(sb, reg, { auth: member, body: { q: 'show me things', scope: 'all' } });
  assert.equal(all.status, 200); assert.deepEqual([fake.plans[1].businessId, fake.answers[1].businessId], [null, null]); assert.ok(!fake.answers[1].messages[0].content.includes(' of b'));
  assert.equal(all.body.cap.used, 2, 'the plan rows are not asks');
  // The cap.
  const answered = () => sb.db.business_anthropic_usage.filter(u => u.call_type === 'scout_ask').length;
  while (answered() < DAILY_CAP) sb.db.business_anthropic_usage.push({ user_id: 'u-ana', call_type: 'scout_ask', created_at: new Date().toISOString() });
  const capped = await ask(sb, reg, { auth: member, body: { q: 'show me things', scope: A } });
  assert.equal(capped.status, 429); assert.equal(fake.calls.length, 4); assert.match(capped.body.error, /40 questions/);
  // Another user is not capped; an answer carrying an address is withheld.
  fake = askDeps.callAnthropic = fakeModel({ plan: LIST, answer: 'Write to jack@example.com about [r1]' });
  const w = await ask(sb, reg, { auth: owner, body: { q: 'show me things', scope: A } });
  assert.equal(w.status, 200); assert.equal(w.body.withheld, true); assert.ok(!/@/.test(w.body.answer_md)); assert.deepEqual(w.body.items, []); assert.deepEqual(w.body.sections, []);
  // An answer citing records is NOT withheld (the check reads the shown text, labels resolved).
  fake = askDeps.callAnthropic = fakeModel({ plan: LIST, answer: args => `Two: ${cite('Thing 1 of a')(args)[0]} and [r777].` });
  const ids = await ask(sb, reg, { auth: owner, body: { q: 'show me things', scope: A } });
  assert.equal(ids.body.withheld, false); assert.equal(ids.body.answer_md, 'Two: Thing 1 of a and.\n\nRead: Things (5 rows)'); assert.deepEqual(ids.body.items.map(i => i.id), ['t-a-1']);
  // The planner picked nothing it can run: the answer call is told nothing was read, and the Read line says so.
  fake = askDeps.callAnthropic = fakeModel({ plan: [{ name: 'no_such_tool', input: {} }], answer: 'Nothing on file answers this.' });
  const none = await ask(sb, reg, { auth: owner, body: { q: 'what is the weather', scope: A } });
  assert.deepEqual([none.status, none.body.context_stats.tools, none.body.read_line, none.body.sections], [200, 'none', 'Read: nothing', []]);
  assert.ok(fake.answers[0].messages.at(-1).content.endsWith('CONTEXT (0 lines):\n(nothing was read)'));
  // Validation and a foreign scope.
  assert.equal((await ask(sb, reg, { auth: owner, body: { q: 'x' } })).status, 400);
  assert.equal((await ask(sb, reg, { auth: member, body: { q: 'show me things', scope: B } })).status, 403);
  assert.equal((await ask(sb, reg, { auth: member, body: { q: 'show me things', scope: A, thread: [{ role: 'system', content: 'x' }] } })).status, 400);
  askDeps.callAnthropic = null;
});

test('list cap: the prompt names at most 15 in the prose; "+ n more (in the table): [r16] …" keeps its words and puts every label in the items; the prompt never sends the user to a screen', () => {
  assert.equal(LIST_MAX, 15);
  assert.ok(SYSTEM.includes('List at most 15 records in the prose') && SYSTEM.includes('+ n more (in the table): '));
  assert.ok(SYSTEM.includes('Never direct the user to a screen'));
  const items = new Map(Array.from({ length: 20 }, (_, i) => [`r${i + 1}`, { entity: 'todos', id: `t${i + 1}`, title: `Task ${i + 1}` }]));
  const prose = Array.from({ length: 15 }, (_, i) => `- [r${i + 1}] due soon`).join('\n');
  const r = resolveRefs(`Your open tasks, by due date:\n${prose}\n+ 5 more (in the table): [r16] [r17] [r18] [r19] [r20] [r99]`, items);
  assert.equal(r.items.length, 20);
  assert.deepEqual(r.items.map(i => i.id).slice(14), ['t15', 't16', 't17', 't18', 't19', 't20']);
  assert.ok(r.answer_md.endsWith('- Task 15 due soon\n+ 5 more (in the table)'));
  assert.ok(!/Task 1[6-9]|Task 20/.test(r.answer_md));
});

test('A4: no Scout file says "Huddle"', async () => {
  const fs = await import('fs'); const path = await import('path');
  const root = new URL('../../', import.meta.url).pathname;
  const dirs = ['api/scout', 'src/components/scout'].flatMap(d => fs.readdirSync(path.join(root, d)).filter(f => f.endsWith('.js')).map(f => `${d}/${f}`));
  const files = [...dirs, 'api/sales/scoutEntities.js', 'api/sales/scoutTools.js', 'api/sales/scoutImport.js', 'src/components/ScoutCommandBar.js', 'src/components/PersistentScout.js', 'src/utils/scoutLayers.js', 'src/utils/buildScoutContext.js', 'src/components/ledger/ScoutModal.js', 'src/components/salesAnalytics/tasks/ScoutUpload.js'];
  const hits = files.filter(f => /Huddle/.test(fs.readFileSync(path.join(root, f), 'utf8')));
  assert.deepEqual(hits, [], 'the Huddle was deleted by people-v2; Scout must not name it');
  assert.ok(files.length >= 15);
});
