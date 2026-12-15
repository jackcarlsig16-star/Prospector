// node --test api/sales/scorecardSettings.test.mjs  (react-scripts' Jest only runs src/)
// scorecard-2027-v1 Stage 3c: the ten scorecard_* rows read with their defaults and last change; a save goes through
// writeSettings (one event), is refused outside the column's CHECK, and null goes back to the default; the settings
// Undo puts the old value back, files an 'undo' row, and is refused when the value moved since. In-memory Supabase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { loadScorecardSettings, saveScorecardSetting, undoScorecardSetting } from './scorecardSettings.js';
import { SCORECARD_ROWS, SCORECARD_DEFAULTS, SCORECARD_SETTING_KEYS, SCORECARD_ROW_GROUPS, scorecardValueError, scorecardPairError, scorecardSettings, AMBER_UNDER_GREEN } from '../../src/utils/weeklyTargets.js';

const B = 'b1', JACK = 'u1';
const db = (settings = { business_id: B }) => fakeSupabase({
  sales_settings: [{ ...Object.fromEntries(SCORECARD_SETTING_KEYS.map(k => [k, null])), plan_tolerance_pct: 10, ...settings }], sales_settings_events: [],
  business_members: [{ business_id: B, user_id: JACK, role: 'owner', email: 'jack@example.com' }], profiles: [{ id: JACK, display_name: 'Jack C', email: 'jack@example.com' }],
});
const all = async (s, t) => (await s.from(t).select('*')).data;
const row = key => SCORECARD_ROWS.find(r => r.key === key);

test('the rows are the settings columns (ten, the G2 basis and the suggested targets’ rate weeks), in their groups, engine rows saying where the number comes from', () => {
  assert.equal(SCORECARD_ROWS.length, 12);
  assert.deepEqual(SCORECARD_ROWS.map(r => `scorecard_${r.key}`).sort(), [...SCORECARD_SETTING_KEYS].sort());
  assert.deepEqual([...new Set(SCORECARD_ROWS.map(r => r.group))], SCORECARD_ROW_GROUPS);
  assert.deepEqual(SCORECARD_ROWS.filter(r => r.group === 'Meetings by engine').map(r => r.says), Array(3).fill('a week, from the plan’s meeting ramp'));
});

test('the range is the column CHECK: bounds pass, one past is refused, whole-number columns refuse a fraction', () => {
  for (const r of SCORECARD_ROWS.filter(x => !x.date && !x.options)) {
    assert.equal(scorecardValueError(r, r.min), null, r.key);
    assert.equal(scorecardValueError(r, r.max), null, r.key);
    assert.ok(scorecardValueError(r, r.max + 1), r.key);
    assert.ok(scorecardValueError(r, r.min - 1), r.key);
    assert.equal(!!scorecardValueError(r, r.min + 0.5), !!r.int, r.key);
    assert.equal(scorecardValueError(r, null), null);
  }
  assert.equal(scorecardValueError(row('email_cap_after_date'), '2027-01-18'), null);
  assert.equal(scorecardValueError(row('email_cap_after_date'), '2027-02-30'), 'Type a date');
  assert.equal(scorecardValueError(row('green_pct'), '90'), 'Type a number');
});

test('read: nothing typed = every value null beside its default, no last change', async () => {
  const r = await loadScorecardSettings(db(), B);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.rows.map(x => x.key), SCORECARD_ROWS.map(x => x.key));
  assert.ok(r.body.rows.every(x => x.value === null && x.last === null));
  assert.deepEqual(Object.fromEntries(r.body.rows.map(x => [x.key, x.default])), SCORECARD_DEFAULTS);
});

test('save: one row through writeSettings, one event, the reader takes it; the same value again files nothing', async () => {
  const s = db();
  const r = await saveScorecardSetting(s, { businessId: B, userId: JACK, body: { key: 'engine_target_visitors', value: 1 } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.saved, { key: 'engine_target_visitors', value: 1 });
  const ev = await all(s, 'sales_settings_events');
  assert.deepEqual(ev.map(e => [e.key, e.kind, e.old_value, e.new_value, e.actor_user_id]), [['scorecard_engine_target_visitors', 'set', null, 1, JACK]]);
  assert.equal(r.body.event_id, ev[0].id);
  const [settings] = await all(s, 'sales_settings');
  assert.equal(scorecardSettings(settings).engine_target_visitors, 1);
  assert.equal(settings.plan_tolerance_pct, 10);
  const read = (await loadScorecardSettings(s, B)).body.rows.find(x => x.key === 'engine_target_visitors');
  assert.equal(read.value, 1);
  assert.equal(read.last.by, 'Jack');
  assert.equal(read.last.undo, false);
  const again = await saveScorecardSetting(s, { businessId: B, userId: JACK, body: { key: 'engine_target_visitors', value: 1 } });
  assert.equal(again.body.event_id, null);
  assert.equal((await all(s, 'sales_settings_events')).length, 1);
});

test('save: out of range, a fraction on a whole-number row, an unknown key and an extra field are refused; nothing is written', async () => {
  const s = db();
  const save = body => saveScorecardSetting(s, { businessId: B, userId: JACK, body });
  assert.deepEqual((await save({ key: 'green_pct', value: 101 })).body, { error: 'Green from: 1 to 100' });
  assert.deepEqual((await save({ key: 'red_weeks', value: 2.5 })).body, { error: 'Red weeks: A whole number, 1 to 12' });
  assert.equal((await save({ key: 'plan_tolerance_pct', value: 5 })).status, 400);
  assert.equal((await save({ key: 'green_pct', value: 80, business_id: 'x' })).status, 400);
  assert.equal((await save({ key: 'email_cap_after_date', value: 'Jan 18' })).status, 400);
  assert.equal((await all(s, 'sales_settings_events')).length, 0);
  assert.equal((await all(s, 'sales_settings'))[0].scorecard_green_pct, null);
});

test('save null: back to the default, with an event from the typed value', async () => {
  const s = db({ business_id: B, scorecard_email_cap: 45 });
  const r = await saveScorecardSetting(s, { businessId: B, userId: JACK, body: { key: 'email_cap', value: null } });
  assert.equal(r.status, 200);
  assert.equal((await all(s, 'sales_settings'))[0].scorecard_email_cap, null);
  assert.deepEqual((await all(s, 'sales_settings_events')).map(e => [e.old_value, e.new_value]), [[45, null]]);
});

test('undo: the old value is back, the event is stamped, an undo row is filed; a second undo is refused', async () => {
  const s = db({ business_id: B, scorecard_engine_target_outbound: 1.5 });
  const { body } = await saveScorecardSetting(s, { businessId: B, userId: JACK, body: { key: 'engine_target_outbound', value: 0.5 } });
  const u = await undoScorecardSetting(s, { businessId: B, userId: JACK, eventId: body.event_id });
  assert.deepEqual(u, { status: 200, body: { undone: body.event_id, key: 'scorecard_engine_target_outbound', value: 1.5 } });
  assert.equal((await all(s, 'sales_settings'))[0].scorecard_engine_target_outbound, 1.5);
  const ev = await all(s, 'sales_settings_events');
  assert.equal(ev.length, 2);
  assert.ok(ev.find(e => e.id === body.event_id).undone_at);
  const undo = ev.find(e => e.kind === 'undo');
  assert.deepEqual([undo.old_value, undo.new_value, undo.undo_of, undo.actor_user_id], [0.5, 1.5, body.event_id, JACK]);
  assert.equal((await undoScorecardSetting(s, { businessId: B, userId: JACK, eventId: body.event_id })).status, 409);
  assert.equal((await undoScorecardSetting(s, { businessId: B, userId: JACK, eventId: undo.id })).status, 404);
});

test('undo: refused when the value moved since, and for a settings change that is not a scorecard row', async () => {
  const s = db();
  const first = await saveScorecardSetting(s, { businessId: B, userId: JACK, body: { key: 'people_sending', value: 3 } });
  await saveScorecardSetting(s, { businessId: B, userId: JACK, body: { key: 'people_sending', value: 4 } });
  const u = await undoScorecardSetting(s, { businessId: B, userId: JACK, eventId: first.body.event_id });
  assert.deepEqual(u, { status: 409, body: { error: 'The value has changed since; nothing was undone' } });
  assert.equal((await all(s, 'sales_settings'))[0].scorecard_people_sending, 4);
  await s.from('sales_settings_events').insert({ id: 'other', business_id: B, table_name: 'sales_settings', kind: 'set', key: 'plan_tolerance_pct', old_value: null, new_value: 10 }).select('id');
  assert.equal((await undoScorecardSetting(s, { businessId: B, userId: JACK, eventId: 'other' })).status, 404);
});

// home-top-visiting-v1 + G2 basis state (rulings Dec 12 9:45 AM)
test('amber must be under green: refused on whichever row is typed, against the value in force; a cleared row counts as its default', async () => {
  assert.equal(scorecardPairError(row('amber_pct'), 90, SCORECARD_DEFAULTS), AMBER_UNDER_GREEN);
  assert.equal(scorecardPairError(row('amber_pct'), 89, SCORECARD_DEFAULTS), null);
  assert.equal(scorecardPairError(row('green_pct'), 50, SCORECARD_DEFAULTS), AMBER_UNDER_GREEN);
  assert.equal(scorecardPairError(row('green_pct'), 51, SCORECARD_DEFAULTS), null);
  assert.equal(scorecardPairError(row('green_pct'), null, { ...SCORECARD_DEFAULTS, amber_pct: 95 }), AMBER_UNDER_GREEN, 'clearing green back to 90 under an amber of 95');
  assert.equal(scorecardPairError(row('red_weeks'), 99, SCORECARD_DEFAULTS), null, 'only the pair');
  const s = db({ business_id: B, scorecard_green_pct: 80 });
  const save = body => saveScorecardSetting(s, { businessId: B, userId: JACK, body });
  assert.deepEqual([(await save({ key: 'amber_pct', value: 80 })).status, (await save({ key: 'amber_pct', value: 80 })).body], [400, { error: 'Amber from: amber must be under green' }]);
  assert.deepEqual((await save({ key: 'green_pct', value: 50 })).body, { error: 'Green from: amber must be under green' });
  assert.equal((await all(s, 'sales_settings_events')).length, 0);
  assert.equal((await save({ key: 'amber_pct', value: 79 })).status, 200);
  assert.equal((await save({ key: 'green_pct', value: 79 })).status, 400, 'the stored amber is read back');
});

test('the G2 basis row: one of two words or not set; saved as text with an event and an Undo', async () => {
  const basis = row('g2_basis');
  assert.deepEqual([scorecardValueError(basis, 'prospector'), scorecardValueError(basis, 'file'), scorecardValueError(basis, null)], [null, null, null]);
  assert.ok(scorecardValueError(basis, 'apollo'));
  assert.equal(scorecardSettings({ scorecard_g2_basis: 'apollo' }).g2_basis, null);
  const s = db();
  assert.equal((await saveScorecardSetting(s, { businessId: B, userId: JACK, body: { key: 'g2_basis', value: 'apollo' } })).status, 400);
  const r = await saveScorecardSetting(s, { businessId: B, userId: JACK, body: { key: 'g2_basis', value: 'prospector' } });
  assert.deepEqual(r.body.saved, { key: 'g2_basis', value: 'prospector' });
  assert.equal(scorecardSettings((await all(s, 'sales_settings'))[0]).g2_basis, 'prospector');
  assert.equal((await loadScorecardSettings(s, B)).body.rows.find(x => x.key === 'g2_basis').value, 'prospector');
  assert.equal((await undoScorecardSetting(s, { businessId: B, userId: JACK, eventId: r.body.event_id })).status, 200);
  assert.equal(scorecardSettings((await all(s, 'sales_settings'))[0]).g2_basis, null);
});
