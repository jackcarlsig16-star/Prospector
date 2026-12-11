import { randomUUID } from 'node:crypto';
import { selectAllPages } from '../lib/selectAllPages.js';
import { cleanText, hasPii } from './scrubText.js';
import { askMinutesOf } from './composeLint.js';
import { CODE_VERTICALS, kindOf, storedVertical } from '../../src/constants/verticals.js';
import { loadVerticals } from './verticals.js';

// company-context-v1 - what a workspace knows about itself, one fact per row (sales_company_context), read by every
// draft. A row is filed to 'all', to a kind ('employer' | 'partner') or to one vertical key; a NULL segment reads as
// 'all' and every writer writes 'all' explicitly (rulings 1640 #1). Rows are retired, never deleted; every write adds
// one event (sales_company_context_events) and is taken back through that event. The model never writes an active
// row: an import or a call note files 'proposed' rows a member accepts or declines.
export const CONTEXT_KINDS = ['proof_point', 'voice', 'angle', 'objection', 'about', 'never', 'ask'];
export const KIND_WORD = { proof_point: 'proof point', voice: 'voice rule', angle: 'angle', objection: 'objection', about: 'about us', never: 'never say', ask: 'the ask' };
// The segments of a workspace, from its own vertical table (loadVerticals): ids = what a new row may be filed to (all,
// the two kinds, its live verticals); word = what every segment on file is called, an archived vertical's included
// ("archived: <label>" - its rows stay, nothing new is filed to it). Its keys are in the order the lists read.
export const BASE_SEGMENT_WORD = { all: 'All', employer: 'Employers', partner: 'Partners' };
export const contextSegments = ({ VERTICALS, VERTICAL_WORD } = CODE_VERTICALS) => ({ ids: [...Object.keys(BASE_SEGMENT_WORD), ...VERTICALS], word: { ...BASE_SEGMENT_WORD, ...VERTICAL_WORD } });
const wordOf = (seg, id) => seg.word[id] || id;
export const CONTEXT_SOURCES = ['typed', 'import', 'call', 'reply'];
export const CONFIDENCES = ['stated', 'inferred'];
export const TEXT_MAX = 400;
export const LINES_MAX = 24; // REVISABLE - the C lines one draft is handed
// REVISABLE - how many of each kind one draft is handed (they sum to LINES_MAX), so a long About never crowds the
// proof points, the angle and the objections out of the draft. PRECEDENCE (rulings 2240 #3): inside each kind the slots
// fill with the rows of the record's vertical first, then its kind's, then 'all' - oldest first within a segment.
export const LINES_BY_KIND = { about: 6, angle: 3, proof_point: 10, objection: 5 };
export const DECLINE_DAYS_DEFAULT = 90;
export const DECLINE_DAYS_RANGE = [1, 730];
export const VOICE_RULES_MAX = 8; // REVISABLE
export const VOICE_WORDS_MAX = 60;
export const CONTEXT_PENDING_ERROR = 'Run supabase/migrations/20261211_company_context_v1_stage1.sql first (the company context tables are not set up)';
export const contextMissing = e => ['42P01', 'PGRST205'].includes(e?.code) || /sales_company_context/.test(String(e?.message || ''));
const must = r => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.data; };
const reply = (status, body) => ({ status, body });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const first = n => String(n || '').trim().split(/\s+/)[0] || null;

export const segmentOf = s => (s == null ? 'all' : s);

// A record's kind and vertical, read the way the Funnel and the Plan read them (verticals.js).
const RECORD = { employer: ['sales_opportunities', 'id, cohort, vertical, vertical_via, apollo_firmographics'], target: ['sales_targets', 'id, kind, suggested_category, vertical, vertical_via, apollo_firmographics'], partner: ['sales_goals', 'id, category, vertical, vertical_via, apollo_firmographics'] };
export function segmentOfRecord(type, r, { verticalOf } = CODE_VERTICALS) {
  if (!r || !RECORD[type]) return { kind: null, vertical: null };
  const kind = kindOf({ type, targetKind: r.kind, category: r.suggested_category });
  const { vertical } = verticalOf({ kind, ...storedVertical(r), industry: r.apollo_firmographics?.industry, cohortText: type === 'employer' ? r.cohort : null, category: type === 'partner' ? r.category : type === 'target' ? r.suggested_category : null });
  return { kind: ['employer', 'partner'].includes(kind) ? kind : null, vertical: vertical || null };
}
export async function recordSegment(supabase, { businessId, type, id }) {
  if (!RECORD[type] || !id) return { kind: null, vertical: null };
  const [table, cols] = RECORD[type];
  return segmentOfRecord(type, must(await supabase.from(table).select(cols).eq('business_id', businessId).eq('id', id).maybeSingle()), await loadVerticals(supabase, businessId));
}

// The segments a record reads, most specific first: its vertical, its kind, all.
export const segmentsFor = ({ kind = null, vertical = null } = {}) => [vertical, kind, 'all'].filter(Boolean);

// A learned voice profile (voice_profiles.profile, api/learn-voice.js) as one line of at most 60 words - built by
// code from the stored fields, never a second model call.
const VOICE_FIELDS = [['tone', 'Tone'], ['formalityLevel', 'Formality'], ['avgSentenceLength', 'Sentences'], ['avgEmailLength', 'Length'], ['greeting', 'Greeting'], ['closing', 'Closing'], ['structureStyle', 'Structure'], ['punctuationStyle', 'Punctuation'], ['keyTraits', 'Traits'], ['avoidPhrases', 'Avoids']];
export function voiceSummary(profile) {
  if (!profile || typeof profile !== 'object') return null;
  const parts = VOICE_FIELDS.map(([k, label]) => { const v = Array.isArray(profile[k]) ? profile[k].filter(x => typeof x === 'string').join(', ') : typeof profile[k] === 'string' ? profile[k] : ''; const t = cleanText(v, 200); return t ? `${label}: ${t}.` : null; }).filter(Boolean);
  const words = parts.join(' ').split(/\s+/).filter(Boolean);
  return words.length ? words.slice(0, VOICE_WORDS_MAX).join(' ') : null;
}

// Pure: what one draft reads from the active rows. lines = our own facts with refs C1.. (about, angle, proof point,
// objection); only a proof point's numbers may be cited (composeLint), so they also ride in proof_points.
const LINE_KINDS = ['about', 'angle', 'proof_point', 'objection'];
export function contextFor(rows, record = {}, seg = contextSegments()) {
  const segs = segmentsFor(record), rank = r => segs.indexOf(segmentOf(r.segment));
  const active = rows.filter(r => r.status === 'active' && rank(r) >= 0).sort((a, b) => rank(a) - rank(b) || String(a.created_at).localeCompare(String(b.created_at)));
  const of = kind => active.filter(r => r.kind === kind);
  const lines = LINE_KINDS.flatMap(k => of(k).slice(0, LINES_BY_KIND[k])).slice(0, LINES_MAX).map((r, i) => ({ ref: `C${i + 1}`, kind: r.kind, text: cleanText(r.text, TEXT_MAX), id: r.id, segment: segmentOf(r.segment) }));
  const shares = LINE_KINDS.map(k => `${KIND_WORD[k]} ${lines.filter(l => l.kind === k).length} of ${LINES_BY_KIND[k]}`).join(' · ');
  return { segments: segs, lines, footer: lines.length ? `our lines: ${segs.length > 1 ? `${wordOf(seg, segs[0])} first, then ${segs.slice(1).map(x => wordOf(seg, x)).join(', then ')}` : `${wordOf(seg, segs[0])} only`} · ${shares}` : null, proof_points: lines.filter(l => l.kind === 'proof_point').map(l => l.text), voice: of('voice').slice(0, VOICE_RULES_MAX).map(r => cleanText(r.text, TEXT_MAX)), never: of('never').map(r => cleanText(r.text, TEXT_MAX)), ask: of('ask')[0] ? cleanText(of('ask')[0].text, TEXT_MAX) : null, angle: of('angle')[0] ? cleanText(of('angle')[0].text, TEXT_MAX) : null };
}
export const contextMarkdown = lines => (lines.length ? ['# WHAT WE KNOW ABOUT OURSELVES', ...lines.map(l => `- [${l.ref}] (${KIND_WORD[l.kind]}) ${l.text}`), '', 'These are our own facts, accepted by a member; cite the ref of any line you rely on. Use a number only from a proof point line.'].join('\n') : '');

export const loadContextRows = (supabase, businessId) => selectAllPages(() => supabase.from('sales_company_context').select('*').eq('business_id', businessId).order('created_at').order('id'));

// The sender's own profile, never another member's: the profile row is keyed by the member's sign-in address.
async function senderVoice(supabase, userId) {
  if (!userId) return null;
  const email = must(await supabase.from('profiles').select('email').eq('id', userId).maybeSingle())?.email;
  if (!email) return null;
  return voiceSummary(must(await supabase.from('voice_profiles').select('profile').eq('user_email', String(email).toLowerCase()).maybeSingle())?.profile);
}

// What composeEmail and the pasted-draft lint both read: the workspace rules with the proof points and the never rows
// folded in, the C lines, the voice block and the footer that says whose voice wrote. ONE ask source (follow-up F-4):
// an active ask row replaces the settings' ask_minutes with the minutes it names (none when it names none).
export async function composeContext(supabase, { businessId, userId = null, userName = null, type = null, id = null, rules }) {
  const [rows, record, profile, table] = await Promise.all([loadContextRows(supabase, businessId), recordSegment(supabase, { businessId, type, id }), senderVoice(supabase, userId), loadVerticals(supabase, businessId)]);
  const c = contextFor(rows, record, contextSegments(table));
  const merged = { ...rules, proof_points: [...rules.proof_points, ...c.proof_points], banned_claims: [...new Set([...rules.banned_claims, ...c.never])], ask: c.ask, ...(c.ask ? { ask_minutes: askMinutesOf(c.ask) } : {}) };
  const name = first(userName) || 'this member';
  return { rules: merged, record, context: { lines: c.lines, voice: c.voice, profile, footer: c.footer },
    voice: profile ? { source: 'profile', line: `voice profile of ${name}${c.voice.length ? ' + company voice' : ''}` } : { source: 'company', line: `no voice profile for ${name} — company voice` } };
}

// ---- reads ---------------------------------------------------------------------------------------------------------
const KIND_ORDER = new Map(CONTEXT_KINDS.map((k, i) => [k, i]));
const publicRow = (r, seg, names = new Map(), viewerId = null) => ({ id: r.id, mine: !!viewerId && r.created_by === viewerId, kind: r.kind, kind_word: KIND_WORD[r.kind], text: r.text, segment: segmentOf(r.segment), segment_word: wordOf(seg, segmentOf(r.segment)), source: r.source, source_ref: r.source_ref || null, confidence: r.confidence, status: r.status, created_by: r.created_by ? names.get(r.created_by) || 'A former member' : null, created_at: r.created_at, stamp: r.updated_at });
export async function listContext(supabase, businessId, { names = new Map(), userId = null } = {}) {
  const seg = contextSegments(await loadVerticals(supabase, businessId)), order = new Map(Object.keys(seg.word).map((s, i) => [s, i])), at = r => order.get(segmentOf(r.segment)) ?? order.size;
  const rows = (await loadContextRows(supabase, businessId)).sort((a, b) => KIND_ORDER.get(a.kind) - KIND_ORDER.get(b.kind) || at(a) - at(b) || String(a.created_at).localeCompare(String(b.created_at)));
  const count = s => rows.filter(r => r.status === s).length;
  return reply(200, { rows: rows.map(r => publicRow(r, seg, names, userId)), counts: { active: count('active'), proposed: count('proposed'), retired: count('retired') },
    kinds: CONTEXT_KINDS.map(k => ({ id: k, word: KIND_WORD[k] })), segments: seg.ids.map(s => ({ id: s, word: seg.word[s] })), confidences: CONFIDENCES, text_max: TEXT_MAX });
}

// ---- writes: plan -> act -> event -> undo ----------------------------------------------------------------------------
// op: add (a new active row, typed) · propose (a member's typed row, filed 'proposed' for an owner or admin) · edit ·
// retire · restore · accept (proposed -> active) · decline (proposed -> retired). Every op but propose is an edit:
// Owner + Admin (rulings 2020).
export const CONTEXT_OPS = ['add', 'propose', 'edit', 'retire', 'restore', 'accept', 'decline'];
export const ADMIN_OPS = ['add', 'edit', 'retire', 'restore', 'accept', 'decline'];
const EVENT_KIND = { add: 'create', propose: 'propose', edit: 'edit', retire: 'retire', restore: 'restore', accept: 'accept', decline: 'retire' };
const FIELDS = ['kind', 'text', 'segment', 'confidence', 'status'];
const pick = r => Object.fromEntries(FIELDS.map(f => [f, f === 'segment' ? segmentOf(r[f]) : r[f]]));

// Checked on what was sent: an address or a phone number is refused, never scrubbed into a saved row.
export function readFields(body, { partial = false, segments = contextSegments().ids } = {}) {
  const out = {};
  if (!partial || 'kind' in body) { if (!CONTEXT_KINDS.includes(body.kind)) return { error: `kind must be one of ${CONTEXT_KINDS.join(', ')}` }; out.kind = body.kind; }
  if (!partial || 'text' in body) {
    if (typeof body.text !== 'string' || !body.text.trim()) return { error: 'text is required' };
    const text = body.text.replace(/\s+/g, ' ').trim();
    if (text.length > TEXT_MAX) return { error: `text is ${text.length} characters - the cap is ${TEXT_MAX}` };
    if (hasPii(text)) return { error: "A context row can't hold an email address or phone number" };
    out.text = text;
  }
  if (!partial || 'segment' in body) { const s = segmentOf(body.segment); if (!segments.includes(s)) return { error: `segment must be one of ${segments.join(', ')}` }; out.segment = s; }
  if ('confidence' in body) { if (!CONFIDENCES.includes(body.confidence)) return { error: `confidence must be one of ${CONFIDENCES.join(', ')}` }; out.confidence = body.confidence; }
  return { fields: out };
}
const twin = (rows, f, exceptId = null, { retired = false } = {}) => rows.find(r => r.id !== exceptId && (retired || r.status !== 'retired') && r.kind === f.kind && segmentOf(r.segment) === f.segment && norm(r.text) === norm(f.text));
const say = (op, r, seg) => ({ add: `Add ${KIND_WORD[r.kind]}`, propose: `Propose ${KIND_WORD[r.kind]}`, edit: `Edit ${KIND_WORD[r.kind]}`, retire: `Retire ${KIND_WORD[r.kind]}`, restore: `Restore ${KIND_WORD[r.kind]}`, accept: `Accept proposed ${KIND_WORD[r.kind]}`, decline: `Decline proposed ${KIND_WORD[r.kind]}` }[op] + ` · ${wordOf(seg, segmentOf(r.segment))}: “${cleanText(r.text, 120)}”`);

// What the write would do, checked against the rows as they stand. -> { error } | { row, before, after, unchanged }
async function resolve(supabase, businessId, body) {
  const op = body?.op;
  if (!CONTEXT_OPS.includes(op)) return { error: reply(400, { error: `op must be one of ${CONTEXT_OPS.join(', ')}` }) };
  const [rows, table] = await Promise.all([loadContextRows(supabase, businessId), loadVerticals(supabase, businessId)]);
  const seg = contextSegments(table);
  if (op === 'add' || op === 'propose') {
    const f = readFields(body, { segments: seg.ids });
    if (f.error) return { error: reply(400, { error: f.error }) };
    const after = { confidence: 'stated', ...f.fields, status: op === 'add' ? 'active' : 'proposed' };
    if (twin(rows, after)) return { error: reply(409, { error: `That ${KIND_WORD[after.kind]} is already on file for ${wordOf(seg, after.segment)}` }) };
    return { op, seg, row: null, before: {}, after, unchanged: false };
  }
  const row = UUID.test(String(body.id || '')) ? rows.find(r => r.id === body.id) : null;
  if (!row) return { error: reply(404, { error: 'That context row is gone - reload' }) };
  const before = pick(row);
  if (op === 'edit') {
    if (row.status === 'retired') return { error: reply(409, { error: 'A retired row is restored before it is edited' }) };
    const f = readFields(body, { partial: true, segments: seg.ids });
    if (f.error) return { error: reply(400, { error: f.error }) };
    const after = { ...before, ...f.fields };
    if (twin(rows, after, row.id)) return { error: reply(409, { error: `That ${KIND_WORD[after.kind]} is already on file for ${wordOf(seg, after.segment)}` }) };
    return { op, seg, row, before, after, unchanged: FIELDS.every(k => before[k] === after[k]) };
  }
  const need = { retire: ['active'], restore: ['retired'], accept: ['proposed'], decline: ['proposed'] }[op];
  if (!need.includes(row.status)) return { error: reply(409, { error: `This row is ${row.status} - it can't be ${{ retire: 'retired', restore: 'restored', accept: 'accepted', decline: 'declined' }[op]}` }) };
  return { op, seg, row, before, after: { ...before, status: op === 'retire' || op === 'decline' ? 'retired' : 'active' }, unchanged: false };
}

export async function planContext(supabase, { businessId, body = {} }) {
  const p = await resolve(supabase, businessId, body);
  if (p.error) return p.error;
  const expect = p.row?.updated_at || null;
  return reply(200, { op: p.op, says: say(p.op, { ...p.after }, p.seg), from: p.row ? p.before : null, to: p.after, unchanged: p.unchanged, expect,
    confirm: { op: p.op, ...(p.row ? { id: p.row.id } : {}), ...(['add', 'propose', 'edit'].includes(p.op) ? { kind: p.after.kind, text: p.after.text, segment: p.after.segment, confidence: p.after.confidence } : {}), expect } });
}

const changed = (before, after) => Object.fromEntries(FIELDS.filter(k => before[k] !== after[k]).map(k => [k, after[k]]));
const logEvent = async (supabase, { businessId, contextId, kind, before, after, userId, origin, batchId = null, now, undoOf = null }) => must(await supabase.from('sales_company_context_events')
  .insert({ business_id: businessId, context_id: contextId, kind, before, after, actor_user_id: userId, origin, batch_id: batchId, at: new Date(now).toISOString(), ...(undoOf ? { undo_of: undoOf } : {}) }).select('id, kind, at').single());

// The write the plan described. expect = the stamp the plan returned (null for an add); a different one means the row
// moved since: 409, nothing written.
export async function actContext(supabase, { businessId, userId, body = {}, origin = 'manual', batchId = null, now = Date.now() }) {
  const p = await resolve(supabase, businessId, body);
  if (p.error) return p.error;
  const at = new Date(now).toISOString();
  if (p.op === 'add' || p.op === 'propose') {
    const row = must(await supabase.from('sales_company_context').insert({ business_id: businessId, ...p.after, source: 'typed', created_by: userId, created_at: at, updated_at: at }).select('*').single());
    return reply(201, { row: publicRow(row, p.seg, undefined, userId), event: await logEvent(supabase, { businessId, contextId: row.id, kind: EVENT_KIND[p.op], before: {}, after: pick(row), userId, origin, batchId, now }) });
  }
  if (!('expect' in body)) return reply(400, { error: 'send expect: the stamp company-context/plan returned' });
  if (p.row.updated_at !== body.expect) return reply(409, { error: 'This row changed since you looked - reload', row: publicRow(p.row, p.seg) });
  if (p.unchanged) return reply(200, { row: publicRow(p.row, p.seg), unchanged: true });
  const set = changed(p.before, p.after);
  const row = must(await supabase.from('sales_company_context').update({ ...set, updated_at: at }).eq('business_id', businessId).eq('id', p.row.id).select('*').single());
  return reply(200, { row: publicRow(row, p.seg), event: await logEvent(supabase, { businessId, contextId: row.id, kind: EVENT_KIND[p.op], before: Object.fromEntries(Object.keys(set).map(k => [k, p.before[k]])), after: set, userId, origin, batchId, now }) });
}

// Puts back what that change replaced; a created row is retired (never deleted). Refused once the row has moved since.
export async function undoContextEvent(supabase, { businessId, userId, eventId, now = Date.now() }) {
  if (!UUID.test(String(eventId || ''))) return reply(404, { error: 'event not found' });
  const ev = must(await supabase.from('sales_company_context_events').select('*').eq('business_id', businessId).eq('id', eventId).maybeSingle());
  if (!ev) return reply(404, { error: 'event not found' });
  if (ev.kind === 'undo') return reply(409, { error: 'Only a change is taken back here' });
  if (ev.undone_at) return reply(409, { error: 'already undone' });
  const row = must(await supabase.from('sales_company_context').select('*').eq('business_id', businessId).eq('id', ev.context_id).maybeSingle());
  if (!row) return reply(404, { error: 'That context row is gone - reload' });
  const now_ = pick(row), seg = contextSegments(await loadVerticals(supabase, businessId));
  if (Object.entries(ev.after).some(([k, v]) => now_[k] !== v)) return reply(409, { error: 'This changed again since - nothing was undone' });
  const back = ['create', 'propose'].includes(ev.kind) ? { status: 'retired' } : ev.before;
  const at = new Date(now).toISOString();
  const saved = must(await supabase.from('sales_company_context').update({ ...back, updated_at: at }).eq('business_id', businessId).eq('id', row.id).select('*').single());
  must(await supabase.from('sales_company_context_events').update({ undone_at: at, undone_by: userId }).eq('business_id', businessId).eq('id', ev.id).select('id'));
  return reply(200, { row: publicRow(saved, seg), undone: ev.id,
    event: await logEvent(supabase, { businessId, contextId: row.id, kind: 'undo', before: Object.fromEntries(Object.keys(back).map(k => [k, now_[k]])), after: back, userId, origin: 'manual', now, undoOf: ev.id }) });
}

// ---- proposals: an import or an accepted call note files 'proposed' rows; a member accepts or declines each ---------
export const PROPOSALS_MAX = 200;
// How long a declined proposal stays suppressed: sales_settings.context_decline_days, else 90. pending = its migration
// (20261212) has not run - the window reads 90 until it has.
export async function declineWindow(supabase, businessId) {
  const r = await supabase.from('sales_settings').select('context_decline_days').eq('business_id', businessId).maybeSingle();
  if (r.error) {
    if (r.error.code === '42703' || /context_decline_days/.test(String(r.error.message || ''))) return { days: DECLINE_DAYS_DEFAULT, set: null, pending: true };
    throw Object.assign(new Error(r.error.message), { code: r.error.code });
  }
  const v = r.data?.context_decline_days;
  return { days: Number.isInteger(v) ? v : DECLINE_DAYS_DEFAULT, set: Number.isInteger(v) ? v : null, pending: false };
}
// context id -> when it was last declined (a 'retire' event that took a proposed row, not undone): the event is the record.
async function declines(supabase, businessId) {
  const evs = await selectAllPages(() => supabase.from('sales_company_context_events').select('id, context_id, before, at, undone_at').eq('business_id', businessId).eq('kind', 'retire').order('at').order('id'));
  return new Map(evs.filter(e => !e.undone_at && e.before?.status === 'proposed').map(e => [e.context_id, Date.parse(e.at)]));
}
// items: [{ kind, text, segment?, confidence? }] as the model or the extraction gave them. A row that fails a check,
// holds an address or phone, repeats a row on file (or an earlier one in the same list), or repeats a proposal declined
// inside the window (the same text and segment) is left out and counted. Rows keep the order they came in.
export async function fileProposals(supabase, { businessId, userId, items, source, sourceRef = null, origin, now = Date.now() }) {
  const [rows, declined, win, table] = await Promise.all([loadContextRows(supabase, businessId), declines(supabase, businessId), declineWindow(supabase, businessId), loadVerticals(supabase, businessId)]);
  const seg = contextSegments(table);
  const batch = randomUUID(), since = now - win.days * 864e5;
  const filed = [], skipped = { invalid: 0, pii: 0, duplicate: 0, declined: 0 };
  for (const it of (Array.isArray(items) ? items : []).slice(0, PROPOSALS_MAX)) {
    const raw = typeof it?.text === 'string' ? it.text : '';
    if (hasPii(raw)) { skipped.pii += 1; continue; }
    const f = readFields({ kind: it?.kind, text: raw, segment: seg.ids.includes(it?.segment) ? it.segment : 'all', confidence: CONFIDENCES.includes(it?.confidence) ? it.confidence : 'inferred' }, { segments: seg.ids });
    if (f.error) { skipped.invalid += 1; continue; }
    if (rows.some(r => r.status === 'retired' && declined.get(r.id) >= since && segmentOf(r.segment) === f.fields.segment && norm(r.text) === norm(f.fields.text))) { skipped.declined += 1; continue; }
    // a row an owner retired counts as on file (it is restored, not proposed again); a proposal declined before the window does not
    if (twin([...rows.filter(r => r.status !== 'retired' || !declined.has(r.id)), ...filed], f.fields, null, { retired: true })) { skipped.duplicate += 1; continue; }
    const at = new Date(now + filed.length).toISOString();
    const row = must(await supabase.from('sales_company_context').insert({ business_id: businessId, ...f.fields, status: 'proposed', source, source_ref: sourceRef, created_by: userId, created_at: at, updated_at: at }).select('*').single());
    await logEvent(supabase, { businessId, contextId: row.id, kind: 'propose', before: {}, after: pick(row), userId, origin, batchId: batch, now });
    filed.push(row);
  }
  return { proposed: filed.map(r => publicRow(r, seg)), skipped, batch_id: filed.length ? batch : null, decline_days: win.days };
}

// follow-up F-2: the import is lossy by design (the model splits, merges and drops), so the page lists the source
// lines no returned row covers. A source line = a line of the pasted text that reads as a fact (a heading is not one);
// it is covered when one row holds 60% of its words, or a row of 4+ words sits 80% inside it (a split line).
export const SOURCE_LINES_MAX = 200;
const STOP = new Set('the and for with that this from are our its their your not any who has have can all one but they them you was were will than into when what which also each per out'.split(' '));
const wordsOf = s => [...new Set(String(s || '').toLowerCase().match(/[a-z0-9]+/g) || [])].filter(w => w.length > 2 && !STOP.has(w));
const share = (a, b) => (a.length ? a.filter(w => b.has(w)).length / a.length : 0);
export function linesNotImported(text, rows) {
  const have = (Array.isArray(rows) ? rows : []).map(r => wordsOf(r?.text)).filter(w => w.length).map(w => ({ list: w, set: new Set(w) }));
  const out = [];
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.replace(/\s+/g, ' ').trim(), w = wordsOf(line);
    const fact = w.length && !/^#/.test(line) && !/:$/.test(line) && line !== line.toUpperCase() && (line.split(' ').length >= 3 || /[.?!)"”]$/.test(line));
    if (!fact) return;
    const set = new Set(w);
    if (!have.some(h => share(w, h.set) >= 0.6 || (h.list.length >= 4 && share(h.list, set) >= 0.8))) out.push({ n: i + 1, text: line.slice(0, TEXT_MAX) });
  });
  return out.slice(0, SOURCE_LINES_MAX);
}

// X5: what an accepted call note says about us. our_proof_points: [{ text, evidence }] · objections_heard:
// [{ objection, answer | null, company | null, evidence }] - both optional in the extraction; an item with no evidence
// is not one the notes show.
export const CALL_ITEMS_MAX = 10;
export function callContextItems(raw) {
  const list = k => (Array.isArray(raw?.[k]) ? raw[k] : []).filter(x => x && typeof x === 'object' && typeof x.evidence === 'string' && x.evidence.trim()).slice(0, CALL_ITEMS_MAX);
  const t = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  return [
    ...list('our_proof_points').map(p => ({ kind: 'proof_point', text: t(p.text, TEXT_MAX), confidence: 'stated' })),
    ...list('objections_heard').map(o => { const q = t(o.objection, 180), a = t(o.answer, 200); return { kind: 'objection', text: q ? (a ? `Objection: ${q} - Our answer: ${a}` : `Objection: ${q} - no answer given on the call`) : '', confidence: a ? 'stated' : 'inferred' }; }),
  ].filter(i => i.text);
}
export const proposeFromCall = (supabase, { businessId, userId, noteId, raw, now = Date.now() }) => {
  const items = callContextItems(raw);
  return items.length ? fileProposals(supabase, { businessId, userId, items, source: 'call', sourceRef: String(noteId), origin: 'call_notes', now }) : { proposed: [], skipped: { invalid: 0, pii: 0, duplicate: 0, declined: 0 }, batch_id: null };
};
