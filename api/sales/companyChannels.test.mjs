// node --test api/sales/companyChannels.test.mjs  (react-scripts' Jest only runs src/)
// goals-loop-v1 Stage 3 (M4, R2): "Channels for <company>" - a member adds a channel, the owner moves the primary,
// takes the derived channel off (a typed row marked removed) and moves the signing; ONE event a change; Undo; the
// signing channel set when a client is marked signed - and a channel's target cell typed in place with its Undo.
// In-memory Supabase, invented rows. 0 network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { loadCompanyChannels, planCompanyChannels, actCompanyChannels, undoCompanyChannels, primaryChannelOf } from './companyChannels.js';
import { planTarget, actTarget, undoTarget } from './categoryTargets.js';
import { channelsOf, channelTable } from '../../src/utils/categoryScorecard.js';

const B = randomUUID(), JACK = randomUUID(), CYRUS = randomUUID(), ACME = randomUUID(), TARGET = randomUUID();
const NOW = Date.parse('2026-12-22T18:00:00Z');
const DIRECT = 'ch_direct', PEO = 'ch_peo', SUB = 'ch_peo_regional';
const channel = (key, name, kind, over = {}) => ({ id: randomUUID(), business_id: B, key, name, kind, sort: 0, default_band: kind === 'employer', archived_at: null, status: 'planned', parent_key: null, updated_at: '2026-12-01T00:00:00Z', ...over });
const db = (over = {}) => fakeSupabase({
  business_members: [{ business_id: B, user_id: JACK, name: 'Jack Carlson', role: 'owner', created_at: '2026-01-01' }, { business_id: B, user_id: CYRUS, name: 'Cyrus Y', role: 'member', created_at: '2026-02-01' }],
  profiles: [{ id: JACK, display_name: 'Jack Carlson' }, { id: CYRUS, display_name: 'Cyrus Y' }],
  sales_channels: [channel(DIRECT, 'Direct employers', 'employer'), channel(PEO, 'PEOs', 'partner', { sort: 1 }), channel(SUB, 'Regional PEOs', 'partner', { sort: 2, parent_key: PEO })],
  sales_verticals: [{ id: randomUUID(), business_id: B, key: 'logistics', label: 'Logistics', kind: 'employer', sort: 0, channel_key: DIRECT, code_source: 'standard' }],
  sales_opportunities: [{ id: ACME, business_id: B, organization: 'Acme', vertical: 'logistics', employees: 900, client_status: 'signed', signed_channel_key: null }],
  sales_targets: [{ id: TARGET, business_id: B, name: 'Tern', vertical: null, employees: null }],
  sales_goals: [], sales_company_channels: [], sales_company_channel_events: [], sales_category_weekly_targets: [], sales_category_scorecard_events: [], ...over,
});
let tick = 0;
const ctx = (role, userId, body, type = 'employer', id = ACME) => ({ businessId: B, type, id, userId, role, body, now: NOW + (tick += 1000) });
const save = async (sb, role, userId, body, type, id) => { const p = await planCompanyChannels(sb, ctx(role, userId, body, type, id)); return p.status !== 200 ? p : actCompanyChannels(sb, ctx(role, userId, p.body.confirm, type, id)); };
const rows = async sb => (await sb.from('sales_company_channels').select('*')).data.map(r => [r.channel_key, r.source, r.is_primary, r.removed]).sort();
const read = async (sb, role = 'owner') => (await loadCompanyChannels(sb, { businessId: B, type: 'employer', id: ACME, role })).body;

test('the window reads the derived channel as the primary; a member adds a channel and may not move the primary, take one off or move the signing', async () => {
  const sb = db(), first = await read(sb, 'member');
  assert.deepEqual([first.derived, first.primary, first.own, first.can_add, first.can_recategorise], [DIRECT, DIRECT, [DIRECT], true, false]);
  assert.deepEqual(first.signing, { signed: true, key: null, counts_under: DIRECT });
  assert.equal(await primaryChannelOf(sb, B, 'employer', ACME), DIRECT);

  const plan = await planCompanyChannels(sb, ctx('member', CYRUS, { primary: DIRECT, others: [PEO], note: 'landed both sides' }));
  assert.deepEqual([plan.status, plan.body.unchanged, plan.body.lines], [200, false, ['Add PEOs.', 'In sequence, contacted, replied and first meeting count in every channel ticked.']]);
  assert.deepEqual(await rows(sb), [], 'the plan wrote nothing');
  assert.equal((await actCompanyChannels(sb, ctx('member', CYRUS, { ...plan.body.confirm, expect: 'stale' }))).status, 409);
  const act = await actCompanyChannels(sb, ctx('member', CYRUS, plan.body.confirm));
  assert.equal(act.status, 200);
  assert.deepEqual(await rows(sb), [[DIRECT, 'derived', true, false], [PEO, 'typed', false, false]]);
  assert.equal(sb.db.sales_company_channel_events.length, 1);
  const ev = sb.db.sales_company_channel_events[0];
  assert.deepEqual([ev.kind, ev.record_kind, ev.record_id, ev.by_user, ev.before.rows, ev.after.rows.map(r => r.channel_key).sort()], ['set', 'opportunity', ACME, CYRUS, [], [DIRECT, PEO]]);

  for (const body of [{ primary: PEO, others: [DIRECT] }, { primary: DIRECT, others: [] }, { primary: DIRECT, others: [PEO], signed_channel_key: PEO }]) assert.equal((await planCompanyChannels(sb, ctx('member', CYRUS, body))).status, 403);
  for (const body of [{ primary: 'ch_nope', others: [] }, { primary: null, others: [PEO] }, { primary: DIRECT, others: 'x' }, { primary: DIRECT, others: [PEO], note: 'a@b' }]) assert.equal((await planCompanyChannels(sb, ctx('owner', JACK, body))).status, 400);
  assert.equal((await planCompanyChannels(sb, ctx('owner', JACK, { primary: DIRECT, others: [], signed_channel_key: PEO }))).status, 400, 'the signing counts under one of its channels');
  assert.equal((await loadCompanyChannels(sb, { businessId: B, type: 'employer', id: randomUUID() })).status, 404);
});

test('the owner moves the primary, takes the derived channel off (it stays off: a typed row marked removed) and moves the signing; Undo puts the rows and the signing back', async () => {
  const sb = db();
  await save(sb, 'member', CYRUS, { primary: DIRECT, others: [PEO] });
  const moved = await save(sb, 'owner', JACK, { primary: PEO, others: [DIRECT], signed_channel_key: PEO });
  assert.equal(moved.status, 200);
  assert.deepEqual(await rows(sb), [[DIRECT, 'derived', false, false], [PEO, 'typed', true, false]]);
  assert.equal(sb.db.sales_opportunities[0].signed_channel_key, PEO);
  const now = await read(sb);
  assert.deepEqual([now.primary, now.own, now.signing], [PEO, [DIRECT, PEO], { signed: true, key: PEO, counts_under: PEO }]);

  const off = await save(sb, 'owner', JACK, { primary: SUB, others: [], signed_channel_key: null });
  assert.equal(off.status, 200);
  assert.deepEqual(await rows(sb), [[DIRECT, 'typed', false, true], [SUB, 'typed', true, false]]);
  const C = channelTable(sb.db.sales_channels.map(r => ({ ...r, archived: false })));
  assert.deepEqual(channelsOf({ derived: DIRECT, rows: sb.db.sales_company_channels }, C), { own: [SUB], channels: [SUB, PEO], primary: SUB, families: 1 }, 'the reader: the derived one is off, the sub-channel rolls up to its parent once');

  const ev = sb.db.sales_company_channel_events.filter(e => e.kind === 'set').pop();
  assert.equal((await undoCompanyChannels(sb, { businessId: B, userId: CYRUS, eventId: ev.id, role: 'member', now: NOW + (tick += 1000) })).status, 403, 'another member’s change');
  const undo = await undoCompanyChannels(sb, { businessId: B, userId: JACK, eventId: ev.id, role: 'owner', now: NOW + (tick += 1000) });
  assert.equal(undo.status, 200);
  assert.deepEqual(await rows(sb), [[DIRECT, 'derived', false, false], [PEO, 'typed', true, false]]);
  assert.equal(sb.db.sales_opportunities[0].signed_channel_key, PEO);
  assert.equal((await undoCompanyChannels(sb, { businessId: B, userId: JACK, eventId: ev.id, role: 'owner', now: NOW + (tick += 1000) })).status, 409, 'already undone');
  assert.deepEqual(sb.db.sales_company_channel_events.map(e => e.kind), ['set', 'set', 'set', 'undo']);

  const none = await save(sb, 'owner', JACK, { primary: null, others: [] });
  assert.equal(none.status, 200);
  assert.deepEqual(await rows(sb), [[DIRECT, 'typed', false, true]]);
  assert.equal(await primaryChannelOf(sb, B, 'employer', ACME), null, 'uncategorised');
});

test('Undo of a tag still works after the company was marked signed since: the signing channel is not that change’s, and it stays', async () => {
  const sb = db();
  const tagged = await save(sb, 'member', CYRUS, { primary: DIRECT, others: [PEO] });
  sb.db.sales_opportunities[0].signed_channel_key = DIRECT;
  const undo = await undoCompanyChannels(sb, { businessId: B, userId: CYRUS, eventId: tagged.body.event.id, role: 'member', now: NOW + (tick += 1000) });
  assert.equal(undo.status, 200);
  assert.deepEqual(await rows(sb), []);
  assert.equal(sb.db.sales_opportunities[0].signed_channel_key, DIRECT);
});

test('a target with no vertical has no derived channel: the first channel a member adds is its primary; a target has no signing', async () => {
  const sb = db();
  const r = await save(sb, 'member', CYRUS, { primary: PEO, others: [] }, 'target', TARGET);
  assert.equal(r.status, 200);
  assert.deepEqual(await rows(sb), [[PEO, 'typed', true, false]]);
  const body = (await loadCompanyChannels(sb, { businessId: B, type: 'target', id: TARGET, role: 'member' })).body;
  assert.deepEqual([body.derived, body.primary, body.signing, body.pills], [null, PEO, null, [{ key: PEO, name: 'PEOs', primary: true }]]);
  assert.equal((await planCompanyChannels(sb, ctx('owner', JACK, { primary: PEO, others: [], signed_channel_key: PEO }, 'target', TARGET))).status, 400);
});

test('a channel’s target typed in place: the plan writes nothing, the act makes the row typed with one type_target event, a moved cell is refused, Undo restores or removes', async () => {
  const WEEK = '2026-12-21';
  const sb = db({ sales_category_weekly_targets: [{ id: randomUUID(), business_id: B, vertical_key: DIRECT, week_start: WEEK, measure: 'first_meeting', target: 2, source: 'formula', basis: 'the channel’s first meetings a week', detail: null }] });
  const cell = async m => (await sb.from('sales_category_weekly_targets').select('*').eq('vertical_key', DIRECT).eq('measure', m)).data[0] || null;
  const ask = { channel_key: DIRECT, measure: 'first_meeting', week: WEEK, value: 3 };
  const plan = await planTarget(sb, { businessId: B, body: ask });
  assert.deepEqual([plan.status, plan.body.unchanged, plan.body.confirm], [200, false, { ...ask, expect: 2 }]);
  assert.match(plan.body.title, /^Type the target for Direct employers · First meeting · week of Dec 21: 2 · formula → 3 · typed\./);
  assert.equal((await cell('first_meeting')).target, 2);
  assert.equal((await actTarget(sb, { businessId: B, userId: JACK, body: { ...plan.body.confirm, expect: 5 }, now: NOW })).status, 409);
  const act = await actTarget(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW });
  assert.deepEqual([act.status, act.body.applied], [200, true]);
  assert.deepEqual([(await cell('first_meeting')).target, (await cell('first_meeting')).source, (await cell('first_meeting')).typed_by], [3, 'typed', JACK]);
  const ev = sb.db.sales_category_scorecard_events[0];
  assert.deepEqual([ev.kind, ev.week_start, ev.detail, ev.before.cell.target, ev.before.cell.source, ev.after.cell], ['type_target', WEEK, { channel_key: DIRECT, measure: 'first_meeting' }, 2, 'formula', { target: 3, source: 'typed' }]);
  assert.equal((await planTarget(sb, { businessId: B, body: ask })).body.unchanged, true);
  const undo = await undoTarget(sb, { businessId: B, userId: JACK, eventId: ev.id, now: NOW + 1000 });
  assert.equal(undo.status, 200);
  assert.deepEqual([(await cell('first_meeting')).target, (await cell('first_meeting')).source, (await cell('first_meeting')).basis], [2, 'formula', 'the channel’s first meetings a week']);

  const fresh = await actTarget(sb, { businessId: B, userId: JACK, body: (await planTarget(sb, { businessId: B, body: { ...ask, measure: 'lives', value: 500 } })).body.confirm, now: NOW + 2000 });
  assert.equal((await cell('lives')).source, 'typed');
  assert.equal((await undoTarget(sb, { businessId: B, userId: JACK, eventId: fresh.body.event.id, now: NOW + 3000 })).status, 200);
  assert.equal(await cell('lives'), null, 'a cell that was not there goes');
  for (const body of [{ ...ask, measure: 'nope' }, { ...ask, week: '2026-12-22' }, { ...ask, value: -1 }]) assert.equal((await planTarget(sb, { businessId: B, body })).status, 400);
  assert.equal((await planTarget(sb, { businessId: B, body: { ...ask, channel_key: 'ch_gone' } })).status, 404);
});
