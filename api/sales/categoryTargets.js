import { hasRole } from '../lib/requireAuth.js';
import { getSupabase, isMonday } from './goalsShared.js';
import { loadChannels } from './channels.js';
import { CATEGORY_MEASURES, CATEGORY_MEASURE_WORD } from '../../src/utils/categoryScorecard.js';

// goals-loop-v1 R2 (rulings Dec 22 11:30) - a channel's target cell TYPED in place on Home › Goals: one row of
// sales_category_weekly_targets becomes source 'typed' (it then stands over the formula and the file) and ONE
// 'type_target' event carries what stood before.
//   POST goals/category-scorecard/target/plan             (Owner) { channel_key, measure, week, value } -> the confirm card. Nothing written.
//   POST goals/category-scorecard/target/act              (Owner) the plan's `confirm` (it carries expect)
//   POST goals/category-scorecard/target/events/:id/undo  (Owner) the cell as it stood, while it still reads what was typed
// 0 Apollo, 0 Claude.
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const num = v => (v == null ? null : Number(v));
const fmt = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dayWord = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const UNDO_SECONDS = 8;

const cell = (supabase, businessId, a) => supabase.from('sales_category_weekly_targets').select('id, target, source, basis, detail, typed_by, typed_at').eq('business_id', businessId).eq('vertical_key', a.channel_key).eq('week_start', a.week).eq('measure', a.measure);
async function resolve(supabase, businessId, body) {
  const { channel_key: key, measure, week, value } = body || {};
  if (!CATEGORY_MEASURES.includes(measure)) return { error: reply(400, { error: `measure must be one of ${CATEGORY_MEASURES.join(', ')}` }) };
  if (!isMonday(week)) return { error: reply(400, { error: 'week must be a Monday as YYYY-MM-DD' }) };
  if (!(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e9)) return { error: reply(400, { error: 'A target is a number of 0 or more' }) };
  const channel = (await loadChannels(supabase, businessId)).byKey.get(key);
  if (!channel || channel.archived) return { error: reply(404, { error: 'That channel is not on the list - reload' }) };
  const row = must(await cell(supabase, businessId, { channel_key: key, measure, week }).maybeSingle());
  return { channel, row, ask: { channel_key: key, measure, week, value } };
}

export async function planTarget(supabase, { businessId, body = {} }) {
  const p = await resolve(supabase, businessId, body);
  if (p.error) return p.error;
  const was = p.row ? num(p.row.target) : null, unchanged = p.row?.source === 'typed' && was === p.ask.value;
  const what = `${p.channel.name} · ${CATEGORY_MEASURE_WORD[p.ask.measure]} · week of ${dayWord(p.ask.week)}`;
  return reply(200, {
    unchanged, title: unchanged ? `That is the typed target for ${what}; nothing to change.` : `Type the target for ${what}: ${was == null ? 'not set' : `${fmt(was)} · ${p.row.source}`} → ${fmt(p.ask.value)} · typed. A typed target stands over the formula. Undo for ${UNDO_SECONDS} s.`,
    confirm: { ...p.ask, expect: was },
  });
}

export async function actTarget(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const p = await resolve(supabase, businessId, body);
  if (p.error) return p.error;
  if (!('expect' in body)) return reply(400, { error: 'send expect: what target/plan returned' });
  const was = p.row ? num(p.row.target) : null;
  if (was !== (body.expect == null ? null : Number(body.expect))) return reply(409, { error: 'That target changed since you looked - reload' });
  if (p.row?.source === 'typed' && was === p.ask.value) return reply(200, { applied: false, nothing: 'That is the typed target; nothing was written' });
  const at = new Date(now).toISOString(), { channel_key, measure, week, value } = p.ask;
  const before = p.row ? { target: was, source: p.row.source, basis: p.row.basis ?? null, detail: p.row.detail ?? null, typed_by: p.row.typed_by ?? null, typed_at: p.row.typed_at ?? null } : null;
  must(await supabase.from('sales_category_weekly_targets').upsert({ business_id: businessId, vertical_key: channel_key, week_start: week, measure, target: value, source: 'typed', basis: null, detail: null, typed_by: userId, typed_at: at, updated_by: userId, updated_at: at }, { onConflict: 'business_id,vertical_key,week_start,measure' }).select('id'));
  const event = must(await supabase.from('sales_category_scorecard_events').insert({ business_id: businessId, kind: 'type_target', week_start: week, before: { cell: before }, after: { cell: { target: value, source: 'typed' } }, detail: { channel_key, measure }, by_user: userId, origin: 'manual', at }).select('id, kind, at').single());
  return reply(200, { applied: true, done: `${p.channel.name} · ${CATEGORY_MEASURE_WORD[measure]}: ${was == null ? 'not set' : fmt(was)} → ${fmt(value)}.`, event });
}

export async function undoTarget(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(eventId || '')) return reply(400, { error: 'send the event id' });
  const ev = must(await supabase.from('sales_category_scorecard_events').select('*').eq('business_id', businessId).eq('id', eventId).eq('kind', 'type_target').maybeSingle());
  if (!ev) return reply(404, { error: 'No such typed target' });
  if (ev.undone_at) return reply(409, { error: 'That typed target is already undone' });
  const a = { channel_key: ev.detail?.channel_key, measure: ev.detail?.measure, week: String(ev.week_start).slice(0, 10) };
  const row = must(await cell(supabase, businessId, a).maybeSingle()), wrote = ev.after?.cell, was = ev.before?.cell || null;
  if (!row || row.source !== 'typed' || num(row.target) !== num(wrote?.target)) return reply(409, { error: 'That target has changed since; nothing was undone' });
  const at = new Date(now).toISOString();
  if (was) must(await supabase.from('sales_category_weekly_targets').update({ ...was, updated_by: userId, updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('id'));
  else must(await supabase.from('sales_category_weekly_targets').delete().eq('business_id', businessId).eq('id', row.id).select('id'));
  must(await supabase.from('sales_category_scorecard_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  const event = must(await supabase.from('sales_category_scorecard_events').insert({ business_id: businessId, kind: 'undo', undo_of: ev.id, week_start: ev.week_start, detail: { ...ev.detail, restored: !!was }, by_user: userId, origin: 'manual', at }).select('id, kind, at').single());
  return reply(200, { undone: ev.id, event });
}

const guard = fn => async (req, res) => { try { const r = await fn(req); res.status(r.status).json(r.body); } catch (e) { res.status(e.status || 500).json({ error: e.message }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const ownerOnly = fn => req => (hasRole(req, req.params.businessId, 'owner') ? fn(req) : reply(403, { error: 'The workspace owner types the channel targets' }));
export const planTargetRoute = guard(ownerOnly(req => planTarget(getSupabase(), who(req))));
export const actTargetRoute = guard(ownerOnly(req => actTarget(getSupabase(), who(req))));
export const undoTargetRoute = guard(ownerOnly(req => undoTarget(getSupabase(), { ...who(req), eventId: req.params.id })));
