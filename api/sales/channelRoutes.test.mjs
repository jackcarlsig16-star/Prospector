// node --test api/sales/channelRoutes.test.mjs  (react-scripts' Jest only runs src/)
// category-scorecard-v1 Stage 4b: channelOf (band edges, the default band, a partner vertical whole, no channel), the
// generated ch_ key, the share as typed, Settings › Plan › Channels' writes (plan writes nothing; act = one row set +
// one event; the default band rule; undo) and the vertical side (a ch_ key refused, the channel stored as the direct
// family's default band). In-memory Supabase, invented rows. 0 network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { listChannels, planChannel, actChannel, undoChannelEvent, readChannel } from './channelRoutes.js';
import { listVerticals, planVertical, actVertical, undoVerticalEvent } from './verticalRoutes.js';
import { loadVerticals } from './verticals.js';
import { channelOf, channelTable, channelKeyOf, bandWord, readShare, isCategoryKey, UNCATEGORISED } from '../../src/utils/categoryScorecard.js';

const B = randomUUID(), JACK = randomUUID(), CYRUS = randomUUID(), STRANGER = randomUUID();
const NOW = Date.parse('2026-12-21T18:00:00Z');
const BIG = 'ch_direct_employers_500', SMALL = 'ch_direct_employers_under_500', BRK = 'ch_brokers_and_consultancies';
const db = () => fakeSupabase({
  business_members: [{ business_id: B, user_id: JACK, name: 'Jack Carlson', role: 'owner', created_at: '2026-01-01' }, { business_id: B, user_id: CYRUS, name: 'Cyrus Y', role: 'member', created_at: '2026-02-01' }],
  profiles: [{ id: JACK, display_name: 'Jack Carlson' }, { id: CYRUS, display_name: 'Cyrus Y' }],
  sales_settings: [{ business_id: B }], sales_settings_events: [], sales_channels: [], sales_channel_events: [],
});
let tick = 0;
const run = async (sb, body) => { const p = await planChannel(sb, { businessId: B, body }); if (p.status !== 200) return p; tick += 1000; return actChannel(sb, { businessId: B, userId: JACK, body: p.body.confirm, now: NOW + tick }); };
const undo = (sb, eventId) => { tick += 1000; return undoChannelEvent(sb, { businessId: B, userId: JACK, eventId, now: NOW + tick }); };
const rowsOf = async sb => (await sb.from('sales_channels').select('*')).data;
const rowOf = async (sb, key) => (await rowsOf(sb)).find(r => r.key === key);
const defaults = async sb => (await rowsOf(sb)).filter(r => r.default_band && !r.archived_at).map(r => r.key);
const three = async sb => {
  await run(sb, { op: 'create', name: 'Direct employers under 500', kind: 'employer', headcount_min: 1, headcount_max: 500 });
  await run(sb, { op: 'create', name: 'Direct employers 500+', kind: 'employer', headcount_min: 500 });
  await run(sb, { op: 'create', name: 'Brokers & consultancies', kind: 'partner', lives_via_channel: 5000, lives_basis: 'deal size from the plan' });
};

test('channelOf: band edges 499 / 500, no headcount and a gap land in the default band, a partner vertical goes whole, no channel = uncategorised', () => {
  const rows = [
    { key: BIG, name: 'Direct employers 500+', kind: 'employer', headcount_min: 500, headcount_max: null, default_band: false, sort: 0 },
    { key: SMALL, name: 'Direct employers under 500', kind: 'employer', headcount_min: 100, headcount_max: 500, default_band: true, sort: 1 },
    { key: BRK, name: 'Brokers & consultancies', kind: 'partner', sort: 2 },
  ];
  const C = channelTable(rows), of = (channel_key, headcount) => channelOf({ channel_key, headcount }, C);
  assert.deepEqual([of(SMALL, 499), of(SMALL, 500), of(BIG, 499), of(BIG, 500), of(BIG, 250000)], [SMALL, BIG, SMALL, BIG, BIG], 'min <= h < max; whichever employer row the vertical points at, the band decides');
  assert.deepEqual([of(BIG, null), of(BIG, 0), of(SMALL, undefined)], [SMALL, SMALL, SMALL], 'no headcount -> the default band');
  assert.equal(of(BIG, 40), SMALL, 'a headcount no band holds (under 100) -> the default band, never uncategorised');
  assert.deepEqual([of(BRK, 90000), of(BRK, null)], [BRK, BRK], 'a partner vertical maps whole, whatever its size');
  assert.deepEqual([of(null, 800), of(undefined, null), of('ch_gone', 800), channelOf({}, C)], [UNCATEGORISED, UNCATEGORISED, UNCATEGORISED, UNCATEGORISED], 'a vertical with no channel reports under uncategorised');
  const archived = channelTable(rows.map(r => (r.key === BRK ? { ...r, archived: true } : r)));
  assert.equal(channelOf({ channel_key: BRK }, archived), UNCATEGORISED);
  const noDefault = channelTable(rows.map(r => ({ ...r, default_band: false })));
  assert.deepEqual([channelOf({ channel_key: BIG, headcount: 800 }, noDefault), channelOf({ channel_key: BIG, headcount: null }, noDefault)], [BIG, UNCATEGORISED]);
  assert.deepEqual(rows.map(bandWord).concat(bandWord({ headcount_min: 1, headcount_max: 500 })), ['500+', '100–499', null, 'under 500']);
});

test('keys and shares: a channel key is generated under ch_ and never typed; a share typed 25, 25% or 0.25 is 0.25', () => {
  assert.deepEqual(['Direct employers 500+', 'Brokers & consultancies', '  PEOs ', '!!!', ''].map(channelKeyOf), [BIG, BRK, 'ch_peos', '', '']);
  assert.ok(channelKeyOf('x'.repeat(80)).length <= 40);
  assert.deepEqual([isCategoryKey(BIG), isCategoryKey(UNCATEGORISED), isCategoryKey('healthcare'), isCategoryKey('childcare')], [true, true, false, false]);
  assert.deepEqual(['25', '25%', '0.25', 0.25, ' 12.5 % ', '1', '100', '0', '', null].map(readShare), [0.25, 0.25, 0.25, 0.25, 0.125, 1, 1, 0, null, null]);
  assert.ok(['150', 'x', '-1', '101%'].every(v => Number.isNaN(readShare(v))));
  assert.equal(readChannel({ name: 'A', kind: 'partner', share: 25 }).fields.share, 0.25);
  assert.match(readChannel({ name: 'A', kind: 'partner', share: 150 }).error, /percentage \(25\) or a fraction \(0\.25\)/);
  assert.match(readChannel({ name: 'A', kind: 'partner', key: 'mine', deal_size: 0 }).error, /deal size is a number over 0/);
});

test('create: nothing is seeded and the plan writes nothing; act adds one row with a generated ch_ key and one event; the first employer channel is the default band', async () => {
  const sb = db();
  assert.deepEqual((await listChannels(sb, B, { canEdit: true })).body.channels, []);
  const plan = await planChannel(sb, { businessId: B, body: { op: 'create', name: 'Direct employers under 500', kind: 'employer', headcount_min: 1, headcount_max: 500, key: 'typed_key' } });
  assert.deepEqual([plan.status, plan.body.key, plan.body.lines[0], plan.body.lines[1], /default band/.test(plan.body.lines[2]), 'key' in plan.body.confirm, (await rowsOf(sb)).length], [200, SMALL, `key ${SMALL} · never changes`, 'Employer · under 500', true, true, 0]);
  await three(sb);
  const rows = await rowsOf(sb);
  assert.deepEqual(rows.map(r => [r.key, r.kind, r.default_band, r.sort]), [[SMALL, 'employer', true, 0], [BIG, 'employer', false, 1], [BRK, 'partner', false, 2]]);
  assert.deepEqual((await sb.from('sales_channel_events').select('*')).data.map(e => [e.kind, e.after.key, e.by_user]), [['create', SMALL, JACK], ['create', BIG, JACK], ['create', BRK, JACK]]);
  const list = (await listChannels(sb, B, { canEdit: true })).body;
  assert.deepEqual(list.channels.map(c => [c.name, c.band, c.default_band, c.lives_via_channel, c.verticals]), [['Direct employers under 500', 'under 500', true, null, []], ['Direct employers 500+', '500+', false, null, []], ['Brokers & consultancies', null, false, 5000, []]]);
  assert.deepEqual([list.can_edit, list.members.map(m => m.name), list.kinds.map(k => k.id)], [true, ['Jack', 'Cyrus'], ['employer', 'partner']]);
});

test('the rules the database also holds are refused in words: a band on a partner, max under min, a name twice, a kind change, a stranger as owner', async () => {
  const sb = db();
  await three(sb);
  const plan = body => planChannel(sb, { businessId: B, body });
  assert.match((await plan({ op: 'create', name: 'PEOs', kind: 'partner', headcount_min: 10 })).body.error, /belong to employer channels/);
  assert.match((await plan({ op: 'create', name: 'PEOs', kind: 'partner', default_band: true })).body.error, /belong to employer channels/);
  assert.match((await plan({ op: 'create', name: 'Mid', kind: 'employer', headcount_min: 500, headcount_max: 500 })).body.error, /ends above where it starts/);
  assert.deepEqual([(await plan({ op: 'create', name: 'brokers &  CONSULTANCIES', kind: 'partner' })).status, (await plan({ op: 'create', name: 'Brokers and consultancies', kind: 'partner' })).status], [409, 409], 'the same name in any case, and a name that makes the same key');
  assert.match((await plan({ op: 'edit', key: BRK, kind: 'employer' })).body.error, /keeps the kind/);
  assert.match((await plan({ op: 'edit', key: BRK, owner_user_id: STRANGER })).body.error, /not a member/);
  assert.match((await plan({ op: 'edit', key: BRK, name: 'Direct employers 500+' })).body.error, /already a channel/);
  assert.equal((await plan({ op: 'edit', key: 'ch_nope', name: 'X' })).status, 404);
  assert.equal((await rowsOf(sb)).length, 3);
});

test('edit: only what moved is written, with one event; a share typed 25 is stored 0.25; Undo puts it back and refuses once the row changed again; a stale card is refused', async () => {
  const sb = db();
  await three(sb);
  const plan = await planChannel(sb, { businessId: B, body: { op: 'edit', key: BRK, name: 'Brokers', share: 25, owner_user_id: CYRUS, counts_as: 'member', lives_target: 120000, deal_size: 5000, meetings_per_week: 3 } });
  assert.deepEqual(plan.body.lines, ['name: Brokers & consultancies → Brokers', 'lives target: not set → 120,000', 'share: not set → 25 %', 'deal size: not set → 5,000', 'meetings a week: not set → 3', 'owner: not set → Cyrus', 'counts as: not set → Member lives']);
  const done = await actChannel(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW + 9e4 });
  const row = await rowOf(sb, BRK);
  assert.deepEqual([done.status, done.body.done, row.name, row.key, row.share, row.owner_user_id, row.lives_via_channel], [200, 'Brokers saved.', 'Brokers', BRK, 0.25, CYRUS, 5000], 'a rename keeps the key');
  assert.equal((await actChannel(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW + 9e4 })).status, 409, 'the card is stale once the row moved');
  assert.equal((await run(sb, { op: 'edit', key: BRK, share: '25%' })).body.unchanged, true);
  const back = await undo(sb, done.body.event.id);
  assert.deepEqual([back.status, (await rowOf(sb, BRK)).name, (await rowOf(sb, BRK)).share, (await rowOf(sb, BRK)).owner_user_id], [200, 'Brokers & consultancies', null, null]);
  assert.equal((await undo(sb, done.body.event.id)).status, 409);
  const second = await run(sb, { op: 'edit', key: BRK, lives_basis: 'a' });
  await run(sb, { op: 'edit', key: BRK, lives_basis: 'b' });
  assert.match((await undo(sb, second.body.event.id)).body.error, /changed again since/);
});

test('the default band: one live default at all times - marking another moves it (Undo moves it back), it cannot be switched off or archived while another employer channel is live', async () => {
  const sb = db();
  await three(sb);
  assert.deepEqual(await defaults(sb), [SMALL]);
  assert.match((await planChannel(sb, { businessId: B, body: { op: 'edit', key: SMALL, default_band: false } })).body.error, /always the default band/);
  assert.match((await planChannel(sb, { businessId: B, body: { op: 'archive', key: SMALL } })).body.error, /always the default band/);
  const moved = await run(sb, { op: 'edit', key: BIG, default_band: true });
  assert.deepEqual([moved.status, await defaults(sb)], [200, [BIG]]);
  assert.equal((await undo(sb, moved.body.event.id)).status, 200);
  assert.deepEqual(await defaults(sb), [SMALL]);
  const gone = await run(sb, { op: 'archive', key: BIG });
  assert.deepEqual([gone.body.done, (await listChannels(sb, B)).body.archived.map(c => c.key)], ['Direct employers 500+ archived.', [BIG]]);
  const last = await run(sb, { op: 'archive', key: SMALL });
  assert.equal(last.status, 200, 'the only employer channel can be archived');
  const again = await run(sb, { op: 'restore', key: BIG });
  assert.deepEqual([again.status, await defaults(sb)], [200, [BIG]], 'the only employer channel back is the default band');
  await run(sb, { op: 'restore', key: SMALL });
  assert.deepEqual(await defaults(sb), [BIG], 'a band that comes back does not take the default');
});

test('archive never deletes; reorder re-numbers the live rows; both are undone', async () => {
  const sb = db();
  await three(sb);
  const order = async () => (await listChannels(sb, B)).body.channels.map(c => c.key);
  const move = await run(sb, { op: 'reorder', key: BRK, to: 0 });
  assert.deepEqual([move.status, await order()], [200, [BRK, SMALL, BIG]]);
  assert.equal((await undo(sb, move.body.event.id)).status, 200);
  assert.deepEqual(await order(), [SMALL, BIG, BRK]);
  const gone = await run(sb, { op: 'archive', key: BRK });
  assert.deepEqual([await order(), (await rowsOf(sb)).length, !!(await rowOf(sb, BRK)).archived_at], [[SMALL, BIG], 3, true]);
  assert.equal((await planChannel(sb, { businessId: B, body: { op: 'edit', key: BRK, name: 'X' } })).status, 409);
  assert.equal((await undo(sb, gone.body.event.id)).status, 200);
  assert.deepEqual(await order(), [SMALL, BIG, BRK]);
  const made = await run(sb, { op: 'create', name: 'Credit unions', kind: 'partner' });
  assert.equal((await undo(sb, made.body.event.id)).status, 200);
  assert.deepEqual([await order(), (await rowsOf(sb)).length], [[SMALL, BIG, BRK], 4], 'a created channel is archived by Undo, never deleted');
  assert.deepEqual((await sb.from('sales_channel_events').select('kind')).data.map(e => e.kind).filter(k => k === 'undo').length, 3);
});

test('verticals: a key starting ch_ is refused; a vertical’s channel is one of the live channels, an employer channel stored once as the direct family’s default band; Undo clears it', async () => {
  const sb = db();
  await three(sb);
  await loadVerticals(sb, B);
  const vplan = body => planVertical(sb, { businessId: B, body });
  const refused = await vplan({ op: 'create', label: 'Ch partners', kind: 'partner' });
  assert.deepEqual([refused.status, /cannot start with ch_/.test(refused.body.error)], [400, true]);
  const list = (await listVerticals(sb, B, { canEdit: true })).body;
  assert.deepEqual([list.channels, list.verticals[0].channel, list.verticals[0].channel_key], [[{ value: SMALL, label: 'Direct employers' }, { value: BRK, label: 'Brokers & consultancies' }], null, null]);
  const key = list.verticals.find(v => v.kind === 'employer').key;
  const plan = await vplan({ op: 'edit', key, channel_key: BIG });
  assert.deepEqual([plan.status, plan.body.lines], [200, ['channel: not set → Direct employers']]);
  const done = await actVertical(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW + 5e5 });
  const stored = async () => (await sb.from('sales_verticals').select('*').eq('key', key)).data[0].channel_key;
  assert.deepEqual([done.status, await stored()], [200, SMALL]);
  const after = (await listVerticals(sb, B)).body.verticals.find(v => v.key === key);
  assert.deepEqual([after.channel, (await listChannels(sb, B)).body.channels.map(c => c.verticals.length)], [SMALL, [1, 1, 0]], 'both direct rows count the vertical');
  assert.equal((await vplan({ op: 'edit', key, channel_key: 'ch_nope' })).status, 400);
  assert.equal((await vplan({ op: 'edit', key, channel_key: 'healthcare' })).status, 400);
  assert.deepEqual((await vplan({ op: 'edit', key, channel_key: null })).body.lines, ['channel: Direct employers → not set']);
  assert.equal((await undoVerticalEvent(sb, { businessId: B, userId: JACK, eventId: done.body.event.id, now: NOW + 6e5 })).status, 200);
  assert.equal(await stored(), null);
});

test('goals-loop-v1 Stage 2: the end-of-year goal, the status and a sub-channel one level under a live channel of its kind', async () => {
  const sb = db();
  await three(sb);
  const made = await run(sb, { op: 'create', name: 'PEOs', kind: 'partner', status: 'proposed', parent_key: BRK, eoy_goal_count: 3, eoy_goal_label: 'PEO partnerships' });
  assert.equal(made.status, 201);
  const peo = await rowOf(sb, 'ch_peos');
  assert.deepEqual([peo.status, peo.parent_key, peo.eoy_goal_count, peo.eoy_goal_label, (await rowOf(sb, BRK)).status], ['proposed', BRK, 3, 'PEO partnerships', 'planned']);
  const plan = await planChannel(sb, { businessId: B, body: { op: 'edit', key: 'ch_peos', status: 'planned', parent_key: null, eoy_goal_count: 4 } });
  assert.deepEqual(plan.body.lines, ['end-of-year goal: 3 → 4', 'status: Proposed → Planned', 'under: Brokers & consultancies → not set']);
  const refuse = async body => (await planChannel(sb, { businessId: B, body })).body.error;
  assert.equal(await refuse({ op: 'edit', key: 'ch_peos', parent_key: 'ch_peos' }), 'A channel is not its own parent');
  assert.equal(await refuse({ op: 'edit', key: 'ch_peos', parent_key: BIG }), 'A sub-channel has its parent’s kind');
  assert.equal(await refuse({ op: 'edit', key: 'ch_peos', parent_key: 'ch_nowhere' }), 'That parent is not a live channel - reload');
  assert.equal(await refuse({ op: 'edit', key: BRK, parent_key: 'ch_peos' }), 'PEOs is itself a sub-channel: pick its parent');
  await run(sb, { op: 'create', name: 'Marketplaces', kind: 'partner' });
  assert.equal(await refuse({ op: 'edit', key: BRK, parent_key: 'ch_marketplaces' }), 'This channel has sub-channels of its own, so it cannot go under another');
  assert.equal(await refuse({ op: 'create', name: 'Deeper', kind: 'partner', parent_key: 'ch_peos' }), 'PEOs is itself a sub-channel: pick its parent');
  assert.equal(await refuse({ op: 'archive', key: BRK }), 'PEOs sits under Brokers & consultancies: move it first');
  assert.equal(await refuse({ op: 'edit', key: 'ch_peos', status: 'maybe' }), 'status must be one of planned, proposed');
  assert.equal(await refuse({ op: 'edit', key: 'ch_peos', eoy_goal_count: 2.5 }), 'The end-of-year goal is a whole number of 0 or more, or empty');
  await run(sb, { op: 'edit', key: BRK, lives_target: 600, deal_size: 50 });
  const list = (await listChannels(sb, B, { canEdit: true })).body;
  assert.deepEqual([list.channels.find(c => c.key === 'ch_peos').parent, list.channels.find(c => c.key === BRK).deals_needed, list.statuses.map(s => s.id)], ['Brokers & consultancies', 12, ['planned', 'proposed']]);
});
