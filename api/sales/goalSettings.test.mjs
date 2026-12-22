// node --test api/sales/goalSettings.test.mjs  (react-scripts' Jest only runs src/)
// goals-loop-v1 Stage 2: the goal settings behind Settings › Plan - one key a save with its basis and one event, the
// shape pair refused, Undo; the settings file read by hand (the plan's YAML shape, INVENTED values), its import as
// plan -> act (one batch id, one settings_import event) -> Undo as one. In-memory Supabase. 0 network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { loadGoalSettings, saveGoalSetting, undoGoalSetting, planImport, actImport, undoImport } from './goalSettings.js';
import { readSettingsFile, parseSettingsYaml, goalValueError, goalRow, goalParse, isAssumption, shapeError, SHAPE_REFUSAL, GOAL_KEYS } from '../../src/utils/goalSettings.js';

const B = randomUUID(), JACK = randomUUID(), CYRUS = randomUUID();
const NOW = Date.parse('2031-02-12T18:00:00Z');
const db = (extra = {}) => fakeSupabase({
  business_members: [{ business_id: B, user_id: JACK, name: 'Jack Carlson', role: 'owner', created_at: '2026-01-01' }, { business_id: B, user_id: CYRUS, name: 'Cyrus Y', role: 'member', created_at: '2026-02-01' }], profiles: [{ id: JACK, display_name: 'Jack Carlson' }, { id: CYRUS, display_name: 'Cyrus Y' }],
  sales_settings: [{ business_id: B }], sales_settings_events: [], sales_goal_settings: [], sales_goal_setting_events: [], sales_weekly_events: [], sales_channels: [], sales_channel_events: [], ...extra,
});
let tick = 0;
const save = (sb, body) => { tick += 1000; return saveGoalSetting(sb, { businessId: B, userId: JACK, body, now: NOW + tick }); };
const rows = async sb => (await sb.from('sales_goal_settings').select('*')).data;
const valueOf = async (sb, key) => (await rows(sb)).find(r => r.key === key)?.value ?? null;
const FILE = `year: 2031
goal_lives: 13000
count_lives_from: 2031-01-06
quarter_added_lives: [1300, 2600, 3900, 5200]
in_quarter_shape: {start: 0.5, end: 1.5}

senders: 3
email_cap: 10                    # per sender per day
after_date: 2031-02-03
meetings: {dec: 1, q1_start: 2, q1_end: 8, q2: 9, q3: 10, q4: 11}
reply_rate: 0.02                 # basis: an invented rate
close_rate: 0.25                 # basis: plan assumption, test in Q1
q1_all_direct: true
status: {green: 0.80, amber: 0.40}   # share of target
pace_window_weeks: 6
`;

test('the 31 keys: each value is checked by its row; a rate is a fraction, a plan date a Monday, a per-quarter key a list of four', () => {
  assert.equal(GOAL_KEYS.length, 31);
  const wrong = (key, v) => goalValueError(goalRow(key), v);
  assert.deepEqual([wrong('reply_rate', 0.01), wrong('reply_rate', 1.5), wrong('sign_lag_weeks', 2.5), wrong('count_lives_from', '2031-01-06'), wrong('count_lives_from', '2031-01-07'), wrong('tracking_start', '2030-10-13')], [null, '0 to 1', 'A whole number', null, 'A Monday', null]);
  assert.deepEqual([wrong('quarter_added_lives', [1, 2, 3]), wrong('quarter_added_lives', [1, 2, 3, 4]), wrong('q1_all_direct', 'yes'), wrong('quarter_milestone_q1', 'a@b'), wrong('goal_lives', null)], ['Four figures: Q1, Q2, Q3, Q4', null, 'Yes or no', 'No “@” here', null]);
  assert.deepEqual([goalParse(goalRow('quarter_added_lives'), '48,000 · 376,000 · 742,000 · 1,234,000'), goalParse(goalRow('q1_all_direct'), 'Yes'), goalParse(goalRow('goal_lives'), '2,400,000'), goalParse(goalRow('goal_lives'), '')], [[48000, 376000, 742000, 1234000], true, 2400000, null]);
  assert.deepEqual([shapeError({ shape_start: 0.7, shape_end: 1.3 }), shapeError({ shape_start: 0.8, shape_end: 1.3 }), shapeError({ shape_start: 0.8 })], [null, SHAPE_REFUSAL, null]);
  assert.deepEqual([isAssumption(goalRow('reply_rate'), 'Plan ASSUMPTION, test in Q1'), isAssumption(goalRow('reply_rate'), '3 per 300 sends'), isAssumption(goalRow('lives_per_signed_employer'), null)], [true, false, true]);
});

test('the settings file: scalars, an inline list and map, a "# basis:" note; an "@" refuses the file', () => {
  const y = parseSettingsYaml(FILE);
  assert.deepEqual([y.values.year, y.values.count_lives_from, y.values.quarter_added_lives, y.values.in_quarter_shape, y.values.q1_all_direct], [2031, '2031-01-06', [1300, 2600, 3900, 5200], { start: 0.5, end: 1.5 }, true]);
  const r = readSettingsFile(FILE);
  assert.deepEqual(r.settings.map(s => s.key), ['goal_lives', 'count_lives_from', 'quarter_added_lives', 'shape_start', 'shape_end', 'meetings_dec', 'meetings_q1_start', 'meetings_q1_end', 'meetings_q2', 'meetings_q3', 'meetings_q4', 'reply_rate', 'close_rate', 'q1_all_direct']);
  assert.deepEqual(r.settings.filter(s => s.basis).map(s => [s.key, s.basis]), [['reply_rate', 'an invented rate'], ['close_rate', 'plan assumption, test in Q1']]);
  assert.deepEqual(r.scorecard, [{ key: 'people_sending', value: 3 }, { key: 'email_cap', value: 10 }, { key: 'email_cap_after_date', value: '2031-02-03' }, { key: 'green_pct', value: 80 }, { key: 'amber_pct', value: 40 }, { key: 'rate_weeks', value: 6 }]);
  assert.deepEqual(r.skipped.map(s => s.name), ['year']);
  assert.match(readSettingsFile(`${FILE}owner: someone@example.com\n`).error, /holds an “@”/);
  assert.equal(readSettingsFile('reply_rate: 4\n').error, 'reply_rate: 0 to 1');
  assert.equal(readSettingsFile('count_lives_from: 2031-01-07\n').error, 'count_lives_from: A Monday');
  assert.equal(readSettingsFile('year: 2031\n').error, 'The file names no setting');
});

test('a save: one row, its basis, one event; the same value again writes nothing; Undo puts it back and refuses once it moved', async () => {
  const sb = db();
  const r = await save(sb, { key: 'reply_rate', value: 0.02, basis: '  an invented   rate ' });
  assert.deepEqual([r.status, r.body.applied, r.body.saved.basis], [200, true, 'an invented rate']);
  assert.deepEqual((await rows(sb)).map(x => [x.key, x.value, x.basis, x.updated_by]), [['reply_rate', 0.02, 'an invented rate', JACK]]);
  assert.equal((await save(sb, { key: 'reply_rate', value: 0.02, basis: 'an invented rate' })).body.applied, false);
  const second = await save(sb, { key: 'reply_rate', value: 0.03, basis: 'an invented rate' });
  const log = (await sb.from('sales_goal_setting_events').select('*')).data;
  assert.deepEqual(log.map(e => [e.kind, e.old_value, e.new_value, e.batch_id ?? null]), [['set', null, 0.02, null], ['set', 0.02, 0.03, null]]);
  assert.equal((await undoGoalSetting(sb, { businessId: B, userId: JACK, eventId: r.body.event_id })).status, 409);
  assert.equal((await undoGoalSetting(sb, { businessId: B, userId: JACK, eventId: second.body.event_id })).status, 200);
  assert.equal(await valueOf(sb, 'reply_rate'), 0.02);
  assert.equal((await save(sb, { key: 'no_such_key', value: 1 })).status, 400);
  assert.equal((await save(sb, { key: 'reply_rate', value: 7 })).body.error, 'Reply rate: 0 to 1');
  assert.equal((await save(sb, { key: 'reply_rate', value: 0.02, basis: 'ask a@b.c' })).body.error, 'Reply rate: No “@” in a basis');
  const cleared = await save(sb, { key: 'reply_rate', value: null, basis: 'kept?' });
  assert.deepEqual([cleared.body.applied, await valueOf(sb, 'reply_rate'), (await rows(sb))[0].basis], [true, null, null]);
});

test('the shape pair: a start and an end that do not add to 2 are refused on whichever is typed, never normalised', async () => {
  const sb = db();
  assert.equal((await save(sb, { key: 'shape_start', value: 0.8 })).status, 200);
  const bad = await save(sb, { key: 'shape_end', value: 1.3 });
  assert.deepEqual([bad.status, bad.body.error], [400, `Shape, week 13: ${SHAPE_REFUSAL}`]);
  assert.equal((await save(sb, { key: 'shape_end', value: 1.2 })).status, 200);
  assert.equal((await save(sb, { key: 'shape_start', value: 0.7 })).status, 400);
  assert.equal((await planImport(sb, { businessId: B, body: { yaml: 'shape_start: 0.6\n' } })).body.error, `Shape: ${SHAPE_REFUSAL}`);
});

test('the import: plan lists every key and writes nothing; act = the rows under one batch id + ONE settings_import event; Undo takes all of it back', async () => {
  const sb = db({ sales_goal_settings: [{ business_id: B, key: 'goal_lives', value: 13000, basis: 'typed before', updated_at: '2031-01-01T00:00:00Z' }, { business_id: B, key: 'meetings_q2', value: 4, basis: 'typed before', updated_at: '2031-01-01T00:00:00Z' }] });
  const plan = await planImport(sb, { businessId: B, body: { yaml: FILE, filename: 'settings.yaml' } });
  assert.equal(plan.status, 200);
  assert.deepEqual([plan.body.keys, plan.body.named, plan.body.text], [19, 20, 'Set 19 settings from settings.yaml?']);
  assert.ok(!plan.body.rows.some(r => r.key === 'goal_lives'));
  assert.deepEqual(plan.body.rows.find(r => r.key === 'meetings_q2'), { key: 'meetings_q2', title: 'Q2', group: 'First meetings', from: '4 a week', to: '9 a week', basis: 'typed before' });
  assert.deepEqual(plan.body.rows.find(r => r.key === 'scorecard_green_pct'), { key: 'scorecard_green_pct', title: 'Green from', group: 'Scorecard settings', from: 'the default', to: '80 %', basis: null });
  assert.deepEqual(plan.body.skipped.map(s => s.name), ['year']);
  assert.equal((await rows(sb)).length, 2);
  assert.equal((await planImport(sb, { businessId: B, body: { yaml: 'x@y: 1' } })).status, 400);

  assert.equal((await actImport(sb, { businessId: B, userId: JACK, body: { ...plan.body.confirm, expect: 'stale' }, now: NOW })).status, 409);
  const act = await actImport(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW });
  assert.deepEqual([act.status, act.body.applied, act.body.keys], [200, true, 19]);
  assert.equal((await rows(sb)).length, 14);
  assert.deepEqual([await valueOf(sb, 'meetings_q2'), await valueOf(sb, 'shape_end'), (await rows(sb)).find(r => r.key === 'close_rate').basis], [9, 1.5, 'plan assumption, test in Q1']);
  const sets = (await sb.from('sales_goal_setting_events').select('*')).data;
  assert.deepEqual([sets.length, new Set(sets.map(e => e.batch_id)).size, sets.every(e => e.kind === 'set' && e.batch_id)], [13, 1, true]);
  const card = (await sb.from('sales_settings').select('*')).data[0];
  assert.deepEqual([card.scorecard_people_sending, card.scorecard_email_cap, card.scorecard_email_cap_after_date, card.scorecard_green_pct, card.scorecard_amber_pct, card.scorecard_rate_weeks], [3, 10, '2031-02-03', 80, 40, 6]);
  const weekly = (await sb.from('sales_weekly_events').select('*')).data;
  assert.deepEqual([weekly.length, weekly[0].kind, weekly[0].detail.keys, weekly[0].detail.batch_id === sets[0].batch_id, weekly[0].detail.skipped], [1, 'settings_import', 19, true, ['year']]);
  assert.equal((await actImport(sb, { businessId: B, userId: JACK, body: (await planImport(sb, { businessId: B, body: { yaml: FILE } })).body.confirm, now: NOW + 500 })).body.applied, false);

  const state = await loadGoalSettings(sb, B, { canEdit: true });
  assert.deepEqual([state.body.rows.length, state.body.rows.find(r => r.key === 'reply_rate').by, state.body.last_import.detail.file, state.body.last_regenerate], [31, 'Jack', 'settings.yaml', null]);
  assert.deepEqual(state.body.scorecard.map(r => [r.key, r.value, r.basis]), [['people_sending', 3, 'typed on Scorecard settings'], ['email_cap', 10, 'typed on Scorecard settings'], ['email_cap_after', 60, 'scorecard-2027-v1 default'], ['email_cap_after_date', '2031-02-03', 'typed on Scorecard settings']]);
  assert.equal((await undoGoalSetting(sb, { businessId: B, userId: JACK, eventId: sets[0].id })).status, 409);

  const undone = await undoImport(sb, { businessId: B, userId: JACK, eventId: act.body.event.id, now: NOW + 1000 });
  assert.deepEqual([undone.status, undone.body.keys], [200, 19]);
  assert.deepEqual((await rows(sb)).filter(r => r.value != null).map(r => [r.key, r.value, r.basis]).sort(), [['goal_lives', 13000, 'typed before'], ['meetings_q2', 4, 'typed before']]);
  const after = (await sb.from('sales_settings').select('*')).data[0];
  assert.deepEqual([after.scorecard_people_sending, after.scorecard_green_pct], [null, null]);
  const log = (await sb.from('sales_goal_setting_events').select('*')).data;
  assert.deepEqual([log.filter(e => e.kind === 'undo').length, log.filter(e => e.kind === 'set').every(e => e.undone_at)], [13, true]);
  assert.equal((await undoImport(sb, { businessId: B, userId: JACK, eventId: act.body.event.id, now: NOW + 2000 })).status, 409);
});

test('an import’s Undo is refused once a key it set was typed over', async () => {
  const sb = db();
  const plan = await planImport(sb, { businessId: B, body: { yaml: 'reply_rate: 0.02\nclose_rate: 0.25\n' } });
  const act = await actImport(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW });
  await save(sb, { key: 'close_rate', value: 0.5 });
  const r = await undoImport(sb, { businessId: B, userId: JACK, eventId: act.body.event.id, now: NOW + 9000 });
  assert.deepEqual([r.status, r.body.error], [409, 'close_rate has changed since the import; nothing was undone']);
  assert.equal(await valueOf(sb, 'reply_rate'), 0.02);
});

const CHANNELS = `reply_rate: 0.02
channels:
  direct:  {name: Direct employers, kind: employer, headcount_min: 500, lives: 3600, share: 15, deal_size: 30, meetings_per_week: 7.5, owner: cyrus, basis: "an invented basis"}
  market:  {name: Marketplaces, kind: partner, lives_target: 12000, owner: Nobody, eoy_goal_count: 3, eoy_goal_label: marketplaces live}
  peos:    {name: PEOs, kind: partner, parent: market, status: proposed}
`;
test('R1: the file’s channels land on the same card and under the same Undo - created by name with the key ch_<slug>, a parent made first, an owner by first name', async () => {
  const sb = db();
  const plan = await planImport(sb, { businessId: B, body: { yaml: CHANNELS, filename: 'c.yaml' } });
  assert.equal(plan.status, 200);
  assert.deepEqual([plan.body.text, plan.body.channels.map(c => [c.slug, c.op]), plan.body.notes], ['Set 1 setting and 3 channels from c.yaml?', [['direct', 'create'], ['market', 'create'], ['peos', 'create']], ['Marketplaces: owner not matched (Nobody), left empty']]);
  assert.deepEqual(plan.body.channels[2].lines, ['new · key ch_peos', 'under: Marketplaces']);
  assert.equal((await sb.from('sales_channels').select('*')).data.length, 0);
  const act = await actImport(sb, { businessId: B, userId: JACK, body: plan.body.confirm, now: NOW });
  assert.deepEqual([act.status, act.body.keys, act.body.channels, act.body.done], [200, 1, 3, '1 setting and 3 channels set from c.yaml.']);
  const rows = (await sb.from('sales_channels').select('*')).data, of = k => rows.find(r => r.key === k);
  assert.deepEqual([of('ch_direct').name, of('ch_direct').lives_target, of('ch_direct').share, of('ch_direct').owner_user_id, of('ch_direct').lives_basis, of('ch_direct').default_band], ['Direct employers', 3600, 0.15, CYRUS, 'an invented basis', true]);
  assert.deepEqual([of('ch_market').owner_user_id ?? null, of('ch_market').eoy_goal_count, of('ch_peos').parent_key, of('ch_peos').status], [null, 3, 'ch_market', 'proposed']);
  const weekly = (await sb.from('sales_weekly_events').select('*')).data;
  assert.deepEqual([weekly.length, weekly[0].detail.channel_events.length, weekly[0].detail.channels], [1, 3, ['Direct employers', 'Marketplaces', 'PEOs']]);

  const again = await planImport(sb, { businessId: B, body: { yaml: CHANNELS.replace('lives: 3600', 'lives: 4000') } });
  assert.deepEqual([again.body.keys, again.body.channels.map(c => [c.op, c.lines])], [0, [['edit', ['lives target: 3,600 → 4,000']]]]);
  const undone = await undoImport(sb, { businessId: B, userId: JACK, eventId: act.body.event.id, now: NOW + 5000 });
  assert.deepEqual([undone.status, undone.body.channels], [200, 3]);
  assert.ok((await sb.from('sales_channels').select('*')).data.every(r => r.archived_at));
  assert.equal(await valueOf(sb, 'reply_rate'), null);
  assert.match((await planImport(sb, { businessId: B, body: { yaml: 'channels:\n  x: {kind: partner}\n' } })).body.error, /channels\.x: a new channel needs a name and a kind/);
  assert.match((await planImport(sb, { businessId: B, body: { yaml: 'channels:\n  x: {name: X, kind: partner, colour: red}\n' } })).body.error, /channels\.x\.colour is not a channel field/);
  assert.match((await planImport(sb, { businessId: B, body: { yaml: 'channels:\n  x: {name: X, kind: partner, parent: nowhere}\n' } })).body.error, /no channel nowhere to sit under/);
});
