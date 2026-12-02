// node --test api/sales/settingsEvents.test.mjs  (react-scripts' Jest only runs src/)
// facade-v1 Stage 0: a settings change leaves a record (one row per key that changed, one batch per save, nothing for
// a save that changes nothing), the six Settings writers go through it, and a nav click files one page row and drops
// that workspace's rows older than the settings row's days. In-memory Supabase. 0 network, 0 Claude, 0 Apollo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeSupabase } from './testing/fakeSupabase.mjs';
import { writeSettings, settingsChanges, recordPageOpen, RETENTION_DAYS_DEFAULT, NAV_ID } from './settingsEvents.js';
import { saveContextSettings } from './companyContextRoutes.js';
import { saveSettings as savePlanSettings } from './planRoutes.js';

const B = randomUUID(), OTHER = randomUUID(), JACK = randomUUID();
const NOW = Date.parse('2026-12-02T18:00:00Z'), DAY = 86400000;
const db = (settings = { business_id: B, context_import_cap: 5, context_decline_days: null, plan_tolerance_pct: null, auto_create_daily_cap: 25, page_events_retention_days: 90 }, extra = {}) =>
  fakeSupabase({ sales_settings: settings ? [settings] : [], sales_settings_events: [], sales_page_events: [], ...extra });
const rows = async (s, table) => (await s.from(table).select('*')).data;

test('settingsChanges: only the keys whose value differs; null and missing are the same "not set"', () => {
  assert.deepEqual(settingsChanges({ a: 1, b: null, c: [1, 2] }, { a: 1, b: null, c: [1, 2] }), []);
  assert.deepEqual(settingsChanges({ a: 1 }, { a: 2, b: null }), [{ key: 'a', old_value: 1, new_value: 2 }]);
  assert.deepEqual(settingsChanges(null, { a: 0 }), [{ key: 'a', old_value: null, new_value: 0 }]);
});

test('writeSettings: saves, then one event per changed key under one batch, with who and the table name', async () => {
  const s = db();
  const r = await writeSettings(s, { businessId: B, userId: JACK, set: { context_import_cap: 8, context_decline_days: 30, auto_create_daily_cap: 25 } });
  assert.deepEqual(r.changed, ['context_import_cap', 'context_decline_days']);
  const [row] = await rows(s, 'sales_settings');
  assert.equal(row.context_import_cap, 8);
  const ev = await rows(s, 'sales_settings_events');
  assert.equal(ev.length, 2);
  assert.deepEqual(ev.map(e => [e.table_name, e.key, e.kind, e.old_value, e.new_value, e.actor_user_id, e.origin]), [
    ['sales_settings', 'context_import_cap', 'set', 5, 8, JACK, 'manual'], ['sales_settings', 'context_decline_days', 'set', null, 30, JACK, 'manual']]);
  assert.ok(ev[0].batch_id && ev[0].batch_id === ev[1].batch_id);
});

test('writeSettings: the same value again files nothing; a workspace with no settings row gets one and an event from "not set"', async () => {
  const s = db();
  assert.deepEqual((await writeSettings(s, { businessId: B, userId: JACK, set: { context_import_cap: 5 } })).changed, []);
  assert.equal((await rows(s, 'sales_settings_events')).length, 0);
  const empty = db(null);
  await writeSettings(empty, { businessId: B, userId: JACK, set: { plan_tolerance_pct: 12 } });
  assert.equal((await rows(empty, 'sales_settings')).length, 1);
  assert.deepEqual((await rows(empty, 'sales_settings_events')).map(e => [e.key, e.old_value, e.new_value]), [['plan_tolerance_pct', null, 12]]);
});

test('the Settings writers file their rows: Company context caps and the Plan tolerance; a refused save files nothing', async () => {
  const s = db();
  assert.equal((await saveContextSettings(s, { businessId: B, userId: JACK, body: { context_import_cap: 9 } })).status, 200);
  assert.equal((await savePlanSettings(s, { businessId: B, userId: JACK, body: { tolerance_pct: 15 } })).status, 200);
  assert.equal((await saveContextSettings(s, { businessId: B, userId: JACK, body: { context_import_cap: 9999 } })).status, 400);
  assert.deepEqual((await rows(s, 'sales_settings_events')).map(e => [e.key, e.old_value, e.new_value, e.actor_user_id]), [['context_import_cap', 5, 9, JACK], ['plan_tolerance_pct', null, 15, JACK]]);
});

test('recordPageOpen: one row with the nav ids and the member; anything that is not a nav id is refused and files nothing', async () => {
  const s = db();
  assert.equal((await recordPageOpen(s, { businessId: B, userId: JACK, body: { tab: 'dashboard', view: 'funnel' }, now: NOW })).status, 201);
  assert.equal((await recordPageOpen(s, { businessId: B, userId: JACK, body: { tab: 'connections' }, now: NOW })).status, 201);
  for (const body of [{}, { tab: 'Dashboard' }, { tab: 'pipeline', view: '?open=employer-1' }, { tab: 'https://x.test' }, { tab: 'actions', view: 'x', q: 'hilton' }, { tab: 'a b' }])
    assert.equal((await recordPageOpen(s, { businessId: B, userId: JACK, body, now: NOW })).status, 400);
  const ev = await rows(s, 'sales_page_events');
  assert.deepEqual(ev.map(e => [e.kind, e.tab, e.view, e.user_id]), [['page_open', 'dashboard', 'funnel', JACK], ['page_open', 'connections', null, JACK]]);
  assert.deepEqual(Object.keys(ev[0]).filter(k => !['id', 'created_at', 'recorded_at'].includes(k)).sort(), ['at', 'business_id', 'kind', 'tab', 'user_id', 'view']);
  assert.ok(NAV_ID.test('top-targets') && !NAV_ID.test('Top targets'));
});

test('retention: the days are the settings row\'s, read at write time; only this workspace\'s older page rows go', async () => {
  const old = (business_id, days) => ({ id: randomUUID(), business_id, user_id: JACK, kind: 'page_open', tab: 'actions', view: null, at: new Date(NOW - days * DAY).toISOString() });
  const seed = { sales_page_events: [old(B, 100), old(B, 40), old(B, 5), old(OTHER, 400)] };
  const s = fakeSupabase({ sales_settings: [{ business_id: B, page_events_retention_days: 90 }], sales_settings_events: [], ...seed });
  assert.equal((await recordPageOpen(s, { businessId: B, userId: JACK, body: { tab: 'pipeline', view: 'companies' }, now: NOW })).body.kept_days, 90);
  assert.equal((await rows(s, 'sales_page_events')).filter(e => e.business_id === B).length, 3);
  await writeSettings(s, { businessId: B, userId: JACK, set: { page_events_retention_days: 30 } });
  assert.equal((await recordPageOpen(s, { businessId: B, userId: JACK, body: { tab: 'actions' }, now: NOW })).body.kept_days, 30);
  const left = await rows(s, 'sales_page_events');
  assert.equal(left.filter(e => e.business_id === B).length, 3);
  assert.equal(left.filter(e => e.business_id === OTHER).length, 1);
  const none = fakeSupabase({ sales_settings: [], sales_settings_events: [], sales_page_events: [old(B, 100)] });
  assert.equal((await recordPageOpen(none, { businessId: B, userId: JACK, body: { tab: 'actions' }, now: NOW })).body.kept_days, RETENTION_DAYS_DEFAULT);
  assert.equal((await rows(none, 'sales_page_events')).length, 1);
});
