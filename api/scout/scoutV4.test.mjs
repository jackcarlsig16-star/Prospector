// node --test api/scout/scoutV4.test.mjs
// scout-v4 Stage 1, core Scout on fakeSupabase with a stub module and a fake model (0 Claude, 0 Apollo, no live row):
// the tool runner (arguments checked against the schema, 40 lines of 700 chars, PII dropped, links stripped, a 6 s
// timeout -> needs_more, never a throw), the plan call (MODELS.FAST, tool_choice any, the cached prefix, at most 3
// tools, reads in parallel, one second round at most and only on a named follow-up, never a write tool), the pack and
// its sections, the answer's F-fixes (F1 the read line is the server's and a date beside a count is not a phone, F3
// the glossary sources a number, F4 a label is a citation, F7 a section's title is its tool's, F8 no link in the
// context), the Try chips, the stored ask with its guard and its retention sweep, the cached-input price, and the
// retired gate (parseAsk returns hints only; no intent, flag or split survives in the source).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fakeSupabase } from '../sales/testing/fakeSupabase.mjs';
import { fakeModel } from './testing/fakeModel.mjs';
import { createRegistry } from './registry.js';
import { cleanArgs, runTool, readWithin, toolsInScope, toolDefs, tryChips, emptyPills, publicRead, toolDeps, SEARCH_TOOL, TOOL_LINES, LINE_MAX, READ_TIMEOUT_MS, TOOL_TIMEOUT_MS } from './tools.js';
import { planAndRun, planSystem, planMessage, PLAN_SYSTEM, PLAN_CALL_TYPE, PLAN_MAX_TOKENS, PLAN_TOOLS_MAX } from './plan.js';
import * as retrieve from './retrieve.js';
import { ask, askDeps, resolveRefs, sectioned, readLine, SYSTEM, CALL_TYPE, DAILY_CAP } from './ask.js';
import { storeAsk, sweepAsks, textHasPii, ASKS_TABLE, RETENTION_DAYS_DEFAULT } from './asks.js';
import { hasPii } from '../sales/scrubText.js';
import { MODELS, estimateCostUsd, cachedInputPrice, inputTokens } from '../../src/config/models.js';

const { prepare, parseAsk, buildPack, PACK_MAX } = retrieve;
const A = 'aaaaaaaa-0000-4000-8000-000000000001', B = 'bbbbbbbb-0000-4000-8000-000000000002';
const ana = { user: { id: 'u-ana', name: 'Ana Lee' }, isPlatformOwner: false, roles: new Map([[A, 'member']]) };
const NOW = Date.parse('2026-12-14T18:00:00Z');
const obj = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const thing = (i, extra = {}) => ({ id: `t${i}`, business_id: A, name: `Thing ${i}`, note: `note ${i}`, ...extra });
const seed = (extra = {}) => fakeSupabase({ businesses: [{ id: A, name: 'Alpha', features: { goals_sales: true } }, { id: B, name: 'Beta', features: { other: true } }], things: [1, 2, 3, 4].map(i => thing(i)), business_anthropic_usage: [], [ASKS_TABLE]: [], sales_settings: [], ...extra });
const rowsOf = async (sb, table) => (await sb.from(table).select('*')).data;

// A stub module: a list read, a slow read, a read that throws, a resolver that names its follow-up, a brief.
const calls = [];
const listThings = { name: 'list_things', title: 'Things', example: 'show me the things on file', rule: 'Things in the order filed.', description: 'Lists the things on file.', input_schema: obj({ limit: { type: 'integer', minimum: 1, maximum: 40 }, kind: { type: 'string', enum: ['big', 'small'] }, only_open: { type: 'boolean' }, name: { type: 'string' } }),
  async run(sb, ctx, a) { calls.push(['list_things', a, Date.now()]); const { data } = await sb.from('things').select('id, name, note').eq('business_id', ctx.businessId); return { read: 'things list 0b2c4d6e-0000-4000-8000-000000000009', total: data.length, items: data.slice(0, a.limit || 100).map(r => ({ entity: 'things', id: r.id, title: r.name, text: `${r.name} · ${r.note}` })) }; } };
const stub = (extra = []) => ({ appliesTo: b => !!b.features?.goals_sales,
  entities: [{ entity: 'things', label: 'Things', open: id => ({ page: 'sales', params: { open: `thing-${id}` } }), async search(sb, { businessId, q, limit }) { const { data } = await sb.from('things').select('id, name, note').eq('business_id', businessId).ilike('name', `%${q}%`).limit(limit); return data.map(r => ({ id: r.id, title: r.name, text: `${r.name} · ${r.note}` })); } }],
  tools: [listThings,
    { name: 'slow_read', title: 'Slow', description: 'A slow read.', input_schema: obj(), async run() { calls.push(['slow_read', {}, Date.now()]); await new Promise(r => setTimeout(r, 60)); return { read: 'slow', items: [{ entity: 'things', id: 'slow', title: 'Slow thing', text: 'Slow thing · arrived' }] }; } },
    { name: 'broken_read', title: 'Broken', description: 'A read that fails.', input_schema: obj(), async run() { throw new Error('relation does not exist'); } },
    { name: 'find_thing', title: 'Find', description: 'Resolves a thing by name.', input_schema: obj({ name: { type: 'string' } }, ['name']), async run(sb, ctx, a) { calls.push(['find_thing', a, Date.now()]); return { read: 'find thing', items: [], needs_more: { reason: `${a.name} is on file`, next: 'thing_brief' } }; } },
    { name: 'thing_brief', title: 'Brief', example: 'what do we know about thing one', description: 'Everything on one thing.', input_schema: obj({ name: { type: 'string' } }, ['name']), async run(sb, ctx, a) { calls.push(['thing_brief', a, Date.now()]); return a.name === 'nothing' ? { read: 'no thing', items: [{ quiet: true, entity: 'lookup', id: 'none', title: 'No record', text: 'No record named nothing in Prospector' }], missing: { reason: 'No record named nothing in Prospector', did_you_mean: true, candidates: [{ key: 'things:t1', entity: 'things', id: 't1', title: 'Thing 1' }] } } : { read: 'brief', total: 1, items: [{ entity: 'things', id: 't1', title: 'Thing 1', text: 'Thing 1 · big · owner Ana' }], brief: { entity: 'things', id: 't1', grid: [] }, owner: { title: 'Thing 1', user_id: 'u-ana', name: 'Ana', assigned: '2026-11-19' } }; } },
    ...extra],
  glossary: async () => ({ lines: ['Bands: hot is a score of 70 and up.'], vocabulary: { sources: { brad: 'upside' }, members: [{ id: 'u-cy', name: 'Cyrus Radjoo' }] } }),
  nameIndex: async () => ({ find: t => (/^thing one$|^acme co$/i.test(String(t).trim()) ? { type: 'employer', entity: 'things', id: 't1', name: /acme/i.test(t) ? 'Acme Co' : 'Thing 1' } : null), near: () => [] }) });
const registryWith = (...mods) => { const r = createRegistry(); mods.forEach(([n, m]) => r.register(n, m)); return r; };
const baseOf = (pre, auth = ana) => { const shared = new Map(); return { auth, today: pre.today, now: NOW, names: pre.names, vocab: pre.vocab, sharedFor: id => shared.get(id) || shared.set(id, {}).get(id) }; };
const world = async (extra, seedExtra) => { const sb = seed(seedExtra), reg = registryWith(['stub', stub(extra)]); const pre = await prepare(sb, reg, { auth: ana, scope: A, now: NOW }); return { sb, reg, pre, base: baseOf(pre) }; };
const planned = (fake, w) => planAndRun(w.sb, { callAnthropic: fake, tools: w.pre.tools, system: planSystem(w.pre.glossary), message: 'Question: x', base: w.base, businessId: A, userId: 'u-ana' });

test('arguments: only the schema\'s keys pass, a value outside its enum is dropped, a number is held in its bounds, booleans read from words, a missing required key is an error - never a throw', () => {
  const s = listThings.input_schema;
  assert.deepEqual(cleanArgs(s, { limit: 500, kind: 'huge', only_open: 'true', name: '  Acme  ', secret: 1 }), { args: { limit: 40, only_open: true, name: 'Acme' } });
  assert.deepEqual(cleanArgs(s, { limit: '0', kind: 'big', only_open: false }), { args: { limit: 1, kind: 'big', only_open: false } });
  assert.deepEqual(cleanArgs(s, 'not an object'), { args: {} });
  assert.deepEqual(cleanArgs(s, { limit: 'many', name: '' }), { args: {} });
  assert.deepEqual(cleanArgs(obj({ name: { type: 'string' } }, ['name']), {}), { error: 'name is required' });
});

test('S1 the trim: at most 40 lines of 700 chars a tool, a line holding an address or a phone shape dropped and counted, a link never in a line (F8), a read line never an id', async () => {
  const many = Array.from({ length: 60 }, (_, i) => thing(i, { note: i === 2 ? 'write ana@example.com' : i === 3 ? 'ping @sam' : i === 4 ? 'VIEW RECORDING https://fathom.video/share/abc123XYZ?t=9 then act' : i === 5 ? 'x'.repeat(900) : `note ${i}` }));
  const w = await world([], { things: many });
  const r = await runTool(w.sb, w.pre.tools.get('list_things'), {}, w.base);
  assert.equal(TOOL_LINES, 40); assert.equal(LINE_MAX, 700);
  assert.equal(r.items.length, 40);
  assert.equal(r.dropped_pii, 1); // "@sam": the address became "[email removed]" and stayed, the bare @ dropped its line
  assert.equal(r.cut, 60 - 1 - 40);
  const texts = r.items.map(x => x.item.text);
  assert.ok(texts.every(t => t.length <= 700 && !hasPii(t) && !/https?:/.test(t)));
  assert.ok(texts.some(t => t.includes('[email removed]')) && texts.some(t => t === 'Thing 4 · VIEW RECORDING then act') && texts.some(t => t.length === 700));
  assert.equal(r.read, 'things list'); assert.equal(publicRead('brief/0b2c4d6e-0000-4000-8000-000000000009 · 2'), 'brief · 2');
  assert.equal(r.total, 60); assert.equal(r.title, 'Things'); assert.equal(r.rule, 'Things in the order filed.');
});

test('F2: every read is held to 6 s and a whole tool to three reads\' worth; a read or a tool past its time returns needs_more "timed out", a read that throws "could not be read", bad arguments say which - none of them throws', async () => {
  assert.equal(READ_TIMEOUT_MS, 6000); assert.equal(TOOL_TIMEOUT_MS, 18000); assert.deepEqual(toolDeps, { readMs: 6000, timeoutMs: 18000 });
  // one read past the read timeout fails its tool with "timed out"; a read inside it passes through
  const lagging = { name: 'lagging_read', title: 'Lagging', description: 'One slow read inside a tool.', input_schema: obj(), async run() { return { read: 'lagging', items: [{ entity: 'things', id: 'x', title: 'X', text: await readWithin(new Promise(r => setTimeout(() => r('X · late'), 50)), 'slowRead') }] }; } };
  const w = await world([lagging]);
  toolDeps.readMs = 10;
  const late = await runTool(w.sb, w.pre.tools.get('lagging_read'), {}, w.base);
  await assert.rejects(readWithin(new Promise(() => {}), 'never'), e => e.timedOut === true && e.message === 'never timed out');
  toolDeps.readMs = READ_TIMEOUT_MS;
  assert.deepEqual([late.items.length, late.needs_more], [0, { reason: 'timed out' }]);
  assert.equal(await readWithin(Promise.resolve('in time')), 'in time');
  assert.equal((await runTool(w.sb, w.pre.tools.get('lagging_read'), {}, w.base)).items[0].item.text, 'X · late');
  const slow = await runTool(w.sb, w.pre.tools.get('slow_read'), {}, w.base, { timeoutMs: 10 });
  assert.deepEqual([slow.items.length, slow.needs_more], [0, { reason: 'timed out' }]);
  assert.equal((await runTool(w.sb, w.pre.tools.get('slow_read'), {}, w.base)).items.length, 1);
  const broken = await runTool(w.sb, w.pre.tools.get('broken_read'), {}, w.base);
  assert.deepEqual([broken.items.length, broken.needs_more], [0, { reason: 'could not be read' }]);
  assert.deepEqual((await runTool(w.sb, w.pre.tools.get('find_thing'), {}, w.base)).needs_more, { reason: 'name is required' });
});

test('the tools in scope: by name from the modules that apply; a module with entities and no tool gets the search tool; the planner model is sent name, description and schema only', async () => {
  const sb = seed({ businesses: [{ id: A, name: 'Alpha', features: { goals_sales: true } }, { id: B, name: 'Beta', features: { other: true } }] });
  const bare = { appliesTo: b => !!b.features?.other, entities: stub().entities };
  const reg = registryWith(['stub', stub()], ['bare', bare]);
  const owner = { user: { id: 'u-jack', name: 'Jack' }, isPlatformOwner: true, roles: new Map() };
  const all = await prepare(sb, reg, { auth: owner, scope: 'all', now: NOW });
  assert.deepEqual([...all.tools.keys()], ['list_things', 'slow_read', 'broken_read', 'find_thing', 'thing_brief', 'search_records']);
  assert.equal(all.tools.get('search_records').runners[0].tool, SEARCH_TOOL);
  assert.deepEqual(Object.keys(toolDefs(all.tools)[0]), ['name', 'description', 'input_schema']);
  const only = await prepare(sb, reg, { auth: owner, scope: B, now: NOW });
  const r = await runTool(sb, only.tools.get('search_records'), { q: 'thing' }, baseOf(only, owner));
  assert.equal(r.items.length, 0); // Beta holds no thing: the search ran in Beta only
  assert.equal(toolsInScope([{ b: { id: 'x' }, m: { entities: [], tools: [] } }]).size, 0);
});

test('S2 the plan call: MODELS.FAST, tool_choice any, 300 tokens, thinking off, callType scout_plan, the tools and the system prompt + glossary under ONE cache breakpoint, the date and hints after it', async () => {
  const w = await world(), fake = fakeModel({ plan: [{ name: 'list_things', input: { limit: 2 } }] });
  const message = planMessage({ q: 'show me my things', thread: [{ role: 'user', content: 'earlier question' }, { role: 'assistant', content: 'earlier answer' }], hints: parseAsk('show me my things at "Acme Co"', w.pre.vocab, { today: w.pre.today, names: w.pre.names }), today: w.pre.today, asker: 'Ana', follow: null });
  const r = await planAndRun(w.sb, { callAnthropic: fake, tools: w.pre.tools, system: planSystem(w.pre.glossary), message, base: w.base, businessId: A, userId: 'u-ana' });
  const c = fake.plans[0];
  assert.deepEqual([c.model, c.tool_choice, c.max_tokens, c.thinking, c.callType, c.businessId, c.userId], [MODELS.FAST, { type: 'any' }, PLAN_MAX_TOKENS, false, PLAN_CALL_TYPE, A, 'u-ana']);
  assert.equal(PLAN_MAX_TOKENS, 300); assert.equal(PLAN_TOOLS_MAX, 3);
  assert.deepEqual(c.tools.map(t => t.name), [...w.pre.tools.keys()]);
  assert.equal(c.system.length, 1); assert.deepEqual(c.system[0].cache_control, { type: 'ephemeral' });
  assert.ok(c.system[0].text.startsWith(PLAN_SYSTEM) && c.system[0].text.includes('hot is a score of 70'));
  // nothing that changes by the day or by the ask sits in the cached prefix
  assert.ok(!/2026-12-14|Ana|Acme/.test(JSON.stringify([c.system, c.tools])));
  const said = c.messages[0].content;
  for (const line of ['Today is Monday 2026-12-14 (Pacific).', 'The question says "I" or "my": that is Ana (owner "me").', 'Companies named: Acme Co.', 'Asked: earlier question', 'Answered: earlier answer', 'Question: show me my things']) assert.ok(said.includes(line), line);
  // the planner model never sees a verb, a write or what Scout can do to a record
  assert.ok(!/\b(assign|snooze|draft|mark|delete|send)\b/i.test(c.system[0].text));
  assert.deepEqual(r.plan, [{ round: 1, tool: 'list_things', args: { limit: 2 } }]);
  assert.deepEqual(r.tools_run, ['list_things']); assert.equal(r.rounds, 1);
  assert.deepEqual(r.usage, [{ model: MODELS.FAST, input_tokens: 1000, cached_tokens: 0, cache_write_tokens: 0, output_tokens: 100, cost_usd: estimateCostUsd(MODELS.FAST, { input_tokens: 1000, output_tokens: 100 }) }]);
});

test('S2 the runner: at most 3 tools of a round run, in parallel; a tool that is not in the map (a write, an invented name) is never run; a repeated call runs once', async () => {
  const w = await world();
  calls.length = 0;
  const fake = fakeModel({ plan: [{ name: 'assign', input: { to: 'Ana' } }, { name: 'slow_read' }, { name: 'list_things', input: { limit: 1 } }, { name: 'list_things', input: { limit: 1 } }, { name: 'made_up' }, { name: 'thing_brief', input: { name: 'thing one' } }, { name: 'list_things', input: { limit: 2 } }] });
  const t0 = Date.now(), r = await planned(fake, w), took = Date.now() - t0;
  assert.deepEqual(r.tools_run, ['slow_read', 'list_things', 'thing_brief']);
  assert.equal(fake.plans.length, 1);
  // parallel: every read had started before the slow one (60 ms) came back
  const started = calls.map(c => c[2]);
  assert.ok(Math.max(...started) - Math.min(...started) < 40 && took < 60 * 3, `started within ${Math.max(...started) - Math.min(...started)} ms, took ${took}`);
  assert.equal(calls.length, 3);
});

test('S2 the second round: only when a tool names the tool to call next, with a tool_result for every tool_use; never a third round; a timeout alone does not ask again', async () => {
  const w = await world();
  const fake = fakeModel({ plan: [[{ name: 'find_thing', input: { name: 'thing one' } }, { name: 'made_up' }], [{ name: 'thing_brief', input: { name: 'thing one' } }]] });
  const r = await planned(fake, w);
  assert.equal(r.rounds, 2); assert.equal(fake.plans.length, 2);
  assert.deepEqual(r.plan, [{ round: 1, tool: 'find_thing', args: { name: 'thing one' } }, { round: 2, tool: 'thing_brief', args: { name: 'thing one' } }]);
  const second = fake.plans[1].messages;
  assert.deepEqual(second.map(m => m.role), ['user', 'assistant', 'user']);
  assert.deepEqual(second[1].content.map(c => c.type), ['tool_use', 'tool_use']);
  assert.deepEqual(second[2].content.map(c => [c.type, c.tool_use_id, c.content]), [['tool_result', 'tu_0_0', 'find thing · 0 rows · needs more: thing one is on file - call thing_brief next'], ['tool_result', 'tu_0_1', 'not run']]);
  assert.deepEqual(fake.plans[1].system, fake.plans[0].system); assert.deepEqual(fake.plans[1].tools, fake.plans[0].tools);
  // a planner that keeps resolving is stopped at two rounds
  const loop = fakeModel({ plan: (args, round) => [{ name: 'find_thing', input: { name: `thing ${round}` } }] });
  const twice = await planned(loop, w);
  assert.equal(loop.plans.length, 2); assert.equal(twice.rounds, 2); assert.equal(twice.results.length, 2);
  // needs_more with no named follow-up (a timeout) ends the plan: the answer says what could not be read
  const slow = fakeModel({ plan: [{ name: 'broken_read' }, { name: 'list_things' }] });
  const once = await planned(slow, w);
  assert.equal(slow.plans.length, 1); assert.deepEqual(once.results.map(x => x.needs_more), [{ reason: 'could not be read' }, null]);
});

test('the pack: a SECTION line per tool with its own title (F7) and the filters applied, 12,000 chars shared across the tools that returned rows, what did not fit counted in a line, a read that failed said in its section', async () => {
  const many = Array.from({ length: 60 }, (_, i) => thing(i, { note: `a long note ${'x'.repeat(480)} ${i}` }));
  const w = await world([], { things: many });
  const results = await Promise.all([['list_things', { limit: 40 }], ['thing_brief', { name: 'thing one' }], ['broken_read', {}]].map(([n, a]) => runTool(w.sb, w.pre.tools.get(n), a, w.base)));
  const ctx = buildPack(results, w.reg);
  assert.equal(PACK_MAX, 12000);
  assert.ok(ctx.pack.length <= PACK_MAX);
  const heads = ctx.lines.filter(l => l.startsWith('SECTION'));
  assert.deepEqual(heads, ['SECTION Things · filters {"limit":40}', 'SECTION Brief · filters {"name":"thing one"}', 'SECTION Broken · could not be read: could not be read']);
  // two tools returned rows: each gets half the pack
  const first = ctx.parts[0];
  assert.ok(first.labels.length >= 10 && first.labels.length < 14, String(first.labels.length));
  assert.ok(ctx.lines.includes(`(${40 - first.labels.length} more rows of this read did not fit and are not shown)`));
  assert.equal(ctx.stats.truncated, 40 - first.labels.length);
  assert.deepEqual(ctx.parts.map(p => [p.name, p.title]), [['list_things', 'Things'], ['thing_brief', 'Brief'], ['broken_read', 'Broken']]);
  // the same record read by two tools keeps ONE label; items carry their opener
  assert.equal(ctx.parts[1].labels[0], 'r2'); assert.equal(ctx.items.get('r2').title, 'Thing 1');
  assert.deepEqual(ctx.items.get('r1').open, { page: 'sales', params: { open: 'thing-t0' } });
  assert.equal(ctx.stats.tools, 'list_things+thing_brief+broken_read');
  assert.deepEqual(ctx.stats.reads, ['things list', 'brief', 'broken_read']);
});

test('F4 a label is a citation: the name the model wrote stays and the label goes; a title is printed only where a label stood in for the name; quiet rows and unknown labels never print', () => {
  const items = new Map([['r1', { entity: 'employers', id: 'h', title: 'Hilton' }], ['r2', { entity: 'partners', id: 'g', title: 'Gallagher' }], ['r3', { entity: 'employers', id: 'p', title: 'The Peninsula Hotels' }], ['r4', { entity: 'employers', id: 'b', title: 'Bass Pro Shops' }], ['r5', { entity: 'agenda', id: 'w', title: 'Agenda window', quiet: true }], ['r6', { entity: 'call_notes', id: 'n', title: 'Impromptu Zoom Meeting' }]]);
  const said = t => resolveRefs(t, items).answer_md;
  // the audit's garbled lines, as the model now writes them
  assert.equal(said('Hilton [r1] scores 69 on a referral worth the +12 lift [r1].'), 'Hilton scores 69 on a referral worth the +12 lift.');
  assert.equal(said('Gallagher [r2], The Peninsula Hotels [r3] and Hilton [r1] all have pins expiring in 2 days.'), 'Gallagher, The Peninsula Hotels and Hilton all have pins expiring in 2 days.');
  // a short name beside the label is the name
  assert.equal(said('Bass Pro [r4] rests on fit.'), 'Bass Pro rests on fit.');
  // a label used as the name still becomes the name, once
  assert.equal(said('- [r2]: pin expires in 2 days\n- [r3] (no next step)\nI\'d renew [r2] first.'), '- Gallagher: pin expires in 2 days\n- The Peninsula Hotels (no next step)\nI\'d renew Gallagher first.');
  assert.equal(said('52 to-dos are late [r5]. See [r9].'), '52 to-dos are late. See.');
  // what a dropped label leaves behind goes with it
  assert.equal(said('- **Hilton** ([r1]) visited twice'), '- **Hilton** visited twice');
  assert.equal(said('Hilton, [r1], is the hottest.'), 'Hilton, is the hottest.');
  assert.equal(said('The newest recording [r6] holds six decisions.'), 'The newest recording Impromptu Zoom Meeting holds six decisions.');
  // a sentence-like title (a to-do's or a call's whole text) after any words is a citation: it never lands in the prose
  const texts = new Map([['r1', { entity: 'todos', id: 'a', title: 'Take ownership of Alto Networks in Apollo and start outreach', row: { text: 'Take ownership of Alto Networks in Apollo and start outreach' } }], ['r2', { entity: 'todos', id: 'b', title: 'did you reach out?', row: { text: 'did you reach out?' } }], ['r3', { entity: 'call_notes', id: 'c', title: 'Review call notes · Impromptu Zoom Meeting · 5 tasks · 4 companies' }]]);
  assert.equal(resolveRefs('The two undated to-dos [r1] [r2] have no owner. The today call [r3] has 5 tasks.', texts).answer_md, 'The two undated to-dos have no owner. The today call has 5 tasks.');
  // ...and still names the row where the label opens the line or the clause
  assert.equal(resolveRefs('Monday: [r2] is the one dated item.\n- [r1], no date', texts).answer_md, 'Monday: did you reach out? is the one dated item.\n- Take ownership of Alto Networks in Apollo and start outreach, no date');
  const r = resolveRefs('Hilton [r1] and Gallagher [r2].\n+ 2 more (in the table): [r3] [r4]', items);
  assert.deepEqual(r.items.map(i => i.title), ['Hilton', 'Gallagher', 'The Peninsula Hotels', 'Bass Pro Shops']);
  assert.equal(r.answer_md, 'Hilton and Gallagher.\n+ 2 more (in the table)');
});

test('sections: one per planned tool holding the records the answer cited from it, titled by the tool (F7); a grouped tool shows every group; a tool nothing was cited from has no section', async () => {
  const grouped = { name: 'agenda_like', title: 'Agenda', description: 'Grouped rows.', input_schema: obj(), async run() { return { read: 'agenda', items: [{ quiet: true, entity: 'agenda', id: 'w', title: 'Agenda window', text: 'AGENDA · window' }, { group: 'Due', entity: 'todos', id: 'd1', title: 'Send terms', text: 'Send terms · open to-do' }, { group: 'Late', entity: 'todos', id: 'l1', title: 'Call back', text: 'Call back · open to-do' }] }; } };
  const w = await world([grouped]);
  const run = names => Promise.all(names.map(([n, a]) => runTool(w.sb, w.pre.tools.get(n), a || {}, w.base)));
  const two = buildPack(await run([['list_things', { limit: 3 }], ['thing_brief', { name: 'thing one' }], ['slow_read']]), w.reg);
  const s = sectioned('Thing 3 [r3] is new and Thing 1 [r1] is big.', two);
  assert.deepEqual(s.sections.map(x => [x.title, x.rows.map(r => r.title), x.rule, x.read]), [['Things', ['Thing 3', 'Thing 1'], 'Things in the order filed.', 'things list'], ['Brief', [], null, 'brief']]);
  assert.deepEqual(s.items.map(i => i.title), ['Thing 3', 'Thing 1']);
  assert.equal(s.summary, 'Thing 3 is new and Thing 1 is big.');
  const ag = sectioned('Monday: send the terms [r2].', buildPack(await run([['agenda_like']]), w.reg));
  assert.deepEqual(ag.sections.map(x => [x.title, x.rows.map(r => r.title)]), [['Due', ['Send terms']], ['Late', ['Call back']]]);
  assert.equal(ag.summary, 'Monday: send the terms.');
});

test('F1: the read line is the server\'s - titles and row counts, no date, never a phone shape; a date beside a count in an answer is not a phone; the prompt no longer asks the model to say what was read', () => {
  const line = readLine([{ title: 'Agenda', name: 'agenda', labels: ['r1', 'r2'] }, { title: 'Things', name: 'list_things', labels: ['r3'] }, { title: null, name: 'slow_read', labels: [], needs_more: { reason: 'timed out' } }, { title: 'Brief', name: 'b', labels: [] }]);
  assert.equal(line, 'Read: Agenda (2 rows) · Things (1 row) · slow_read (timed out) · Brief (no rows)');
  assert.ok(!hasPii(line));
  // the Nov 25 answer that was withheld: it quoted "… by 2026-12-01 (51)"
  const quoted = 'I read my to-dos due by 2026-12-17 (59) and the pins.';
  assert.ok(hasPii(quoted)); assert.ok(!textHasPii(quoted));
  assert.ok(textHasPii('call 312-555-0100 on 2026-12-17')); assert.ok(textHasPii('write to ana@example.com'));
  assert.ok(!/No specific read matched|closer phrasings|say what was read/.test(SYSTEM));
  assert.ok(SYSTEM.includes('Do not list or summarise what was read: the server prints that line under your answer.'));
  assert.ok(SYSTEM.includes('Never answer by proxy')); // Q6
  assert.ok(SYSTEM.includes('never use one in place of a name')); // F4
  assert.ok(SYSTEM.includes('"finished to-do, done" is finished work')); // F6
  assert.ok(SYSTEM.includes('never visits')); // F9
});

test('the ask, end to end: plan -> reads -> one answer call on STANDARD with the plan on its usage row; the read line appended by the server; a glossary number is sourced (F3); a date beside a count is not withheld (F1); the ask is stored', async () => {
  const sb = seed(), reg = registryWith(['stub', stub()]);
  const fake = fakeModel({ plan: [{ name: 'list_things', input: { limit: 2 } }, { name: 'slow_read' }], answer: 'Two things are on file: Thing 1 [r1] and Thing 2 [r2], read on 2026-12-14 (2). Hot starts at 70. The made-up figure is 4321.' });
  askDeps.callAnthropic = fake;
  const r = await ask(sb, reg, { auth: ana, body: { q: 'show me my things', scope: A }, now: NOW });
  assert.equal(r.status, 200);
  const b = r.body;
  assert.equal(b.withheld, false);
  assert.equal(b.read_line, 'Read: Things (2 rows) · Slow (1 row)');
  assert.equal(b.answer_md, 'Two things are on file: Thing 1 and Thing 2, read on 2026-12-14 (2). Hot starts at 70. The made-up figure is 4321.\n\nCheck: 4321 is not in what Scout read.\n\nRead: Things (2 rows) · Slow (1 row)');
  assert.deepEqual(b.unverified, ['4321']); // 70 is the glossary's; 4321 is nobody's
  assert.deepEqual(b.sections.map(s => [s.title, s.rows.length]), [['Things', 2]]);
  assert.equal(b.context_stats.tools, 'list_things+slow_read'); assert.equal(b.context_stats.rounds, 1);
  assert.deepEqual(b.usage.plan_calls, 1);
  assert.equal(b.usage.cost_usd, estimateCostUsd(MODELS.FAST, { input_tokens: 1000, output_tokens: 100 }) + estimateCostUsd(MODELS.STANDARD, { input_tokens: 1000, output_tokens: 100 }));
  assert.deepEqual(b.cap, { used: 1, max: DAILY_CAP });
  // the answer call
  assert.equal(fake.answers.length, 1);
  const a = fake.answers[0];
  assert.deepEqual([a.model, a.callType, a.thinking, a.tools], [MODELS.STANDARD, CALL_TYPE, false, undefined]);
  assert.deepEqual(a.usageExtra, { plan_json: [{ round: 1, tool: 'list_things', args: { limit: 2 } }, { round: 1, tool: 'slow_read', args: {} }], tools_run: ['list_things', 'slow_read'] });
  assert.ok(a.system.includes('hot is a score of 70') && a.system.includes('Today is 2026-12-14'));
  const user = a.messages.at(-1).content;
  assert.ok(user.includes('SECTION Things · filters {"limit":2}\n[r1] Thing 1 · note 1\n[r2] Thing 2 · note 2\nSECTION Slow\n[r3] Slow thing · arrived'));
  assert.ok(!/Read:|things list/.test(user)); // the read line is not in the context
  // the rows: the plan's own row, then the ask's with the plan beside its cost
  const usage = await rowsOf(sb, 'business_anthropic_usage');
  assert.deepEqual(usage.map(u => [u.call_type, u.model, u.tools_run || null]), [[PLAN_CALL_TYPE, MODELS.FAST, null], [CALL_TYPE, MODELS.STANDARD, ['list_things', 'slow_read']]]);
  const [stored] = await rowsOf(sb, ASKS_TABLE);
  assert.equal(stored.id, b.ask_id);
  assert.deepEqual([stored.business_id, stored.user_id, stored.question, stored.tools_run, stored.rows_in, stored.tokens_in, stored.tokens_out, stored.tokens_cached, stored.model_plan, stored.model_answer], [A, 'u-ana', 'show me my things', ['list_things', 'slow_read'], 3, 2000, 200, 0, MODELS.FAST, MODELS.STANDARD]);
  assert.equal(stored.answer_md, b.answer_md); assert.deepEqual(stored.plan_json, a.usageExtra.plan_json);
});

test('the ask: a name nothing carries is said plainly after the plan call alone (no answer call, no ask counted); the owner lead still opens a "who owns" answer; an answer holding a phone is withheld; the cap counts answers, not plans', async () => {
  const sb = seed(), reg = registryWith(['stub', stub()]);
  const miss = fakeModel({ plan: [{ name: 'thing_brief', input: { name: 'nothing' } }] });
  askDeps.callAnthropic = miss;
  const m = await ask(sb, reg, { auth: ana, body: { q: 'tell me about nothing', scope: A }, now: NOW });
  assert.equal(m.body.answer_md, 'No record named nothing in Prospector');
  assert.deepEqual(m.body.cant, { reason: 'No record named nothing in Prospector', did_you_mean: true, candidates: [{ key: 'things:t1', entity: 'things', id: 't1', title: 'Thing 1', ask: 'tell me about "Thing 1"' }] });
  assert.equal(miss.calls.length, 1); assert.deepEqual(m.body.cap, { used: 0, max: DAILY_CAP });
  assert.deepEqual((await rowsOf(sb, 'business_anthropic_usage')).map(u => u.call_type), [PLAN_CALL_TYPE]);
  assert.equal((await rowsOf(sb, ASKS_TABLE)).length, 1);
  const own = fakeModel({ plan: [{ name: 'thing_brief', input: { name: 'thing one' } }], answer: 'Thing 1 is owned by Ana. It is big.' });
  askDeps.callAnthropic = own;
  const o = await ask(sb, reg, { auth: ana, body: { q: 'who owns thing one', scope: A }, now: NOW });
  assert.ok(o.body.answer_md.startsWith('Thing 1 is owned by Ana · assigned 2026-11-19. It is big.'), o.body.answer_md);
  assert.deepEqual(o.body.sections.map(s => [s.title, s.rows.map(r => r.title)]), [['Brief', ['Thing 1']]]);
  assert.ok(own.answers[0].messages.at(-1).content.includes('The answer already opens with the owner'));
  askDeps.callAnthropic = fakeModel({ plan: [{ name: 'list_things' }], answer: 'Call them on 312-555-0100.' });
  const h = await ask(sb, reg, { auth: ana, body: { q: 'things', scope: A }, now: NOW });
  assert.equal(h.body.withheld, true); assert.equal(h.body.answer_md, 'Answer withheld: it contained an address or phone number.'); assert.deepEqual(h.body.sections, []);
  assert.deepEqual(h.body.cap, { used: 2, max: DAILY_CAP });
  // a workspace no module reads: said plainly, no model call
  const none = fakeModel();
  askDeps.callAnthropic = none;
  const empty = await ask(seed(), registryWith(), { auth: ana, body: { q: 'anything', scope: A }, now: NOW });
  assert.equal(empty.body.answer_md, 'Scout has nothing it can read in this workspace yet.'); assert.equal(none.calls.length, 0);
});

test('S3 Try chips: a weak answer offers the example phrasings of the tools the planner did not pick, nearest the question first; a full answer offers none', async () => {
  const w = await world();
  assert.deepEqual(tryChips('what do we know about the things on file', w.pre.tools, ['slow_read']), ['show me the things on file', 'what do we know about thing one']);
  assert.deepEqual(tryChips('what do we know about the things on file', w.pre.tools, ['list_things']), ['what do we know about thing one']);
  assert.deepEqual(tryChips('zzz', w.pre.tools, []), []);
  const sb = seed(), reg = registryWith(['stub', stub()]);
  askDeps.callAnthropic = fakeModel({ plan: [{ name: 'slow_read' }], answer: 'Nothing on file about that thing.' });
  const weak = await ask(sb, reg, { auth: ana, body: { q: 'what do we know about the things on file', scope: A }, now: NOW });
  assert.deepEqual(weak.body.try, ['show me the things on file', 'what do we know about thing one']);
  askDeps.callAnthropic = fakeModel({ plan: [{ name: 'slow_read' }], answer: `${'A long and specific answer about the slow thing [r1]. '.repeat(6)}` });
  assert.equal((await ask(sb, reg, { auth: ana, body: { q: 'what do we know about the things on file', scope: A }, now: NOW })).body.try, undefined);
});

test('S5 asks stored: the guard runs on the question, the answer and the plan before the insert; a failed insert never fails the ask', async () => {
  const sb = seed();
  const id = await storeAsk(sb, { businessId: A, userId: 'u-ana', question: 'email ana@example.com about   Hilton', plan: [{ round: 1, tool: 'company_brief', args: { name: 'Hilton' } }], toolsRun: ['company_brief'], rowsIn: 12, tokensIn: 5000, tokensOut: 300, tokensCached: 4200, costUsd: 0.01234567, answer: 'Line one.\nRead by 2026-12-17 (59).', modelPlan: MODELS.FAST, modelAnswer: MODELS.STANDARD, now: NOW });
  const [row] = await rowsOf(sb, ASKS_TABLE);
  assert.equal(row.id, id);
  assert.equal(row.question, 'email [email removed] about Hilton');
  assert.equal(row.answer_md, 'Line one.\nRead by 2026-12-17 (59).');
  assert.deepEqual([row.asked_at, row.tokens_cached, row.cost_usd, row.thumb], [new Date(NOW).toISOString(), 4200, 0.012346, undefined]);
  await storeAsk(sb, { businessId: A, userId: 'u-ana', question: 'ring 312-555-0100 @sam', plan: [{ round: 1, tool: 'person', args: { name: 'reach me at 312-555-0100' } }], answer: 'Their number is 312 555 0100.', now: NOW });
  const kept = (await rowsOf(sb, ASKS_TABLE))[1];
  assert.equal(kept.question, '[not stored: it held an address or a phone number]');
  assert.equal(kept.answer_md, '[not stored: it held an address or a phone number]');
  assert.equal(kept.plan_json, null);
  assert.ok(!/555.0100|@/.test(JSON.stringify(await rowsOf(sb, ASKS_TABLE))));
  const broken = { from: () => ({ insert: () => ({ select: async () => ({ data: null, error: { message: 'relation "sales_scout_asks" does not exist' } }) }) }) };
  assert.equal(await storeAsk(broken, { businessId: A, userId: 'u', question: 'q', now: NOW }), null);
});

test('S5 retention: storing an ask deletes that workspace\'s asks older than its scout_asks_retention_days (90 when unset; an ask across every workspace keeps the default) and nothing else', async () => {
  const at = days => new Date(NOW - days * 864e5).toISOString();
  const old = (id, business_id, days) => ({ id, business_id, user_id: 'u-ana', asked_at: at(days), question: 'q', tools_run: [] });
  const sb = seed({ sales_settings: [{ business_id: A, scout_asks_retention_days: 30 }], [ASKS_TABLE]: [old('a-31', A, 31), old('a-29', A, 29), old('b-200', B, 200), old('all-91', null, 91), old('all-60', null, 60)] });
  assert.equal(RETENTION_DAYS_DEFAULT, 90);
  await storeAsk(sb, { businessId: A, userId: 'u-ana', question: 'new in A', now: NOW });
  assert.deepEqual((await rowsOf(sb, ASKS_TABLE)).map(r => r.question === 'q' ? r.id : r.question), ['a-29', 'b-200', 'all-91', 'all-60', 'new in A']);
  assert.equal(await sweepAsks(sb, { businessId: B, now: NOW }), 90);
  assert.equal(await sweepAsks(sb, { businessId: null, now: NOW }), 90);
  assert.deepEqual((await rowsOf(sb, ASKS_TABLE)).map(r => r.question === 'q' ? r.id : r.question), ['a-29', 'all-60', 'new in A']);
});

test('ruling iii: a cached call is priced right - a cache read at 0.1x the input price, a 5-minute cache write at 1.25x; a call with no cache fields costs what it did', () => {
  assert.deepEqual(cachedInputPrice(MODELS.FAST), { read: 0.1, write: 1.25 });
  assert.deepEqual(cachedInputPrice(MODELS.STANDARD), { read: 0.30000000000000004, write: 3.75 });
  assert.equal(cachedInputPrice('unknown-model'), null);
  const plain = { input_tokens: 5000, output_tokens: 150 };
  assert.equal(estimateCostUsd(MODELS.FAST, plain), (5000 * 1 + 150 * 5) / 1e6);
  // the same plan call read from the cache: 500 uncached + 6,800 cached
  const cached = { input_tokens: 500, cache_read_input_tokens: 6800, cache_creation_input_tokens: 0, output_tokens: 150 };
  assert.ok(Math.abs(estimateCostUsd(MODELS.FAST, cached) - (500 * 1 + 6800 * 0.1 + 150 * 5) / 1e6) < 1e-12);
  const written = { input_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 6800, output_tokens: 150 };
  assert.ok(Math.abs(estimateCostUsd(MODELS.FAST, written) - (500 * 1 + 6800 * 1.25 + 150 * 5) / 1e6) < 1e-12);
  assert.equal(inputTokens(cached), 7300); assert.equal(inputTokens(plain), 5000); assert.equal(inputTokens(null), 0);
});

test('S4 the gate is retired: parseAsk returns hints only (names from the index, a member, a time phrase, "my") and decides no read; no intent, flag or split survives in the source', async () => {
  const w = await world();
  const h = parseAsk("what did Cyrus's plan say about thing one last week, and my pins", w.pre.vocab, { today: '2026-12-14', names: w.pre.names });
  assert.deepEqual(Object.keys(h).sort(), ['company', 'known', 'member', 'mine', 'q', 'since', 'since_kind', 'until']);
  assert.deepEqual([h.company, h.member, h.mine, h.since, h.until, h.since_kind], [['Thing 1'], { id: 'u-cy', name: 'Cyrus' }, true, '2026-12-07', '2026-12-13', 'last week']);
  assert.deepEqual(parseAsk('give me a Monday plan for cyrus', w.pre.vocab, { today: '2026-12-14', names: w.pre.names }).since, '2026-12-14');
  assert.deepEqual([parseAsk('hot targets', w.pre.vocab, { today: '2026-12-14', names: w.pre.names }).company, parseAsk('"Zed Co" next week', w.pre.vocab, { today: '2026-12-14', names: w.pre.names }).company], [[], ['Zed Co']]);
  assert.deepEqual(Object.keys(retrieve).sort(), ['PACK_MAX', 'buildPack', 'mergeVocab', 'parseAsk', 'prepare', 'sinceOf']);
  const here = path.dirname(new URL(import.meta.url).pathname), sales = path.join(here, '..', 'sales');
  const files = [...fs.readdirSync(here).filter(f => f.endsWith('.js')).map(f => path.join(here, f)), ...fs.readdirSync(sales).filter(f => /^scout.*\.js$/.test(f) && !f.includes('.test.')).map(f => path.join(sales, f))];
  assert.ok(files.length >= 10 && !fs.existsSync(path.join(sales, 'scoutIntents.js')));
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const gone of ['salesIntents', 'salesStanding', 'splitAsk', 'nearExamples', 'stemHits', 'PARTS_RULE', 'ask.flags', 'flags.', '.match(ask)', 'intents:', 'No specific read matched']) assert.ok(!src.includes(gone), `${path.basename(f)} still holds "${gone}"`);
  }
});

test('FIX scout-bar-v1 B5: the empty-state pills come from the tools in scope, by rank, four at most; no tool = no pill; the route checks membership', async () => {
  const { salesTools } = await import('../sales/scoutTools.js');
  const { pills } = await import('./pills.js');
  const per = tools => [{ b: { id: 'b1', name: 'B' }, m: { entities: [], tools } }];
  assert.deepEqual(emptyPills(toolsInScope(per(salesTools))), ['what should my targets be this week', 'who visited this week', 'what should I do today', 'which pins went quiet']);
  assert.deepEqual(emptyPills(toolsInScope(per(salesTools.filter(t => t.name !== 'visitors')))), ['what should my targets be this week', 'what should I do today', 'which pins went quiet', 'who are my top targets']);
  const five = [...salesTools, { name: 'x', description: 'x', input_schema: {}, pill: { rank: -1, text: 'a fifth ask' } }];
  assert.deepEqual(emptyPills(toolsInScope(per(five))), ['a fifth ask', 'what should my targets be this week', 'who visited this week', 'what should I do today']);
  assert.deepEqual(emptyPills(toolsInScope(per([]))), []);
  const sb = { from: () => { const q = { select: () => q, order: () => q, eq: () => q, in: () => q, then: (ok, no) => Promise.resolve({ data: [{ id: 'b1', name: 'B', features: { goals_sales: true } }], error: null }).then(ok, no) }; return q; } };
  const registry = { modulesFor: b => (b.features.goals_sales ? [{ entities: [], tools: salesTools }] : []) };
  assert.equal((await pills(sb, registry, { auth: { isPlatformOwner: false, roles: new Map([['b1', 'viewer']]) }, scope: 'b1' })).pills.length, 4);
  await assert.rejects(() => pills(sb, registry, { auth: { isPlatformOwner: false, roles: new Map() }, scope: 'b1' }), e => e.status === 403);
});
