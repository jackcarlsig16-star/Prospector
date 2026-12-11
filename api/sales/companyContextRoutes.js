import { getSupabase, laStartOfDayMs } from './goalsShared.js';
import { hasRole } from '../lib/requireAuth.js';
import { writeSettings } from './settingsEvents.js';
import { callAnthropic } from '../businesses/shared.js';
import { MODELS, estimateCostUsd } from '../../src/config/models.js';
import { laDateString } from './laDate.js';
import { scrubAddresses } from './scrubText.js';
import { loadMembers } from './teamEmails/send.js';
import { loadVerticals } from './verticals.js';
import { contextSegments, TEXT_MAX, PROPOSALS_MAX, ADMIN_OPS, CONTEXT_PENDING_ERROR, DECLINE_DAYS_DEFAULT, DECLINE_DAYS_RANGE, contextMissing, listContext, planContext, actContext, undoContextEvent, fileProposals, declineWindow, linesNotImported } from './companyContext.js';

// company-context-v1 X2 - Settings › Company context, all under /api/sales/:businessId/goals/company-context
// (salesGate: a Viewer reads, a Member writes; the role each write needs is checked here):
//   GET   company-context                  every row by kind, the proposed count, today's import use against its cap
//   POST  company-context/plan             { op, id?, kind?, text?, segment?, confidence? } -> what WOULD change, the
//                                          sentence for the confirm card, the stamp to send back. Writes nothing.
//   POST  company-context/act              the same body + expect -> the write: one row, one event. 409 if it moved.
//   POST  company-context/events/:id/undo  puts back what that change replaced; a created row is retired.
//   POST  company-context/import           { text } -> ONE model call proposes rows -> they are filed 'proposed';
//                                          not_imported = the source lines no returned row covers.
//   PUT   company-context/settings         { context_import_cap?, context_decline_days? } - the owner's two numbers.
// add · edit · retire · restore · accept · decline · import: Owner + Admin (an edit, rulings 2020). propose: any Member -
// the row waits as 'proposed' for an owner or admin, and its author may take it back. The model never writes an active
// row. No address or phone is stored: a typed row that holds one is refused, a proposed one left out.
export const IMPORT_CAP_DEFAULT = 5;
export const IMPORT_CAP_RANGE = [0, 50];
export const IMPORT_TEXT_MAX = 40000;
// One call reads the whole paste: at one fact per line a 40,000-character text is about 200 rows of JSON.
export const IMPORT_MAX_TOKENS = 24000;
export const IMPORT_TIMEOUT_MS = 480000;
export const IMPORT_CALL_TYPE = 'context_import';
const reply = (status, body) => ({ status, body });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const must = r => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.data; };

export async function importUse(supabase, businessId, now = Date.now()) {
  const since = new Date(laStartOfDayMs(laDateString(new Date(now)))).toISOString();
  const [s, used] = await Promise.all([
    supabase.from('sales_settings').select('context_import_cap').eq('business_id', businessId).maybeSingle().then(must),
    supabase.from('business_anthropic_usage').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('call_type', IMPORT_CALL_TYPE).gte('created_at', since).then(r => { if (r.error) throw new Error(r.error.message); return r.count ?? 0; }),
  ]);
  return { used, max: Number.isInteger(s?.context_import_cap) ? s.context_import_cap : IMPORT_CAP_DEFAULT };
}

export async function contextBoard(supabase, businessId, { canEdit = false, canSet = false, userId = null, now = Date.now() } = {}) {
  const names = new Map((await loadMembers(supabase, businessId)).map(m => [m.userId, m.firstName || 'A member']));
  const [list, use, win] = await Promise.all([listContext(supabase, businessId, { names, userId }), importUse(supabase, businessId, now), declineWindow(supabase, businessId)]);
  return reply(200, { ...list.body, can_edit: canEdit, can_set: canSet, import: { ...use, text_max: IMPORT_TEXT_MAX, rows_max: PROPOSALS_MAX, range: IMPORT_CAP_RANGE },
    decline: { ...win, default: DECLINE_DAYS_DEFAULT, range: DECLINE_DAYS_RANGE } });
}

// PUT company-context/settings (Owner): the imports a day and the days a declined proposal stays suppressed
// (null = the default). The decline window needs migration 20261212; until it has run the write is refused.
export const DECLINE_PENDING_ERROR = 'Run supabase/migrations/20261212_company_context_v1_stage2_decline_days.sql first (the decline window is not set up)';
export async function saveContextSettings(supabase, { businessId, userId = null, body = {} }) {
  const set = {}, whole = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi;
  if ('context_import_cap' in body) { if (!whole(body.context_import_cap, IMPORT_CAP_RANGE)) return reply(400, { error: `context_import_cap is a whole number from ${IMPORT_CAP_RANGE[0]} to ${IMPORT_CAP_RANGE[1]}` }); set.context_import_cap = body.context_import_cap; }
  if ('context_decline_days' in body) {
    if (body.context_decline_days !== null && !whole(body.context_decline_days, DECLINE_DAYS_RANGE)) return reply(400, { error: `context_decline_days is a whole number from ${DECLINE_DAYS_RANGE[0]} to ${DECLINE_DAYS_RANGE[1]}, or null for the default` });
    if ((await declineWindow(supabase, businessId)).pending) return reply(503, { error: DECLINE_PENDING_ERROR, migration_pending: true });
    set.context_decline_days = body.context_decline_days;
  }
  if (!Object.keys(set).length) return reply(400, { error: 'send context_import_cap or context_decline_days' });
  const { saved } = await writeSettings(supabase, { businessId, userId, set });
  if (!saved?.length) return reply(500, { error: 'The settings row was not saved' });
  const [use, win] = await Promise.all([importUse(supabase, businessId), declineWindow(supabase, businessId)]);
  return reply(200, { saved: Object.keys(set), import: { ...use, text_max: IMPORT_TEXT_MAX, rows_max: PROPOSALS_MAX, range: IMPORT_CAP_RANGE }, decline: { ...win, default: DECLINE_DAYS_DEFAULT, range: DECLINE_DAYS_RANGE } });
}

// segments: the workspace's own (contextSegments over its vertical table) - a vertical the owner added is offered,
// an archived one is not.
export const importSystem = segments => `You read text a company wrote about itself (project instructions, a deck's text, a one-pager) and propose rows for its sales context table. A member reviews every row: propose only what the text states or clearly implies, never general sales advice.

Each row is ONE fact, at most ${TEXT_MAX} characters, in plain words:
- kind "proof_point": a number or named fact the company may cite about itself (a result, a client count, a named customer, a reach figure). Keep the number exactly as written.
- kind "voice": a rule for how the company writes (tone, length, words it uses or avoids in style).
- kind "angle": why one kind of buyer cares - set its segment.
- kind "objection": an objection and the company's answer, written "Objection: ... - Our answer: ...".
- kind "about": what the company is or does, one sentence per row.
- kind "never": a phrase or claim the company never makes (the phrase itself, short).
- kind "ask": the standard ask of a first email (one row at most).
segment: one of ${segments.join(' | ')} - "all" unless the text ties the fact to one kind of buyer or one vertical.
confidence: "stated" when the text says it outright, "inferred" when you read it between the lines.
When the text is already written one fact per line under headings, propose one row per line, in the text's own order and the line's own words, and keep any note in brackets the line carries (its source, a "(confirm)"): the reviewer reads it.
Never include an email address, a phone number or a person's private details. At most ${PROPOSALS_MAX} rows; the most useful first.

Reply with JSON only, no prose: {"rows":[{"kind":"","segment":"all","text":"","confidence":"stated"}]}`;

export const importDeps = { call: callAnthropic };

// POST company-context/import { text } (Owner + Admin). The pasted text has addresses and phones replaced before the
// model sees it; what comes back is checked row by row and filed 'proposed' - never active.
export async function importContext(supabase, { businessId, userId, body = {}, now = Date.now() }) {
  if (typeof body.text !== 'string' || !body.text.trim()) return reply(400, { error: 'text is required' });
  if (body.text.length > IMPORT_TEXT_MAX) return reply(413, { error: `That is ${body.text.length} characters - the cap is ${IMPORT_TEXT_MAX}; paste it in parts` });
  const use = await importUse(supabase, businessId, now);
  if (use.used >= use.max) return reply(429, { error: `Import cap reached (${use.max} per day for this workspace)`, ...use });
  const model = MODELS.STANDARD;
  const text = scrubAddresses(body.text);
  const data = await importDeps.call({ system: importSystem(contextSegments(await loadVerticals(supabase, businessId)).ids), messages: [{ role: 'user', content: `<text>\n${text}\n</text>` }], max_tokens: IMPORT_MAX_TOKENS, model, thinking: false, stream: true, timeoutMs: IMPORT_TIMEOUT_MS, supabase, businessId, userId, callType: IMPORT_CALL_TYPE });
  if (data.stop_reason === 'max_tokens') return reply(502, { error: 'The reply was cut off - paste a shorter text' });
  const out = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let raw;
  try { raw = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } catch { return reply(502, { error: 'Could not read the AI reply - try again' }); }
  const filed = await fileProposals(supabase, { businessId, userId, items: raw?.rows, source: 'import', origin: 'import', now });
  const cost = estimateCostUsd(data.usage?.model || model, data.usage) ?? null;
  return reply(200, { ...filed, not_imported: linesNotImported(text, raw?.rows), cost_usd: cost != null ? Math.round(cost * 1e4) / 1e4 : null, import: { used: use.used + 1, max: use.max } });
}

const send = (res, r) => res.status(r.status).json(r.body);
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: contextMissing(e) ? CONTEXT_PENDING_ERROR : e.message }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const adminOnly = reply(403, { error: 'Only an owner or admin edits the company context' });
const mayWrite = req => !ADMIN_OPS.includes(req.body?.op) || hasRole(req, req.params.businessId, 'admin');
export const listContextRoute = guard(req => contextBoard(getSupabase(), req.params.businessId, { canEdit: hasRole(req, req.params.businessId, 'admin'), canSet: hasRole(req, req.params.businessId, 'owner'), userId: req.auth.user.id }));
export const saveContextSettingsRoute = guard(req => (hasRole(req, req.params.businessId, 'owner') ? saveContextSettings(getSupabase(), who(req)) : reply(403, { error: 'Only the workspace owner sets these' })));
export const planContextRoute = guard(req => (mayWrite(req) ? planContext(getSupabase(), who(req)) : adminOnly));
export const actContextRoute = guard(req => (mayWrite(req) ? actContext(getSupabase(), who(req)) : adminOnly));
// An Undo follows the role of the change it takes back: a member takes back their own proposal, an admin the rest.
export const mayUndo = (ev, userId) => !!ev && ev.kind === 'propose' && ev.origin === 'manual' && ev.actor_user_id === userId;
export const undoContextEventRoute = guard(async req => {
  const supabase = getSupabase();
  if (!hasRole(req, req.params.businessId, 'admin') && UUID.test(req.params.id)) {
    const ev = must(await supabase.from('sales_company_context_events').select('kind, origin, actor_user_id').eq('business_id', req.params.businessId).eq('id', req.params.id).maybeSingle());
    if (ev && !mayUndo(ev, req.auth.user.id)) return adminOnly;
  }
  return undoContextEvent(supabase, { ...who(req), eventId: req.params.id });
});
export const importContextRoute = guard(req => (hasRole(req, req.params.businessId, 'admin') ? importContext(getSupabase(), who(req)) : adminOnly));
