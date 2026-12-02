import { getSupabase, laStartOfDayMs } from './goalsShared.js';
import { hasRole } from '../lib/requireAuth.js';
import { callAnthropic } from '../businesses/shared.js';
import { MODELS, estimateCostUsd } from '../../src/config/models.js';
import { laDateString } from './laDate.js';
import { scrubAddresses } from './scrubText.js';
import { loadMembers } from './teamEmails/send.js';
import { CONTEXT_SEGMENTS, TEXT_MAX, PROPOSALS_MAX, ADMIN_OPS, CONTEXT_PENDING_ERROR, contextMissing, listContext, planContext, actContext, undoContextEvent, fileProposals } from './companyContext.js';

// company-context-v1 X2 - Settings › Company context, all under /api/sales/:businessId/goals/company-context
// (salesGate: a Viewer reads, a Member writes; the role each write needs is checked here):
//   GET   company-context                  every row by kind, the proposed count, today's import use against its cap
//   POST  company-context/plan             { op, id?, kind?, text?, segment?, confidence? } -> what WOULD change, the
//                                          sentence for the confirm card, the stamp to send back. Writes nothing.
//   POST  company-context/act              the same body + expect -> the write: one row, one event. 409 if it moved.
//   POST  company-context/events/:id/undo  puts back what that change replaced; a created row is retired.
//   POST  company-context/import           { text } -> ONE model call proposes rows -> they are filed 'proposed'.
// add · edit · retire · restore · import: Owner + Admin. accept · decline a proposal: any Member (X5). The model never
// writes an active row. No address or phone is stored: a typed row that holds one is refused, a proposed one left out.
export const IMPORT_CAP_DEFAULT = 5;
export const IMPORT_TEXT_MAX = 40000;
export const IMPORT_MAX_TOKENS = 4000;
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

export async function contextBoard(supabase, businessId, { canEdit = false, now = Date.now() } = {}) {
  const names = new Map((await loadMembers(supabase, businessId)).map(m => [m.userId, m.firstName || 'A member']));
  const [list, use] = await Promise.all([listContext(supabase, businessId, { names }), importUse(supabase, businessId, now)]);
  return reply(200, { ...list.body, can_edit: canEdit, import: use });
}

export const IMPORT_SYSTEM = `You read text a company wrote about itself (project instructions, a deck's text, a one-pager) and propose rows for its sales context table. A member reviews every row: propose only what the text states or clearly implies, never general sales advice.

Each row is ONE fact, at most ${TEXT_MAX} characters, in plain words:
- kind "proof_point": a number or named fact the company may cite about itself (a result, a client count, a named customer, a reach figure). Keep the number exactly as written.
- kind "voice": a rule for how the company writes (tone, length, words it uses or avoids in style).
- kind "angle": why one kind of buyer cares - set its segment.
- kind "objection": an objection and the company's answer, written "Objection: ... - Our answer: ...".
- kind "about": what the company is or does, one sentence per row.
- kind "never": a phrase or claim the company never makes (the phrase itself, short).
- kind "ask": the standard ask of a first email (one row at most).
segment: one of ${CONTEXT_SEGMENTS.join(' | ')} - "all" unless the text ties the fact to one kind of buyer or one vertical.
confidence: "stated" when the text says it outright, "inferred" when you read it between the lines.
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
  const data = await importDeps.call({ system: IMPORT_SYSTEM, messages: [{ role: 'user', content: `<text>\n${scrubAddresses(body.text)}\n</text>` }], max_tokens: IMPORT_MAX_TOKENS, model, thinking: false, timeoutMs: 90000, supabase, businessId, userId, callType: IMPORT_CALL_TYPE });
  if (data.stop_reason === 'max_tokens') return reply(502, { error: 'The reply was cut off - paste a shorter text' });
  const out = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let raw;
  try { raw = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } catch { return reply(502, { error: 'Could not read the AI reply - try again' }); }
  const filed = await fileProposals(supabase, { businessId, userId, items: raw?.rows, source: 'import', origin: 'import', now });
  const cost = estimateCostUsd(data.usage?.model || model, data.usage) ?? null;
  return reply(200, { ...filed, cost_usd: cost != null ? Math.round(cost * 1e4) / 1e4 : null, import: { used: use.used + 1, max: use.max } });
}

const send = (res, r) => res.status(r.status).json(r.body);
const guard = fn => async (req, res) => { try { send(res, await fn(req)); } catch (e) { res.status(e.status || 500).json({ error: contextMissing(e) ? CONTEXT_PENDING_ERROR : e.message }); } };
const who = req => ({ businessId: req.params.businessId, userId: req.auth.user.id, body: req.body || {} });
const adminOnly = reply(403, { error: 'Only an owner or admin edits the company context' });
const mayWrite = req => !ADMIN_OPS.includes(req.body?.op) || hasRole(req, req.params.businessId, 'admin');
export const listContextRoute = guard(req => contextBoard(getSupabase(), req.params.businessId, { canEdit: hasRole(req, req.params.businessId, 'admin') }));
export const planContextRoute = guard(req => (mayWrite(req) ? planContext(getSupabase(), who(req)) : adminOnly));
export const actContextRoute = guard(req => (mayWrite(req) ? actContext(getSupabase(), who(req)) : adminOnly));
// An Undo follows the role of the change it takes back: a member's accept or decline by any member, the rest by an admin.
export const undoContextEventRoute = guard(async req => {
  const supabase = getSupabase();
  if (!hasRole(req, req.params.businessId, 'admin') && UUID.test(req.params.id)) {
    const ev = must(await supabase.from('sales_company_context_events').select('kind, before').eq('business_id', req.params.businessId).eq('id', req.params.id).maybeSingle());
    if (ev && !(ev.before?.status === 'proposed')) return adminOnly;
  }
  return undoContextEvent(supabase, { ...who(req), eventId: req.params.id });
});
export const importContextRoute = guard(req => (hasRole(req, req.params.businessId, 'admin') ? importContext(getSupabase(), who(req)) : adminOnly));
