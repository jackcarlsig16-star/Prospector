import { getSupabase } from './goalsShared.js';
import { selectAllPages } from '../lib/selectAllPages.js';
import { loadMembers } from './teamEmails/send.js';
import { accountFunnel } from './accountFunnel.js';
import { loadAccountFunnelRows } from './accountFunnelRoutes.js';
import { ENGINES, ENGINE_WORD } from '../../src/constants/buckets.js';

// campaign-tracking-v1 Stage 2b K3c - a MEETING's source. A meeting lives in one of three places (touches.js
// meetingIndex: a calendar event, a logged partner touch, an employer's stage); its source is the engine of its company
// (derived) until a member types one of the six. All under /api/sales/:businessId/goals/meeting-sources (salesGate: a
// Viewer reads, a Member writes):
//   GET   meeting-sources                  every meeting the funnel counts: where it lives, its company, the derived
//                                          source, the typed one if any
//   POST  meeting-sources/plan             { meeting_table, meeting_id, source | null } -> what WOULD change (from -> to,
//                                          the stamp to send back). Writes nothing.
//   POST  meeting-sources/act              the same body + expect -> the write: one row, one event. 409 if it moved.
//   POST  meeting-sources/events/:id/undo  puts back what that change replaced; refused once the source has moved since.
// source null = back to the derived engine. Rows are never deleted. No address is read or returned.
const reply = (status, body) => ({ status, body });
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MEETING_TABLES = ['microsoft_events', 'sales_partner_events', 'sales_opportunities'];
export const MEETINGS_PENDING_ERROR = 'Run supabase/migrations/20261209_campaign_tracking_v1_stage2b.sql first (the meeting-source tables are not set up)';
const missing = e => ['42P01', 'PGRST205'].includes(e?.code) || /sales_meeting_source/.test(String(e?.message || ''));
const WHERE = { calendar: 'calendar meeting', logged: 'logged meeting', stage: 'stage at Meeting or later' };
// Tests swap this: the funnel's row set.
export const meetingReads = { rows: loadAccountFunnelRows };
const keyOf = (table, id) => `${table}:${id}`;
const sayOf = (source, typed) => (source ? `${typed ? 'typed' : 'source'}: ${ENGINE_WORD[source].toLowerCase()}${typed ? '' : ' · derived'}` : 'source: none derived');

// Every meeting the funnel counts, each with its company and its source. typed: Map 'table:id' -> the stored row.
async function board(supabase, businessId) {
  const [rows, stored, members] = await Promise.all([
    meetingReads.rows(supabase, businessId),
    selectAllPages(() => supabase.from('sales_meeting_sources').select('id, meeting_table, meeting_id, source, typed_by, typed_at, updated_at').eq('business_id', businessId).order('id')),
    loadMembers(supabase, businessId),
  ]);
  const typed = new Map(stored.map(r => [keyOf(r.meeting_table, r.meeting_id), r])), names = new Map(members.map(m => [m.userId, m.firstName || 'A member']));
  const meetings = accountFunnel(rows).flatMap(c => c.meeting_refs.map(ref => {
    const row = typed.get(keyOf(ref.table, ref.id)) || null, own = row?.source || null;
    return { meeting_table: ref.table, meeting_id: ref.id, where: WHERE[ref.kind], day: ref.day, company: { key: c.key, type: c.type, id: c.id, name: c.name }, derived: c.engine, derived_via: c.engine_via,
      source: own || c.engine, typed: !!own, says: sayOf(own || c.engine, !!own), typed_by: own && row.typed_by ? names.get(row.typed_by) || 'A former member' : null, typed_at: own ? row.typed_at : null, stamp: row?.updated_at || null };
  })).sort((a, b) => String(b.day || '').localeCompare(String(a.day || '')) || a.company.name.localeCompare(b.company.name));
  return { meetings, typed };
}

// GET meeting-sources (Viewer+).
export async function listMeetingSources(supabase, businessId) {
  const b = await board(supabase, businessId);
  const tally = Object.fromEntries([...ENGINES, 'none'].map(e => [e, b.meetings.filter(m => (m.source || 'none') === e).length]));
  return reply(200, { meetings: b.meetings, by_source: tally, sources: ENGINES, source_words: ENGINE_WORD });
}

const parse = body => {
  const { meeting_table: table, meeting_id: id, source = null } = body || {};
  if (!MEETING_TABLES.includes(table) || typeof id !== 'string' || !id.trim() || id.length > 300) return { error: `meeting_table must be one of ${MEETING_TABLES.join(', ')}, with its meeting_id` };
  if (source !== null && !ENGINES.includes(source)) return { error: `source must be one of ${ENGINES.join(', ')}, or empty` };
  return { table, id: id.trim(), source };
};

// POST meeting-sources/plan (Member): what the write would do. Nothing is written.
export async function planMeetingSource(supabase, { businessId, body = {} }) {
  const p = parse(body);
  if (p.error) return reply(400, { error: p.error });
  const b = await board(supabase, businessId), meeting = b.meetings.find(m => m.meeting_table === p.table && m.meeting_id === p.id);
  if (!meeting) return reply(404, { error: 'That meeting is not one the funnel counts - reload' });
  const to = p.source || meeting.derived || null;
  return reply(200, { meeting, from: { source: meeting.source, typed: meeting.typed, says: meeting.says }, to: { source: to, typed: !!p.source, says: sayOf(to, !!p.source) },
    unchanged: (meeting.typed ? meeting.source : null) === p.source, expect: meeting.stamp, confirm: { meeting_table: p.table, meeting_id: p.id, source: p.source, expect: meeting.stamp } });
}

const logEvent = async (supabase, { businessId, rowId, kind, before, after, userId, now, undoOf = null }) => must(await supabase.from('sales_meeting_source_events')
  .insert({ business_id: businessId, meeting_source_id: rowId, kind, before, after, by_user: userId, at: new Date(now).toISOString(), ...(undoOf ? { undo_of: undoOf } : {}) }).select('id, kind, at').single());

// POST meeting-sources/act { meeting_table, meeting_id, source | null, expect } (Member): the write the plan described.
// expect = the stamp the plan returned (null when nothing was typed yet); a different one means it moved since: 409.
export async function actMeetingSource(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  const p = parse(body);
  if (p.error) return reply(400, { error: p.error });
  if (!('expect' in body)) return reply(400, { error: 'send expect: the stamp meeting-sources/plan returned' });
  const b = await board(supabase, businessId), meeting = b.meetings.find(m => m.meeting_table === p.table && m.meeting_id === p.id);
  if (!meeting) return reply(404, { error: 'That meeting is not one the funnel counts - reload' });
  const row = b.typed.get(keyOf(p.table, p.id)) || null;
  if ((row?.updated_at || null) !== (body.expect || null)) return reply(409, { error: 'This meeting’s source changed since you looked - reload', meeting });
  if ((row?.source || null) === p.source) return reply(200, { meeting, unchanged: true });
  const at = new Date(now).toISOString(), set = { source: p.source, typed_by: p.source ? userId : null, typed_at: p.source ? at : null, updated_at: at };
  const saved = row
    ? must(await supabase.from('sales_meeting_sources').update(set).eq('business_id', businessId).eq('id', row.id).select('*').single())
    : must(await supabase.from('sales_meeting_sources').insert({ business_id: businessId, meeting_table: p.table, meeting_id: p.id, ...set, created_at: at }).select('*').single());
  const event = await logEvent(supabase, { businessId, rowId: saved.id, kind: p.source ? 'set' : 'clear', before: { source: row?.source || null, typed_by: row?.typed_by || null, typed_at: row?.typed_at || null }, after: { source: p.source }, userId, now });
  return reply(200, { source: { id: saved.id, meeting_table: saved.meeting_table, meeting_id: saved.meeting_id, source: saved.source, stamp: saved.updated_at, says: sayOf(saved.source || meeting.derived, !!saved.source) }, event });
}

// POST meeting-sources/events/:id/undo (Member).
export async function undoMeetingSourceEvent(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(String(eventId || ''))) return reply(404, { error: 'event not found' });
  const ev = must(await supabase.from('sales_meeting_source_events').select('*').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev) return reply(404, { error: 'event not found' });
  if (ev.kind === 'undo') return reply(409, { error: 'Only a typed change is taken back here' });
  if (ev.undone_at) return reply(409, { error: 'already undone' });
  const row = must(await supabase.from('sales_meeting_sources').select('*').eq('business_id', businessId).eq('id', ev.meeting_source_id).maybeSingle());
  if (!row) return reply(404, { error: 'That meeting source is gone - reload' });
  if ((row.source || null) !== (ev.after.source ?? null)) return reply(409, { error: 'This changed again since - nothing was undone' });
  const at = new Date(now).toISOString();
  const saved = must(await supabase.from('sales_meeting_sources').update({ source: ev.before.source ?? null, typed_by: ev.before.typed_by ?? null, typed_at: ev.before.typed_at ?? null, updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('*').single());
  must(await supabase.from('sales_meeting_source_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  return reply(200, { source: { id: saved.id, meeting_table: saved.meeting_table, meeting_id: saved.meeting_id, source: saved.source, stamp: saved.updated_at }, undone: ev.id,
    event: await logEvent(supabase, { businessId, rowId: row.id, kind: 'undo', before: { source: ev.after.source ?? null }, after: { source: ev.before.source ?? null }, userId, now, undoOf: ev.id }) });
}

const send = (res, r) => res.status(r.status).json(r.body);
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: missing(e) ? MEETINGS_PENDING_ERROR : e.message }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
export const listMeetingSourcesRoute = guard(req => listMeetingSources(getSupabase(), req.params.businessId));
export const planMeetingSourceRoute = guard(req => planMeetingSource(getSupabase(), who(req)));
export const actMeetingSourceRoute = guard(req => actMeetingSource(getSupabase(), who(req)));
export const undoMeetingSourceEventRoute = guard(req => undoMeetingSourceEvent(getSupabase(), { ...who(req), eventId: req.params.id }));
