import { randomUUID } from 'node:crypto';
import { getSupabase } from './goalsShared.js';

// facade-v1 P9 / Stage 0 - a settings change leaves a record. writeSettings is the ONE way a Settings page writes
// sales_settings: it reads the keys it is about to set, saves, and files one sales_settings_events row per key whose
// value CHANGED (table_name · key · old_value · new_value · who · when), all rows of one save under one batch_id.
// A save that changes nothing files nothing. The state the jobs keep on the same row (visitor_filters progress,
// saved views) is not a setting and does not go through here.
// facade-v1 J-4 - recordPageOpen: one sales_page_events row per nav click, holding the nav ids and the member only.
// The days a row is kept is the settings row's page_events_retention_days, read on every write; that workspace's
// older page rows are deleted then (they are telemetry - nothing else is ever deleted here).
export const SETTINGS_TABLE = 'sales_settings';
export const RETENTION_DAYS_DEFAULT = 90;
export const NAV_ID = /^[a-z][a-z0-9_-]{0,39}$/;
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const reply = (status, body) => ({ status, body });
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function settingsChanges(before, set) {
  return Object.keys(set).filter(k => !same(before?.[k], set[k])).map(k => ({ key: k, old_value: before?.[k] ?? null, new_value: set[k] ?? null }));
}

export async function writeSettings(supabase, { businessId, set, userId = null, origin = 'manual' }) {
  const keys = Object.keys(set);
  const before = must(await supabase.from(SETTINGS_TABLE).select(keys.join(', ')).eq('business_id', businessId).maybeSingle());
  const saved = must(await supabase.from(SETTINGS_TABLE).upsert({ business_id: businessId, ...set }, { onConflict: 'business_id' }).select('business_id'));
  const changes = settingsChanges(before, set);
  if (changes.length) {
    const batch_id = randomUUID();
    must(await supabase.from('sales_settings_events').insert(changes.map(c => ({ business_id: businessId, table_name: SETTINGS_TABLE, kind: 'set', ...c, actor_user_id: userId, origin, batch_id }))).select('id'));
  }
  return { saved, changed: changes.map(c => c.key) };
}

export async function recordPageOpen(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const { tab, view = null } = body;
  if (Object.keys(body).some(k => k !== 'tab' && k !== 'view') || !NAV_ID.test(tab || '') || !(view === null || NAV_ID.test(view))) return reply(400, { error: 'send tab and view as nav ids' });
  must(await supabase.from('sales_page_events').insert({ business_id: businessId, user_id: userId, kind: 'page_open', tab, view, at: new Date(now).toISOString() }).select('id'));
  const kept = must(await supabase.from(SETTINGS_TABLE).select('page_events_retention_days').eq('business_id', businessId).maybeSingle())?.page_events_retention_days;
  const days = Number.isInteger(kept) && kept >= 1 ? kept : RETENTION_DAYS_DEFAULT;
  must(await supabase.from('sales_page_events').delete().eq('business_id', businessId).lt('at', new Date(now - days * 86400000).toISOString()).select('id'));
  return reply(201, { ok: true, kept_days: days });
}

export async function pageOpenRoute(req, res) {
  try { const r = await recordPageOpen(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} }); res.status(r.status).json(r.body); }
  catch (e) { res.status(500).json({ error: e.message }); }
}
