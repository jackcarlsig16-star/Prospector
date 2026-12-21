// node --test api/sales/verticalRoutes.test.mjs  (react-scripts' Jest only runs src/)
// owners-and-verticals-v1 Stage 2: Settings › Verticals' writes - plan writes nothing; act = one row set + one event;
// a key is made once; a code and a label name one vertical; archive never deletes; a move re-numbers the live rows;
// undo puts each back and refuses once the row moved again. In-memory Supabase, invented rows. 0 network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { listVerticals, planVertical, actVertical, undoVerticalEvent, readVertical, keyOf, rulesCount } from './verticalRoutes.js';
import { loadVerticals } from './verticals.js';

const B = randomUUID(), JACK = randomUUID(), CYRUS = randomUUID();
const NOW = Date.parse('2026-12-11T18:00:00Z');
const db = () => fakeSupabase({
  business_members: [{ business_id: B, user_id: JACK, name: 'Jack Carlson', role: 'owner', created_at: '2026-01-01' }, { business_id: B, user_id: CYRUS, name: 'Cyrus Y', role: 'member', created_at: '2026-02-01' }],
  profiles: [{ id: JACK, display_name: 'Jack Carlson' }, { id: CYRUS, display_name: 'Cyrus Y' }],
  sales_settings: [{ business_id: B }], sales_settings_events: [],
});
const run = async (sb, body, at = NOW) => { const p = await planVertical(sb, { businessId: B, body }); if (p.status !== 200) return p; return actVertical(sb, { businessId: B, userId: JACK, body: p.body.confirm, now: at }); };
const rowsOf = async sb => (await sb.from('sales_verticals').select('*')).data;
const events = async sb => (await sb.from('sales_vertical_events').select('*')).data.filter(e => e.kind !== 'default');

test('the list: 16 live rows in order, 16 codes, MEM and GEN marked as not in the standard, nothing typed, the lead read from Owners', async () => {
  const sb = db(), first = (await listVerticals(sb, B, { canEdit: true })).body;
  assert.deepEqual([first.verticals.length, first.archived.length, first.counts], [16, 0, { live: 16, codes: 16, no_lead: 16, not_standard: 2 }]);
  assert.deepEqual(first.verticals.filter(v => v.code_source === 'prospector').map(v => v.short_code), ['MEM', 'GEN']);
  assert.ok(first.verticals.every(v => v.play === null && v.promise === null && v.fit === null && v.lead === null));
  assert.deepEqual(first.verticals[0].rules_count, { industries: 5, naics: 1, words: 3 });
  assert.deepEqual(rulesCount(first.verticals.find(v => v.key === 'education').rules), { industries: 0, naics: 0, words: 0 });
  const hos = first.verticals[0];
  await sb.from('sales_vertical_owners').insert({ business_id: B, vertical_id: hos.id, user_id: CYRUS, role: 'lead' });
  const again = (await listVerticals(sb, B)).body;
  assert.deepEqual([again.verticals[0].lead.name, again.counts.no_lead, again.can_edit], ['Cyrus', 15, false]);
});

test('create: the plan writes nothing; act adds one row at the end with a key made from the label, a Prospector code and one event; a taken key, label or code is refused', async () => {
  const sb = db();
  await loadVerticals(sb, B);
  const plan = await planVertical(sb, { businessId: B, body: { op: 'create', label: 'Logistics & freight', short_code: 'log', kind: 'employer' } });
  assert.deepEqual([plan.status, plan.body.text, plan.body.key, plan.body.lines[0]], [200, 'Add the vertical Logistics & freight?', 'logistics_and_freight', 'key logistics_and_freight · never changes']);
  assert.equal((await rowsOf(sb)).length, 16, 'a plan writes nothing');
  const done = await actVertical(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW });
  assert.deepEqual([done.status, done.body.done, done.body.event.kind], [201, 'Logistics & freight added.', 'create']);
  const row = (await rowsOf(sb)).find(r => r.key === 'logistics_and_freight');
  assert.deepEqual([row.short_code, row.code_source, row.kind, row.sort, row.play, row.created_by], ['LOG', 'prospector', 'employer', 16, null, JACK]);
  assert.ok((await loadVerticals(sb, B)).VERTICALS.includes('logistics_and_freight'), 'the loader was dropped: the next read has it');
  assert.match((await planVertical(sb, { businessId: B, body: { op: 'create', label: 'Logistics & Freight', kind: 'employer' } })).body.error, /already holds the key/);
  assert.match((await planVertical(sb, { businessId: B, body: { op: 'create', label: 'Hotels', short_code: 'HOS', kind: 'employer' } })).body.error, /HOS is Hospitality's code/);
  assert.match((await planVertical(sb, { businessId: B, body: { op: 'create', label: 'All', kind: 'employer' } })).body.error, /no usable key/);
  assert.match((await planVertical(sb, { businessId: B, body: { op: 'create', label: 'Airlines', short_code: 'ALL', kind: 'employer' } })).body.error, /not ALL/);
  assert.equal(keyOf('3PL & Depots'), 'v_3pl_and_depots');
});

test('edit: only what changed is written and logged; play, promise and fit are typed; a code that is typed becomes Prospector\'s; the key never moves; a stale stamp is 409', async () => {
  const sb = db();
  await loadVerticals(sb, B);
  const plan = await planVertical(sb, { businessId: B, body: { op: 'edit', key: 'peo_platforms', label: 'Marketplaces & PEOs', play: 'partner', promise: 4, fit: 3, kind: 'partner' } });
  assert.deepEqual(plan.body.lines, ['label: PEO · platforms → Marketplaces & PEOs', 'play: not set → Partner', 'promise: not set → 4', 'fit: not set → 3']);
  const done = await actVertical(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW });
  assert.deepEqual([done.status, done.body.done], [200, 'Marketplaces & PEOs saved.']);
  const ev = (await events(sb))[0];
  assert.deepEqual([ev.kind, ev.before, ev.after], ['edit', { label: 'PEO · platforms', play: null, promise: null, fit: null }, { label: 'Marketplaces & PEOs', play: 'partner', promise: 4, fit: 3 }]);
  const row = (await rowsOf(sb)).find(r => r.key === 'peo_platforms');
  assert.deepEqual([row.label, row.play, row.promise, row.fit, row.short_code, row.code_source], ['Marketplaces & PEOs', 'partner', 4, 3, 'MKP', 'standard']);
  assert.equal((await actVertical(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW + 1000 })).status, 409, 'the stamp the plan showed is stale');
  await run(sb, { op: 'edit', key: 'peo_platforms', short_code: 'PEO' }, NOW + 2000);
  assert.deepEqual((({ short_code, code_source }) => [short_code, code_source])((await rowsOf(sb)).find(r => r.key === 'peo_platforms')), ['PEO', 'prospector']);
  const none = await run(sb, { op: 'edit', key: 'peo_platforms', fit: 3 }, NOW + 3000);
  assert.deepEqual([none.status, none.body.unchanged], [200, true]);
  assert.equal((await events(sb)).length, 2, 'nothing changed, nothing logged');
  for (const [body, re] of [[{ promise: 6 }, /promise is a whole number from 1 to 5/], [{ play: 'win' }, /play must be/], [{ label: ' ' }, /label is 1 to 60/], [{ kind: 'other' }, /kind must be/], [{ short_code: 'TOOLONG' }, /2 to 4 letters/]]) assert.match(readVertical(body, { partial: true }).error, re);
});

test('rules: lists are trimmed and de-duplicated, an empty side is dropped, a NAICS code is digits, a name word must be a readable pattern; jsonb key order is not a change', async () => {
  const sb = db();
  await loadVerticals(sb, B);
  const done = await run(sb, { op: 'edit', key: 'education', rules: { industries: { employer: ['Higher Education', ' Higher  Education ', 'Primary/Secondary Education'], any: [] }, naics: { employer: ['61'] }, name: { any: ['\\bschools?\\b'] } } });
  assert.equal(done.status, 200);
  const row = (await rowsOf(sb)).find(r => r.key === 'education');
  assert.deepEqual(row.rules_json, { industries: { employer: ['Higher Education', 'Primary/Secondary Education'] }, naics: { employer: ['61'] }, name: { any: ['\\bschools?\\b'] } });
  assert.equal((await loadVerticals(sb, B)).industryVertical('Higher Education', 'employer'), 'education', 'the typed rule files a company');
  await sb.from('sales_verticals').update({ rules_json: { name: { any: ['\\bschools?\\b'] }, naics: { employer: ['61'] }, industries: { employer: ['Higher Education', 'Primary/Secondary Education'] } } }).eq('key', 'education');
  assert.equal((await planVertical(sb, { businessId: B, body: { op: 'edit', key: 'education', rules: row.rules_json } })).body.unchanged, true);
  assert.match(readVertical({ rules: { naics: { any: ['6a'] } } }, { partial: true }).error, /not a NAICS code/);
  assert.match(readVertical({ rules: { name: { any: ['(unclosed'] } } }, { partial: true }).error, /not a word or pattern/);
  assert.match(readVertical({ rules: { sic: {} } }, { partial: true }).error, /rules holds industries, naics, name/);
});

test('archive never deletes: the row stays, leaves the live list and every select, keeps its code; bring back returns it to the end; an archived row is not edited', async () => {
  const sb = db();
  await loadVerticals(sb, B);
  const plan = await planVertical(sb, { businessId: B, body: { op: 'archive', key: 'fitness' } });
  assert.deepEqual([plan.body.text, plan.body.lines[0]], ['Archive Fitness?', 'Its records, campaigns and plan lines stay, filed as “archived: Fitness”.']);
  assert.equal((await actVertical(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW })).body.done, 'Fitness archived.');
  assert.equal((await rowsOf(sb)).length, 16, 'no row is deleted');
  const list = (await listVerticals(sb, B, { canEdit: true })).body, table = await loadVerticals(sb, B);
  assert.deepEqual([list.verticals.length, list.archived.map(v => v.key), table.VERTICAL_WORD.fitness, table.VERTICALS.includes('fitness')], [15, ['fitness'], 'archived: Fitness', false]);
  assert.match((await planVertical(sb, { businessId: B, body: { op: 'edit', key: 'fitness', fit: 2 } })).body.error, /brought back before it is edited/);
  assert.match((await planVertical(sb, { businessId: B, body: { op: 'create', label: 'Gyms', short_code: 'FIT', kind: 'employer' } })).body.error, /FIT is the archived Fitness's code/);
  assert.equal((await run(sb, { op: 'restore', key: 'fitness' }, NOW + 1000)).body.done, 'Fitness is back.');
  assert.equal((await listVerticals(sb, B)).body.verticals.at(-1).key, 'fitness');
});

test('reorder: one vertical moves, the live rows are numbered again, one event holds both orders; a list that moved since is 409', async () => {
  const sb = db();
  const before = (await loadVerticals(sb, B)).live.map(r => r.key);
  const plan = await planVertical(sb, { businessId: B, body: { op: 'reorder', key: 'retail', to: 0 } });
  assert.equal(plan.body.text, 'Move Retail to place 1 of 16?');
  await run(sb, { op: 'reorder', key: 'tech', to: 15 });
  assert.equal((await actVertical(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW })).status, 409);
  const done = await run(sb, { op: 'reorder', key: 'retail', to: 0 }, NOW + 1000);
  const after = (await loadVerticals(sb, B)).live.map(r => r.key);
  assert.deepEqual([done.status, after[0], after.at(-1), after.length, [...after].sort()], [200, 'retail', 'tech', 16, [...before].sort()]);
  assert.deepEqual((await rowsOf(sb)).map(r => r.sort).sort((a, b) => a - b), [...Array(16).keys()]);
  assert.match((await planVertical(sb, { businessId: B, body: { op: 'reorder', key: 'retail', to: 16 } })).body.error, /place from 0 to 15/);
});

test('undo: an edit, an archive, a move and a create are each put back (a created vertical is archived, never deleted); refused once it changed again or was undone', async () => {
  const sb = db();
  const order = (await loadVerticals(sb, B)).live.map(r => r.key);
  const edit = await run(sb, { op: 'edit', key: 'hospitality', play: 'fix_and_push', promise: 4 });
  const undone = await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: edit.body.event.id, now: NOW + 1000 });
  assert.deepEqual([undone.status, undone.body.event.kind], [200, 'undo']);
  assert.deepEqual((({ play, promise }) => [play, promise])((await rowsOf(sb)).find(r => r.key === 'hospitality')), [null, null]);
  assert.equal((await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: edit.body.event.id, now: NOW + 2000 })).body.error, 'already undone');
  const e2 = await run(sb, { op: 'edit', key: 'hospitality', fit: 5 }, NOW + 3000);
  await run(sb, { op: 'edit', key: 'hospitality', fit: 2 }, NOW + 4000);
  assert.equal((await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: e2.body.event.id, now: NOW + 5000 })).body.error, 'This changed again since - nothing was undone');
  const arch = await run(sb, { op: 'archive', key: 'general' }, NOW + 6000);
  assert.equal((await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: arch.body.event.id, now: NOW + 7000 })).status, 200);
  assert.equal((await rowsOf(sb)).find(r => r.key === 'general').archived_at, null);
  const move = await run(sb, { op: 'reorder', key: 'education', to: 0 }, NOW + 8000);
  assert.equal((await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: move.body.event.id, now: NOW + 9000 })).status, 200);
  assert.deepEqual((await loadVerticals(sb, B)).live.map(r => r.key), order);
  const made = await run(sb, { op: 'create', label: 'Logistics', short_code: 'LOG', kind: 'employer' }, NOW + 10000);
  assert.equal((await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: made.body.event.id, now: NOW + 11000 })).status, 200);
  const row = (await rowsOf(sb)).find(r => r.key === 'logistics');
  assert.ok(row && row.archived_at, 'the created vertical is archived, the row is still there');
  assert.equal((await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: randomUUID(), now: NOW })).status, 404);
});

test('category-scorecard-v1: an edit maps the Apollo lists last read (names kept beside the ids) and types the lives figure with its basis; a list never read is refused; Undo puts all of it back', async () => {
  const sb = db();
  await loadVerticals(sb, B);
  await sb.from('sales_category_scorecard_events').insert({ id: randomUUID(), business_id: B, kind: 'read_lists', at: '2026-12-11T14:00:00Z', after: { labels: [{ id: 'L1', name: 'PTR-PEO', count: 31 }, { id: 'L2', name: 'PTR-PLT', count: 15 }] }, detail: {} });
  const plan = await planVertical(sb, { businessId: B, body: { op: 'edit', key: 'peo_platforms', apollo_label_ids: ['L1', 'L2', 'L1'], lives_via_channel: 1200, lives_basis: '  Seif’s   funnel model, Dec 2026 ' } });
  assert.deepEqual([plan.status, plan.body.lines], [200, ['Apollo lists: none → PTR-PEO, PTR-PLT', 'lives via channel: not set → 1,200', 'lives basis: not set → Seif’s funnel model, Dec 2026']]);
  assert.deepEqual((await rowsOf(sb)).find(r => r.key === 'peo_platforms').apollo_label_ids ?? [], [], 'a plan writes nothing');
  const done = await actVertical(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW });
  const row = async () => (({ apollo_label_ids, apollo_label_names, lives_via_channel, lives_basis }) => [apollo_label_ids, apollo_label_names, lives_via_channel, lives_basis])((await rowsOf(sb)).find(r => r.key === 'peo_platforms'));
  assert.deepEqual([done.status, done.body.event.kind, await row()], [200, 'edit', [['L1', 'L2'], ['PTR-PEO', 'PTR-PLT'], 1200, 'Seif’s funnel model, Dec 2026']]);
  const listed = (await listVerticals(sb, B, { canEdit: true })).body.verticals.find(v => v.key === 'peo_platforms');
  assert.deepEqual([listed.apollo_label_names, listed.lives_via_channel], [['PTR-PEO', 'PTR-PLT'], 1200]);
  assert.equal((await planVertical(sb, { businessId: B, body: { op: 'edit', key: 'retail', apollo_label_ids: ['L9'] } })).status, 400, 'a list outside the last read');
  for (const bad of [{ lives_via_channel: -1 }, { lives_via_channel: '12' }, { lives_basis: 'x'.repeat(141) }, { apollo_label_ids: 'L1' }, { apollo_label_ids: Array.from({ length: 21 }, (_, i) => `L${i}`) }]) assert.ok(readVertical(bad, { partial: true }).error, JSON.stringify(bad).slice(0, 40));
  const drop = await run(sb, { op: 'edit', key: 'peo_platforms', apollo_label_ids: ['L2'] }, NOW + 1000);
  assert.deepEqual((await row()).slice(0, 2), [['L2'], ['PTR-PLT']]);
  assert.equal((await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: done.body.event.id, now: NOW + 2000 })).body.error, 'This changed again since - nothing was undone');
  await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: drop.body.event.id, now: NOW + 3000 });
  assert.equal((await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: done.body.event.id, now: NOW + 4000 })).status, 200);
  assert.deepEqual(await row(), [[], [], null, null]);
});
