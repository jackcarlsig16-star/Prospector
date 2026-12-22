import { hasRole } from '../lib/requireAuth.js';
import { getSupabase } from './goalsShared.js';
import { loadMembers } from './teamEmails/send.js';
import { writeSettings, undoSettingsEvent, SETTINGS_TABLE } from './settingsEvents.js';
import { SCORECARD_ROWS, SCORECARD_DEFAULTS, scorecardValueError, scorecardPairError, scorecardSettings } from '../../src/utils/weeklyTargets.js';
import { pendingError } from './weeklyTargets.js';
import { thenRegenerate } from './goalsEngine.js';

// scorecard-2027-v1 Stage 3c - the scorecard_* settings rows behind Settings › Plan (ten, and the G2 basis). Nothing is seeded: a row not
// typed is NULL and every reader takes the code default (scorecardSettings).
//   GET  goals/scorecard-settings                   (Viewer) each row's stored value, its default, its last change
//   PUT  goals/scorecard-settings { key, value }    (Owner)  one row; null = back to the default; the range is the column's CHECK
//   POST goals/scorecard-settings/events/:id/undo   (Owner)  the settings Undo
const column = key => `scorecard_${key}`;
const COLUMNS = SCORECARD_ROWS.map(r => column(r.key));
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const reply = (status, body) => ({ status, body });
const stored = (row, v) => (v == null ? null : row.date ? String(v).slice(0, 10) : row.options ? String(v) : Number(v));

export async function loadScorecardSettings(supabase, businessId) {
  const [settings, events, members] = await Promise.all([
    supabase.from(SETTINGS_TABLE).select(COLUMNS.join(', ')).eq('business_id', businessId).maybeSingle().then(must),
    supabase.from('sales_settings_events').select('id, key, kind, actor_user_id, at').eq('business_id', businessId).eq('table_name', SETTINGS_TABLE).in('key', COLUMNS).order('at', { ascending: false }).limit(200).then(must),
    loadMembers(supabase, businessId),
  ]);
  const name = id => members.find(m => m.userId === id)?.firstName || 'a member';
  return reply(200, { rows: SCORECARD_ROWS.map(r => {
    const last = events.find(e => e.key === column(r.key));
    return { key: r.key, value: stored(r, settings?.[column(r.key)]), default: SCORECARD_DEFAULTS[r.key], last: last ? { at: last.at, by: name(last.actor_user_id), undo: last.kind === 'undo' } : null };
  }) });
}

export async function saveScorecardSetting(supabase, { businessId, userId, body = {} }) {
  const row = SCORECARD_ROWS.find(r => r.key === body.key), value = body.value ?? null;
  if (!row || Object.keys(body).some(k => k !== 'key' && k !== 'value')) return reply(400, { error: 'Send one key and its value' });
  const wrong = scorecardValueError(row, value);
  if (wrong) return reply(400, { error: `${row.name}: ${wrong}` });
  if (row.key === 'green_pct' || row.key === 'amber_pct') {
    const pair = scorecardPairError(row, value, scorecardSettings(must(await supabase.from(SETTINGS_TABLE).select('scorecard_green_pct, scorecard_amber_pct').eq('business_id', businessId).maybeSingle())));
    if (pair) return reply(400, { error: `${row.name}: ${pair}` });
  }
  const { events } = await writeSettings(supabase, { businessId, userId, set: { [column(row.key)]: value } });
  return reply(200, { saved: { key: row.key, value }, event_id: events[0]?.id || null });
}

export const undoScorecardSetting = (supabase, { businessId, userId, eventId }) => undoSettingsEvent(supabase, { businessId, userId, eventId, keys: COLUMNS });

const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(500).json({ error: pendingError(e) }); } };
const ownerOnly = fn => req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: 'The workspace owner sets these' }));
export const scorecardSettingsRoute = guard(req => loadScorecardSettings(getSupabase(), req.params.businessId));
export const saveScorecardSettingRoute = guard(ownerOnly(thenRegenerate(req => saveScorecardSetting(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} }), req => req.body?.key)));
export const undoScorecardSettingRoute = guard(ownerOnly(thenRegenerate(req => undoScorecardSetting(getSupabase(), { businessId: req.params.businessId, userId: req.auth.user.id, eventId: req.params.id }), (_req, r) => `${r.body.key} (undo)`)));
